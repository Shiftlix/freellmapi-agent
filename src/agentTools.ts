import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { exec } from 'child_process';
import { promisify } from 'util';
import type OpenAI from 'openai';

const execAsync = promisify(exec);
const MAX_OUTPUT_CHARS = 15000;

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

  if (target !== normalizedRoot && !target.startsWith(`${normalizedRoot}${path.sep}`)) {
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
    if (realProbe !== realRoot && !realProbe.startsWith(`${realRoot}${path.sep}`)) {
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
  rawArgs: string
): Promise<string> {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return 'Error: No folder or workspace is open in VS Code.';
  }
  const workspaceRoot = folders[0].uri.fsPath;

  let args: Record<string, unknown> = {};
  try {
    args = rawArgs ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};
  } catch {
    return 'Error: Invalid JSON arguments in tool call.';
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
    return JSON.stringify({ count: files.length, files }, null, 2);
  }

  if (name === 'read_file') {
    const rel = String(args.relativePath || '').trim();
    if (!rel) {
      return 'Error: Missing relativePath.';
    }
    try {
      const uri = resolveWorkspaceUri(rel);
      if (!uri) {
        return 'Error: Workspace unavailable.';
      }

      if (isSensitiveRelativePath(rel)) {
        const allowBtn = vscode.l10n.t('Allow');
        const denyBtn = vscode.l10n.t('Deny');
        const choice = await vscode.window.showWarningMessage(
          vscode.l10n.t(
            'The agent wants to read a potentially sensitive file ("{0}"). Allow?',
            rel
          ),
          { modal: false },
          allowBtn,
          denyBtn
        );
        if (choice !== allowBtn) {
          return `Access denied by user for sensitive file "${rel}".`;
        }
      }

      const bytes = await vscode.workspace.fs.readFile(uri);
      const text = Buffer.from(bytes).toString('utf8');
      return truncateText(text, 20000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return `Error reading file "${rel}": ${msg}`;
    }
  }

  if (name === 'write_file') {
    const rel = String(args.relativePath || '').trim();
    const content = String(args.content ?? '');
    if (!rel) {
      return 'Error: Missing relativePath.';
    }
    try {
      const uri = resolveWorkspaceUri(rel);
      if (!uri) {
        return 'Error: Workspace unavailable.';
      }

      if (rel.replace(/\\/g, '/').toLowerCase().split('/').includes('.git')) {
        return `Access denied: modifying files inside .git is not allowed ("${rel}").`;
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
      const dirtyNote = openDoc?.isDirty
        ? vscode.l10n.t(' (WARNING: you have unsaved changes in the editor for this file)')
        : '';
      const lineCount = content.split(/\r?\n/).length;
      const actionLabel = exists
        ? vscode.l10n.t('overwrite')
        : vscode.l10n.t('create');

      const allowBtn = vscode.l10n.t('Allow');
      const denyBtn = vscode.l10n.t('Deny');

      const choice = await vscode.window.showInformationMessage(
        vscode.l10n.t(
          'The agent wants to {0} "{1}" ({2} lines){3}. Allow?',
          actionLabel,
          rel,
          lineCount,
          dirtyNote
        ),
        { modal: false },
        allowBtn,
        denyBtn
      );
      if (choice !== allowBtn) {
        return `Action cancelled by user: "${rel}" was not modified.`;
      }

      await vscode.workspace.fs.createDirectory(
        vscode.Uri.file(path.dirname(uri.fsPath))
      );
      await vscode.workspace.fs.writeFile(uri, Buffer.from(content, 'utf8'));
      return `File ${exists ? 'updated' : 'created'} successfully: ${rel}`;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return `Error writing file "${rel}": ${msg}`;
    }
  }

  if (name === 'run_command') {
    const command = String(args.command || '').trim();
    if (!command) {
      return 'Error: Empty command.';
    }

    const runBtn = vscode.l10n.t('Run');
    const cancelBtn = vscode.l10n.t('Cancel');
    const choice = await vscode.window.showWarningMessage(
      vscode.l10n.t('The agent wants to run: {0}', command),
      { modal: false },
      runBtn,
      cancelBtn
    );
    if (choice !== runBtn) {
      return `Command cancelled by user: ${command}`;
    }

    try {
      const { stdout, stderr } = await execAsync(command, {
        cwd: workspaceRoot,
        timeout: 30000,
        maxBuffer: 1024 * 1024
      });
      return JSON.stringify(
        {
          exitCode: 0,
          stdout: truncateText(stdout.trim()),
          stderr: truncateText(stderr.trim())
        },
        null,
        2
      );
    } catch (err: unknown) {
      const e = err as {
        message?: string;
        code?: number | string;
        stdout?: string;
        stderr?: string;
      };
      return JSON.stringify(
        {
          exitCode: e.code ?? 1,
          error: e.message || String(err),
          stdout: truncateText((e.stdout || '').trim()),
          stderr: truncateText((e.stderr || '').trim())
        },
        null,
        2
      );
    }
  }

  return `Unknown tool: ${name}`;
}