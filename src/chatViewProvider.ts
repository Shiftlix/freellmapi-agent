import * as vscode from 'vscode';
import * as crypto from 'crypto';
import * as path from 'path';
import type OpenAI from 'openai';
import {
  cleanModelLabel,
  FreeLLMClient,
  inferModelFamily,
  ModelFamily,
  ModelOption,
  ServerBudgetSnapshot,
  TelemetrySummary,
  UsageRecord
} from './freellmapiClient';
import {
  AGENT_TOOL_DEFINITIONS,
  type ApprovalDecision,
  executeAgentTool,
  parseToolSummary,
  type ToolApprovalRequest
} from './agentTools';

export const DIFF_SCHEME = 'freellmapi-diff';

const STORAGE_KEY_USAGE = 'freellmapi.usageHistory.v1';
const STORAGE_KEY_SESSIONS = 'freellmapi.chatSessions.v1';
const STORAGE_KEY_FOLDERS = 'freellmapi.chatFolders.v1';
const STORAGE_KEY_ALLOWED_CMDS = 'freellmapi.allowedCommands.v1';
const SECRET_KEY_API = 'freellmapi.apiKey';
const SECRET_KEY_DASHBOARD = 'freellmapi.dashboardToken';
const MAX_USAGE_HISTORY = 200;
const MAX_SAVED_SESSIONS = 40;

const DEFAULT_SYSTEM_PRESET = 'General';
const DEFAULT_SYSTEM_PROMPT =
  'You are a helpful coding assistant. Always reply in the same language the user writes in. Be clear and concise. When inspecting or modifying the project, use search_files, get_symbols, get_diagnostics, and read_file with line ranges. Prefer edit_file over write_file or shell/python scripts when modifying existing files.';

interface TurnMetrics {
  resolvedModel: string;
  resolvedFamily?: ModelFamily;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  durationMs: number;
}

interface AttachedItem {
  id: string;
  name: string;
  kind: 'text' | 'image';
  content?: string;
  dataUrl?: string;
}

export interface ToolActivityItem {
  toolName: string;
  target: string;
}

interface UiChatMessage {
  role: 'user' | 'assistant';
  text: string;
  thinking?: string;
  thinkingDurationMs?: number;
  createdAt?: number;
  withContext?: boolean;
  attachmentNames?: string[];
  tools?: Array<ToolActivityItem | string>;
  metrics?: TurnMetrics;
  isError?: boolean;
}

interface ChatFolder {
  id: string;
  name: string;
  isCollapsed?: boolean;
  createdAt: number;
}

interface SavedConversation {
  id: string;
  title: string;
  hasCustomTitle?: boolean;
  isPinned?: boolean;
  folderId?: string | null;
  systemPrompt?: string;
  systemPresetName?: string;
  updatedAt: number;
  model: string;
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[];
  uiMessages: UiChatMessage[];
}

interface SessionSummary {
  id: string;
  title: string;
  isPinned?: boolean;
  folderId?: string | null;
  systemPresetName?: string;
  updatedAt: number;
  model: string;
  messageCount: number;
}

interface DiffPreviewEntry {
  relativePath: string;
  originalUri: vscode.Uri | null;
  proposedContent: string;
}

const EMPTY_BUDGET: ServerBudgetSnapshot = {
  available: false,
  source: 'none',
  documentedMonthlyTokens: 0,
  monthlyUsedTokens: 0,
  monthlyRequests: 0,
  connectedModelCount: 0,
  providerCount: 0,
  resetsAt: null,
  pools: [],
  byPlatform: []
};

export class ChatViewProvider
  implements vscode.WebviewViewProvider, vscode.Disposable
{
  public static readonly viewType = 'freellmapi.chatView';

  private readonly diffEmitter = new vscode.EventEmitter<vscode.Uri>();
  private readonly diffPreviews = new Map<string, DiffPreviewEntry>();

  public readonly diffContentProvider: vscode.TextDocumentContentProvider = {
    onDidChange: this.diffEmitter.event,
    provideTextDocumentContent: (uri: vscode.Uri): string => {
      if (uri.query === 'empty') {
        return '';
      }
      return this.diffPreviews.get(uri.query)?.proposedContent ?? '';
    }
  };

  private view?: vscode.WebviewView;
  private webviewReady = false;
  private pendingPrefill?: string;
  private activeAbortController?: AbortController;
  private activeRequestId = 0;
  private isGenerating = false;

  private writeAllowedInChat = false;
  private commandAllowedInChat = false;
  private allowedCommands: string[] = [];
  private pendingApproval?: {
    id: string;
    request: ToolApprovalRequest;
    resolve: (decision: ApprovalDecision) => void;
  };

  private currentSessionId: string | null = null;
  private currentSystemPrompt = DEFAULT_SYSTEM_PROMPT;
  private currentSystemPresetName = DEFAULT_SYSTEM_PRESET;
  private conversation: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: 'system', content: DEFAULT_SYSTEM_PROMPT }
  ];
  private currentUiMessages: UiChatMessage[] = [];
  private savedSessions: SavedConversation[] = [];
  private chatFolders: ChatFolder[] = [];
  private usageHistory: UsageRecord[] = [];
  private serverBudget: ServerBudgetSnapshot = EMPTY_BUDGET;
  private modelOptions: ModelOption[] = [];
  private selectedModel = 'auto';

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly globalState: vscode.Memento,
    private readonly secrets: vscode.SecretStorage
  ) {
    const cfg = vscode.workspace.getConfiguration('freellmapi');
    this.selectedModel = cfg.get<string>('defaultMode') || 'auto';
    this.usageHistory = this.globalState.get<UsageRecord[]>(STORAGE_KEY_USAGE, []);
    this.savedSessions = this.globalState.get<SavedConversation[]>(STORAGE_KEY_SESSIONS, []);
    this.chatFolders = this.globalState.get<ChatFolder[]>(STORAGE_KEY_FOLDERS, []);
    this.allowedCommands = this.globalState.get<string[]>(STORAGE_KEY_ALLOWED_CMDS, []);
  }

  public dispose(): void {
    this.rejectPendingApproval();
    this.activeAbortController?.abort();
    this.activeAbortController = undefined;
    this.isGenerating = false;
    this.diffPreviews.clear();
    this.diffEmitter.dispose();
  }

  private rejectPendingApproval(reason?: string): void {
    if (this.pendingApproval) {
      const pending = this.pendingApproval;
      this.pendingApproval = undefined;
      this.diffPreviews.delete(pending.id);
      pending.resolve({ action: 'reject', reason });
      this.view?.webview.postMessage({ type: 'toolApprovalClear' });
    }
  }

  private async openDiffPreview(approvalId: string): Promise<void> {
    const preview = this.diffPreviews.get(approvalId);
    if (!preview) {
      return;
    }

    const safePath = preview.relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
    const rightUri = vscode.Uri.from({
      scheme: DIFF_SCHEME,
      path: `/${safePath}`,
      query: approvalId
    });
    const leftUri =
      preview.originalUri ??
      vscode.Uri.from({
        scheme: DIFF_SCHEME,
        path: `/${safePath}`,
        query: 'empty'
      });

    await vscode.commands.executeCommand(
      'vscode.diff',
      leftUri,
      rightUri,
      `${preview.relativePath} (Proposed Edit)`
    );
  }

  public resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    this.webviewReady = false;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview')]
    };

    webviewView.webview.html = this.getHtml(webviewView.webview);

    webviewView.onDidDispose(() => {
      this.webviewReady = false;
      this.rejectPendingApproval();
      if (this.view === webviewView) {
        this.view = undefined;
      }
    });

    webviewView.webview.onDidReceiveMessage(async (msg) => {
      switch (msg.type) {
        case 'ready':
          this.webviewReady = true;
          await this.syncInitialState();
          if (this.pendingPrefill) {
            this.view?.webview.postMessage({ type: 'prefillPrompt', text: this.pendingPrefill });
            this.pendingPrefill = undefined;
          }
          break;
        case 'getConfig':
          await this.pushConfig();
          break;
        case 'saveConfig': {
          const cfg = vscode.workspace.getConfiguration('freellmapi');
          const nextBaseUrl = String(msg.baseUrl || '').trim() || 'http://127.0.0.1:31415/v1';
          const nextApiKey = String(msg.apiKey || '').trim();
          const nextDashToken = String(msg.dashboardToken || '').trim();
          const nextLanguage = String(msg.language || 'auto').trim() || 'auto';
          const rawIters = Number(msg.maxToolIterations);
          const nextMaxIters = Number.isFinite(rawIters)
            ? Math.min(100, Math.max(4, Math.round(rawIters)))
            : 25;

          await cfg.update('baseUrl', nextBaseUrl, vscode.ConfigurationTarget.Global);
          await cfg.update('language', nextLanguage, vscode.ConfigurationTarget.Global);
          await cfg.update('maxToolIterations', nextMaxIters, vscode.ConfigurationTarget.Global);
          if (nextApiKey) {
            await this.secrets.store(SECRET_KEY_API, nextApiKey);
          } else {
            await this.secrets.delete(SECRET_KEY_API);
          }
          if (nextDashToken) {
            await this.secrets.store(SECRET_KEY_DASHBOARD, nextDashToken);
          } else {
            await this.secrets.delete(SECRET_KEY_DASHBOARD);
          }
          if (cfg.get<string>('apiKey')) {
            await cfg.update('apiKey', undefined, vscode.ConfigurationTarget.Global);
          }

          await this.pushConfig();
          await this.syncInitialState();
          vscode.window.setStatusBarMessage(
            vscode.l10n.t('FreeLLMAPI configuration saved securely'),
            2500
          );
          break;
        }
        case 'autoDetectConfig': {
          const found = await FreeLLMClient.autoDetectConfig();
          this.view?.webview.postMessage({ type: 'configDetected', ...found });
          break;
        }
        case 'changeModel':
          this.selectedModel = String(msg.model || 'auto');
          break;
        case 'updateSystemPrompt':
          await this.updateCurrentSystemPrompt(
            String(msg.systemPrompt || ''),
            String(msg.presetName || 'Custom')
          );
          break;
        case 'pickAttachments':
          await this.pickAttachments();
          break;
        case 'sendMessage':
          await this.handleUserPrompt(
            String(msg.text || ''),
            Boolean(msg.includeContext),
            Array.isArray(msg.attachments) ? (msg.attachments as AttachedItem[]) : []
          );
          break;
        case 'cancelGeneration':
          this.cancelGeneration();
          break;
        case 'previewToolDiff':
          await this.openDiffPreview(String(msg.id || ''));
          break;
        case 'toolApprovalResponse':
          await this.handleToolApprovalResponse(msg);
          break;
        case 'insertCode':
          await this.insertCodeAtCursor(String(msg.code || ''));
          break;
        case 'replaceSelection':
          await this.replaceSelection(String(msg.code || ''));
          break;
        case 'copyCode':
          await vscode.env.clipboard.writeText(String(msg.code || ''));
          vscode.window.setStatusBarMessage(vscode.l10n.t('Copied to clipboard'), 2000);
          break;
        case 'clearChat':
          this.clearConversation();
          break;
        case 'loadSession':
          this.loadConversation(String(msg.sessionId || ''));
          break;
        case 'renameSession':
          await this.renameConversationInline(String(msg.sessionId || ''), String(msg.title || ''));
          break;
        case 'deleteSession':
          await this.deleteConversationInline(String(msg.sessionId || ''));
          break;
        case 'togglePinSession':
          await this.togglePinConversation(String(msg.sessionId || ''));
          break;
        case 'moveSessionToFolder':
          await this.moveSessionToFolder(
            String(msg.sessionId || ''),
            msg.folderId ? String(msg.folderId) : null
          );
          break;
        case 'createFolder':
          await this.createFolder(String(msg.name || ''));
          break;
        case 'renameFolder':
          await this.renameFolder(String(msg.folderId || ''), String(msg.name || ''));
          break;
        case 'deleteFolder':
          await this.deleteFolder(String(msg.folderId || ''));
          break;
        case 'toggleFolderCollapse':
          await this.toggleFolderCollapse(String(msg.folderId || ''));
          break;
        case 'clearStats':
          this.usageHistory = [];
          await this.saveUsageHistory();
          this.pushTelemetry();
          break;
        case 'refreshModels':
          await this.pushModels();
          break;
        case 'refreshTelemetry':
          await this.refreshGatewayTelemetry();
          break;
      }
    });
  }

  private async handleToolApprovalResponse(msg: {
    id?: string;
    action?: string;
    reason?: string;
  }): Promise<void> {
    if (!this.pendingApproval || this.pendingApproval.id !== msg.id) {
      return;
    }

    const pending = this.pendingApproval;
    this.pendingApproval = undefined;
    this.diffPreviews.delete(pending.id);
    this.view?.webview.postMessage({ type: 'toolApprovalClear' });

    const action = String(msg.action || 'reject');
    if (action === 'allowOnce') {
      pending.resolve({ action: 'allowOnce' });
      return;
    }
    if (action === 'allowChat') {
      if (
        pending.request.toolName === 'write_file' ||
        pending.request.toolName === 'edit_file'
      ) {
        this.writeAllowedInChat = true;
      } else if (pending.request.toolName === 'run_command') {
        this.commandAllowedInChat = true;
      }
      pending.resolve({ action: 'allowChat' });
      return;
    }
    if (action === 'allowAlwaysCommand' && pending.request.commandKey) {
      const cmdKey = pending.request.commandKey;
      if (!this.allowedCommands.includes(cmdKey)) {
        this.allowedCommands = [...this.allowedCommands, cmdKey];
        await this.globalState.update(STORAGE_KEY_ALLOWED_CMDS, this.allowedCommands);
      }
      pending.resolve({ action: 'allowAlwaysCommand', commandKey: cmdKey });
      return;
    }

    pending.resolve({
      action: 'reject',
      reason: typeof msg.reason === 'string' ? msg.reason.trim() : undefined
    });
  }

  public async focusWithPrompt(prefillText: string): Promise<void> {
    await vscode.commands.executeCommand('workbench.view.extension.freellmapi-sidebar');
    if (this.view && this.webviewReady) {
      this.view.webview.postMessage({ type: 'prefillPrompt', text: prefillText });
    } else {
      this.pendingPrefill = prefillText;
    }
  }

  public cancelGeneration(): void {
    if (!this.isGenerating) {
      return;
    }
    this.activeRequestId++;
    this.rejectPendingApproval();
    this.activeAbortController?.abort();
    this.activeAbortController = undefined;
    this.isGenerating = false;
    this.view?.webview.postMessage({ type: 'endAssistantStream' });
  }

  public clearConversation(): void {
    this.activeRequestId++;
    this.rejectPendingApproval();
    this.activeAbortController?.abort();
    this.activeAbortController = undefined;
    this.isGenerating = false;

    this.writeAllowedInChat = false;
    this.commandAllowedInChat = false;
    this.currentSessionId = null;
    this.currentSystemPrompt = DEFAULT_SYSTEM_PROMPT;
    this.currentSystemPresetName = DEFAULT_SYSTEM_PRESET;
    this.conversation = [{ role: 'system', content: DEFAULT_SYSTEM_PROMPT }];
    this.currentUiMessages = [];
    this.view?.webview.postMessage({
      type: 'resetUi',
      systemPrompt: this.currentSystemPrompt,
      systemPresetName: this.currentSystemPresetName
    });
    this.pushSessions();
    this.pushTelemetry();
  }

  public async refreshGatewayTelemetry(): Promise<void> {
    const client = await this.getClient();
    this.serverBudget = await client.fetchServerBudget();
    this.pushTelemetry();
  }

  private async updateCurrentSystemPrompt(promptText: string, presetName: string): Promise<void> {
    const nextPrompt = promptText.trim() || DEFAULT_SYSTEM_PROMPT;
    const nextPreset = presetName.trim() || DEFAULT_SYSTEM_PRESET;

    this.currentSystemPrompt = nextPrompt;
    this.currentSystemPresetName = nextPreset;
    this.conversation[0] = { role: 'system', content: nextPrompt };

    if (this.currentSessionId || this.currentUiMessages.length > 0) {
      await this.persistCurrentSession();
    }

    this.view?.webview.postMessage({
      type: 'systemPromptUpdated',
      systemPrompt: this.currentSystemPrompt,
      systemPresetName: this.currentSystemPresetName
    });
    vscode.window.setStatusBarMessage(
      vscode.l10n.t('Role updated: {0}', this.currentSystemPresetName),
      2500
    );
  }

  private loadConversation(sessionId: string): void {
    const found = this.savedSessions.find((s) => s.id === sessionId);
    if (!found) {
      return;
    }

    this.activeRequestId++;
    this.rejectPendingApproval();
    this.activeAbortController?.abort();
    this.activeAbortController = undefined;
    this.isGenerating = false;

    this.writeAllowedInChat = false;
    this.commandAllowedInChat = false;
    this.currentSessionId = found.id;
    this.currentSystemPrompt = found.systemPrompt || DEFAULT_SYSTEM_PROMPT;
    this.currentSystemPresetName = found.systemPresetName || DEFAULT_SYSTEM_PRESET;

    const restored =
      Array.isArray(found.messages) && found.messages.length > 0
        ? found.messages.map((m) => ({ ...m }))
        : [{ role: 'system' as const, content: this.currentSystemPrompt }];

    if (restored[0]?.role === 'system') {
      restored[0] = { role: 'system', content: this.currentSystemPrompt };
    } else {
      restored.unshift({ role: 'system', content: this.currentSystemPrompt });
    }

    this.conversation = restored;
    this.currentUiMessages = Array.isArray(found.uiMessages)
      ? found.uiMessages.map((m) => ({ ...m }))
      : [];

    if (found.model) {
      this.selectedModel = found.model;
    }

    this.view?.webview.postMessage({
      type: 'conversationLoaded',
      sessionId: found.id,
      title: found.title,
      systemPrompt: this.currentSystemPrompt,
      systemPresetName: this.currentSystemPresetName,
      uiMessages: this.currentUiMessages,
      selectedModel: this.selectedModel
    });
    this.pushSessions();
  }

  private async renameConversationInline(sessionId: string, newTitle: string): Promise<void> {
    const found = this.savedSessions.find((s) => s.id === sessionId);
    const cleaned = newTitle.trim();
    if (!found || !cleaned) {
      return;
    }
    found.title = cleaned;
    found.hasCustomTitle = true;
    await this.globalState.update(STORAGE_KEY_SESSIONS, this.savedSessions);
    this.pushSessions();
  }

  private async deleteConversationInline(sessionId: string): Promise<void> {
    const found = this.savedSessions.find((s) => s.id === sessionId);
    if (!found) {
      return;
    }
    this.savedSessions = this.savedSessions.filter((s) => s.id !== sessionId);
    await this.globalState.update(STORAGE_KEY_SESSIONS, this.savedSessions);
    if (this.currentSessionId === sessionId) {
      this.clearConversation();
    } else {
      this.pushSessions();
    }
  }

  private async togglePinConversation(sessionId: string): Promise<void> {
    const found = this.savedSessions.find((s) => s.id === sessionId);
    if (!found) {
      return;
    }
    found.isPinned = !found.isPinned;
    await this.globalState.update(STORAGE_KEY_SESSIONS, this.savedSessions);
    this.pushSessions();
  }

  private async moveSessionToFolder(sessionId: string, folderId: string | null): Promise<void> {
    const found = this.savedSessions.find((s) => s.id === sessionId);
    if (!found) {
      return;
    }
    if (folderId && !this.chatFolders.some((f) => f.id === folderId)) {
      return;
    }
    found.folderId = folderId;
    await this.globalState.update(STORAGE_KEY_SESSIONS, this.savedSessions);
    this.pushSessions();
  }

  private async createFolder(name: string): Promise<void> {
    const cleaned = name.trim();
    if (!cleaned) {
      return;
    }
    const folder: ChatFolder = {
      id: `fld-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleaned,
      isCollapsed: false,
      createdAt: Date.now()
    };
    this.chatFolders = [folder, ...this.chatFolders];
    await this.globalState.update(STORAGE_KEY_FOLDERS, this.chatFolders);
    this.pushSessions();
  }

  private async renameFolder(folderId: string, name: string): Promise<void> {
    const folder = this.chatFolders.find((f) => f.id === folderId);
    const cleaned = name.trim();
    if (!folder || !cleaned) {
      return;
    }
    folder.name = cleaned;
    await this.globalState.update(STORAGE_KEY_FOLDERS, this.chatFolders);
    this.pushSessions();
  }

  private async deleteFolder(folderId: string): Promise<void> {
    this.chatFolders = this.chatFolders.filter((f) => f.id !== folderId);
    for (const s of this.savedSessions) {
      if (s.folderId === folderId) {
        s.folderId = null;
      }
    }
    await Promise.all([
      this.globalState.update(STORAGE_KEY_FOLDERS, this.chatFolders),
      this.globalState.update(STORAGE_KEY_SESSIONS, this.savedSessions)
    ]);
    this.pushSessions();
  }

  private async toggleFolderCollapse(folderId: string): Promise<void> {
    const folder = this.chatFolders.find((f) => f.id === folderId);
    if (!folder) {
      return;
    }
    folder.isCollapsed = !folder.isCollapsed;
    await this.globalState.update(STORAGE_KEY_FOLDERS, this.chatFolders);
    this.pushSessions();
  }

  private sanitizeMessagesForStorage(
    msgs: OpenAI.Chat.Completions.ChatCompletionMessageParam[]
  ): OpenAI.Chat.Completions.ChatCompletionMessageParam[] {
    return msgs.map((m) => {
      if (m.role === 'user' && Array.isArray(m.content)) {
        const sanitizedParts = m.content.map((part) =>
          part.type === 'image_url' ? { type: 'text' as const, text: '[Image attached]' } : part
        );
        return { ...m, content: sanitizedParts };
      }
      return m;
    });
  }

  private async persistCurrentSession(): Promise<void> {
    if (this.currentUiMessages.length === 0) {
      return;
    }
    if (!this.currentSessionId) {
      this.currentSessionId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    }
    const existing = this.savedSessions.find((s) => s.id === this.currentSessionId);
    let title = existing?.title || '';
    const hasCustomTitle = Boolean(existing?.hasCustomTitle);

    if (!hasCustomTitle || !title) {
      const firstUser = this.currentUiMessages.find((m) => m.role === 'user');
      const rawTitle = (firstUser?.text || 'New conversation').replace(/\s+/g, ' ').trim();
      title = rawTitle.length > 44 ? `${rawTitle.slice(0, 44)}...` : rawTitle;
    }

    const entry: SavedConversation = {
      id: this.currentSessionId,
      title,
      hasCustomTitle,
      isPinned: Boolean(existing?.isPinned),
      folderId: existing?.folderId ?? null,
      systemPrompt: this.currentSystemPrompt,
      systemPresetName: this.currentSystemPresetName,
      updatedAt: Date.now(),
      model: this.selectedModel,
      messages: this.sanitizeMessagesForStorage(this.conversation),
      uiMessages: this.currentUiMessages.slice(-80)
    };

    this.savedSessions = [entry, ...this.savedSessions.filter((s) => s.id !== entry.id)].slice(
      0,
      MAX_SAVED_SESSIONS
    );
    await this.globalState.update(STORAGE_KEY_SESSIONS, this.savedSessions);
    this.pushSessions();
  }

  private pushSessions(): void {
    const active = this.savedSessions.find((s) => s.id === this.currentSessionId);
    const summaries: SessionSummary[] = this.savedSessions.map((s) => ({
      id: s.id,
      title: s.title,
      isPinned: Boolean(s.isPinned),
      folderId: s.folderId ?? null,
      systemPresetName: s.systemPresetName,
      updatedAt: s.updatedAt,
      model: s.model,
      messageCount: s.uiMessages.length
    }));
    this.view?.webview.postMessage({
      type: 'sessionsUpdated',
      sessions: summaries,
      folders: this.chatFolders,
      activeSessionId: this.currentSessionId,
      activeTitle: active?.title || ''
    });
  }

  private async pickAttachments(): Promise<void> {
    const defaultUri = vscode.workspace.workspaceFolders?.[0]?.uri;
    const uris = await vscode.window.showOpenDialog({
      canSelectMany: true,
      canSelectFiles: true,
      canSelectFolders: false,
      defaultUri,
      openLabel: vscode.l10n.t('Attach to chat')
    });
    if (!uris || uris.length === 0) {
      return;
    }

    const items: AttachedItem[] = [];
    const imageExts: Record<string, string> = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.gif': 'image/gif'
    };

    for (const uri of uris) {
      try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        const ext = path.extname(uri.fsPath).toLowerCase();
        const name = vscode.workspace.asRelativePath(uri, false);

        if (imageExts[ext]) {
          if (bytes.byteLength > 4 * 1024 * 1024) {
            vscode.window.showWarningMessage(
              vscode.l10n.t('"{0}" exceeds 4 MB and was not attached.', name)
            );
            continue;
          }
          const b64 = Buffer.from(bytes).toString('base64');
          items.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            name,
            kind: 'image',
            dataUrl: `data:${imageExts[ext]};base64,${b64}`
          });
        } else {
          if (bytes.byteLength > 512 * 1024) {
            vscode.window.showWarningMessage(
              vscode.l10n.t('"{0}" exceeds 512 KB and will be truncated when sent.', name)
            );
          }
          const text = Buffer.from(bytes).toString('utf8').slice(0, 20000);
          items.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            name,
            kind: 'text',
            content: text
          });
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        vscode.window.showErrorMessage(vscode.l10n.t('Could not read file: {0}', msg));
      }
    }

    if (items.length > 0) {
      this.view?.webview.postMessage({ type: 'attachmentsAdded', items });
    }
  }

  private async getApiKey(): Promise<string> {
    const secretKey = (await this.secrets.get(SECRET_KEY_API))?.trim();
    if (secretKey) {
      return secretKey;
    }
    const cfg = vscode.workspace.getConfiguration('freellmapi');
    const fallbackKey = (cfg.get<string>('apiKey') || '').trim();
    if (fallbackKey) {
      await this.secrets.store(SECRET_KEY_API, fallbackKey);
      return fallbackKey;
    }
    return '';
  }

  private async getDashboardToken(): Promise<string> {
    return (await this.secrets.get(SECRET_KEY_DASHBOARD))?.trim() || '';
  }

  private async getClient(): Promise<FreeLLMClient> {
    const cfg = vscode.workspace.getConfiguration('freellmapi');
    const baseUrl = cfg.get<string>('baseUrl') || 'http://127.0.0.1:31415/v1';
    const [apiKey, dashboardToken] = await Promise.all([
      this.getApiKey(),
      this.getDashboardToken()
    ]);
    return new FreeLLMClient(baseUrl, apiKey, dashboardToken);
  }

  private async saveUsageHistory(): Promise<void> {
    if (this.usageHistory.length > MAX_USAGE_HISTORY) {
      this.usageHistory = this.usageHistory.slice(-MAX_USAGE_HISTORY);
    }
    await this.globalState.update(STORAGE_KEY_USAGE, this.usageHistory);
  }

  private async pushConfig(): Promise<void> {
    const cfg = vscode.workspace.getConfiguration('freellmapi');
    const [apiKey, dashboardToken] = await Promise.all([
      this.getApiKey(),
      this.getDashboardToken()
    ]);
    this.view?.webview.postMessage({
      type: 'configLoaded',
      baseUrl: cfg.get<string>('baseUrl') || 'http://127.0.0.1:31415/v1',
      apiKey,
      dashboardToken,
      language: cfg.get<string>('language') || 'auto',
      maxToolIterations: cfg.get<number>('maxToolIterations') ?? 25,
      vscodeLanguage: vscode.env.language || 'en'
    });
  }

  private async syncInitialState(): Promise<void> {
    await this.pushConfig();
    this.pushSessions();
    this.view?.webview.postMessage({
      type: 'systemPromptUpdated',
      systemPrompt: this.currentSystemPrompt,
      systemPresetName: this.currentSystemPresetName
    });
    if (this.currentUiMessages.length > 0) {
      const active = this.savedSessions.find((s) => s.id === this.currentSessionId);
      this.view?.webview.postMessage({
        type: 'conversationLoaded',
        sessionId: this.currentSessionId,
        title: active?.title || '',
        systemPrompt: this.currentSystemPrompt,
        systemPresetName: this.currentSystemPresetName,
        uiMessages: this.currentUiMessages,
        selectedModel: this.selectedModel
      });
    }
    await Promise.all([this.pushModels(), this.refreshGatewayTelemetry()]);
    this.pushTelemetry();
  }

  private async pushModels(): Promise<void> {
    const client = await this.getClient();
    const options = await client.listModelOptions();
    if (!options.some((o) => o.id === this.selectedModel)) {
      options.unshift({
        id: this.selectedModel,
        label: cleanModelLabel(this.selectedModel),
        family: inferModelFamily(this.selectedModel),
        category:
          this.selectedModel.startsWith('auto') || this.selectedModel === 'fusion'
            ? 'strategy'
            : 'model',
        candidateIds: [this.selectedModel]
      });
    }
    this.modelOptions = options;
    this.view?.webview.postMessage({
      type: 'modelsLoaded',
      modelOptions: options,
      selectedModel: this.selectedModel
    });
  }

  private buildTelemetry(): TelemetrySummary {
    let totalPromptTokens = 0;
    let totalCompletionTokens = 0;
    let totalUsedTokens = 0;
    const byModel: Record<string, number> = {};

    for (const item of this.usageHistory) {
      totalPromptTokens += item.promptTokens;
      totalCompletionTokens += item.completionTokens;
      totalUsedTokens += item.totalTokens;
      byModel[item.resolvedModel] = (byModel[item.resolvedModel] || 0) + item.totalTokens;
    }

    const last = this.usageHistory[this.usageHistory.length - 1];
    return {
      totalPromptTokens,
      totalCompletionTokens,
      totalUsedTokens,
      lastModel: last?.resolvedModel || '—',
      lastDurationMs: last?.durationMs || 0,
      history: this.usageHistory.slice(-14),
      byModel,
      serverBudget: this.serverBudget
    };
  }

  private pushTelemetry(): void {
    this.view?.webview.postMessage({ type: 'telemetryUpdate', telemetry: this.buildTelemetry() });
  }

  private getEditorContextSnippet(): string {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      return '';
    }
    const relPath = vscode.workspace.asRelativePath(editor.document.uri);
    const selection = editor.document.getText(editor.selection);
    if (selection.trim().length > 0) {
      return `\n\n[Active Context - ${relPath} (selection)]\n\`\`\`\n${selection.slice(0, 8000)}\n\`\`\``;
    }
    const activeLine = editor.selection.active.line;
    const startLine = Math.max(0, activeLine - 60);
    const endLine = Math.min(editor.document.lineCount - 1, activeLine + 60);
    const range = new vscode.Range(startLine, 0, endLine, editor.document.lineAt(endLine).text.length);
    const snippet = editor.document.getText(range).slice(0, 4000);
    return `\n\n[Active Context - ${relPath} (lines ${startLine + 1}-${endLine + 1})]\n\`\`\`\n${snippet}\n\`\`\``;
  }

  private requestApprovalFromWebview(req: ToolApprovalRequest): Promise<ApprovalDecision> {
    return new Promise<ApprovalDecision>((resolve) => {
      this.pendingApproval = { id: req.id, request: req, resolve };
      this.view?.webview.postMessage({ type: 'toolApprovalRequest', request: req });
    });
  }

  private async handleUserPrompt(
    rawText: string,
    includeContext: boolean,
    attachments: AttachedItem[]
  ): Promise<void> {
    if (this.isGenerating) {
      return;
    }
    const trimmed = rawText.trim();
    if (!trimmed && attachments.length === 0) {
      return;
    }

    this.isGenerating = true;
    const requestId = ++this.activeRequestId;
    const controller = new AbortController();
    this.activeAbortController = controller;

    const textAttachments = attachments.filter((a) => a.kind === 'text' && a.content);
    const imageAttachments = attachments.filter((a) => a.kind === 'image' && a.dataUrl);

    let filesBlock = '';
    for (const att of textAttachments) {
      filesBlock += `\n\n[Attached file: ${att.name}]\n\`\`\`\n${att.content}\n\`\`\``;
    }

    const contextBlock = includeContext ? this.getEditorContextSnippet() : '';
    const finalText = `${trimmed || 'Analyze the attached files.'}${filesBlock}${contextBlock}`;

    if (imageAttachments.length > 0) {
      const parts: OpenAI.Chat.Completions.ChatCompletionContentPart[] = [
        { type: 'text', text: finalText },
        ...imageAttachments.map((img) => ({
          type: 'image_url' as const,
          image_url: { url: img.dataUrl as string }
        }))
      ];
      this.conversation.push({ role: 'user', content: parts });
    } else {
      this.conversation.push({ role: 'user', content: finalText });
    }

    const displayUserText = trimmed || '(Attached files)';
    const attachmentNames = attachments.map((a) => a.name);

    this.currentUiMessages.push({
      role: 'user',
      text: displayUserText,
      createdAt: Date.now(),
      withContext: includeContext,
      attachmentNames
    });
    await this.persistCurrentSession();

    this.view?.webview.postMessage({
      type: 'userMessage',
      text: displayUserText,
      withContext: includeContext,
      attachmentNames
    });

    const cfg = vscode.workspace.getConfiguration('freellmapi');
    const enableTools = cfg.get<boolean>('enableTools') ?? true;
    const maxToolIterations = cfg.get<number>('maxToolIterations') ?? 25;
    const tools = enableTools ? AGENT_TOOL_DEFINITIONS : undefined;
    const client = await this.getClient();

    const selectedOpt = this.modelOptions.find((o) => o.id === this.selectedModel);
    const candidateModels =
      selectedOpt && selectedOpt.candidateIds.length > 0
        ? selectedOpt.candidateIds
        : [this.selectedModel];

    this.view?.webview.postMessage({
      type: 'startAssistantStream',
      model: selectedOpt?.label || cleanModelLabel(this.selectedModel)
    });

    const turnMetrics: TurnMetrics = {
      resolvedModel: selectedOpt?.label || cleanModelLabel(this.selectedModel),
      resolvedFamily: selectedOpt?.family || inferModelFamily(this.selectedModel),
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationMs: 0
    };

    let bubbleText = '';
    let bubbleThinking = '';
    let bubbleTools: ToolActivityItem[] = [];
    let thinkingStartMs: number | null = null;
    let thinkingDurationMs = 0;

    try {
      let maxLoops = maxToolIterations;
      let hitLoopLimit = true;
      let stoppedByRejection = false;

      while (maxLoops-- > 0) {
        if (requestId !== this.activeRequestId || controller.signal.aborted) {
          hitLoopLimit = false;
          break;
        }

        let turnText = '';
        const res = await client.streamChatWithFallback({
          models: candidateModels,
          messages: this.conversation,
          tools,
          signal: controller.signal,
          onThinking: (thinkDelta, activeModel) => {
            if (requestId !== this.activeRequestId || controller.signal.aborted) {
              return;
            }
            if (thinkingStartMs === null) {
              thinkingStartMs = Date.now();
            }
            bubbleThinking += thinkDelta;
            this.view?.webview.postMessage({
              type: 'streamThinkingDelta',
              delta: thinkDelta,
              resolvedModel: activeModel
            });
          },
          onToken: (delta, activeModel) => {
            if (requestId !== this.activeRequestId || controller.signal.aborted) {
              return;
            }
            if (thinkingStartMs !== null && thinkingDurationMs === 0) {
              thinkingDurationMs = Date.now() - thinkingStartMs;
            }
            turnText += delta;
            bubbleText += delta;
            this.view?.webview.postMessage({
              type: 'streamDelta',
              delta,
              resolvedModel: activeModel
            });
          }
        });

        if (requestId !== this.activeRequestId || controller.signal.aborted) {
          hitLoopLimit = false;
          break;
        }

        if (thinkingStartMs !== null && thinkingDurationMs === 0) {
          thinkingDurationMs = Date.now() - thinkingStartMs;
        }

        turnMetrics.resolvedModel = res.resolvedModel;
        turnMetrics.resolvedFamily = res.resolvedFamily;
        turnMetrics.promptTokens += res.promptTokens;
        turnMetrics.completionTokens += res.completionTokens;
        turnMetrics.totalTokens += res.totalTokens;
        turnMetrics.durationMs += res.durationMs;

        this.usageHistory.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: new Date().toLocaleTimeString(),
          requestedModel: selectedOpt?.label || cleanModelLabel(this.selectedModel),
          resolvedModel: res.resolvedModel,
          promptTokens: res.promptTokens,
          completionTokens: res.completionTokens,
          totalTokens: res.totalTokens,
          durationMs: res.durationMs
        });
        await this.saveUsageHistory();
        this.pushTelemetry();

        if (res.toolCalls.length > 0) {
          this.conversation.push({
            role: 'assistant',
            content: res.content || null,
            tool_calls: res.toolCalls
          });

          for (const tc of res.toolCalls) {
            if (requestId !== this.activeRequestId || controller.signal.aborted) {
              break;
            }
            if (tc.type !== 'function') {
              continue;
            }

            const summary = parseToolSummary(tc.function.name, tc.function.arguments);
            bubbleTools.push(summary);
            this.view?.webview.postMessage({
              type: 'toolStatus',
              toolName: summary.toolName,
              target: summary.target
            });

            const toolRes = await executeAgentTool(tc.function.name, tc.function.arguments, {
              signal: controller.signal,
              isWriteAllowedInChat: () => this.writeAllowedInChat,
              isCommandAllowedInChat: () => this.commandAllowedInChat,
              isCommandAlwaysAllowed: (cmdKey) => this.allowedCommands.includes(cmdKey),
              requestApproval: (req) => this.requestApprovalFromWebview(req),
              registerDiffPreview: (approvalId, relativePath, originalUri, proposedContent) => {
                this.diffPreviews.set(approvalId, { relativePath, originalUri, proposedContent });
                this.diffEmitter.fire(
                  vscode.Uri.from({
                    scheme: DIFF_SCHEME,
                    path: `/${relativePath.replace(/\\/g, '/').replace(/^\/+/, '')}`,
                    query: approvalId
                  })
                );
              }
            });

            this.conversation.push({
              role: 'tool',
              tool_call_id: tc.id,
              content: toolRes.output
            });

            if (toolRes.stopTurn) {
              stoppedByRejection = true;
              break;
            }
          }

          if (requestId !== this.activeRequestId || controller.signal.aborted) {
            hitLoopLimit = false;
            break;
          }
          if (stoppedByRejection) {
            hitLoopLimit = false;
            break;
          }

          if ((res.content || turnText).trim().length > 0) {
            this.currentUiMessages.push({
              role: 'assistant',
              text: bubbleText,
              thinking: bubbleThinking || undefined,
              thinkingDurationMs: thinkingDurationMs || undefined,
              createdAt: Date.now(),
              tools: [...bubbleTools]
            });
            bubbleText = '';
            bubbleThinking = '';
            bubbleTools = [];
            thinkingStartMs = null;
            thinkingDurationMs = 0;
            this.view?.webview.postMessage({ type: 'resetAssistantStream' });
          }
          continue;
        }

        this.conversation.push({ role: 'assistant', content: res.content || turnText });
        if (!bubbleText && res.content) {
          bubbleText = res.content;
        }
        hitLoopLimit = false;
        break;
      }

      if (hitLoopLimit && requestId === this.activeRequestId && !controller.signal.aborted) {
        const notice = '\n\n_[Tool iteration limit reached for this turn.]_';
        this.conversation.push({ role: 'assistant', content: notice });
        bubbleText += notice;
        this.view?.webview.postMessage({
          type: 'streamDelta',
          delta: notice,
          resolvedModel: turnMetrics.resolvedModel
        });
      }

      if (requestId === this.activeRequestId && !controller.signal.aborted) {
        const now = Date.now();
        const finalMessageText = stoppedByRejection
          ? bubbleText || '__REJECTED_STOP__'
          : bubbleText || 'Done.';

        this.currentUiMessages.push({
          role: 'assistant',
          text: finalMessageText,
          thinking: bubbleThinking || undefined,
          thinkingDurationMs: thinkingDurationMs || undefined,
          createdAt: now,
          tools: [...bubbleTools],
          metrics: turnMetrics
        });
        await this.persistCurrentSession();
        await this.refreshGatewayTelemetry();
        this.view?.webview.postMessage({
          type: 'endAssistantStream',
          metrics: turnMetrics,
          thinkingDurationMs: thinkingDurationMs || undefined,
          stoppedByRejection,
          createdAt: now
        });
      }
    } catch (error: unknown) {
      const isAbort =
        controller.signal.aborted || (error instanceof Error && error.name === 'AbortError');
      if (isAbort) {
        if (requestId === this.activeRequestId) {
          const now = Date.now();
          if (bubbleText || bubbleThinking || bubbleTools.length > 0) {
            this.currentUiMessages.push({
              role: 'assistant',
              text: bubbleText,
              thinking: bubbleThinking || undefined,
              thinkingDurationMs: thinkingDurationMs || undefined,
              createdAt: now,
              tools: [...bubbleTools],
              metrics: turnMetrics.totalTokens > 0 ? turnMetrics : undefined
            });
            await this.persistCurrentSession();
          }
          this.view?.webview.postMessage({
            type: 'endAssistantStream',
            metrics: turnMetrics.totalTokens > 0 ? turnMetrics : undefined,
            thinkingDurationMs: thinkingDurationMs || undefined,
            createdAt: now
          });
        }
      } else if (requestId === this.activeRequestId) {
        const msg = error instanceof Error ? error.message : String(error);
        this.currentUiMessages.push({
          role: 'assistant',
          text: msg,
          createdAt: Date.now(),
          isError: true
        });
        await this.persistCurrentSession();
        this.view?.webview.postMessage({ type: 'streamError', error: msg });
      }
    } finally {
      if (requestId === this.activeRequestId) {
        this.isGenerating = false;
        this.activeAbortController = undefined;
        this.rejectPendingApproval();
      }
    }
  }

  private async insertCodeAtCursor(code: string): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showWarningMessage(vscode.l10n.t('Open a file in the editor to insert code.'));
      return;
    }
    await editor.edit((eb) => eb.insert(editor.selection.active, code));
  }

  private async replaceSelection(code: string): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showWarningMessage(vscode.l10n.t('Open a file in the editor to replace selection.'));
      return;
    }
    await editor.edit((eb) => eb.replace(editor.selection, code));
  }

  private getHtml(webview: vscode.Webview): string {
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview', 'webview.js')
    );
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview', 'webview.css')
    );
    const nonce = crypto.randomBytes(16).toString('hex');

    return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}' ${webview.cspSource}; img-src ${webview.cspSource} data:; font-src ${webview.cspSource};" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="stylesheet" href="${styleUri}" />
  <title>FreeLLMAPI Agent</title>
</head>
<body>
  <div id="root"></div>
  <script nonce="${nonce}" type="module" src="${scriptUri}"></script>
</body>
</html>`;
  }
}