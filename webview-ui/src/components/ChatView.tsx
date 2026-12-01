import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent
} from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Selector, type SelectorSection } from '@astryxdesign/core/Selector';
import type { TranslateFn } from '../i18n';
import type { AttachedItem, ModelOption, UiChatMessage } from '../types';
import { formatRelativeTime, renderMarkdownHtml } from '../utils/markdown';
import { SYSTEM_PRESETS } from './ContextView';
import {
  ArrowRightIcon,
  CopyIcon,
  ModelLogo,
  PaperclipIcon,
  PlusIcon,
  StopIcon
} from './Icons';

interface ChatViewProps {
  t: TranslateFn;
  messages: UiChatMessage[];
  streamingBubble: { text: string; thinking: string; tools: string[] } | null;
  isStreaming: boolean;
  modelOptions: ModelOption[];
  selectedModel: string;
  systemPresetName: string;
  attachments: AttachedItem[];
  prefillSignal: { text: string; id: number } | null;
  onChangeModel: (model: string) => void;
  onOpenContext: () => void;
  onPickAttachments: () => void;
  onRemoveAttachment: (id: string) => void;
  onSend: (text: string, includeContext: boolean) => void;
  onCancel: () => void;
  onCodeAction: (action: 'insert' | 'replace' | 'copy', code: string) => void;
  onCopyText: (text: string) => void;
}

function ArrowUpTiny() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 19V5" />
      <path d="m5 12 7-7 7 7" />
    </svg>
  );
}

function ArrowDownTiny() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 5v14" />
      <path d="m19 12-7 7-7-7" />
    </svg>
  );
}

function formatThinkSeconds(ms?: number): string {
  if (!ms || ms < 100) return '';
  return ` (${(ms / 1000).toFixed(1)}s)`;
}

function ThinkingBlock({
  t,
  thinking,
  durationMs,
  isLive
}: {
  t: TranslateFn;
  thinking: string;
  durationMs?: number;
  isLive?: boolean;
}) {
  if (!thinking && !isLive) return null;

  return (
    <details className="thinking-card" open={Boolean(isLive)}>
      <summary className="thinking-header">
        <span className="thinking-left">
          <span className={`thinking-dot ${isLive ? 'is-live' : ''}`} />
          <span>
            {isLive
              ? t('chat.thinkingLive')
              : `${t('chat.thinkingDone')}${formatThinkSeconds(durationMs)}`}
          </span>
        </span>
        <span className="thinking-chevron">▾</span>
      </summary>
      {thinking && <div className="thinking-body">{thinking}</div>}
    </details>
  );
}

function CollapsibleError({
  t,
  rawError
}: {
  t: TranslateFn;
  rawError: string;
}) {
  const text = String(rawError || t('chat.unknownError'));
  const isWarn = /429|503|cooldown|rate[- ]limit|quota/i.test(text);
  const codeMatch = text.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
  const label =
    (isWarn ? t('chat.providerBusy') : t('chat.errorTitle')) +
    (codeMatch ? ` (${codeMatch[1]})` : '');

  return (
    <details className={`error-box ${isWarn ? 'is-warn' : 'is-danger'}`}>
      <summary>
        <span>{label}</span>
        <span className="error-pill-btn">{t('chat.errorToggle')}</span>
      </summary>
      <div className="error-detail">{text}</div>
    </details>
  );
}

const AssistantMessage = memo(function AssistantMessage({
  t,
  item,
  onMarkdownClick,
  onCopyText
}: {
  t: TranslateFn;
  item: UiChatMessage;
  onMarkdownClick: (e: MouseEvent<HTMLDivElement>) => void;
  onCopyText: (text: string) => void;
}) {
  return (
    <div className="msg-assistant-wrap">
      {item.tools && item.tools.length > 0 && (
        <div className="msg-tools">
          {item.tools.map((tool, i) => (
            <Badge key={`${tool}-${i}`} variant="neutral" label={`🛠 ${tool}`} />
          ))}
        </div>
      )}

      {item.thinking && (
        <ThinkingBlock
          t={t}
          thinking={item.thinking}
          durationMs={item.thinkingDurationMs}
          isLive={false}
        />
      )}

      {item.isError ? (
        <CollapsibleError t={t} rawError={item.text} />
      ) : (
        <div
          onClick={onMarkdownClick}
          dangerouslySetInnerHTML={{
            __html: renderMarkdownHtml(item.text || '', t)
          }}
        />
      )}

      {!item.isError && (
        <div className="msg-footer">
          {item.text && (
            <button
              type="button"
              className="msg-copy-btn"
              title={t('chat.copyResponse')}
              onClick={() => onCopyText(item.text)}
            >
              <CopyIcon />
            </button>
          )}
          <span>{formatRelativeTime(item.createdAt, t)}</span>
          {item.metrics && (
            <span className="msg-metrics-inline">
              <span>·</span>
              <span className="model-footer-badge">
                <ModelLogo family={item.metrics.resolvedFamily} size={12} />
                <span>{item.metrics.resolvedModel || '—'}</span>
              </span>
              <span>
                · {Number(item.metrics.totalTokens || 0).toLocaleString()}{' '}
                {t('chat.tokensWord')}
              </span>
              <span className="token-io-group">
                (
                <span className="token-io-item" title={t('chat.inputTokensTip')}>
                  <ArrowUpTiny />
                  {item.metrics.promptTokens}
                </span>
                <span>/</span>
                <span className="token-io-item" title={t('chat.outputTokensTip')}>
                  <ArrowDownTiny />
                  {item.metrics.completionTokens}
                </span>
                )
              </span>
              <span>· {item.metrics.durationMs} ms</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
});

export function ChatView({
  t,
  messages,
  streamingBubble,
  isStreaming,
  modelOptions,
  selectedModel,
  systemPresetName,
  attachments,
  prefillSignal,
  onChangeModel,
  onOpenContext,
  onPickAttachments,
  onRemoveAttachment,
  onSend,
  onCancel,
  onCodeAction,
  onCopyText
}: ChatViewProps) {
  const [prompt, setPrompt] = useState('');
  const [includeEditorContext, setIncludeEditorContext] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (prefillSignal) {
      setPrompt(prefillSignal.text);
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          textareaRef.current.style.height = 'auto';
          textareaRef.current.style.height = `${Math.min(140, Math.max(36, textareaRef.current.scrollHeight))}px`;
        }
      }, 20);
    }
  }, [prefillSignal]);

  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [messages, streamingBubble]);

  const resizeTextarea = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(140, Math.max(36, el.scrollHeight))}px`;
  };

  const handleSend = () => {
    if (isStreaming) {
      onCancel();
      return;
    }
    const trimmed = prompt.trim();
    if (!trimmed && attachments.length === 0) return;

    onSend(trimmed, includeEditorContext);
    setPrompt('');
    if (textareaRef.current) {
      textareaRef.current.style.height = '36px';
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isStreaming) {
        handleSend();
      }
    }
  };

  const handleMarkdownClick = (e: MouseEvent<HTMLDivElement>) => {
    const btn = (e.target as HTMLElement).closest(
      'button[data-act]'
    ) as HTMLElement | null;
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    const act = btn.getAttribute('data-act') as
      | 'insert'
      | 'replace'
      | 'copy'
      | null;
    const code = decodeURIComponent(btn.getAttribute('data-code') || '');
    if (act) {
      onCodeAction(act, code);
      if (act === 'copy') {
        btn.classList.add('is-copied');
        setTimeout(() => btn.classList.remove('is-copied'), 1000);
      }
    }
  };

  const selectorSections = useMemo<SelectorSection[]>(() => {
    const strategies = modelOptions.filter((o) => o.category === 'strategy');
    const models = modelOptions.filter((o) => o.category === 'model');

    const sections: SelectorSection[] = [];
    if (strategies.length > 0) {
      sections.push({
        type: 'section',
        title: t('chat.strategies'),
        options: strategies.map((s) => ({
          value: s.id,
          label: s.label,
          icon: <ModelLogo family={s.family} size={13} />
        }))
      });
    }
    if (models.length > 0) {
      sections.push({
        type: 'section',
        title: t('chat.models'),
        options: models.map((m) => ({
          value: m.id,
          label: m.label,
          icon: <ModelLogo family={m.family} size={13} />
        }))
      });
    }
    if (sections.length === 0) {
      sections.push({
        type: 'section',
        title: t('chat.strategies'),
        options: [
          {
            value: selectedModel,
            label: selectedModel,
            icon: <ModelLogo family="auto" size={13} />
          }
        ]
      });
    }
    return sections;
  }, [modelOptions, selectedModel, t]);

  const matchedPreset = SYSTEM_PRESETS.find(
    (p) => p.defaultName === systemPresetName
  );
  const displayPresetName = matchedPreset
    ? t(matchedPreset.labelKey)
    : systemPresetName === 'Custom'
      ? t('context.custom')
      : systemPresetName;

  const hasContent = messages.length > 0 || streamingBubble !== null;
  const canSend =
    isStreaming || prompt.trim().length > 0 || attachments.length > 0;

  return (
    <div className="view-section">
      {systemPresetName && systemPresetName !== 'VS Code Agent' && (
        <div className="context-pill-bar">
          <button
            type="button"
            className="context-pill-btn"
            onClick={onOpenContext}
            title={t('chat.activeRoleTooltip')}
          >
            <span>
              🎭 {t('chat.activeRole')} <strong>{displayPresetName}</strong>
            </span>
            <span style={{ opacity: 0.65 }}>{t('chat.editRole')}</span>
          </button>
        </div>
      )}

      <div className="chat-log" ref={logRef}>
        {!hasContent ? (
          <div className="empty-state">
            <div className="empty-state-title">{t('chat.emptyTitle')}</div>
            <div>{t('chat.emptyHint')}</div>
          </div>
        ) : (
          <>
            {messages.map((item, idx) =>
              item.role === 'user' ? (
                <div key={idx} className="msg-user-wrap">
                  <div className="msg-user-bubble">
                    {item.text.split('\n').map((line, li) => (
                      <span key={li}>
                        {li > 0 && <br />}
                        {line}
                      </span>
                    ))}
                  </div>
                  {(item.withContext ||
                    (item.attachmentNames && item.attachmentNames.length > 0)) && (
                    <div className="msg-badges">
                      {item.withContext && (
                        <Badge
                          variant="neutral"
                          label={t('chat.editorIncluded')}
                        />
                      )}
                      {item.attachmentNames?.map((name, ni) => (
                        <Badge
                          key={`${name}-${ni}`}
                          variant="neutral"
                          label={`📄 ${name}`}
                        />
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <AssistantMessage
                  key={idx}
                  t={t}
                  item={item}
                  onMarkdownClick={handleMarkdownClick}
                  onCopyText={onCopyText}
                />
              )
            )}

            {streamingBubble && (
              <div className="msg-assistant-wrap">
                {streamingBubble.tools.length > 0 && (
                  <div className="msg-tools">
                    {streamingBubble.tools.map((tool, i) => (
                      <Badge
                        key={`${tool}-${i}`}
                        variant="neutral"
                        label={`🛠 ${tool}`}
                      />
                    ))}
                  </div>
                )}

                {(streamingBubble.thinking ||
                  (!streamingBubble.text &&
                    streamingBubble.tools.length === 0)) && (
                  <ThinkingBlock
                    t={t}
                    thinking={streamingBubble.thinking}
                    isLive={!streamingBubble.text}
                  />
                )}

                {!streamingBubble.text &&
                  !streamingBubble.thinking &&
                  streamingBubble.tools.length > 0 && (
                    <div style={{ opacity: 0.7 }}>{t('chat.analyzing')}</div>
                  )}

                {streamingBubble.text && (
                  <div
                    onClick={handleMarkdownClick}
                    dangerouslySetInnerHTML={{
                      __html: renderMarkdownHtml(streamingBubble.text, t)
                    }}
                  />
                )}
              </div>
            )}
          </>
        )}
      </div>

      <div className="composer">
        {attachments.length > 0 && (
          <div className="attachments-bar">
            {attachments.map((att) => (
              <Badge
                key={att.id}
                variant="neutral"
                label={
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4
                    }}
                  >
                    <span>
                      {att.kind === 'image' ? '🖼' : '📄'} {att.name}
                    </span>
                    <button
                      type="button"
                      className="att-remove"
                      aria-label={t('chat.removeAttachment', att.name)}
                      onClick={() => onRemoveAttachment(att.id)}
                    >
                      ×
                    </button>
                  </span>
                }
              />
            ))}
          </div>
        )}

        <textarea
          ref={textareaRef}
          className="composer-textarea"
          rows={1}
          value={prompt}
          placeholder={t('chat.placeholder')}
          onChange={(e) => {
            setPrompt(e.target.value);
            resizeTextarea();
          }}
          onKeyDown={handleKeyDown}
        />

        <div className="composer-footer">
          <div className="composer-left">
            <IconButton
              label={t('chat.attachFiles')}
              variant="ghost"
              size="sm"
              icon={<PlusIcon />}
              onClick={onPickAttachments}
            />

            <div className="selector-slot">
              <Selector
                label={t('chat.modelLabel')}
                isLabelHidden
                variant="ghost"
                size="sm"
                placement="above"
                hasSearch
                searchPlaceholder={t('chat.searchModels')}
                options={selectorSections}
                value={selectedModel}
                onChange={(val) => onChangeModel(val)}
              />
            </div>

            <span className={includeEditorContext ? 'ctx-active-pill' : ''}>
              <IconButton
                label={
                  includeEditorContext
                    ? t('chat.attachEditorOn')
                    : t('chat.attachEditorOff')
                }
                variant="ghost"
                size="sm"
                icon={<PaperclipIcon />}
                onClick={() => setIncludeEditorContext((v) => !v)}
              />
            </span>
          </div>

          <IconButton
            label={
              isStreaming ? t('chat.cancelGeneration') : t('chat.sendMessage')
            }
            variant={canSend ? 'primary' : 'secondary'}
            size="sm"
            icon={isStreaming ? <StopIcon /> : <ArrowRightIcon />}
            onClick={handleSend}
          />
        </div>
      </div>
    </div>
  );
}