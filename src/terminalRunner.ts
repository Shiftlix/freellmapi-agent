import * as vscode from 'vscode';
import { spawn } from 'child_process';

const MAX_HISTORY_CHARS = 60000;
let historyBuffer = '';
let sharedTerminal: vscode.Terminal | undefined;
let sharedPty: AgentPseudoterminal | undefined;
let closeListenerRegistered = false;

function appendHistory(formattedText: string): void {
  historyBuffer += formattedText;
  if (historyBuffer.length > MAX_HISTORY_CHARS) {
    historyBuffer = historyBuffer.slice(-MAX_HISTORY_CHARS);
  }
}

class AgentPseudoterminal implements vscode.Pseudoterminal {
  private readonly writeEmitter = new vscode.EventEmitter<string>();
  private readonly closeEmitter = new vscode.EventEmitter<number | void>();
  private isOpen = false;
  private inputLine = '';
  private interruptHandler?: () => void;

  public readonly onDidWrite = this.writeEmitter.event;
  public readonly onDidClose = this.closeEmitter.event;

  public open(): void {
    this.isOpen = true;
    if (historyBuffer.length > 0) {
      this.writeEmitter.fire(historyBuffer);
    }
  }

  public close(): void {
    this.isOpen = false;
    this.interruptHandler?.();
  }

  public handleInput(data: string): void {
    // Ctrl+C cancela el comando en ejecución
    if (data === '\x03') {
      this.inputLine = '';
      this.write('^C\r\n');
      this.interruptHandler?.();
      return;
    }

    // Ctrl+L limpia la pantalla y el historial
    if (data === '\x0c') {
      clearAgentTerminal();
      return;
    }

    // Enter: si escribió "clear", limpia historial y pantalla
    if (data === '\r' || data === '\n') {
      const cmd = this.inputLine.trim().toLowerCase();
      this.inputLine = '';
      if (cmd === 'clear' || cmd === 'cls') {
        clearAgentTerminal();
      } else if (this.isOpen) {
        this.writeEmitter.fire('\r\n');
      }
      return;
    }

    // Backspace
    if (data === '\x7f' || data === '\b') {
      if (this.inputLine.length > 0) {
        this.inputLine = this.inputLine.slice(0, -1);
        if (this.isOpen) {
          this.writeEmitter.fire('\b \b');
        }
      }
      return;
    }

    // Caracteres imprimibles (para poder escribir "clear")
    if (data >= ' ' && data <= '~') {
      this.inputLine += data;
      if (this.isOpen) {
        this.writeEmitter.fire(data);
      }
    }
  }

  public setInterruptHandler(handler?: () => void): void {
    this.interruptHandler = handler;
  }

  public write(text: string): void {
    const formatted = text.replace(/\r?\n/g, '\r\n');
    appendHistory(formatted);
    if (this.isOpen) {
      this.writeEmitter.fire(formatted);
    }
  }

  public clearScreen(): void {
    this.inputLine = '';
    if (this.isOpen) {
      this.writeEmitter.fire('\x1b[2J\x1b[3J\x1b[H');
    }
  }
}

export function clearAgentTerminal(): void {
  historyBuffer = '';
  sharedPty?.clearScreen();
}

function getOrCreateTerminal(): {
  terminal: vscode.Terminal;
  pty: AgentPseudoterminal;
} {
  if (!closeListenerRegistered) {
    closeListenerRegistered = true;
    vscode.window.onDidCloseTerminal((closed) => {
      if (closed === sharedTerminal) {
        sharedTerminal = undefined;
        sharedPty = undefined;
      }
    });
  }

  if (!sharedTerminal || !sharedPty) {
    sharedPty = new AgentPseudoterminal();
    sharedTerminal = vscode.window.createTerminal({
      name: 'FreeLLMAPI Agent',
      pty: sharedPty
    });
  }

  return { terminal: sharedTerminal, pty: sharedPty };
}

export interface LiveCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut?: boolean;
  aborted?: boolean;
}

export async function runCommandInLiveTerminal(params: {
  command: string;
  cwd: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<LiveCommandResult> {
  const { terminal, pty } = getOrCreateTerminal();
  terminal.show(true);
  pty.write(`\n\x1b[36m$ ${params.command}\x1b[0m\n`);

  const timeoutMs = params.timeoutMs ?? 60000;

  return await new Promise<LiveCommandResult>((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;
    let aborted = false;

    const child = spawn(params.command, {
      cwd: params.cwd,
      shell: true,
      env: process.env
    });

    const killChild = () => {
      if (!child.killed) {
        try {
          child.kill('SIGTERM');
          setTimeout(() => {
            if (!child.killed) {
              try {
                child.kill('SIGKILL');
              } catch {
                // Ignorar si ya cerró
              }
            }
          }, 1500);
        } catch {
          // Ignorar errores al matar proceso
        }
      }
    };

    const onAbort = () => {
      aborted = true;
      pty.write('\n\x1b[33m[Command cancelled]\x1b[0m\n');
      killChild();
    };

    if (params.signal?.aborted) {
      onAbort();
    } else {
      params.signal?.addEventListener('abort', onAbort, { once: true });
    }

    pty.setInterruptHandler(() => {
      aborted = true;
      killChild();
    });

    const timer = setTimeout(() => {
      timedOut = true;
      pty.write(
        `\n\x1b[33m[Timed out after ${Math.round(timeoutMs / 1000)}s]\x1b[0m\n`
      );
      killChild();
    }, timeoutMs);

    const finish = (exitCode: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      pty.setInterruptHandler(undefined);
      params.signal?.removeEventListener('abort', onAbort);
      const color = exitCode === 0 ? '\x1b[32m' : '\x1b[31m';
      pty.write(`${color}[Exit code: ${exitCode}]\x1b[0m\n`);
      resolve({
        exitCode,
        stdout,
        stderr,
        timedOut,
        aborted
      });
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stdout += text;
      pty.write(text);
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stderr += text;
      pty.write(`\x1b[31m${text}\x1b[0m`);
    });

    child.on('error', (err) => {
      const msg = err instanceof Error ? err.message : String(err);
      stderr += msg;
      pty.write(`\x1b[31mError: ${msg}\x1b[0m\n`);
      finish(1);
    });

    child.on('close', (code) => {
      finish(code ?? (aborted || timedOut ? 1 : 0));
    });
  });
}