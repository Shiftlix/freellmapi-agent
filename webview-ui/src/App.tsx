import { useEffect, useMemo, useRef, useState } from 'react';
import { Theme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import { IconButton } from '@astryxdesign/core/IconButton';
import { ChatView } from './components/ChatView';
import { SidebarDrawer } from './components/SidebarDrawer';
import { StatsView } from './components/StatsView';
import { SettingsView } from './components/SettingsView';
import { ContextView, SYSTEM_PRESETS } from './components/ContextView';
import {
  DotsIcon,
  PlusIcon,
  SettingsIcon,
  SidebarIcon,
  StatsIcon
} from './components/Icons';
import { createTranslator, resolveActiveLocale } from './i18n';
import type {
  AttachedItem,
  ChatFolder,
  ModelOption,
  SessionSummary,
  TelemetrySummary,
  ToolActivityItem,
  ToolApprovalRequest,
  UiChatMessage
} from './types';
import { getVsCodeApi } from './vscodeApi';

const vscode = getVsCodeApi();

const INITIAL_TELEMETRY: TelemetrySummary = {
  totalPromptTokens: 0,
  totalCompletionTokens: 0,
  totalUsedTokens: 0,
  lastModel: '—',
  lastDurationMs: 0,
  history: [],
  byModel: {},
  serverBudget: {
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
  }
};

function detectVsCodeThemeMode(): 'light' | 'dark' {
  return document.body.classList.contains('vscode-light') ? 'light' : 'dark';
}

export function App() {
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>(
    detectVsCodeThemeMode
  );
  const [languageSetting, setLanguageSetting] = useState('auto');
  const [vscodeLanguage, setVscodeLanguage] = useState('en');

  const activeLocale = useMemo(
    () => resolveActiveLocale(languageSetting, vscodeLanguage),
    [languageSetting, vscodeLanguage]
  );
  const t = useMemo(() => createTranslator(activeLocale), [activeLocale]);

  const [view, setView] = useState<'chat' | 'stats' | 'settings' | 'context'>(
    'chat'
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  const [customHeaderTitle, setCustomHeaderTitle] = useState<string | null>(
    null
  );
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [folders, setFolders] = useState<ChatFolder[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);

  const [systemPrompt, setSystemPrompt] = useState(() => t(SYSTEM_PRESETS[0].promptKey));
  const [systemPresetName, setSystemPresetName] = useState(
    SYSTEM_PRESETS[0].defaultName
  );

  const [messages, setMessages] = useState<UiChatMessage[]>([]);
  const [streamingBubble, setStreamingBubble] = useState<{
    text: string;
    thinking: string;
    tools: ToolActivityItem[];
  } | null>(null);
  const [currentActivity, setCurrentActivity] =
    useState<ToolActivityItem | null>(null);
  const [pendingApproval, setPendingApproval] =
    useState<ToolApprovalRequest | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const streamingRef = useRef<{
    text: string;
    thinking: string;
    tools: ToolActivityItem[];
  } | null>(null);

  const [modelOptions, setModelOptions] = useState<ModelOption[]>([
    {
      id: 'auto',
      label: 'Auto (Global)',
      family: 'auto',
      category: 'strategy',
      candidateIds: ['auto']
    }
  ]);
  const [selectedModel, setSelectedModel] = useState('auto');
  const [attachments, setAttachments] = useState<AttachedItem[]>([]);
  const [prefillSignal, setPrefillSignal] = useState<{
    text: string;
    id: number;
  } | null>(null);

  const [telemetry, setTelemetry] = useState<TelemetrySummary>(INITIAL_TELEMETRY);
  const [config, setConfig] = useState({
    baseUrl: 'http://127.0.0.1:31415/v1',
    apiKey: '',
    dashboardToken: '',
    maxToolIterations: 25
  });
  const [detectHintState, setDetectHintState] = useState<{
    kind: 'none' | 'searching' | 'detected' | 'notFound';
    items?: string[];
  }>({ kind: 'none' });

  useEffect(() => {
    const matched = SYSTEM_PRESETS.find(
      (p) => p.defaultName === systemPresetName
    );
    if (matched) {
      setSystemPrompt(t(matched.promptKey));
    }
  }, [t, systemPresetName]);

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setThemeMode(detectVsCodeThemeMode());
    });
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['class']
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        !target.closest('.more-menu') &&
        !target.closest('[data-more-trigger]')
      ) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, []);

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg || !msg.type) return;

      switch (msg.type) {
        case 'configLoaded':
          setConfig({
            baseUrl: msg.baseUrl || 'http://127.0.0.1:31415/v1',
            apiKey: msg.apiKey || '',
            dashboardToken: msg.dashboardToken || '',
            maxToolIterations: Number(msg.maxToolIterations) || 25
          });
          if (msg.language) setLanguageSetting(String(msg.language));
          if (msg.vscodeLanguage) setVscodeLanguage(String(msg.vscodeLanguage));
          break;
        case 'configDetected':
          setConfig((prev) => ({
            ...prev,
            baseUrl: msg.baseUrl || prev.baseUrl,
            apiKey: msg.apiKey || prev.apiKey
          }));
          setDetectHintState(
            msg.detectedFrom?.length
              ? { kind: 'detected', items: msg.detectedFrom }
              : { kind: 'notFound' }
          );
          break;
        case 'modelsLoaded':
          if (Array.isArray(msg.modelOptions)) {
            setModelOptions(msg.modelOptions);
          }
          if (msg.selectedModel) {
            setSelectedModel(msg.selectedModel);
          }
          break;
        case 'systemPromptUpdated':
          if (msg.systemPresetName) {
            const preset = String(msg.systemPresetName);
            setSystemPresetName(preset);
            if (preset === 'Custom' && msg.systemPrompt) {
              setSystemPrompt(String(msg.systemPrompt));
            }
          } else if (msg.systemPrompt) {
            setSystemPrompt(String(msg.systemPrompt));
          }
          break;
        case 'sessionsUpdated':
          setSessions(Array.isArray(msg.sessions) ? msg.sessions : []);
          setFolders(Array.isArray(msg.folders) ? msg.folders : []);
          setActiveSessionId(msg.activeSessionId || null);
          if (msg.activeSessionId && msg.activeTitle) {
            setCustomHeaderTitle(String(msg.activeTitle));
          }
          break;
        case 'conversationLoaded': {
          streamingRef.current = null;
          setStreamingBubble(null);
          setCurrentActivity(null);
          setPendingApproval(null);
          setIsStreaming(false);
          setActiveSessionId(msg.sessionId || null);
          setCustomHeaderTitle(msg.title ? String(msg.title) : null);
          const presetName = msg.systemPresetName
            ? String(msg.systemPresetName)
            : SYSTEM_PRESETS[0].defaultName;
          setSystemPresetName(presetName);
          if (presetName === 'Custom' && msg.systemPrompt) {
            setSystemPrompt(String(msg.systemPrompt));
          }
          if (msg.selectedModel) {
            setSelectedModel(msg.selectedModel);
          }
          setMessages(Array.isArray(msg.uiMessages) ? msg.uiMessages : []);
          break;
        }
        case 'attachmentsAdded':
          setAttachments((prev) => [...prev, ...(msg.items || [])]);
          break;
        case 'telemetryUpdate':
          if (msg.telemetry) {
            setTelemetry(msg.telemetry);
          }
          break;
        case 'userMessage': {
          const text = String(msg.text || '');
          setCustomHeaderTitle((prev) => {
            if (prev) return prev;
            const clean = text.replace(/\s+/g, ' ').trim();
            return clean.length > 32 ? `${clean.slice(0, 32)}...` : clean;
          });
          setMessages((prev) => [
            ...prev,
            {
              role: 'user',
              text,
              createdAt: Date.now(),
              withContext: Boolean(msg.withContext),
              attachmentNames: Array.isArray(msg.attachmentNames)
                ? msg.attachmentNames
                : []
            }
          ]);
          break;
        }
        case 'startAssistantStream':
          streamingRef.current = { text: '', thinking: '', tools: [] };
          setStreamingBubble({ text: '', thinking: '', tools: [] });
          setCurrentActivity(null);
          setIsStreaming(true);
          break;
        case 'streamThinkingDelta': {
          const next = {
            text: streamingRef.current?.text || '',
            thinking:
              (streamingRef.current?.thinking || '') + String(msg.delta || ''),
            tools: streamingRef.current?.tools || []
          };
          streamingRef.current = next;
          setStreamingBubble(next);
          break;
        }
        case 'streamDelta': {
          setCurrentActivity(null);
          const next = {
            text:
              (streamingRef.current?.text || '') + String(msg.delta || ''),
            thinking: streamingRef.current?.thinking || '',
            tools: streamingRef.current?.tools || []
          };
          streamingRef.current = next;
          setStreamingBubble(next);
          break;
        }
        case 'toolStatus': {
          const toolItem: ToolActivityItem = {
            toolName: String(msg.toolName || 'tool'),
            target: String(msg.target || '')
          };
          setCurrentActivity(toolItem);
          const next = {
            text: streamingRef.current?.text || '',
            thinking: streamingRef.current?.thinking || '',
            tools: [...(streamingRef.current?.tools || []), toolItem]
          };
          streamingRef.current = next;
          setStreamingBubble(next);
          break;
        }
        case 'toolApprovalRequest':
          if (msg.request) {
            setPendingApproval(msg.request as ToolApprovalRequest);
          }
          break;
        case 'toolApprovalClear':
          setPendingApproval(null);
          break;
        case 'resetAssistantStream': {
          setCurrentActivity(null);
          const finished = streamingRef.current;
          if (
            finished &&
            (finished.text || finished.thinking || finished.tools.length > 0)
          ) {
            setMessages((prev) => [
              ...prev,
              {
                role: 'assistant',
                text: finished.text,
                thinking: finished.thinking || undefined,
                tools: finished.tools,
                createdAt: Date.now()
              }
            ]);
          }
          streamingRef.current = { text: '', thinking: '', tools: [] };
          setStreamingBubble({ text: '', thinking: '', tools: [] });
          break;
        }
        case 'endAssistantStream': {
          setCurrentActivity(null);
          setPendingApproval(null);
          const finished = streamingRef.current;
          streamingRef.current = null;
          setStreamingBubble(null);
          setIsStreaming(false);
          if (finished) {
            const finalText = msg.stoppedByRejection
              ? finished.text || '__REJECTED_STOP__'
              : finished.text || (finished.tools.length > 0 ? '' : 'Done.');
            setMessages((prev) => [
              ...prev,
              {
                role: 'assistant',
                text: finalText,
                thinking: finished.thinking || undefined,
                thinkingDurationMs: msg.thinkingDurationMs,
                tools: finished.tools,
                metrics: msg.metrics,
                createdAt: msg.createdAt || Date.now()
              }
            ]);
          }
          break;
        }
        case 'streamError':
          setCurrentActivity(null);
          setPendingApproval(null);
          streamingRef.current = null;
          setStreamingBubble(null);
          setIsStreaming(false);
          setMessages((prev) => [
            ...prev,
            {
              role: 'assistant',
              text: String(msg.error || 'Unknown error'),
              isError: true,
              createdAt: Date.now()
            }
          ]);
          break;
        case 'prefillPrompt':
          setView('chat');
          setPrefillSignal({ text: String(msg.text || ''), id: Date.now() });
          break;
        case 'resetUi':
          setCurrentActivity(null);
          setPendingApproval(null);
          streamingRef.current = null;
          setStreamingBubble(null);
          setIsStreaming(false);
          setMessages([]);
          setCustomHeaderTitle(null);
          if (msg.systemPresetName) {
            setSystemPresetName(String(msg.systemPresetName));
          }
          break;
      }
    };

    window.addEventListener('message', handler);
    vscode.postMessage({ type: 'ready' });
    return () => window.removeEventListener('message', handler);
  }, []);

  const openView = (next: 'chat' | 'stats' | 'settings' | 'context') => {
    setMoreMenuOpen(false);
    setSidebarOpen(false);
    setView(next);
    if (next === 'stats') {
      vscode.postMessage({ type: 'refreshTelemetry' });
    } else if (next === 'settings') {
      vscode.postMessage({ type: 'getConfig' });
    }
  };

  const detectHintText =
    detectHintState.kind === 'searching'
      ? t('settings.searching')
      : detectHintState.kind === 'detected'
        ? t('settings.detectedPrefix', (detectHintState.items || []).join(' · '))
        : detectHintState.kind === 'notFound'
          ? t('settings.notDetected')
          : '';

  return (
    <Theme theme={neutralTheme} mode={themeMode}>
      <div className="app-shell">
        <header className="top-header">
          <div className="header-left">
            <span className="tip-wrap tip-down-left" data-tip={t('header.conversations')}>
              <IconButton
                label={t('header.conversations')}
                variant="ghost"
                size="sm"
                icon={<SidebarIcon />}
                onClick={() => setSidebarOpen((v) => !v)}
              />
            </span>
            <span className="header-title">
              {customHeaderTitle || t('header.newConversation')}
            </span>
          </div>

          <div className="header-right">
            <span className="tip-wrap tip-down-right" data-tip={t('header.newConversation')}>
              <IconButton
                label={t('header.newConversation')}
                variant="ghost"
                size="sm"
                icon={<PlusIcon />}
                onClick={() => {
                  setView('chat');
                  vscode.postMessage({ type: 'clearChat' });
                }}
              />
            </span>
            <span className="tip-wrap tip-down-right" data-tip={t('header.statsTooltip')}>
              <IconButton
                label={t('header.statsTooltip')}
                variant="ghost"
                size="sm"
                icon={<StatsIcon />}
                onClick={() => openView(view === 'stats' ? 'chat' : 'stats')}
              />
            </span>
            <span
              className="tip-wrap tip-down-right"
              data-tip={t('header.moreOptions')}
              data-more-trigger="1"
            >
              <IconButton
                label={t('header.moreOptions')}
                variant="ghost"
                size="sm"
                icon={<DotsIcon />}
                onClick={() => setMoreMenuOpen((v) => !v)}
              />
            </span>
            <span className="tip-wrap tip-down-right" data-tip={t('header.settingsTooltip')}>
              <IconButton
                label={t('header.settingsTooltip')}
                variant="ghost"
                size="sm"
                icon={<SettingsIcon />}
                onClick={() => openView(view === 'settings' ? 'chat' : 'settings')}
              />
            </span>
          </div>
        </header>

        {moreMenuOpen && (
          <div className="more-menu">
            <button
              type="button"
              className="menu-item"
              onClick={() => openView('context')}
            >
              {t('menu.role')}
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setMoreMenuOpen(false);
                vscode.postMessage({ type: 'refreshModels' });
              }}
            >
              {t('menu.refreshModels')}
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setMoreMenuOpen(false);
                setView('chat');
                vscode.postMessage({ type: 'clearChat' });
              }}
            >
              {t('menu.clearChat')}
            </button>
          </div>
        )}

        {sidebarOpen && (
          <SidebarDrawer
            t={t}
            sessions={sessions}
            folders={folders}
            activeSessionId={activeSessionId}
            onClose={() => setSidebarOpen(false)}
            onNewChat={() => {
              setSidebarOpen(false);
              setView('chat');
              vscode.postMessage({ type: 'clearChat' });
            }}
            onSelectSession={(id) => {
              setSidebarOpen(false);
              setView('chat');
              vscode.postMessage({ type: 'loadSession', sessionId: id });
            }}
            onRenameSession={(id, title) =>
              vscode.postMessage({ type: 'renameSession', sessionId: id, title })
            }
            onDeleteSession={(id) =>
              vscode.postMessage({ type: 'deleteSession', sessionId: id })
            }
            onTogglePinSession={(id) =>
              vscode.postMessage({ type: 'togglePinSession', sessionId: id })
            }
            onMoveSessionToFolder={(sessionId, folderId) =>
              vscode.postMessage({
                type: 'moveSessionToFolder',
                sessionId,
                folderId
              })
            }
            onCreateFolder={(name) =>
              vscode.postMessage({ type: 'createFolder', name })
            }
            onRenameFolder={(folderId, name) =>
              vscode.postMessage({ type: 'renameFolder', folderId, name })
            }
            onDeleteFolder={(folderId) =>
              vscode.postMessage({ type: 'deleteFolder', folderId })
            }
            onToggleFolderCollapse={(folderId) =>
              vscode.postMessage({ type: 'toggleFolderCollapse', folderId })
            }
          />
        )}

        {view === 'chat' && (
          <ChatView
            t={t}
            messages={messages}
            streamingBubble={streamingBubble}
            currentActivity={currentActivity}
            pendingApproval={pendingApproval}
            isStreaming={isStreaming}
            modelOptions={modelOptions}
            selectedModel={selectedModel}
            systemPresetName={systemPresetName}
            attachments={attachments}
            prefillSignal={prefillSignal}
            onChangeModel={(model) => {
              setSelectedModel(model);
              vscode.postMessage({ type: 'changeModel', model });
            }}
            onSelectPreset={(prompt, presetName) => {
              setSystemPrompt(prompt);
              setSystemPresetName(presetName);
              vscode.postMessage({
                type: 'updateSystemPrompt',
                systemPrompt: prompt,
                presetName
              });
            }}
            onOpenContext={() => openView('context')}
            onPickAttachments={() =>
              vscode.postMessage({ type: 'pickAttachments' })
            }
            onRemoveAttachment={(id) =>
              setAttachments((prev) => prev.filter((a) => a.id !== id))
            }
            onSend={(text, includeContext) => {
              const atts = [...attachments];
              setAttachments([]);
              vscode.postMessage({
                type: 'sendMessage',
                text,
                includeContext,
                attachments: atts
              });
            }}
            onCancel={() => vscode.postMessage({ type: 'cancelGeneration' })}
            onPreviewDiff={(id) =>
              vscode.postMessage({ type: 'previewToolDiff', id })
            }
            onResolveApproval={(id, action, reason) =>
              vscode.postMessage({
                type: 'toolApprovalResponse',
                id,
                action,
                reason
              })
            }
            onCodeAction={(act, code) => {
              if (act === 'insert')
                vscode.postMessage({ type: 'insertCode', code });
              if (act === 'replace')
                vscode.postMessage({ type: 'replaceSelection', code });
              if (act === 'copy')
                vscode.postMessage({ type: 'copyCode', code });
            }}
            onCopyText={(code) => vscode.postMessage({ type: 'copyCode', code })}
          />
        )}

        {view === 'context' && (
          <ContextView
            t={t}
            systemPrompt={systemPrompt}
            presetName={systemPresetName}
            onSave={(prompt, presetName) => {
              vscode.postMessage({
                type: 'updateSystemPrompt',
                systemPrompt: prompt,
                presetName
              });
              setView('chat');
            }}
            onBack={() => setView('chat')}
          />
        )}

        {view === 'stats' && (
          <StatsView
            t={t}
            telemetry={telemetry}
            onRefresh={() => vscode.postMessage({ type: 'refreshTelemetry' })}
            onClearStats={() => vscode.postMessage({ type: 'clearStats' })}
            onBack={() => setView('chat')}
          />
        )}

        {view === 'settings' && (
          <SettingsView
            t={t}
            baseUrl={config.baseUrl}
            apiKey={config.apiKey}
            dashboardToken={config.dashboardToken}
            maxToolIterations={config.maxToolIterations}
            language={languageSetting}
            detectHint={detectHintText}
            onAutoDetect={() => {
              setDetectHintState({ kind: 'searching' });
              vscode.postMessage({ type: 'autoDetectConfig' });
            }}
            onSave={(baseUrl, apiKey, dashboardToken, language, maxToolIterations) => {
              setLanguageSetting(language);
              vscode.postMessage({
                type: 'saveConfig',
                baseUrl,
                apiKey,
                dashboardToken,
                language,
                maxToolIterations
              });
              setView('chat');
            }}
            onBack={() => setView('chat')}
          />
        )}
      </div>
    </Theme>
  );
}