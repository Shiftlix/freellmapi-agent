import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { execFile } from 'child_process';
import { promisify } from 'util';
import type OpenAI from 'openai';
import { runCommandInLiveTerminal } from './terminalRunner';

const execFileAsync = promisify(execFile);
const MAX_OUTPUT_CHARS = 18000;
const MAX_SEARCH_RESULTS = 80;
const EXCLUDE_GLOB = '{**/node_modules/**,**/.git/**,**/out/**,**/dist/**}';

export type ApprovalDecision =
  | { action: 'allowOnce' }
  | { action: 'allowChat' }
  | { action: 'allowAlwaysCommand'; commandKey: string }
  | { action: 'reject'; reason?: string };

export interface ToolApprovalRequest {
  id: string;
  toolName:
    | 'read_file'
    | 'write_file'
    | 'edit_file'
    | 'delete_file'
    | 'move_file'
    | 'run_command'
    | 'fetch_url';
  title: string;
  detail: string;
  commandKey?: string;
  hasDiff?: boolean;
  allowChatOption: boolean;
  allowAlwaysCommandOption: boolean;
  isDestructiveCommand?: boolean;
}

export interface ToolExecutionContext {
  signal?: AbortSignal;
  isWriteAllowedInChat: () => boolean;
  isCommandAllowedInChat: (command: string) => boolean;
  isCommandAlwaysAllowed: (commandKey: string) => boolean;
  requestApproval: (req: ToolApprovalRequest) => Promise<ApprovalDecision>;
  registerDiffPreview: (
    approvalId: string,
    relativePath: string,
    originalUri: vscode.Uri | null,
    proposedContent: string
  ) => void;
}

export interface ToolExecutionResult {
  output: string;
  rejected?: boolean;
  stopTurn?: boolean;
}

export const AGENT_TOOL_DEFINITIONS: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  {
    type: 'function',
    function: {
      name: 'list_files',
      description:
        'List workspace files and folders (excluding node_modules, .git, out, dist). Use maxDepth to keep output concise in large repos.',
      parameters: {
        type: 'object',
        properties: {
          globPattern: {
            type: 'string',
            description: 'Optional glob pattern relative to workspace root, e.g. src/**/*'
          },
          maxDepth: {
            type: 'number',
            description: 'Optional max folder depth (1 = root only, 2 = one level deep, etc.)'
          }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'search_files',
      description:
        'Search for text or regex across workspace files and return matching file:line:content results. Prefer this over reading many files blindly.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Text or regular expression to search for'
          },
          globPattern: {
            type: 'string',
            description: 'Optional glob filter, e.g. src/**/*.ts'
          },
          isRegex: {
            type: 'boolean',
            description: 'Interpret query as a JavaScript regular expression (default false)'
          },
          caseSensitive: {
            type: 'boolean',
            description: 'Match case sensitively (default false)'
          }
        },
        required: ['query']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description:
        'Read a workspace file with line numbers. Use startLine and endLine (1-indexed inclusive) for large files.',
      parameters: {
        type: 'object',
        properties: {
          relativePath: {
            type: 'string',
            description: 'Relative file path, e.g. src/extension.ts'
          },
          startLine: {
            type: 'number',
            description: 'Optional 1-indexed start line'
          },
          endLine: {
            type: 'number',
            description: 'Optional 1-indexed end line'
          }
        },
        required: ['relativePath']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_symbols',
      description:
        'List functions, classes, interfaces, methods, and symbols with line numbers in a workspace file using VS Code language services.',
      parameters: {
        type: 'object',
        properties: {
          relativePath: {
            type: 'string',
            description: 'Relative file path, e.g. src/chatViewProvider.ts'
          }
        },
        required: ['relativePath']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_diagnostics',
      description:
        'Read live errors and warnings from the VS Code Problems panel (TypeScript, ESLint, Python, etc.).',
      parameters: {
        type: 'object',
        properties: {
          relativePath: {
            type: 'string',
            description: 'Optional relative path to inspect only one file'
          }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'edit_file',
      description:
        'Apply one or more exact search-and-replace edits to an existing file without rewriting the whole file. ALWAYS prefer this over write_file or shell/python scripts when modifying existing files.',
      parameters: {
        type: 'object',
        properties: {
          relativePath: {
            type: 'string',
            description: 'Relative path of the existing file to edit'
          },
          oldText: {
            type: 'string',
            description: 'Exact text block to find (for a single edit). Must be unique in the file.'
          },
          newText: {
            type: 'string',
            description: 'Replacement text (for a single edit)'
          },
          edits: {
            type: 'array',
            description: 'Multiple search-and-replace edits applied sequentially in one call',
            items: {
              type: 'object',
              properties: {
                oldText: { type: 'string' },
                newText: { type: 'string' }
              },
              required: ['oldText', 'newText']
            }
          }
        },
        required: ['relativePath']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description:
        'Create a brand new file or replace a small file completely. For modifying existing large files, use edit_file instead.',
      parameters: {
        type: 'object',
        properties: {
          relativePath: {
            type: 'string',
            description: 'Relative file path to create or overwrite'
          },
          content: {
            type: 'string',
            description: 'Full content to write to the file'
          }
        },
        required: ['relativePath', 'content']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'move_file',
      description: 'Rename or move a file or folder inside the workspace.',
      parameters: {
        type: 'object',
        properties: {
          sourcePath: {
            type: 'string',
            description: 'Current relative path'
          },
          destinationPath: {
            type: 'string',
            description: 'New relative path'
          }
        },
        required: ['sourcePath', 'destinationPath']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'delete_file',
      description: 'Delete a file or folder inside the workspace (requires user confirmation).',
      parameters: {
        type: 'object',
        properties: {
          relativePath: {
            type: 'string',
            description: 'Relative path to delete'
          }
        },
        required: ['relativePath']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description:
        'Run a shell command in the workspace root inside the live terminal. Do NOT use python/sed scripts to edit files when edit_file works.',
      parameters: {
        type: 'object',
        properties: {
          command: {
            type: 'string',
            description: 'Shell command to execute'
          }
        },
        required: ['command']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'git_info',
      description:
        'Read-only Git helper for inspecting repository status, diff, or recent commits without requiring terminal approval.',
      parameters: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['status', 'diff', 'log'],
            description: 'Git action to perform'
          },
          relativePath: {
            type: 'string',
            description: 'Optional relative path to scope diff/log'
          }
        },
        required: ['action']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'fetch_url',
      description:
        'Fetch a public HTTP/HTTPS URL and return clean readable text (useful for checking documentation). Requires user approval.',
      parameters: {
        type: 'object',
        properties: {
          url: {
            type: 'string',
            description: 'Full http:// or https:// URL to fetch'
          }
        },
        required: ['url']
      }
    }
  }
];

export function parseToolSummary(
  name: string,
  rawArgs: string
): { toolName: string; target: string } {
  try {
    const args = rawArgs ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};
    if (name === 'list_files') {
      const p = typeof args.globPattern === 'string' ? args.globPattern.trim() : '';
      return { toolName: name, target: p === '**/*' ? '' : p };
    }
    if (name === 'search_files') {
      return { toolName: name, target: String(args.query || '').trim() };
    }
    if (
      name === 'read_file' ||
      name === 'write_file' ||
      name === 'edit_file' ||
      name === 'delete_file' ||
      name === 'get_symbols' ||
      name === 'get_diagnostics'
    ) {
      return {
        toolName: name,
        target: String(args.relativePath || '').trim()
      };
    }
    if (name === 'move_file') {
      const src = String(args.sourcePath || '').trim();
      const dst = String(args.destinationPath || '').trim();
      return { toolName: name, target: src && dst ? `${src} → ${dst}` : src || dst };
    }
    if (name === 'run_command') {
      return { toolName: name, target: String(args.command || '').trim() };
    }
    if (name === 'git_info') {
      const act = String(args.action || 'status').trim();
      const p = String(args.relativePath || '').trim();
      return { toolName: name, target: p ? `${act} (${p})` : act };
    }
    if (name === 'fetch_url') {
      return { toolName: name, target: String(args.url || '').trim() };
    }
  } catch {
    // Ignore partial or invalid JSON
  }
  return { toolName: name, target: '' };
}

export function isDestructiveShellCommand(command: string): boolean {
  const c = command.trim();
  return /(\brm\s+-[a-z]*[rf]|\bsudo\b|\bmkfs\b|\bdd\b\s+if=|>\s*\/dev\/|\bcurl\b[^|]*\|\s*(?:sh|bash|zsh)|\bwget\b[^|]*\|\s*(?:sh|bash|zsh)|\bchmod\s+777\b|\bshutdown\b|\breboot\b|\bgit\s+push\s+--force\b|\bgit\s+reset\s+--hard\b)/i.test(
    c
  );
}

function truncateText(text: string, maxChars = MAX_OUTPUT_CHARS): string {
  if (text.length <= maxChars) {
    return text;
  }
  return `${text.slice(0, maxChars)}\n... [truncated due to length]`;
}

function getRealWorkspaceRoot(rootFsPath: string): string {
  try {
    return fs.realpathSync(rootFsPath);
  } catch {
    return path.resolve(rootFsPath);
  }
}

function resolveWorkspaceUri(relativePath: string): vscode.Uri | undefined {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return undefined;
  }
  const normalizedRoot = path.resolve(folders[0].uri.fsPath);
  const realRoot = getRealWorkspaceRoot(normalizedRoot);
  const target = path.resolve(normalizedRoot, relativePath);

  if (
    target !== normalizedRoot &&
    !target.startsWith(`${normalizedRoot}${path.sep}`)
  ) {
    throw new Error('Access denied: path points outside the workspace.');
  }

  let probe = target;
  while (!fs.existsSync(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) {
      break;
    }
    probe = parent;
  }
  if (fs.existsSync(probe)) {
    const realProbe = fs.realpathSync(probe);
    if (
      realProbe !== realRoot &&
      !realProbe.startsWith(`${realRoot}${path.sep}`)
    ) {
      throw new Error('Access denied: symlink points outside the workspace.');
    }
  }

  return vscode.Uri.file(target);
}

function isInsideGitFolder(relativePath: string): boolean {
  return relativePath.replace(/\\/g, '/').toLowerCase().split('/').includes('.git');
}

function isSensitiveRelativePath(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, '/').toLowerCase();
  const segments = normalized.split('/').filter(Boolean);
  const baseName = segments[segments.length - 1] || '';

  if (segments.includes('.git')) {
    return true;
  }
  if (
    baseName === '.env' ||
    (baseName.startsWith('.env.') &&
      baseName !== '.env.example' &&
      baseName !== '.env.sample')
  ) {
    return true;
  }
  if (
    /\.(pem|key|p12|pfx)$/.test(baseName) ||
    baseName === 'id_rsa' ||
    baseName === 'id_ed25519'
  ) {
    return true;
  }
  return false;
}

function flattenSymbols(
  symbols: Array<vscode.DocumentSymbol | vscode.SymbolInformation>,
  depth = 0
): string[] {
  const lines: string[] = [];
  const indent = '  '.repeat(depth);
  for (const sym of symbols) {
    const kindName = vscode.SymbolKind[sym.kind] || 'Symbol';
    if ('range' in sym) {
      const start = sym.range.start.line + 1;
      const end = sym.range.end.line + 1;
      lines.push(`${indent}- ${kindName} ${sym.name} (L${start}-${end})`);
      if (sym.children && sym.children.length > 0) {
        lines.push(...flattenSymbols(sym.children, depth + 1));
      }
    } else {
      const start = sym.location.range.start.line + 1;
      lines.push(`${indent}- ${kindName} ${sym.name} (L${start})`);
    }
  }
  return lines;
}

function htmlToPlainText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|tr|h[1-6]|br|section|article)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function makeApprovalId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function rejectionResult(
  actionLabel: string,
  reason?: string
): ToolExecutionResult {
  const cleaned = reason?.trim();
  return {
    output: cleaned
      ? `User rejected ${actionLabel} with feedback: ${cleaned}`
      : `Action rejected by user: ${actionLabel}`,
    rejected: true,
    stopTurn: !cleaned
  };
}

export async function executeAgentTool(
  name: string,
  rawArgs: string,
  ctx: ToolExecutionContext
): Promise<ToolExecutionResult> {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return { output: 'Error: No folder or workspace is open in VS Code.' };
  }
  const workspaceRoot = folders[0].uri.fsPath;

  let args: Record<string, unknown> = {};
  try {
    args = rawArgs ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};
  } catch {
    return { output: 'Error: Invalid JSON arguments in tool call.' };
  }

  // 1. LIST_FILES
  if (name === 'list_files') {
    const rawPattern =
      typeof args.globPattern === 'string' && args.globPattern.trim().length > 0
        ? args.globPattern.trim().replace(/^\.\//, '')
        : '**/*';
    const maxDepth =
      typeof args.maxDepth === 'number' && args.maxDepth > 0
        ? Math.floor(args.maxDepth)
        : undefined;

    const uris = await vscode.workspace.findFiles(
      rawPattern || '**/*',
      EXCLUDE_GLOB,
      250
    );
    let files = uris.map((u) => vscode.workspace.asRelativePath(u));
    if (maxDepth) {
      files = files.filter((f) => f.split(/[\\/]/).length <= maxDepth);
    }
    files.sort();
    return {
      output: JSON.stringify({ count: files.length, files }, null, 2)
    };
  }

  // 2. SEARCH_FILES
  if (name === 'search_files') {
    const query = String(args.query || '');
    if (!query) {
      return { output: 'Error: Missing search query.' };
    }
    const rawPattern =
      typeof args.globPattern === 'string' && args.globPattern.trim().length > 0
        ? args.globPattern.trim().replace(/^\.\//, '')
        : '**/*';
    const isRegex = Boolean(args.isRegex);
    const caseSensitive = Boolean(args.caseSensitive);

    let regex: RegExp;
    try {
      const escaped = isRegex
        ? query
        : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      regex = new RegExp(escaped, caseSensitive ? '' : 'i');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { output: `Error: Invalid regex "${query}": ${msg}` };
    }

    const uris = await vscode.workspace.findFiles(rawPattern, EXCLUDE_GLOB, 300);
    const matches: string[] = [];

    for (const uri of uris) {
      if (matches.length >= MAX_SEARCH_RESULTS) break;
      const rel = vscode.workspace.asRelativePath(uri);
      if (isSensitiveRelativePath(rel)) continue;

      try {
        const stat = await vscode.workspace.fs.stat(uri);
        if (stat.size > 512 * 1024) continue;
        const bytes = await vscode.workspace.fs.readFile(uri);
        if (bytes.subarray(0, Math.min(1024, bytes.length)).includes(0)) {
          continue;
        }
        const text = Buffer.from(bytes).toString('utf8');
        const lines = text.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          if (regex.test(lines[i])) {
            const preview =
              lines[i].length > 220 ? `${lines[i].slice(0, 220)}...` : lines[i];
            matches.push(`${rel}:${i + 1}: ${preview}`);
            if (matches.length >= MAX_SEARCH_RESULTS) break;
          }
        }
      } catch {
        // Ignore unreadable files
      }
    }

    if (matches.length === 0) {
      return { output: `No matches found for "${query}".` };
    }
    const cappedNote =
      matches.length >= MAX_SEARCH_RESULTS
        ? `\n... [showing first ${MAX_SEARCH_RESULTS} matches]`
        : '';
    return { output: truncateText(`${matches.join('\n')}${cappedNote}`) };
  }

  // 3. READ_FILE
  if (name === 'read_file') {
    const rel = String(args.relativePath || '').trim();
    if (!rel) {
      return { output: 'Error: Missing relativePath.' };
    }
    try {
      const uri = resolveWorkspaceUri(rel);
      if (!uri) {
        return { output: 'Error: Workspace unavailable.' };
      }

      if (isSensitiveRelativePath(rel)) {
        const decision = await ctx.requestApproval({
          id: makeApprovalId(),
          toolName: 'read_file',
          title: rel,
          detail: rel,
          allowChatOption: false,
          allowAlwaysCommandOption: false
        });
        if (decision.action === 'reject') {
          return rejectionResult(`reading sensitive file "${rel}"`, decision.reason);
        }
      }

      const openDoc = vscode.workspace.textDocuments.find(
        (d) => d.uri.fsPath === uri.fsPath
      );
      const rawText = openDoc
        ? openDoc.getText()
        : Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');

      const allLines = rawText.split(/\r?\n/);
      const totalLines = allLines.length;
      const startLine =
        typeof args.startLine === 'number' && args.startLine >= 1
          ? Math.floor(args.startLine)
          : 1;
      const endLine =
        typeof args.endLine === 'number' && args.endLine >= startLine
          ? Math.min(totalLines, Math.floor(args.endLine))
          : totalLines;

      const numbered = allLines
        .slice(startLine - 1, endLine)
        .map((line, idx) => `${startLine + idx}: ${line}`)
        .join('\n');

      const header = `[${rel} | lines ${startLine}-${endLine} of ${totalLines}]\n`;
      return { output: truncateText(header + numbered, 20000) };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { output: `Error reading file "${rel}": ${msg}` };
    }
  }

  // 4. GET_SYMBOLS
  if (name === 'get_symbols') {
    const rel = String(args.relativePath || '').trim();
    if (!rel) {
      return { output: 'Error: Missing relativePath.' };
    }
    try {
      const uri = resolveWorkspaceUri(rel);
      if (!uri) {
        return { output: 'Error: Workspace unavailable.' };
      }
      const symbols = await vscode.commands.executeCommand<
        Array<vscode.DocumentSymbol | vscode.SymbolInformation>
      >('vscode.executeDocumentSymbolProvider', uri);
      if (!symbols || symbols.length === 0) {
        return { output: `No symbols found in "${rel}".` };
      }
      const formatted = flattenSymbols(symbols).join('\n');
      return { output: truncateText(`Symbols in ${rel}:\n${formatted}`) };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { output: `Error getting symbols for "${rel}": ${msg}` };
    }
  }

  // 5. GET_DIAGNOSTICS
  if (name === 'get_diagnostics') {
    const rel = typeof args.relativePath === 'string' ? args.relativePath.trim() : '';
    const items: string[] = [];

    const collect = (uri: vscode.Uri, diags: readonly vscode.Diagnostic[]) => {
      const relPath = vscode.workspace.asRelativePath(uri);
      for (const d of diags) {
        if (
          d.severity !== vscode.DiagnosticSeverity.Error &&
          d.severity !== vscode.DiagnosticSeverity.Warning
        ) {
          continue;
        }
        const sev =
          d.severity === vscode.DiagnosticSeverity.Error ? 'ERROR' : 'WARNING';
        const line = d.range.start.line + 1;
        const col = d.range.start.character + 1;
        const src = d.source ? ` (${d.source})` : '';
        items.push(`[${sev}] ${relPath}:${line}:${col}${src}: ${d.message}`);
        if (items.length >= 60) return;
      }
    };

    try {
      if (rel) {
        const uri = resolveWorkspaceUri(rel);
        if (!uri) return { output: 'Error: Workspace unavailable.' };
        collect(uri, vscode.languages.getDiagnostics(uri));
      } else {
        for (const [uri, diags] of vscode.languages.getDiagnostics()) {
          if (items.length >= 60) break;
          collect(uri, diags);
        }
      }
      if (items.length === 0) {
        return { output: 'No errors or warnings found in VS Code Problems.' };
      }
      return { output: truncateText(items.join('\n')) };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { output: `Error reading diagnostics: ${msg}` };
    }
  }

  // 6. EDIT_FILE
  if (name === 'edit_file') {
    const rel = String(args.relativePath || '').trim();
    if (!rel) {
      return { output: 'Error: Missing relativePath.' };
    }
    const patchList: Array<{ oldText: string; newText: string }> = [];
    if (Array.isArray(args.edits) && args.edits.length > 0) {
      for (const e of args.edits as Array<Record<string, unknown>>) {
        patchList.push({
          oldText: String(e.oldText ?? ''),
          newText: String(e.newText ?? '')
        });
      }
    } else if (typeof args.oldText === 'string') {
      patchList.push({
        oldText: args.oldText,
        newText: String(args.newText ?? '')
      });
    }

    if (patchList.length === 0) {
      return { output: 'Error: Provide oldText/newText or a non-empty edits array.' };
    }

    try {
      const uri = resolveWorkspaceUri(rel);
      if (!uri) {
        return { output: 'Error: Workspace unavailable.' };
      }
      if (isInsideGitFolder(rel)) {
        return { output: `Access denied: modifying files inside .git is not allowed ("${rel}").` };
      }

      const openDoc = vscode.workspace.textDocuments.find(
        (d) => d.uri.fsPath === uri.fsPath
      );
      let updatedContent = openDoc
        ? openDoc.getText()
        : Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');

      for (let i = 0; i < patchList.length; i++) {
        const { oldText, newText } = patchList[i];
        if (!oldText) {
          return { output: `Error: Edit #${i + 1} has empty oldText.` };
        }
        const firstIdx = updatedContent.indexOf(oldText);
        if (firstIdx === -1) {
          return {
            output: `Error: Edit #${i + 1} failed — oldText not found in "${rel}". Read the file with read_file and provide the exact text.`
          };
        }
        const secondIdx = updatedContent.indexOf(oldText, firstIdx + 1);
        if (secondIdx !== -1) {
          return {
            output: `Error: Edit #${i + 1} failed — oldText matches multiple locations in "${rel}". Include more surrounding context lines to make it unique.`
          };
        }
        updatedContent =
          updatedContent.slice(0, firstIdx) +
          newText +
          updatedContent.slice(firstIdx + oldText.length);
      }

      const isSensitive = isSensitiveRelativePath(rel);
      const needsApproval = isSensitive || !ctx.isWriteAllowedInChat();

      if (needsApproval) {
        const approvalId = makeApprovalId();
        ctx.registerDiffPreview(approvalId, rel, uri, updatedContent);

        const detail =
          `${patchList.length} ${patchList.length === 1 ? 'edit' : 'edits'}` +
          (openDoc?.isDirty ? ' · UNSAVED CHANGES IN EDITOR' : '') +
          (isSensitive ? ' · SENSITIVE FILE' : '');

        const decision = await ctx.requestApproval({
          id: approvalId,
          toolName: 'edit_file',
          title: rel,
          detail,
          hasDiff: true,
          allowChatOption: !isSensitive,
          allowAlwaysCommandOption: false
        });

        if (decision.action === 'reject') {
          return rejectionResult(`editing "${rel}"`, decision.reason);
        }
      }

      await vscode.workspace.fs.writeFile(
        uri,
        Buffer.from(updatedContent, 'utf8')
      );
      return {
        output: `Applied ${patchList.length} ${patchList.length === 1 ? 'edit' : 'edits'} to ${rel}`
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { output: `Error editing file "${rel}": ${msg}` };
    }
  }

  // 7. WRITE_FILE
  if (name === 'write_file') {
    const rel = String(args.relativePath || '').trim();
    const content = String(args.content ?? '');
    if (!rel) {
      return { output: 'Error: Missing relativePath.' };
    }
    try {
      const uri = resolveWorkspaceUri(rel);
      if (!uri) {
        return { output: 'Error: Workspace unavailable.' };
      }

      if (isInsideGitFolder(rel)) {
        return {
          output: `Access denied: modifying files inside .git is not allowed ("${rel}").`
        };
      }

      let exists = false;
      try {
        await vscode.workspace.fs.stat(uri);
        exists = true;
      } catch {
        exists = false;
      }

      const openDoc = vscode.workspace.textDocuments.find(
        (d) => d.uri.fsPath === uri.fsPath
      );
      const lineCount = content.split(/\r?\n/).length;
      const isSensitive = isSensitiveRelativePath(rel);
      const needsApproval = isSensitive || !ctx.isWriteAllowedInChat();

      if (needsApproval) {
        const approvalId = makeApprovalId();
        ctx.registerDiffPreview(
          approvalId,
          rel,
          exists ? uri : null,
          content
        );

        const detail =
          `${exists ? 'overwrite' : 'create'} · ${lineCount} lines` +
          (openDoc?.isDirty ? ' · UNSAVED CHANGES IN EDITOR' : '') +
          (isSensitive ? ' · SENSITIVE FILE' : '');

        const decision = await ctx.requestApproval({
          id: approvalId,
          toolName: 'write_file',
          title: rel,
          detail,
          hasDiff: true,
          allowChatOption: !isSensitive,
          allowAlwaysCommandOption: false
        });

        if (decision.action === 'reject') {
          return rejectionResult(`writing "${rel}"`, decision.reason);
        }
      }

      await vscode.workspace.fs.createDirectory(
        vscode.Uri.file(path.dirname(uri.fsPath))
      );
      await vscode.workspace.fs.writeFile(uri, Buffer.from(content, 'utf8'));
      return {
        output: `File ${exists ? 'updated' : 'created'} successfully: ${rel}`
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { output: `Error writing file "${rel}": ${msg}` };
    }
  }

  // 8. MOVE_FILE
  if (name === 'move_file') {
    const src = String(args.sourcePath || '').trim();
    const dst = String(args.destinationPath || '').trim();
    if (!src || !dst) {
      return { output: 'Error: Both sourcePath and destinationPath are required.' };
    }
    try {
      const srcUri = resolveWorkspaceUri(src);
      const dstUri = resolveWorkspaceUri(dst);
      if (!srcUri || !dstUri) {
        return { output: 'Error: Workspace unavailable.' };
      }
      if (isInsideGitFolder(src) || isInsideGitFolder(dst)) {
        return { output: 'Access denied: cannot move files into or out of .git.' };
      }

      const decision = await ctx.requestApproval({
        id: makeApprovalId(),
        toolName: 'move_file',
        title: `${src} → ${dst}`,
        detail: `${src} → ${dst}`,
        allowChatOption: false,
        allowAlwaysCommandOption: false
      });
      if (decision.action === 'reject') {
        return rejectionResult(`moving "${src}" to "${dst}"`, decision.reason);
      }

      await vscode.workspace.fs.createDirectory(
        vscode.Uri.file(path.dirname(dstUri.fsPath))
      );
      await vscode.workspace.fs.rename(srcUri, dstUri, { overwrite: false });
      return { output: `Moved "${src}" → "${dst}".` };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { output: `Error moving file: ${msg}` };
    }
  }

  // 9. DELETE_FILE
  if (name === 'delete_file') {
    const rel = String(args.relativePath || '').trim();
    if (!rel) {
      return { output: 'Error: Missing relativePath.' };
    }
    try {
      const uri = resolveWorkspaceUri(rel);
      if (!uri) {
        return { output: 'Error: Workspace unavailable.' };
      }
      if (isInsideGitFolder(rel)) {
        return { output: 'Access denied: cannot delete files inside .git.' };
      }

      const decision = await ctx.requestApproval({
        id: makeApprovalId(),
        toolName: 'delete_file',
        title: rel,
        detail: `Delete "${rel}"`,
        allowChatOption: false,
        allowAlwaysCommandOption: false,
        isDestructiveCommand: true
      });
      if (decision.action === 'reject') {
        return rejectionResult(`deleting "${rel}"`, decision.reason);
      }

      await vscode.workspace.fs.delete(uri, { recursive: true, useTrash: true });
      return { output: `Deleted "${rel}" (moved to Trash when supported).` };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { output: `Error deleting "${rel}": ${msg}` };
    }
  }

  // 10. RUN_COMMAND
  if (name === 'run_command') {
    const command = String(args.command || '').trim();
    if (!command) {
      return { output: 'Error: Empty command.' };
    }

    const commandKey = command;
    const isDestructive = isDestructiveShellCommand(command);
    const preApproved =
      !isDestructive &&
      (ctx.isCommandAlwaysAllowed(commandKey) ||
        ctx.isCommandAllowedInChat(command));

    if (!preApproved) {
      const decision = await ctx.requestApproval({
        id: makeApprovalId(),
        toolName: 'run_command',
        title: command,
        detail: command,
        commandKey,
        allowChatOption: !isDestructive,
        allowAlwaysCommandOption: !isDestructive,
        isDestructiveCommand: isDestructive
      });

      if (decision.action === 'reject') {
        return rejectionResult(`command "${command}"`, decision.reason);
      }
    }

    const res = await runCommandInLiveTerminal({
      command,
      cwd: workspaceRoot,
      timeoutMs: 60000,
      signal: ctx.signal
    });

    if (res.aborted) {
      return {
        output: `Command cancelled: ${command}`,
        rejected: true,
        stopTurn: true
      };
    }

    return {
      output: JSON.stringify(
        {
          exitCode: res.exitCode,
          timedOut: res.timedOut || undefined,
          stdout: truncateText(res.stdout.trim()),
          stderr: truncateText(res.stderr.trim())
        },
        null,
        2
      )
    };
  }

  // 11. GIT_INFO
  if (name === 'git_info') {
    const action = String(args.action || 'status').trim();
    const rel = typeof args.relativePath === 'string' ? args.relativePath.trim() : '';

    if (rel) {
      try {
        resolveWorkspaceUri(rel);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        return { output: `Error: ${msg}` };
      }
    }

    let gitArgs: string[];
    if (action === 'status') {
      gitArgs = ['status', '--short', '--branch'];
    } else if (action === 'diff') {
      gitArgs = rel ? ['diff', '--', rel] : ['diff'];
    } else if (action === 'log') {
      gitArgs = rel
        ? ['log', '-n', '10', '--oneline', '--', rel]
        : ['log', '-n', '10', '--oneline'];
    } else {
      return { output: `Error: Unsupported git_info action "${action}".` };
    }

    try {
      const { stdout, stderr } = await execFileAsync('git', gitArgs, {
        cwd: workspaceRoot,
        timeout: 10000,
        maxBuffer: 1024 * 1024
      });
      const combined = `${stdout}${stderr ? `\n${stderr}` : ''}`.trim();
      return {
        output: combined ? truncateText(combined) : '(no output)'
      };
    } catch (err: unknown) {
      const e = err as { message?: string; stdout?: string; stderr?: string };
      return {
        output: truncateText(
          `Git error: ${e.message || String(err)}\n${e.stdout || ''}\n${e.stderr || ''}`.trim()
        )
      };
    }
  }

  // 12. FETCH_URL
  if (name === 'fetch_url') {
    const urlStr = String(args.url || '').trim();
    if (!/^https?:\/\//i.test(urlStr)) {
      return { output: 'Error: Only http:// and https:// URLs are allowed.' };
    }

    const decision = await ctx.requestApproval({
      id: makeApprovalId(),
      toolName: 'fetch_url',
      title: urlStr,
      detail: urlStr,
      allowChatOption: false,
      allowAlwaysCommandOption: false
    });
    if (decision.action === 'reject') {
      return rejectionResult(`fetching "${urlStr}"`, decision.reason);
    }

    try {
      const res = await fetch(urlStr, {
        signal: AbortSignal.timeout(12000),
        headers: { 'User-Agent': 'FreeLLMAPI-Agent-VSCode/1.0' }
      });
      if (!res.ok) {
        return { output: `HTTP error ${res.status} ${res.statusText} fetching ${urlStr}` };
      }
      const contentType = res.headers.get('content-type') || '';
      const rawBody = await res.text();
      const text = contentType.includes('text/html')
        ? htmlToPlainText(rawBody)
        : rawBody;
      return { output: truncateText(text, 15000) };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { output: `Error fetching "${urlStr}": ${msg}` };
    }
  }

  return { output: `Unknown tool: ${name}` };
}