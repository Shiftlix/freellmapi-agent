import * as vscode from 'vscode';
import { ChatViewProvider, DIFF_SCHEME } from './chatViewProvider';
import { clearAgentTerminal } from './terminalRunner';

export function activate(context: vscode.ExtensionContext): void {
  const provider = new ChatViewProvider(
    context.extensionUri,
    context.globalState,
    context.secrets
  );

  context.subscriptions.push(
    provider,
    vscode.workspace.registerTextDocumentContentProvider(
      DIFF_SCHEME,
      provider.diffContentProvider
    ),
    vscode.window.registerWebviewViewProvider(ChatViewProvider.viewType, provider, {
      webviewOptions: { retainContextWhenHidden: true }
    }),
    vscode.commands.registerCommand('freellmapi.focusChat', async () => {
      await vscode.commands.executeCommand(
        'workbench.view.extension.freellmapi-sidebar'
      );
    }),
    vscode.commands.registerCommand('freellmapi.sendSelection', async () => {
      const editor = vscode.window.activeTextEditor;
      const selected = editor ? editor.document.getText(editor.selection) : '';
      await provider.focusWithPrompt(
        selected
          ? vscode.l10n.t('Analyze and improve this code:\n```\n{0}\n```', selected)
          : vscode.l10n.t('Help me with this file:')
      );
    }),
    vscode.commands.registerCommand('freellmapi.clearChat', () => {
      provider.clearConversation();
    }),
    vscode.commands.registerCommand('freellmapi.refreshStats', async () => {
      await provider.refreshGatewayTelemetry();
      vscode.window.setStatusBarMessage(
        vscode.l10n.t('FreeLLMAPI metrics refreshed'),
        2500
      );
    }),
    vscode.commands.registerCommand('freellmapi.clearTerminal', () => {
      clearAgentTerminal();
    })
  );
}

export function deactivate(): void {}