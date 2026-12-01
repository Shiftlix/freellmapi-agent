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
  ContextRoleIcon,
  DotsIcon,
  PlusIcon,
  SearchIcon,
  SidebarIcon
} from './components/Icons';
import { createTranslator, resolveActiveLocale } from './i18n';
import type {
  AttachedItem,
  ModelOption,
  SessionSummary,
  TelemetrySummary,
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
  const [sidebarState, setSidebarState] = useState<{
    open: boolean;
    focusSearch: boolean;
  }>({ open: false, focusSearch: false });
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  const [customHeaderTitle, setCustomHeaderTitle] = useState<string | null>(
    null
  );
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);

  const [systemPrompt, setSystemPrompt] = useState(SYSTEM_PRESETS[0].prompt);
  const [systemPresetName, setSystemPresetName] = useState(
    SYSTEM_PRESETS[0].defaultName
  );

  const [messages, setMessages] = useState<UiChatMessage[]>([]);
  const [streamingBubble, setStreamingBubble] = useState<{
    text: string;
    thinking: string;
    tools: string[];
  } | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const streamingRef = useRef<{
    text: string;
    thinking: string;
    tools: string[];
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
    dashboardToken: ''
  });
  const [detectHintState, setDetectHintState] = useState<{
    kind: 'none' | 'searching' | 'detected' | 'notFound';
    items?: string[];
  }>({ kind: 'none' });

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
            dashboardToken: msg.dashboardToken || ''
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
          if (msg.systemPrompt) setSystemPrompt(String(msg.systemPrompt));
          if (msg.systemPresetName)
            setSystemPresetName(String(msg.systemPresetName));
          break;
        case 'sessionsUpdated':
          setSessions(Array.isArray(msg.sessions) ? msg.sessions : []);
          setActiveSessionId(msg.activeSessionId || null);
          if (msg.activeSessionId && msg.activeTitle) {
            setCustomHeaderTitle(String(msg.activeTitle));
          }
          break;
        case 'conversationLoaded': {
          streamingRef.current = null;
          setStreamingBubble(null);
          setIsStreaming(false);
          setActiveSessionId(msg.sessionId || null);
          setCustomHeaderTitle(msg.title ? String(msg.title) : null);
          if (msg.systemPrompt) setSystemPrompt(String(msg.systemPrompt));
          if (msg.systemPresetName) {
            setSystemPresetName(String(msg.systemPresetName));
          } else {
            setSystemPresetName(SYSTEM_PRESETS[0].defaultName);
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
          const next = {
            text: streamingRef.current?.text || '',
            thinking: streamingRef.current?.thinking || '',
            tools: [
              ...(streamingRef.current?.tools || []),
              String(msg.text || '')
            ]
          };
          streamingRef.current = next;
          setStreamingBubble(next);
          break;
        }
        case 'resetAssistantStream': {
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
          const finished = streamingRef.current;
          streamingRef.current = null;
          setStreamingBubble(null);
          setIsStreaming(false);
          if (finished) {
            const finalText =
              finished.text || (finished.tools.length > 0 ? '' : 'Done.');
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
          streamingRef.current = null;
          setStreamingBubble(null);
          setIsStreaming(false);
          setMessages([]);
          setCustomHeaderTitle(null);
          if (msg.systemPrompt) setSystemPrompt(String(msg.systemPrompt));
          if (msg.systemPresetName)
            setSystemPresetName(String(msg.systemPresetName));
          break;
      }
    };

    window.addEventListener('message', handler);
    vscode.postMessage({ type: 'ready' });
    return () => window.removeEventListener('message', handler);
  }, []);

  const openView = (next: 'chat' | 'stats' | 'settings' | 'context') => {
    setMoreMenuOpen(false);
    setSidebarState({ open: false, focusSearch: false });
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
            <IconButton
              label={t('header.conversations')}
              variant="ghost"
              size="sm"
              icon={<SidebarIcon />}
              onClick={() =>
                setSidebarState((prev) => ({
                  open: !prev.open,
                  focusSearch: false
                }))
              }
            />
            <IconButton
              label={t('header.searchConversations')}
              variant="ghost"
              size="sm"
              icon={<SearchIcon />}
              onClick={() => setSidebarState({ open: true, focusSearch: true })}
            />
            <span className="header-title">
              {customHeaderTitle || t('header.newConversation')}
            </span>
          </div>

          <div className="header-right">
            <span
              className={
                systemPresetName !== 'VS Code Agent' ? 'ctx-active-pill' : ''
              }
            >
              <IconButton
                label={t('header.contextTooltip')}
                variant="ghost"
                size="sm"
                icon={<ContextRoleIcon />}
                onClick={() => openView('context')}
              />
            </span>
            <span data-more-trigger="1">
              <IconButton
                label={t('header.moreOptions')}
                variant="ghost"
                size="sm"
                icon={<DotsIcon />}
                onClick={() => setMoreMenuOpen((v) => !v)}
              />
            </span>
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
          </div>
        </header>

        {moreMenuOpen && (
          <div className="more-menu">
            <button
              type="button"
              className="menu-item"
              onClick={() => openView('context')}
            >
              {t('menu.context')}
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => openView('stats')}
            >
              {t('menu.stats')}
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => openView('settings')}
            >
              {t('menu.settings')}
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

        {sidebarState.open && (
          <SidebarDrawer
            t={t}
            sessions={sessions}
            activeSessionId={activeSessionId}
            shouldFocusSearch={sidebarState.focusSearch}
            onClose={() =>
              setSidebarState({ open: false, focusSearch: false })
            }
            onNewChat={() => {
              setSidebarState({ open: false, focusSearch: false });
              setView('chat');
              vscode.postMessage({ type: 'clearChat' });
            }}
            onSelectSession={(id) => {
              setSidebarState({ open: false, focusSearch: false });
              setView('chat');
              vscode.postMessage({ type: 'loadSession', sessionId: id });
            }}
            onRenameSession={(id) =>
              vscode.postMessage({ type: 'renameSession', sessionId: id })
            }
            onDeleteSession={(id) =>
              vscode.postMessage({ type: 'deleteSession', sessionId: id })
            }
            onOpenStats={() => openView('stats')}
            onOpenSettings={() => openView('settings')}
          />
        )}

        {view === 'chat' && (
          <ChatView
            t={t}
            messages={messages}
            streamingBubble={streamingBubble}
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
            language={languageSetting}
            detectHint={detectHintText}
            onAutoDetect={() => {
              setDetectHintState({ kind: 'searching' });
              vscode.postMessage({ type: 'autoDetectConfig' });
            }}
            onSave={(baseUrl, apiKey, dashboardToken, language) => {
              setLanguageSetting(language);
              vscode.postMessage({
                type: 'saveConfig',
                baseUrl,
                apiKey,
                dashboardToken,
                language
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