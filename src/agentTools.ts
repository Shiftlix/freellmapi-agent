import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import type OpenAI from 'openai';
import { runCommandInLiveTerminal } from './terminalRunner';

const MAX_OUTPUT_CHARS = 15000;

export type ApprovalDecision =
  | { action: 'allowOnce' }
  | { action: 'allowChat' }
  | { action: 'allowAlwaysCommand'; commandKey: string }
  | { action: 'reject'; reason?: string };

export interface ToolApprovalRequest {
  id: string;
  toolName: 'read_file' | 'write_file' | 'run_command';
  title: string;
  detail: string;
  commandKey?: string;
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
      description: 'List workspace files (excluding node_modules, .git, out, and dist).',
      parameters: {
        type: 'object',
        properties: {
          globPattern: {
            type: 'string',
            description: 'Optional glob pattern relative to workspace root, e.g. src/**/*'
          }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read the contents of a file relative to the workspace root.',
      parameters: {
        type: 'object',
        properties: {
          relativePath: {
            type: 'string',
            description: 'Relative file path, e.g. src/extension.ts'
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
      description: 'Create or replace the entire contents of a file in the workspace.',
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
      name: 'run_command',
      description: 'Run a shell command in the workspace root directory.',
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
    if (name === 'read_file' || name === 'write_file') {
      return {
        toolName: name,
        target: String(args.relativePath || '').trim()
      };
    }
    if (name === 'run_command') {
      return {
        toolName: name,
        target: String(args.command || '').trim()
      };
    }
  } catch {
    // Ignorar JSON parcial o inválido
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

export async function executeAgentTool(
  name: string,
  rawArgs: string,
  ctx: ToolExecutionContext
): Promise<ToolExecutionResult> {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return {
      output: 'Error: No folder or workspace is open in VS Code.'
    };
  }
  const workspaceRoot = folders[0].uri.fsPath;

  let args: Record<string, unknown> = {};
  try {
    args = rawArgs ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};
  } catch {
    return {
      output: 'Error: Invalid JSON arguments in tool call.'
    };
  }

  if (name === 'list_files') {
    const rawPattern =
      typeof args.globPattern === 'string' && args.globPattern.trim().length > 0
        ? args.globPattern.trim().replace(/^\.\//, '')
        : '**/*';

    const uris = await vscode.workspace.findFiles(
      rawPattern || '**/*',
      '{**/node_modules/**,**/.git/**,**/out/**,**/dist/**}',
      150
    );
    const files = uris.map((u) => vscode.workspace.asRelativePath(u));
    return {
      output: JSON.stringify({ count: files.length, files }, null, 2)
    };
  }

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
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          toolName: 'read_file',
          title: rel,
          detail: rel,
          allowChatOption: false,
          allowAlwaysCommandOption: false
        });
        if (decision.action === 'reject') {
          const reason = decision.reason?.trim();
          return {
            output: reason
              ? `User rejected reading sensitive file "${rel}" with feedback: ${reason}`
              : `Access denied by user for sensitive file "${rel}".`,
            rejected: true,
            stopTurn: !reason
          };
        }
      }

      const bytes = await vscode.workspace.fs.readFile(uri);
      const text = Buffer.from(bytes).toString('utf8');
      return { output: truncateText(text, 20000) };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { output: `Error reading file "${rel}": ${msg}` };
    }
  }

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

      if (rel.replace(/\\/g, '/').toLowerCase().split('/').includes('.git')) {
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
        const detail =
          `${exists ? 'overwrite' : 'create'} · ${lineCount} lines` +
          (openDoc?.isDirty ? ' · UNSAVED CHANGES IN EDITOR' : '') +
          (isSensitive ? ' · SENSITIVE FILE' : '');

        const decision = await ctx.requestApproval({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          toolName: 'write_file',
          title: rel,
          detail,
          allowChatOption: !isSensitive,
          allowAlwaysCommandOption: false
        });

        if (decision.action === 'reject') {
          const reason = decision.reason?.trim();
          return {
            output: reason
              ? `User rejected writing "${rel}" with feedback: ${reason}`
              : `Action cancelled by user: "${rel}" was not modified.`,
            rejected: true,
            stopTurn: !reason
          };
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
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        toolName: 'run_command',
        title: command,
        detail: command,
        commandKey,
        allowChatOption: !isDestructive,
        allowAlwaysCommandOption: !isDestructive,
        isDestructiveCommand: isDestructive
      });

      if (decision.action === 'reject') {
        const reason = decision.reason?.trim();
        return {
          output: reason
            ? `User rejected command "${command}" with feedback: ${reason}`
            : `Command rejected by user: ${command}`,
          rejected: true,
          stopTurn: !reason
        };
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

  return { output: `Unknown tool: ${name}` };
}