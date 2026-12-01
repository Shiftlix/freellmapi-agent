import { useEffect, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { TranslateFn } from '../i18n';
import type { SessionSummary } from '../types';
import { formatRelativeTime } from '../utils/markdown';
import { CloseIcon, DotsIcon } from './Icons';

interface SidebarDrawerProps {
  t: TranslateFn;
  sessions: SessionSummary[];
  activeSessionId: string | null;
  shouldFocusSearch: boolean;
  onClose: () => void;
  onNewChat: () => void;
  onSelectSession: (id: string) => void;
  onRenameSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onOpenStats: () => void;
  onOpenSettings: () => void;
}

export function SidebarDrawer({
  t,
  sessions,
  activeSessionId,
  shouldFocusSearch,
  onClose,
  onNewChat,
  onSelectSession,
  onRenameSession,
  onDeleteSession,
  onOpenStats,
  onOpenSettings
}: SidebarDrawerProps) {
  const [search, setSearch] = useState('');
  const [ctxMenu, setCtxMenu] = useState<{
    sessionId: string;
    top: number;
    left: number;
  } | null>(null);
  const drawerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        !target.closest('.session-ctx-menu') &&
        !target.closest('[data-session-dots]')
      ) {
        setCtxMenu(null);
      }
    };
    document.addEventListener('click', handleOutside);
    return () => document.removeEventListener('click', handleOutside);
  }, []);

  const q = search.trim().toLowerCase();
  const filtered = q
    ? sessions.filter((s) => s.title.toLowerCase().includes(q))
    : sessions;

  const handleOpenMenu = (sessionId: string, anchorEl: HTMLElement) => {
    if (ctxMenu?.sessionId === sessionId) {
      setCtxMenu(null);
      return;
    }
    const drawerRect = drawerRef.current?.getBoundingClientRect();
    const btnRect = anchorEl.getBoundingClientRect();
    if (!drawerRect) return;

    const top = Math.min(
      drawerRect.height - 82,
      btnRect.bottom - drawerRect.top + 4
    );
    const left = Math.max(8, btnRect.right - drawerRect.left - 145);
    setCtxMenu({ sessionId, top, left });
  };

  return (
    <>
      <div className="sidebar-backdrop" onClick={onClose} />
      <aside className="sidebar-drawer" ref={drawerRef}>
        <div className="sidebar-top">
          <div className="sidebar-top-row">
            <span>{t('sidebar.title')}</span>
            <IconButton
              label={t('sidebar.close')}
              variant="ghost"
              size="sm"
              icon={<CloseIcon />}
              onClick={onClose}
            />
          </div>

          <TextInput
            type="search"
            label={t('sidebar.searchLabel')}
            isLabelHidden
            size="sm"
            width="100%"
            hasClear
            hasAutoFocus={shouldFocusSearch}
            value={search}
            onChange={(val) => setSearch(val)}
            placeholder={t('sidebar.searchPlaceholder')}
          />

          <Button
            label={t('sidebar.newChat')}
            variant="secondary"
            size="sm"
            onClick={onNewChat}
          />
        </div>

        <div className="sidebar-list">
          {filtered.length === 0 ? (
            <div style={{ fontSize: 11, opacity: 0.58, padding: 8 }}>
              {q ? t('sidebar.noMatches') : t('sidebar.empty')}
            </div>
          ) : (
            filtered.map((s) => (
              <div
                key={s.id}
                className={`session-item ${s.id === activeSessionId ? 'is-active' : ''}`}
                onClick={() => onSelectSession(s.id)}
              >
                <div className="session-info">
                  <div className="session-title">{s.title}</div>
                  <div className="session-sub">
                    {formatRelativeTime(s.updatedAt, t)} · {s.messageCount}{' '}
                    {t('sidebar.msgs')}
                  </div>
                </div>
                <span data-session-dots="1">
                  <IconButton
                    label={t('sidebar.moreOptions')}
                    variant="ghost"
                    size="sm"
                    icon={<DotsIcon />}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenMenu(s.id, e.currentTarget);
                    }}
                  />
                </span>
              </div>
            ))
          )}
        </div>

        <div className="sidebar-footer">
          <button type="button" className="menu-item" onClick={onOpenStats}>
            {t('sidebar.stats')}
          </button>
          <button type="button" className="menu-item" onClick={onOpenSettings}>
            {t('sidebar.settings')}
          </button>
        </div>

        {ctxMenu && (
          <div
            className="session-ctx-menu"
            style={{ top: ctxMenu.top, left: ctxMenu.left }}
          >
            <button
              type="button"
              className="menu-item"
              onClick={(e) => {
                e.stopPropagation();
                const id = ctxMenu.sessionId;
                setCtxMenu(null);
                onRenameSession(id);
              }}
            >
              {t('sidebar.rename')}
            </button>
            <button
              type="button"
              className="menu-item is-danger"
              onClick={(e) => {
                e.stopPropagation();
                const id = ctxMenu.sessionId;
                setCtxMenu(null);
                onDeleteSession(id);
              }}
            >
              {t('sidebar.delete')}
            </button>
          </div>
        )}
      </aside>
    </>
  );
}