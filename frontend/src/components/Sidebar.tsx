import React from 'react';
import { useAccountStore } from '../store/useAccountStore';
import { isAdmin, hasDesigns, managesTokens } from '../utils/admin';
import { useDesignerStore } from '../store/useDesignerStore';
import { DesignElement, ElementType } from '../types';
import { toast } from '../store/useToastStore';
import { askConfirm } from '../store/useDialogStore';
import { LayersPanel } from './LayersPanel';
import { t as translate, useT, MessageKey } from '../i18n';
import { DEFAULT_THRESHOLD, chooseImage, imagePatch, imageSources, initialImageWidth, rasterize } from '../utils/graphic';

const PALETTE: { type: ElementType; label: MessageKey; icon: React.ReactNode; fields?: Partial<DesignElement> }[] = [
  {
    type: 'text',
    label: 'element.text',
    icon: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <path d="M3 3h10M8 3v10M5 13h6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
      </svg>
    ),
  },
  {
    type: 'barcode128',
    label: 'element.barcode128',
    icon: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <rect x="2" y="3" width="1.5" height="10" fill="currentColor"/>
        <rect x="5" y="3" width="1" height="10" fill="currentColor"/>
        <rect x="7.5" y="3" width="2" height="10" fill="currentColor"/>
        <rect x="11" y="3" width="1" height="10" fill="currentColor"/>
        <rect x="13" y="3" width="1.5" height="10" fill="currentColor"/>
      </svg>
    ),
  },
  {
    type: 'barcodeI2of5',
    label: 'element.barcodeI2of5',
    icon: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <rect x="2" y="3" width="1" height="10" fill="currentColor"/>
        <rect x="4" y="3" width="2.5" height="10" fill="currentColor"/>
        <rect x="7.5" y="3" width="1" height="10" fill="currentColor"/>
        <rect x="9.5" y="3" width="2.5" height="10" fill="currentColor"/>
        <rect x="13" y="3" width="1" height="10" fill="currentColor"/>
      </svg>
    ),
  },
  {
    type: 'barcode1d',
    label: 'element.barcode1d',
    icon: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <rect x="2" y="3" width="1" height="10" fill="currentColor"/>
        <rect x="4" y="3" width="1" height="10" fill="currentColor"/>
        <rect x="6" y="3" width="2" height="10" fill="currentColor"/>
        <rect x="9" y="3" width="1" height="10" fill="currentColor"/>
        <rect x="11" y="3" width="2" height="10" fill="currentColor"/>
        <rect x="14" y="3" width="1" height="10" fill="currentColor"/>
      </svg>
    ),
  },
  {
    type: 'pdf417',
    label: 'element.pdf417',
    icon: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <rect x="1.5" y="3" width="13" height="10" stroke="currentColor" strokeWidth="1.2"/>
        <path d="M3 5h4M9 5h4M3 7h2M6 7h5M12 7h1M3 9h5M10 9h3M3 11h3M8 11h5" stroke="currentColor" strokeWidth="1"/>
      </svg>
    ),
  },
  {
    type: 'aztec',
    label: 'element.aztec',
    icon: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <rect x="2.5" y="2.5" width="11" height="11" stroke="currentColor" strokeWidth="1.2"/>
        <rect x="5" y="5" width="6" height="6" stroke="currentColor" strokeWidth="1.2"/>
        <rect x="7" y="7" width="2" height="2" fill="currentColor"/>
      </svg>
    ),
  },
  {
    type: 'qrcode',
    label: 'element.qrcode',
    icon: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <rect x="2" y="2" width="5" height="5" rx="0.5" stroke="currentColor" strokeWidth="1.3"/>
        <rect x="3.5" y="3.5" width="2" height="2" fill="currentColor"/>
        <rect x="9" y="2" width="5" height="5" rx="0.5" stroke="currentColor" strokeWidth="1.3"/>
        <rect x="10.5" y="3.5" width="2" height="2" fill="currentColor"/>
        <rect x="2" y="9" width="5" height="5" rx="0.5" stroke="currentColor" strokeWidth="1.3"/>
        <rect x="3.5" y="10.5" width="2" height="2" fill="currentColor"/>
        <rect x="9" y="9" width="2" height="2" fill="currentColor"/>
        <rect x="12" y="9" width="2" height="2" fill="currentColor"/>
        <rect x="9" y="12" width="2" height="2" fill="currentColor"/>
        <rect x="12" y="12" width="2" height="2" fill="currentColor"/>
      </svg>
    ),
  },
  {
    type: 'datamatrix',
    label: 'element.datamatrix',
    icon: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <path d="M2.5 2.5v11h11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M5 2.5h1.5M8.5 2.5H10M12.5 2.5h1M13.5 5v1.5M13.5 9V10.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
        <rect x="5.5" y="6" width="2" height="2" fill="currentColor"/>
        <rect x="9" y="8" width="2" height="2" fill="currentColor"/>
        <rect x="6.5" y="10" width="1.8" height="1.8" fill="currentColor"/>
      </svg>
    ),
  },
  {
    type: 'rect',
    label: 'element.rect',
    icon: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <rect x="2" y="4" width="12" height="8" rx="0.5" stroke="currentColor" strokeWidth="1.5"/>
      </svg>
    ),
  },
  {
    type: 'line',
    label: 'element.line',
    icon: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <path d="M2 8h12" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
      </svg>
    ),
  },
  {
    type: 'ellipse',
    label: 'element.ellipse',
    icon: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <ellipse cx="8" cy="8" rx="6" ry="4" stroke="currentColor" strokeWidth="1.5"/>
      </svg>
    ),
  },
  {
    type: 'ellipse',
    label: 'element.circle',
    fields: { width: 100, height: 100 },
    icon: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.5"/>
      </svg>
    ),
  },
  {
    type: 'diagonal',
    label: 'element.diagonal',
    icon: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <path d="M3 13L13 3" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
      </svg>
    ),
  },
  {
    type: 'table',
    label: 'element.table',
    icon: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <rect x="2" y="3" width="12" height="10" rx="0.5" stroke="currentColor" strokeWidth="1.4"/>
        <path d="M2 6.5h12M2 9.75h12M6 3v10M10 3v10" stroke="currentColor" strokeWidth="1.2"/>
      </svg>
    ),
  },
  {
    type: 'image',
    label: 'element.image',
    icon: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <rect x="2" y="3" width="12" height="10" rx="1" stroke="currentColor" strokeWidth="1.3"/>
        <circle cx="5.5" cy="6.5" r="1.2" fill="currentColor"/>
        <path d="M2.5 12l3.5-3.5 2.5 2.5 2-2 3 3" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
      </svg>
    ),
  },
];

interface Props {
  onNavigateToMyDesigns(): void;
  onNavigateToTemplates(): void;
  onNavigateToTokens(): void;
  onNavigateToHelp(): void;
  onNavigateToAdmin(): void;
}

export function Sidebar({ onNavigateToMyDesigns, onNavigateToTemplates, onNavigateToTokens, onNavigateToHelp, onNavigateToAdmin }: Props) {
  const { addElement, activeTab, elements, clearAll, labelWidth, labelHeight } = useDesignerStore();
  const role = useAccountStore(s => s.me?.role);
  const t = useT();

  const handleClearAll = async () => {
    const ok = await askConfirm({
      title: t('sidebar.clearDialogTitle'),
      message: t('sidebar.clearConfirm'),
      confirmLabel: t('sidebar.clearAction'),
      danger: true,
    });
    if (ok) clearAll();
  };

  // A picture (e.g. a logo) becomes a black and white ^GFA image
  const handleAdd = async (type: ElementType, fields?: Partial<DesignElement>) => {
    if (type === 'table') {
      // A page holds one table; the other page can have its own
      if (!useDesignerStore.getState().addTable(50, 50)) toast.error(translate('table.onePerPage'));
      return;
    }
    if (type !== 'image') {
      addElement(type, 50, 50, fields);
      return;
    }
    try {
      const image = await chooseImage();
      if (!image) return;
      const source = { image, threshold: DEFAULT_THRESHOLD };
      const bitmap = rasterize(source, initialImageWidth(image, labelWidth, labelHeight));
      const id = addElement('image', 50, 50, imagePatch(bitmap));
      imageSources.set(id, source);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : translate('sidebar.pictureError'));
    }
  };

  return (
    <div style={{
      width: 152,
      background: 'var(--chrome-surface)',
      borderRight: '1px solid var(--chrome-border)',
      display: 'flex',
      flexDirection: 'column',
      padding: '12px 8px',
      gap: 2,
      flexShrink: 0,
      userSelect: 'none',
      overflowY: 'auto',
    }}>
      {activeTab !== 'code' && (
        <>
          <span className="panel-label" style={{ padding: '0 6px', marginBottom: 6 }}>{t('sidebar.elements')}</span>

          {PALETTE.map(({ type, label, icon, fields }) => (
            <button
              key={label}
              onClick={() => handleAdd(type, fields)}
              title={t('sidebar.add', { name: t(label) })}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '7px 10px',
                borderRadius: 6,
                border: '1px solid transparent',
                background: 'transparent',
                color: 'var(--chrome-text-muted)',
                fontSize: 12,
                fontWeight: 500,
                fontFamily: 'inherit',
                cursor: 'pointer',
                textAlign: 'left',
                transition: 'background 0.1s, color 0.1s',
                width: '100%',
              }}
              onMouseEnter={e => {
                (e.currentTarget as HTMLButtonElement).style.background = 'var(--chrome-elevated)';
                (e.currentTarget as HTMLButtonElement).style.color = 'var(--chrome-text)';
                (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--chrome-border)';
              }}
              onMouseLeave={e => {
                (e.currentTarget as HTMLButtonElement).style.background = 'transparent';
                (e.currentTarget as HTMLButtonElement).style.color = 'var(--chrome-text-muted)';
                (e.currentTarget as HTMLButtonElement).style.borderColor = 'transparent';
              }}
            >
              <span style={{ width: 18, height: 18, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                {icon}
              </span>
              {t(label)}
            </button>
          ))}

          {elements.length > 0 && (
            <>
              <div style={{ height: 1, background: 'var(--chrome-border)', margin: '8px 6px 4px' }} />
              <button
                onClick={handleClearAll}
                title={t('sidebar.clearDialogTitle')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '7px 10px',
                  borderRadius: 6,
                  border: '1px solid transparent',
                  background: 'transparent',
                  color: 'var(--status-error)',
                  fontSize: 12,
                  fontWeight: 500,
                  fontFamily: 'inherit',
                  cursor: 'pointer',
                  width: '100%',
                  opacity: 0.7,
                  transition: 'opacity 0.1s, background 0.1s',
                }}
                onMouseEnter={e => {
                  (e.currentTarget as HTMLButtonElement).style.opacity = '1';
                  (e.currentTarget as HTMLButtonElement).style.background = 'var(--status-error-subtle)';
                }}
                onMouseLeave={e => {
                  (e.currentTarget as HTMLButtonElement).style.opacity = '0.7';
                  (e.currentTarget as HTMLButtonElement).style.background = 'transparent';
                }}
              >
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <path d="M2 3.5h10M5.5 3.5V2h3v1.5M5.5 6v5M8.5 6v5M3.5 3.5l.5 8h6l.5-8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                {t('sidebar.clear')}
              </button>
            </>
          )}
        </>
      )}

      {activeTab !== 'code' ? <LayersPanel /> : <div style={{ flex: 1 }} />}

      <div style={{ height: 1, background: 'var(--chrome-border)', margin: '4px 6px 8px' }} />
      <button
        onClick={onNavigateToTemplates}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '7px 10px',
          borderRadius: 6,
          border: '1px solid transparent',
          background: 'transparent',
          color: 'var(--chrome-text-muted)',
          fontSize: 12,
          fontWeight: 500,
          fontFamily: 'inherit',
          cursor: 'pointer',
          width: '100%',
          transition: 'background 0.1s, color 0.1s',
        }}
        onMouseEnter={e => {
          (e.currentTarget as HTMLButtonElement).style.background = 'var(--chrome-elevated)';
          (e.currentTarget as HTMLButtonElement).style.color = 'var(--chrome-text)';
        }}
        onMouseLeave={e => {
          (e.currentTarget as HTMLButtonElement).style.background = 'transparent';
          (e.currentTarget as HTMLButtonElement).style.color = 'var(--chrome-text-muted)';
        }}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <rect x="2" y="2" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.3"/>
          <rect x="9" y="2" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.3"/>
          <rect x="2" y="9" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.3"/>
          <rect x="9" y="9" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.3"/>
        </svg>
        {t('sidebar.templates')}
      </button>
      {/* The integration tokens are the company's and only its administrators manage them (Fase 06) */}
      {managesTokens(role) && (
      <button
        onClick={onNavigateToTokens}
        data-testid="sidebar-tokens"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '7px 10px',
          borderRadius: 6,
          border: '1px solid transparent',
          background: 'transparent',
          color: 'var(--chrome-text-muted)',
          fontSize: 12,
          fontWeight: 500,
          fontFamily: 'inherit',
          cursor: 'pointer',
          width: '100%',
          transition: 'background 0.1s, color 0.1s',
        }}
        onMouseEnter={e => {
          (e.currentTarget as HTMLButtonElement).style.background = 'var(--chrome-elevated)';
          (e.currentTarget as HTMLButtonElement).style.color = 'var(--chrome-text)';
        }}
        onMouseLeave={e => {
          (e.currentTarget as HTMLButtonElement).style.background = 'transparent';
          (e.currentTarget as HTMLButtonElement).style.color = 'var(--chrome-text-muted)';
        }}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <circle cx="5.5" cy="10.5" r="2.5" stroke="currentColor" strokeWidth="1.3"/>
          <path d="M7.5 8.5L13 3m-2 0l2 2m-3-1l1.5 1.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        {t('sidebar.tokens')}
      </button>
      )}
      {isAdmin(role) && (
        <button
          onClick={onNavigateToAdmin}
          data-testid="sidebar-admin"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '7px 10px',
            borderRadius: 6,
            border: '1px solid transparent',
            background: 'transparent',
            color: 'var(--chrome-text-muted)',
            fontSize: 12,
            fontWeight: 500,
            fontFamily: 'inherit',
            cursor: 'pointer',
            width: '100%',
            transition: 'background 0.1s, color 0.1s',
          }}
          onMouseEnter={e => {
            (e.currentTarget as HTMLButtonElement).style.background = 'var(--chrome-elevated)';
            (e.currentTarget as HTMLButtonElement).style.color = 'var(--chrome-text)';
          }}
          onMouseLeave={e => {
            (e.currentTarget as HTMLButtonElement).style.background = 'transparent';
            (e.currentTarget as HTMLButtonElement).style.color = 'var(--chrome-text-muted)';
          }}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <circle cx="6" cy="5.5" r="2.3" stroke="currentColor" strokeWidth="1.3"/>
            <path d="M2 13c0-2.2 1.8-3.6 4-3.6s4 1.4 4 3.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
            <circle cx="11.5" cy="6" r="1.8" stroke="currentColor" strokeWidth="1.2"/>
            <path d="M11 9.6c1.8 0 3 1.1 3 2.9" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
          </svg>
          {role === 'platform_admin' ? t('templateEdit.back') : t('sidebar.users')}
        </button>
      )}
      {hasDesigns(role) && (
      <button
        onClick={onNavigateToMyDesigns}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '7px 10px',
          borderRadius: 6,
          border: '1px solid transparent',
          background: 'transparent',
          color: 'var(--chrome-text-muted)',
          fontSize: 12,
          fontWeight: 500,
          fontFamily: 'inherit',
          cursor: 'pointer',
          width: '100%',
          transition: 'background 0.1s, color 0.1s',
        }}
        onMouseEnter={e => {
          (e.currentTarget as HTMLButtonElement).style.background = 'var(--chrome-elevated)';
          (e.currentTarget as HTMLButtonElement).style.color = 'var(--chrome-text)';
        }}
        onMouseLeave={e => {
          (e.currentTarget as HTMLButtonElement).style.background = 'transparent';
          (e.currentTarget as HTMLButtonElement).style.color = 'var(--chrome-text-muted)';
        }}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M2 5a1 1 0 011-1h3.5l1.5 1.5H13a1 1 0 011 1V12a1 1 0 01-1 1H3a1 1 0 01-1-1V5z" stroke="currentColor" strokeWidth="1.3"/>
        </svg>
        {t('sidebar.myDesigns')}
      </button>
      )}
      <button
        onClick={onNavigateToHelp}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '7px 8px',
          whiteSpace: 'nowrap',
          borderRadius: 6,
          border: '1px solid transparent',
          background: 'transparent',
          color: 'var(--chrome-text-muted)',
          fontSize: 12,
          fontWeight: 500,
          fontFamily: 'inherit',
          cursor: 'pointer',
          width: '100%',
          transition: 'background 0.1s, color 0.1s',
        }}
        onMouseEnter={e => {
          (e.currentTarget as HTMLButtonElement).style.background = 'var(--chrome-elevated)';
          (e.currentTarget as HTMLButtonElement).style.color = 'var(--chrome-text)';
        }}
        onMouseLeave={e => {
          (e.currentTarget as HTMLButtonElement).style.background = 'transparent';
          (e.currentTarget as HTMLButtonElement).style.color = 'var(--chrome-text-muted)';
        }}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.3"/>
          <path d="M6.2 6.2a1.9 1.9 0 113 1.5c-.7.5-1.2.8-1.2 1.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
          <circle cx="8" cy="11.4" r="0.8" fill="currentColor"/>
        </svg>
        {t('sidebar.help')}
      </button>
    </div>
  );
}
