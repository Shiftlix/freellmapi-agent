import { useEffect, useState, type DragEvent } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { TranslateFn } from '../i18n';
import type { ChatFolder, SessionSummary } from '../types';
import { formatRelativeTime } from '../utils/markdown';
import {
  CheckIcon,
  CloseIcon,
  EditIcon,
  FolderIcon,
  FolderPlusIcon,
  PinIcon,
  TrashIcon
} from './Icons';

interface SidebarDrawerProps {
  t: TranslateFn;
  sessions: SessionSummary[];
  folders: ChatFolder[];
  activeSessionId: string | null;
  onClose: () => void;
  onNewChat: () => void;
  onSelectSession: (id: string) => void;
  onRenameSession: (id: string, title: string) => void;
  onDeleteSession: (id: string) => void;
  onTogglePinSession: (id: string) => void;
  onMoveSessionToFolder: (sessionId: string, folderId: string | null) => void;
  onCreateFolder: (name: string) => void;
  onRenameFolder: (folderId: string, name: string) => void;
  onDeleteFolder: (folderId: string) => void;
  onToggleFolderCollapse: (folderId: string) => void;
}

export function SidebarDrawer({
  t,
  sessions,
  folders,
  activeSessionId,
  onClose,
  onNewChat,
  onSelectSession,
  onRenameSession,
  onDeleteSession,
  onTogglePinSession,
  onMoveSessionToFolder,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onToggleFolderCollapse
}: SidebarDrawerProps) {
  const [search, setSearch] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [sessionTitleDraft, setSessionTitleDraft] = useState('');
  const [confirmDeleteSessionId, setConfirmDeleteSessionId] = useState<string | null>(
    null
  );

  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [folderNameDraft, setFolderNameDraft] = useState('');
  const [confirmDeleteFolderId, setConfirmDeleteFolderId] = useState<string | null>(
    null
  );

  const [draggingSessionId, setDraggingSessionId] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);

  // Cerrar con ESC (primero cancela ediciones inline si hay alguna activa)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (creatingFolder) {
        setCreatingFolder(false);
        setNewFolderName('');
      } else if (editingSessionId) {
        setEditingSessionId(null);
      } else if (confirmDeleteSessionId) {
        setConfirmDeleteSessionId(null);
      } else if (editingFolderId) {
        setEditingFolderId(null);
      } else if (confirmDeleteFolderId) {
        setConfirmDeleteFolderId(null);
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    creatingFolder,
    editingSessionId,
    confirmDeleteSessionId,
    editingFolderId,
    confirmDeleteFolderId,
    onClose
  ]);

  const q = search.trim().toLowerCase();
  const filtered = q
    ? sessions.filter((s) => s.title.toLowerCase().includes(q))
    : sessions;

  const pinnedSessions = filtered.filter((s) => s.isPinned);
  const unpinnedSessions = filtered.filter((s) => !s.isPinned);
  const unfiledSessions = unpinnedSessions.filter(
    (s) => !s.folderId || !folders.some((f) => f.id === s.folderId)
  );

  const handleSubmitNewFolder = () => {
    const cleaned = newFolderName.trim();
    if (cleaned) {
      onCreateFolder(cleaned);
    }
    setNewFolderName('');
    setCreatingFolder(false);
  };

  const handleConfirmRenameSession = (id: string) => {
    const cleaned = sessionTitleDraft.trim();
    if (cleaned) {
      onRenameSession(id, cleaned);
    }
    setEditingSessionId(null);
  };

  const handleConfirmRenameFolder = (folderId: string) => {
    const cleaned = folderNameDraft.trim();
    if (cleaned) {
      onRenameFolder(folderId, cleaned);
    }
    setEditingFolderId(null);
  };

  const handleDragStart = (e: DragEvent<HTMLDivElement>, sessionId: string) => {
    setDraggingSessionId(sessionId);
    e.dataTransfer.setData('text/plain', sessionId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDropOnFolder = (
    e: DragEvent<HTMLDivElement>,
    folderId: string | null
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const id = draggingSessionId || e.dataTransfer.getData('text/plain');
    setDragOverTarget(null);
    setDraggingSessionId(null);
    if (id) {
      onMoveSessionToFolder(id, folderId);
    }
  };

  const renderSessionRow = (s: SessionSummary) => {
    const isEditing = editingSessionId === s.id;
    const isConfirmingDelete = confirmDeleteSessionId === s.id;

    return (
      <div
        key={s.id}
        className={`session-item ${s.id === activeSessionId ? 'is-active' : ''} ${
          draggingSessionId === s.id ? 'is-dragging' : ''
        }`}
        draggable={!isEditing && !isConfirmingDelete}
        onDragStart={(e) => handleDragStart(e, s.id)}
        onDragEnd={() => {
          setDraggingSessionId(null);
          setDragOverTarget(null);
        }}
        onClick={() => {
          if (!isEditing && !isConfirmingDelete) {
            onSelectSession(s.id);
          }
        }}
      >
        {isEditing ? (
          <div
            className="inline-edit-row"
            onClick={(e) => e.stopPropagation()}
          >
            <input
              type="text"
              className="inline-edit-input"
              autoFocus
              value={sessionTitleDraft}
              onChange={(e) => setSessionTitleDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleConfirmRenameSession(s.id);
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setEditingSessionId(null);
                }
              }}
            />
            <button
              type="button"
              className="inline-action-btn is-confirm"
              title={t('sidebar.confirmTip')}
              onClick={() => handleConfirmRenameSession(s.id)}
            >
              <CheckIcon />
            </button>
            <button
              type="button"
              className="inline-action-btn"
              title={t('sidebar.cancelTip')}
              onClick={() => setEditingSessionId(null)}
            >
              <CloseIcon />
            </button>
          </div>
        ) : isConfirmingDelete ? (
          <div
            className="inline-delete-row"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="inline-delete-label">
              {t('sidebar.deleteConfirm')}
            </span>
            <div className="inline-actions-group">
              <button
                type="button"
                className="inline-action-btn is-confirm"
                title={t('sidebar.confirmTip')}
                onClick={() => {
                  setConfirmDeleteSessionId(null);
                  onDeleteSession(s.id);
                }}
              >
                <CheckIcon />
              </button>
              <button
                type="button"
                className="inline-action-btn"
                title={t('sidebar.cancelTip')}
                onClick={() => setConfirmDeleteSessionId(null)}
              >
                <CloseIcon />
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="session-info">
              <div className="session-title">{s.title}</div>
              <div className="session-sub">
                {formatRelativeTime(s.updatedAt, t)} · {s.messageCount}{' '}
                {t('sidebar.msgs')}
              </div>
            </div>

            <div
              className={`session-hover-actions ${s.isPinned ? 'has-pinned' : ''}`}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                className={`inline-action-btn ${s.isPinned ? 'is-pinned' : ''}`}
                title={s.isPinned ? t('sidebar.unpinTip') : t('sidebar.pinTip')}
                onClick={() => onTogglePinSession(s.id)}
              >
                <PinIcon filled={Boolean(s.isPinned)} />
              </button>
              <button
                type="button"
                className="inline-action-btn"
                title={t('sidebar.renameTip')}
                onClick={() => {
                  setConfirmDeleteSessionId(null);
                  setSessionTitleDraft(s.title);
                  setEditingSessionId(s.id);
                }}
              >
                <EditIcon />
              </button>
              <button
                type="button"
                className="inline-action-btn is-danger-hover"
                title={t('sidebar.deleteTip')}
                onClick={() => {
                  setEditingSessionId(null);
                  setConfirmDeleteSessionId(s.id);
                }}
              >
                <TrashIcon />
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="sidebar-backdrop" onClick={onClose} />
      <aside className="sidebar-drawer">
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
            hasAutoFocus
            value={search}
            onChange={(val) => setSearch(val)}
            placeholder={t('sidebar.searchPlaceholder')}
          />

          <div className="sidebar-actions-row">
            <div style={{ flex: 1 }}>
              <Button
                label={t('sidebar.newChat')}
                variant="secondary"
                size="sm"
                onClick={onNewChat}
              />
            </div>
            <button
              type="button"
              className="sidebar-folder-create-btn"
              onClick={() => {
                setCreatingFolder(true);
                setNewFolderName('');
              }}
            >
              <FolderPlusIcon />
              <span>{t('sidebar.newFolder')}</span>
            </button>
          </div>

          {creatingFolder && (
            <div className="inline-edit-row">
              <input
                type="text"
                className="inline-edit-input"
                autoFocus
                placeholder={t('sidebar.folderPlaceholder')}
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSubmitNewFolder();
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setCreatingFolder(false);
                    setNewFolderName('');
                  }
                }}
              />
              <button
                type="button"
                className="inline-action-btn is-confirm"
                title={t('sidebar.confirmTip')}
                onClick={handleSubmitNewFolder}
              >
                <CheckIcon />
              </button>
              <button
                type="button"
                className="inline-action-btn"
                title={t('sidebar.cancelTip')}
                onClick={() => {
                  setCreatingFolder(false);
                  setNewFolderName('');
                }}
              >
                <CloseIcon />
              </button>
            </div>
          )}
        </div>

        <div className="sidebar-list">
          {/* 1. Chats fijados arriba de todo */}
          {pinnedSessions.length > 0 && (
            <div className="sidebar-section">
              <div className="sidebar-section-label">
                {t('sidebar.pinnedSection')}
              </div>
              {pinnedSessions.map(renderSessionRow)}
            </div>
          )}

          {/* 2. Carpetas de proyectos (Drag & Drop) */}
          {folders.map((folder) => {
            const folderSessions = unpinnedSessions.filter(
              (s) => s.folderId === folder.id
            );
            const isEditingFolder = editingFolderId === folder.id;
            const isConfirmingDelFolder = confirmDeleteFolderId === folder.id;
            const isDropTarget = dragOverTarget === folder.id;

            return (
              <div
                key={folder.id}
                className={`folder-block ${isDropTarget ? 'is-drop-target' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverTarget !== folder.id) {
                    setDragOverTarget(folder.id);
                  }
                }}
                onDragLeave={() => {
                  if (dragOverTarget === folder.id) {
                    setDragOverTarget(null);
                  }
                }}
                onDrop={(e) => handleDropOnFolder(e, folder.id)}
              >
                <div
                  className="folder-header"
                  onClick={() => {
                    if (!isEditingFolder && !isConfirmingDelFolder) {
                      onToggleFolderCollapse(folder.id);
                    }
                  }}
                >
                  {isEditingFolder ? (
                    <div
                      className="inline-edit-row"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="text"
                        className="inline-edit-input"
                        autoFocus
                        value={folderNameDraft}
                        onChange={(e) => setFolderNameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleConfirmRenameFolder(folder.id);
                          if (e.key === 'Escape') {
                            e.stopPropagation();
                            setEditingFolderId(null);
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="inline-action-btn is-confirm"
                        title={t('sidebar.confirmTip')}
                        onClick={() => handleConfirmRenameFolder(folder.id)}
                      >
                        <CheckIcon />
                      </button>
                      <button
                        type="button"
                        className="inline-action-btn"
                        title={t('sidebar.cancelTip')}
                        onClick={() => setEditingFolderId(null)}
                      >
                        <CloseIcon />
                      </button>
                    </div>
                  ) : isConfirmingDelFolder ? (
                    <div
                      className="inline-delete-row"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="inline-delete-label">
                        {t('sidebar.deleteConfirm')}
                      </span>
                      <div className="inline-actions-group">
                        <button
                          type="button"
                          className="inline-action-btn is-confirm"
                          title={t('sidebar.confirmTip')}
                          onClick={() => {
                            setConfirmDeleteFolderId(null);
                            onDeleteFolder(folder.id);
                          }}
                        >
                          <CheckIcon />
                        </button>
                        <button
                          type="button"
                          className="inline-action-btn"
                          title={t('sidebar.cancelTip')}
                          onClick={() => setConfirmDeleteFolderId(null)}
                        >
                          <CloseIcon />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="folder-title-left">
                        <span
                          className={`folder-chevron ${
                            folder.isCollapsed ? 'is-collapsed' : ''
                          }`}
                        >
                          ▾
                        </span>
                        <FolderIcon />
                        <span className="folder-name">{folder.name}</span>
                        <span className="folder-count">
                          {folderSessions.length}
                        </span>
                      </div>
                      <div
                        className="session-hover-actions"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          className="inline-action-btn"
                          title={t('sidebar.renameTip')}
                          onClick={() => {
                            setConfirmDeleteFolderId(null);
                            setFolderNameDraft(folder.name);
                            setEditingFolderId(folder.id);
                          }}
                        >
                          <EditIcon />
                        </button>
                        <button
                          type="button"
                          className="inline-action-btn is-danger-hover"
                          title={t('sidebar.deleteTip')}
                          onClick={() => {
                            setEditingFolderId(null);
                            setConfirmDeleteFolderId(folder.id);
                          }}
                        >
                          <TrashIcon />
                        </button>
                      </div>
                    </>
                  )}
                </div>

                {!folder.isCollapsed && (
                  <div className="folder-children">
                    {folderSessions.length === 0 ? (
                      <div className="folder-empty-drop">
                        {t('sidebar.emptyFolder')}
                      </div>
                    ) : (
                      folderSessions.map(renderSessionRow)
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* 3. Chats sin carpeta (también permite soltar para sacar de carpeta) */}
          <div
            className={`sidebar-section ${
              dragOverTarget === '__unfiled__' ? 'is-drop-target' : ''
            }`}
            onDragOver={(e) => {
              if (!draggingSessionId) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (dragOverTarget !== '__unfiled__') {
                setDragOverTarget('__unfiled__');
              }
            }}
            onDragLeave={() => {
              if (dragOverTarget === '__unfiled__') {
                setDragOverTarget(null);
              }
            }}
            onDrop={(e) => handleDropOnFolder(e, null)}
          >
            {(folders.length > 0 || pinnedSessions.length > 0) && (
              <div className="sidebar-section-label">
                {draggingSessionId && folders.length > 0
                  ? t('sidebar.dropToUnfile')
                  : t('sidebar.unfiledSection')}
              </div>
            )}

            {filtered.length === 0 && folders.length === 0 ? (
              <div style={{ fontSize: 11, opacity: 0.58, padding: 8 }}>
                {q ? t('sidebar.noMatches') : t('sidebar.empty')}
              </div>
            ) : (
              unfiledSessions.map(renderSessionRow)
            )}
          </div>
        </div>
      </aside>
    </>
  );
}