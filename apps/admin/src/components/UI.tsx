import React, { useRef, useState } from 'react';
import { UploadCloud, X } from 'lucide-react';
import { formatBytes } from '../lib/format';

export type PillTone = 'mint' | 'rose' | 'champagne' | 'sky' | 'danger' | 'neutral';

export function StatusPill({
  label,
  tone = 'neutral',
  dot = false,
}: {
  label: string;
  tone?: PillTone;
  dot?: boolean;
}) {
  return (
    <span className={`pill pill-${tone}`}>
      {dot && <span className="pill-dot" />}
      {label}
    </span>
  );
}

export function ToggleSwitch({
  checked,
  onChange,
  label,
  description,
  tone = 'rose',
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  tone?: 'rose' | 'mint' | 'champagne' | 'danger';
}) {
  return (
    <label className="toggle-row">
      <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{label}</span>
        {description && (
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.35 }}>
            {description}
          </span>
        )}
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-checked={checked}
        className="toggle-input"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className={`toggle-track ${tone}`}>
        <span className="toggle-thumb" />
      </span>
    </label>
  );
}

export function KpiCard({
  label,
  value,
  meta,
  icon,
  accent = 'rose',
}: {
  label: string;
  value: string | number;
  meta?: string;
  icon: React.ReactNode;
  accent?: 'rose' | 'mint' | 'champagne' | 'sky' | 'danger';
}) {
  const colorVar = `var(--accent-${accent})`;
  const softVar = `var(--accent-${accent}-soft)`;
  return (
    <div className="kpi-card">
      <div className="kpi-top">
        <span>{label}</span>
        <span className="kpi-icon" style={{ background: softVar, color: colorVar }}>
          {icon}
        </span>
      </div>
      <div className="kpi-value" style={{ color: accent === 'rose' ? 'var(--text-primary)' : colorVar }}>
        {value}
      </div>
      {meta && <div className="kpi-meta">{meta}</div>}
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="backdrop" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="row-between" style={{ marginBottom: 16 }}>
          <h3 className="card-title" style={{ fontSize: 17 }}>{title}</h3>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Drawer({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="drawer-backdrop" onMouseDown={onClose}>
      <div className="drawer" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="row-between">
          <h3 className="card-title" style={{ fontSize: 17 }}>{title}</h3>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  danger = false,
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onCancel}>
      <p style={{ margin: '0 0 22px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
        {message}
      </p>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn btn-secondary" onClick={onCancel} disabled={loading}>
          Cancel
        </button>
        <button
          className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
          onClick={onConfirm}
          disabled={loading}
        >
          {loading ? 'Working…' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function Tabs<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string; count?: number }>;
  onChange: (val: T) => void;
}) {
  return (
    <div className="tabs" role="tablist">
      {options.map((opt) => (
        <button
          key={opt.value}
          role="tab"
          aria-selected={value === opt.value}
          className={`tab-btn ${value === opt.value ? 'active' : ''}`}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
          {typeof opt.count === 'number' && (
            <span className="mono" style={{ marginLeft: 6, fontSize: 11, opacity: 0.72 }}>
              {opt.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export function FileDropzone({
  accept,
  label,
  hint,
  file,
  progress,
  onSelect,
}: {
  accept: string;
  label: string;
  hint: string;
  file: File | null;
  progress: number | null;
  onSelect: (file: File | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <div>
      <div
        className={`dropzone ${dragging ? 'dragging' : ''}`}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const dropped = e.dataTransfer.files?.[0] ?? null;
          if (dropped) onSelect(dropped);
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          style={{ display: 'none' }}
          onChange={(e) => onSelect(e.target.files?.[0] ?? null)}
        />
        <UploadCloud size={26} color="var(--accent-rose)" style={{ marginBottom: 8 }} />
        <div style={{ fontWeight: 600, marginBottom: 4 }}>
          {file ? file.name : label}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          {file ? `${formatBytes(file.size)} — click to replace` : hint}
        </div>
        {progress !== null && (
          <div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progress}%` }} />
            </div>
            <div className="mono" style={{ fontSize: 11, color: 'var(--accent-mint)', marginTop: 6 }}>
              Uploading {progress}%
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
