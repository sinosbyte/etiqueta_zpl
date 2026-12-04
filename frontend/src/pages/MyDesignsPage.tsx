import React, { useEffect, useState } from 'react';
import { requestNewLabel } from '../utils/editorSession';
import { useDesignsStore } from '../store/useDesignsStore';
import { apiListVersions, DesignSummary, VersionSummary } from '../utils/designsClient';
import { t, useT } from '../i18n';
import { confirmDiscardChanges } from '../hooks/useUnsavedChanges';
import { askConfirm } from '../store/useDialogStore';
import { LanguageSelect } from '../components/LanguageSelect';
import { TrashIcon } from '../components/TrashIcon';
import { useAccountStore } from '../store/useAccountStore';
import { canDeleteDesign } from '../utils/designsList';
import { toast } from '../store/useToastStore';

interface Props {
  onBack: () => void;
}

function relativeDate(iso: string): string {
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (diff === 0) return t('designs.today');
  if (diff === 1) return t('designs.yesterday');
  return t('designs.daysAgo', { n: diff });
}

function DesignCard({ design, onOpen, onDelete, onDuplicate, canDelete, onLoadVersion, onRename }: {
  design: DesignSummary;
  onOpen: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  canDelete: boolean;
  onLoadVersion: (versionNumber: number) => void;
  onRename: (newName: string) => void;
}) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const [versions, setVersions] = useState<VersionSummary[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(design.name);

  const toggleVersions = async () => {
    if (!expanded && versions.length === 0) {
      setVersionsLoading(true);
      try {
        const { items } = await apiListVersions(design.id, 100, 0);
        setVersions(items);
      } finally {
        setVersionsLoading(false);
      }
    }
    setExpanded(e => !e);
  };

  const commitRename = () => {
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== design.name) onRename(trimmed);
    else setDraftName(design.name);
    setEditing(false);
  };

  return (
    <div style={{
      background: 'var(--chrome-surface)',
      border: '1px solid var(--chrome-border)',
      borderRadius: 8,
      padding: 14,
      display: 'flex',
      flexDirection: 'column',
      gap: 10,
      transition: 'border-color 0.15s',
    }}
    onMouseEnter={e => (e.currentTarget.style.borderColor = 'var(--chrome-text-faint)')}
    onMouseLeave={e => (e.currentTarget.style.borderColor = 'var(--chrome-border)')}
    >
      <div>
        {editing ? (
          <input
            autoFocus
            className="chrome-input"
            aria-label={t('save.designName')}
            style={{ fontWeight: 500, fontSize: 13 }}
            value={draftName}
            onChange={e => setDraftName(e.target.value)}
            onBlur={commitRename}
            onKeyDown={e => {
              if (e.key === 'Enter') commitRename();
              if (e.key === 'Escape') { setDraftName(design.name); setEditing(false); }
            }}
          />
        ) : (
          <p
            style={{
              fontWeight: 500,
              fontSize: 13,
              color: 'var(--chrome-text)',
              marginBottom: 4,
              cursor: 'pointer',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={t('designs.clickRename')}
            onClick={() => setEditing(true)}
          >
            {design.name}
          </p>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            onClick={toggleVersions}
            style={{
              fontSize: 11,
              color: 'var(--accent)',
              background: 'none',
              border: 'none',
              padding: 0,
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            {t(design.versionCount === 1 ? 'designs.versionOne' : 'designs.versionMany', { n: design.versionCount })} {expanded ? '▲' : '▼'}
          </button>
          <span style={{ fontSize: 11, color: 'var(--chrome-text-faint)' }}>
            {relativeDate(design.updatedAt)}
          </span>
        </div>
        {/* The creator; a design whose creator was deleted (O7) stays in the company as "by removed user" */}
        {design.createdBy !== undefined && (
          <div data-testid="design-created-by" style={{ fontSize: 11, color: 'var(--chrome-text-faint)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {design.createdBy ? t('designs.createdBy', { name: design.createdBy.username }) : t('designs.createdByRemoved')}
          </div>
        )}
      </div>

      {expanded && (
        <div style={{
          borderTop: '1px solid var(--chrome-border)',
          paddingTop: 8,
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
        }}>
          {versionsLoading && <p style={{ fontSize: 11, color: 'var(--chrome-text-faint)' }}>{t('designs.loading')}</p>}
          {versions.map(v => (
            <div key={v.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 11, color: 'var(--chrome-text-muted)' }}>
                v{v.versionNumber} · {relativeDate(v.createdAt)}
              </span>
              <button
                onClick={() => onLoadVersion(v.versionNumber)}
                style={{
                  fontSize: 11,
                  color: 'var(--accent)',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  padding: 0,
                }}
              >
                {t('designs.load')}
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Two lines, so the three buttons never leave a narrow card: open on top; duplicate and the bin below */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 'auto' }} data-testid="design-actions">
        <button
          onClick={onOpen}
          className="chrome-btn chrome-btn-primary"
          style={{ justifyContent: 'center', fontSize: 12 }}
        >
          {t('designs.openLatest')}
        </button>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            onClick={onDuplicate}
            className="chrome-btn chrome-btn-ghost"
            title={t('designs.duplicateTitle')}
            data-testid="design-duplicate"
            style={{ flex: 1, minWidth: 0, justifyContent: 'center', fontSize: 12, padding: '4px 10px' }}
          >
            {t('designs.duplicate')}
          </button>
          {/* The server refuses it to the others: only who created it or an administrator sees the button */}
          {canDelete && (
            <button
              onClick={onDelete}
              className="chrome-btn chrome-btn-danger"
              data-testid="design-delete"
              title={t('designs.deleteTitle')}
              aria-label={t('designs.deleteTitle')}
              style={{ padding: '4px 8px' }}
            >
              <TrashIcon />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function MyDesignsPage({ onBack }: Props) {
  const t = useT();
  const { designs, designsTotal, fetchDesigns, loadMoreDesigns, deleteDesign, renameDesign, loadVersion, error } = useDesignsStore();
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const me = useAccountStore(s => s.me);
  const [busyId, setBusyId] = useState<number | null>(null);

  // The search is done by the server, in all the designs of the company (300 ms after the last key)
  useEffect(() => {
    const timer = setTimeout(() => {
      setLoading(true);
      fetchDesigns(search).finally(() => setLoading(false));
    }, search ? 300 : 0);
    return () => clearTimeout(timer);
  }, [search, fetchDesigns]);

  const handleDuplicate = async (design: DesignSummary) => {
    setBusyId(design.id);
    try {
      const name = await useDesignsStore.getState().duplicateDesign(design.id, design.name);
      toast.success(t('designs.duplicated', { name }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('designs.copyFailed'));
    } finally { setBusyId(null); }
  };

  const handleLoadMore = async () => {
    setLoadingMore(true);
    try { await loadMoreDesigns(); } finally { setLoadingMore(false); }
  };

  const handleOpen = async (design: DesignSummary) => {
    if (!(await confirmDiscardChanges())) return;
    setOpeningId(design.id);
    try {
      const { items } = await apiListVersions(design.id, 1, 0);
      if (items.length === 0) return;
      await loadVersion(design.id, items[0].versionNumber);
      onBack();
    } finally { setOpeningId(null); }
  };

  const handleLoadVersion = async (design: DesignSummary, versionNumber: number) => {
    if (!(await confirmDiscardChanges())) return;
    setOpeningId(design.id);
    try { await loadVersion(design.id, versionNumber); onBack(); }
    finally { setOpeningId(null); }
  };

  const handleDelete = async (design: DesignSummary) => {
    const ok = await askConfirm({
      title: t('designs.deleteTitle'),
      message: t('designs.deleteConfirm', { name: design.name }),
      confirmLabel: t('dialog.delete'),
      danger: true,
    });
    if (!ok) return;
    await deleteDesign(design.id);
  };

  const searching = search.trim() !== '';
  const filtered = designs;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: 'var(--chrome-bg)' }}>
      {/* Top bar */}
      <div style={{
        height: 44,
        background: 'var(--chrome-surface)',
        borderBottom: '1px solid var(--chrome-border)',
        display: 'flex',
        alignItems: 'center',
        padding: '0 16px',
        gap: 12,
        flexShrink: 0,
      }}>
        <button
          onClick={onBack}
          className="chrome-btn chrome-btn-ghost"
          style={{ gap: 6, fontSize: 12 }}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M9 2L4 7l5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          {t('designs.editor')}
        </button>

        <div style={{ width: 1, height: 18, background: 'var(--chrome-border)' }} />

        <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--chrome-text)' }}>{t('sidebar.myDesigns')}</span>

        <div style={{ flex: 1 }} />

        <button
          className="chrome-btn chrome-btn-ghost"
          onClick={async () => { if (await requestNewLabel()) onBack(); }}
          title={t('toolbar.newLabelTitle')}
          data-testid="designs-new-label"
          style={{ fontSize: 12 }}
        >
          {t('toolbar.newLabel')}
        </button>

        <div style={{ position: 'relative' }}>
          <svg
            width="13" height="13" viewBox="0 0 13 13" fill="none"
            style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', color: 'var(--chrome-text-faint)', pointerEvents: 'none' }}
          >
            <circle cx="5.5" cy="5.5" r="3.5" stroke="currentColor" strokeWidth="1.3"/>
            <path d="M8 8l2.5 2.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
          </svg>
          <input
            type="text"
            aria-label={t('designs.search')}
            placeholder={t('designs.search')}
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="chrome-input"
            style={{ paddingLeft: 26, width: 200 }}
          />
        </div>

        <LanguageSelect />
      </div>

      {/* Content */}
      <div className="chrome-scroll" style={{ flex: 1, overflowY: 'auto', padding: 24 }}>
        {loading && (
          <p style={{ fontSize: 13, color: 'var(--chrome-text-faint)', textAlign: 'center', marginTop: 60 }}>{t('designs.loading')}</p>
        )}

        {!loading && error && (
          <p style={{ fontSize: 13, color: 'var(--status-error)', textAlign: 'center', marginTop: 60 }}>{error}</p>
        )}

        {!loading && !error && designs.length === 0 && !searching && (
          <div style={{ textAlign: 'center', marginTop: 80 }}>
            <p style={{ fontSize: 13, color: 'var(--chrome-text-faint)', lineHeight: 1.8 }}>
              {t('designs.empty1')}<br />
              {t('designs.empty2')}<br />
              {t('designs.empty3')}
            </p>
            <button onClick={onBack} className="chrome-btn chrome-btn-primary" style={{ marginTop: 16, justifyContent: 'center' }}>
              {t('designs.goEditor')}
            </button>
          </div>
        )}

        {!loading && !error && designs.length === 0 && searching && (
          <p style={{ fontSize: 13, color: 'var(--chrome-text-faint)', textAlign: 'center', marginTop: 60 }}>
            {t('designs.noMatch', { search })}
          </p>
        )}

        {!loading && filtered.length > 0 && (
          <>
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
              gap: 12,
            }}>
              {filtered.map(design => (
                <DesignCard
                  key={design.id}
                  design={design}
                  onOpen={() => handleOpen(design)}
                  onDelete={() => handleDelete(design)}
                  onDuplicate={() => { if (busyId === null) void handleDuplicate(design); }}
                  canDelete={canDeleteDesign(me, design)}
                  onLoadVersion={vn => handleLoadVersion(design, vn)}
                  onRename={newName => renameDesign(design.id, newName)}
                />
              ))}
            </div>

            {(
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, marginTop: 24 }}>
                <p style={{ fontSize: 11, color: 'var(--chrome-text-faint)' }}>
                  {t('designs.showing', { n: designs.length, total: designsTotal })}
                </p>
                {designs.length < designsTotal && (
                  <button
                    onClick={handleLoadMore}
                    disabled={loadingMore}
                    className="chrome-btn chrome-btn-ghost"
                    style={{ opacity: loadingMore ? 0.5 : 1 }}
                  >
                    {loadingMore ? t('designs.loading') : t('designs.loadMore')}
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {openingId !== null && (
        <div className="modal-overlay">
          <p style={{ fontSize: 13, color: 'var(--chrome-text)', background: 'var(--chrome-elevated)', padding: '10px 20px', borderRadius: 8, border: '1px solid var(--chrome-border)' }}>
            {t('designs.opening')}
          </p>
        </div>
      )}
    </div>
  );
}
