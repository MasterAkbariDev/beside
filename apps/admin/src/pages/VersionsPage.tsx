import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  Download,
  Trash2,
  CheckCircle2,
  Layers,
  ShieldCheck,
  AlertTriangle,
  Sparkles,
  Terminal,
  Lock,
  Smartphone,
} from 'lucide-react';
import {
  apiFetch,
  AppVersionRow,
  OtaBundleInfo,
  OtaManifest,
  uploadWithProgress,
} from '../lib/api';
import { copyToClipboard, formatBytes, formatDateTime, shortSha } from '../lib/format';
import { ConfirmDialog, FileDropzone, StatusPill, Tabs, ToggleSwitch } from '../components/UI';
import { DataTable, Column } from '../components/DataTable';
import { useToast } from '../components/Toast';

function bumpPatch(ver: string): string {
  const base = (ver || '').trim().split('-')[0];
  const parts = base.split('.').map((n) => parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return '1.0.1';
  return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
}

function nextOtaVersionForApk(apkVer: string, currentManifest: OtaManifest | null): string {
  const base = (apkVer || '').trim().split('-')[0] || '1.0.0';
  const prefix = `${base}-ota.`;
  if (currentManifest && currentManifest.version.startsWith(prefix)) {
    const n = parseInt(currentManifest.version.slice(prefix.length), 10);
    if (!Number.isNaN(n) && n >= 1) return `${prefix}${n + 1}`;
  }
  return `${prefix}1`;
}

export function VersionsPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'apk' | 'ota'>('apk');

  // APK state (auto-synced from latest published version)
  const [apkFile, setApkFile] = useState<File | null>(null);
  const [apkProgress, setApkProgress] = useState<number | null>(null);
  const [version, setVersion] = useState('');
  const [versionCode, setVersionCode] = useState('');
  const [downloadUrl, setDownloadUrl] = useState('');
  const [releaseNotes, setReleaseNotes] = useState('');
  const [isForced, setIsForced] = useState(false);
  const [notifyUsers, setNotifyUsers] = useState(true);
  const apkInitRef = useRef(false);

  // OTA state (auto-matched to latest APK runtime)
  const [otaFile, setOtaFile] = useState<File | null>(null);
  const [otaProgress, setOtaProgress] = useState<number | null>(null);
  const [otaVersion, setOtaVersion] = useState('');
  const [overrideRuntime, setOverrideRuntime] = useState(false);
  const [customOtaRuntime, setCustomOtaRuntime] = useState('');
  const [otaNotes, setOtaNotes] = useState('');
  const [otaMandatory, setOtaMandatory] = useState(false);
  const otaInitRef = useRef(false);

  const [confirmDelete, setConfirmDelete] = useState<
    | { kind: 'version'; id: number; label: string }
    | { kind: 'ota-clear'; label: string }
    | { kind: 'ota-bundle'; name: string; label: string }
    | null
  >(null);

  const versionsQ = useQuery({
    queryKey: ['admin-versions'],
    queryFn: () =>
      apiFetch<{
        versions: AppVersionRow[];
        latestApkVersion?: string;
        latestApkVersionCode?: number;
        latestRuntimeVersion?: string;
        apk: { exists: boolean; sizeBytes: number; modifiedAt: string; sha256: string; defaultUrl: string };
      }>('/versions'),
  });

  const otaQ = useQuery({
    queryKey: ['admin-ota'],
    queryFn: () =>
      apiFetch<{
        manifest: OtaManifest | null;
        bundles: OtaBundleInfo[];
        latestApkVersion?: string;
        latestApkVersionCode?: number;
        latestRuntimeVersion?: string;
        suggestedOtaVersion?: string;
      }>('/ota'),
  });

  const latestApkVersion = versionsQ.data?.latestApkVersion || versionsQ.data?.versions?.[0]?.version || '';
  const latestApkCode = versionsQ.data?.latestApkVersionCode || versionsQ.data?.versions?.[0]?.versionCode || 0;
  const latestRuntime =
    versionsQ.data?.latestRuntimeVersion ||
    otaQ.data?.latestRuntimeVersion ||
    (latestApkVersion && latestApkCode > 0 ? `${latestApkVersion}-native.${latestApkCode}` : '');
  const suggestedApkVersion = latestApkVersion ? bumpPatch(latestApkVersion) : '1.0.0';
  const suggestedApkCode = latestApkCode > 0 ? String(latestApkCode + 1) : '';
  const manifest = otaQ.data?.manifest ?? null;
  const suggestedOtaVersion =
    otaQ.data?.suggestedOtaVersion || nextOtaVersionForApk(latestApkVersion, manifest);
  const apkInfo = versionsQ.data?.apk;

  const computedNewApkRuntime =
    version.trim() && parseInt(versionCode, 10) > 0
      ? `${version.trim()}-native.${parseInt(versionCode, 10)}`
      : '';

  const effectiveOtaRuntime = overrideRuntime
    ? customOtaRuntime.trim()
    : latestRuntime || customOtaRuntime.trim();

  useEffect(() => {
    if (!versionsQ.data || apkInitRef.current) return;
    apkInitRef.current = true;
    setVersion(suggestedApkVersion);
    if (suggestedApkCode) setVersionCode(suggestedApkCode);
    if (!downloadUrl && versionsQ.data.apk.defaultUrl) {
      setDownloadUrl(versionsQ.data.apk.defaultUrl);
    }
  }, [versionsQ.data, suggestedApkVersion, suggestedApkCode, downloadUrl]);

  useEffect(() => {
    if (!versionsQ.data || !otaQ.data || otaInitRef.current) return;
    otaInitRef.current = true;
    setOtaVersion(suggestedOtaVersion);
    if (latestRuntime) {
      setCustomOtaRuntime(latestRuntime);
      setOverrideRuntime(false);
    } else if (manifest?.runtimeVersion) {
      setCustomOtaRuntime(manifest.runtimeVersion);
      setOverrideRuntime(true);
    } else {
      setOverrideRuntime(true);
    }
  }, [versionsQ.data, otaQ.data, suggestedOtaVersion, latestRuntime, manifest]);

  const runtimeMatchesApk = Boolean(
    manifest &&
      latestApkVersion &&
      ((latestRuntime && manifest.runtimeVersion === latestRuntime) ||
        manifest.runtimeVersion.startsWith(`${latestApkVersion}-native.`)),
  );

  const uploadApk = async () => {
    if (!apkFile) return;
    setApkProgress(0);
    try {
      const fd = new FormData();
      fd.append('apk', apkFile);
      const res = await uploadWithProgress<{ sizeBytes: number; sha256: string; defaultUrl: string }>(
        '/apk/upload',
        fd,
        setApkProgress,
      );
      toast.push(`APK uploaded (${formatBytes(res.sizeBytes)})`);
      if (!downloadUrl) setDownloadUrl(res.defaultUrl);
      setApkFile(null);
      qc.invalidateQueries({ queryKey: ['admin-versions'] });
      qc.invalidateQueries({ queryKey: ['admin-overview'] });
    } catch (e) {
      toast.push(e instanceof Error ? e.message : 'APK upload failed', 'error');
    } finally {
      setApkProgress(null);
    }
  };

  const publishVerMut = useMutation({
    mutationFn: () => {
      const parsedCode = parseInt(versionCode, 10);
      return apiFetch('/versions', {
        method: 'POST',
        body: JSON.stringify({
          version: version.trim(),
          versionCode: !Number.isNaN(parsedCode) && parsedCode > 0 ? parsedCode : 0,
          runtimeVersion: computedNewApkRuntime,
          downloadUrl: downloadUrl || apkInfo?.defaultUrl || '',
          releaseNotes,
          isForced,
          notifyUsers,
          sha256: apkInfo?.sha256 || '',
          sizeBytes: apkInfo?.sizeBytes || 0,
        }),
      });
    },
    onSuccess: () => {
      toast.push(
        notifyUsers
          ? `Published APK v${version} & notified connected users`
          : `Published APK v${version} silently`,
      );
      const nextCode = parseInt(versionCode, 10);
      setVersion(bumpPatch(version));
      if (!Number.isNaN(nextCode) && nextCode > 0) setVersionCode(String(nextCode + 1));
      setReleaseNotes('');
      otaInitRef.current = false;
      qc.invalidateQueries({ queryKey: ['admin-versions'] });
      qc.invalidateQueries({ queryKey: ['admin-ota'] });
      qc.invalidateQueries({ queryKey: ['admin-overview'] });
    },
    onError: (e: Error) => toast.push(e.message, 'error'),
  });

  const publishOta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otaFile) {
      toast.push('Select an OTA bundle file first', 'error');
      return;
    }
    if (!effectiveOtaRuntime) {
      toast.push('Set a build code on the latest APK or turn on override to specify the target runtime.', 'error');
      return;
    }
    setOtaProgress(0);
    try {
      const fd = new FormData();
      fd.append('bundle', otaFile);
      fd.append('version', otaVersion.trim());
      fd.append('runtimeVersion', effectiveOtaRuntime);
      fd.append('releaseNotes', otaNotes);
      fd.append('isMandatory', otaMandatory ? 'true' : 'false');
      await uploadWithProgress('/ota/publish', fd, setOtaProgress);
      toast.push(`Published OTA v${otaVersion} (matched to ${effectiveOtaRuntime})`);
      setOtaVersion(
        nextOtaVersionForApk(latestApkVersion, {
          version: otaVersion.trim(),
          runtimeVersion: effectiveOtaRuntime,
          sha256: '',
          sizeBytes: 0,
          bundlePath: '',
          releaseNotes: '',
          isMandatory: otaMandatory,
          createdAt: '',
        }),
      );
      setOtaFile(null);
      setOtaNotes('');
      qc.invalidateQueries({ queryKey: ['admin-ota'] });
      qc.invalidateQueries({ queryKey: ['admin-overview'] });
    } catch (err) {
      toast.push(err instanceof Error ? err.message : 'OTA publish failed', 'error');
    } finally {
      setOtaProgress(null);
    }
  };

  const deleteMut = useMutation({
    mutationFn: async () => {
      if (!confirmDelete) return;
      if (confirmDelete.kind === 'version') {
        await apiFetch(`/versions/${confirmDelete.id}`, { method: 'DELETE' });
      } else if (confirmDelete.kind === 'ota-clear') {
        await apiFetch('/ota', { method: 'DELETE' });
      } else {
        await apiFetch(`/ota/bundles/${encodeURIComponent(confirmDelete.name)}`, { method: 'DELETE' });
      }
    },
    onSuccess: () => {
      toast.push('Deleted successfully');
      setConfirmDelete(null);
      qc.invalidateQueries({ queryKey: ['admin-versions'] });
      qc.invalidateQueries({ queryKey: ['admin-ota'] });
      qc.invalidateQueries({ queryKey: ['admin-overview'] });
    },
    onError: (e: Error) => toast.push(e.message, 'error'),
  });

  const versionCols: Column<AppVersionRow>[] = [
    {
      key: 'version',
      label: 'Version',
      sortValue: (v) => v.version,
      render: (v) => (
        <div className="row" style={{ gap: 8 }}>
          <span className="mono" style={{ fontWeight: 600 }}>v{v.version}</span>
          {v.versionCode ? (
            <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              code {v.versionCode}
            </span>
          ) : null}
          {v.version === latestApkVersion && <StatusPill label="Latest" tone="mint" dot />}
        </div>
      ),
    },
    {
      key: 'runtime',
      label: 'OTA Runtime',
      render: (v) =>
        v.runtimeVersion ? (
          <StatusPill label={v.runtimeVersion} tone="sky" />
        ) : (
          <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>—</span>
        ),
    },
    {
      key: 'forced',
      label: 'Type',
      sortValue: (v) => (v.isForced ? 1 : 0),
      render: (v) => <StatusPill label={v.isForced ? 'Forced' : 'Optional'} tone={v.isForced ? 'danger' : 'neutral'} />,
    },
    { key: 'notes', label: 'Release Notes', render: (v) => <span style={{ color: 'var(--text-secondary)' }}>{v.releaseNotes}</span> },
    { key: 'createdAt', label: 'Published', sortValue: (v) => v.createdAt, render: (v) => <span className="mono" style={{ fontSize: 12 }}>{formatDateTime(v.createdAt)}</span> },
    {
      key: 'actions',
      label: 'Actions',
      render: (v) => (
        <button className="btn btn-danger btn-sm" onClick={() => setConfirmDelete({ kind: 'version', id: v.id, label: `v${v.version}` })}>
          <Trash2 size={13} /> Delete
        </button>
      ),
    },
  ];

  const bundleCols: Column<OtaBundleInfo & { id: string }>[] = [
    {
      key: 'name',
      label: 'Bundle',
      sortValue: (b) => b.name,
      render: (b) => (
        <div className="row" style={{ gap: 8 }}>
          <span className="mono">{b.name}</span>
          {b.active && <StatusPill label="Active" tone="mint" dot />}
        </div>
      ),
    },
    { key: 'size', label: 'Size', sortValue: (b) => b.sizeBytes, render: (b) => <span className="mono">{formatBytes(b.sizeBytes)}</span> },
    { key: 'sha', label: 'SHA-256', render: (b) => <span className="mono" style={{ fontSize: 12 }}>{shortSha(b.sha256)}</span> },
    { key: 'modifiedAt', label: 'Uploaded', sortValue: (b) => b.modifiedAt, render: (b) => <span className="mono" style={{ fontSize: 12 }}>{formatDateTime(b.modifiedAt)}</span> },
    {
      key: 'actions',
      label: 'Actions',
      render: (b) => (
        <button className="btn btn-danger btn-sm" onClick={() => setConfirmDelete({ kind: 'ota-bundle', name: b.name, label: b.name })}>
          <Trash2 size={13} /> Delete
        </button>
      ),
    },
  ];

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">APK &amp; OTA Releases</h1>
          <p className="page-desc">
            APK defines the Android shell version. OTA bundles auto-attach to the latest APK as <span className="mono">&lt;apk&gt;-ota.&lt;n&gt;</span>.
          </p>
        </div>
        <Tabs
          value={tab}
          onChange={setTab}
          options={[
            { value: 'apk', label: 'APK Releases', count: versionsQ.data?.versions.length },
            { value: 'ota', label: 'OTA Bundles', count: otaQ.data?.bundles.length },
          ]}
        />
      </div>

      {/* Unified APK ↔ OTA Status & Decision Guide */}
      <div className="compat-grid">
        <div>
          <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: 4 }}>
            Latest APK
          </div>
          <div className="row" style={{ gap: 8 }}>
            <Smartphone size={16} color="var(--accent-rose)" />
            <span className="mono" style={{ fontSize: 18, fontWeight: 700 }}>
              {latestApkVersion ? `v${latestApkVersion}` : 'None'}
            </span>
            {latestApkCode > 0 && <StatusPill label={`code ${latestApkCode}`} tone="neutral" />}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
            Next APK: <span className="mono" style={{ color: 'var(--accent-rose)' }}>v{suggestedApkVersion}</span>
            {suggestedApkCode ? ` (code ${suggestedApkCode})` : ''}
          </div>
        </div>

        <div>
          <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: 4 }}>
            Active OTA Patch
          </div>
          <div className="row" style={{ gap: 8 }}>
            <Layers size={16} color="var(--accent-sky)" />
            <span className="mono" style={{ fontSize: 18, fontWeight: 700 }}>
              {manifest ? `v${manifest.version}` : 'None'}
            </span>
            {manifest && <StatusPill label={manifest.runtimeVersion} tone="sky" />}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
            Next OTA: <span className="mono" style={{ color: 'var(--accent-sky)' }}>v{suggestedOtaVersion}</span>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 6 }}>
          {manifest ? (
            runtimeMatchesApk ? (
              <div className="row" style={{ color: 'var(--accent-mint)', fontSize: 12.5, fontWeight: 600 }}>
                <ShieldCheck size={16} /> APK &amp; OTA aligned
              </div>
            ) : (
              <div className="row" style={{ color: 'var(--accent-champagne)', fontSize: 12.5, fontWeight: 600 }}>
                <AlertTriangle size={16} /> Active OTA targets a different APK
              </div>
            )
          ) : (
            <div className="row" style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>
              <Sparkles size={14} color="var(--accent-mint)" />
              JS/UI changes → OTA • Kotlin/permissions/packages → APK
            </div>
          )}
          <div className="row" style={{ gap: 6, fontSize: 11.5, color: 'var(--text-muted)' }}>
            <Terminal size={12} />
            Check before releasing:
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '2px 6px', fontSize: 11 }}
              onClick={async () => {
                const ok = await copyToClipboard('node tools/verify-ota-eligibility.mjs');
                toast.push(ok ? 'Copied verifier command' : 'Copy failed', ok ? 'success' : 'error');
              }}
            >
              <span className="mono">verify-ota-eligibility.mjs</span>
            </button>
          </div>
        </div>
      </div>

      {tab === 'apk' && (
        <>
          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Current Server Binary</h2>
                <p className="card-sub">downloads/beside-latest.apk</p>
              </div>
              <StatusPill label={apkInfo?.exists ? 'Ready' : 'Not uploaded'} tone={apkInfo?.exists ? 'mint' : 'champagne'} dot />
            </div>
            {apkInfo?.exists ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="row" style={{ gap: 20, fontSize: 13 }}>
                  <span>Published: <strong className="mono">v{latestApkVersion || '—'}</strong></span>
                  <span>Size: <strong className="mono">{formatBytes(apkInfo.sizeBytes)}</strong></span>
                  <span>Updated: <strong className="mono">{formatDateTime(apkInfo.modifiedAt)}</strong></span>
                </div>
                <div className="code-box">SHA-256: {apkInfo.sha256}</div>
                <div className="row">
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={async () => {
                      const ok = await copyToClipboard(apkInfo.defaultUrl);
                      toast.push(ok ? 'Copied download URL' : 'Copy failed', ok ? 'success' : 'error');
                    }}
                  >
                    <Copy size={13} /> Copy URL
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={async () => {
                      const ok = await copyToClipboard(apkInfo.sha256);
                      toast.push(ok ? 'Copied SHA-256' : 'Copy failed', ok ? 'success' : 'error');
                    }}
                  >
                    <CheckCircle2 size={13} /> Copy SHA-256
                  </button>
                  <a className="btn btn-primary btn-sm" href={apkInfo.defaultUrl} download>
                    <Download size={13} /> Download APK
                  </a>
                </div>
              </div>
            ) : (
              <div className="empty-state">No APK file uploaded yet.</div>
            )}
          </div>

          <div className="grid-2">
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <h2 className="card-title">1. Upload APK File</h2>
                <p className="card-sub">Replaces beside-latest.apk atomically and computes SHA-256</p>
              </div>
              <FileDropzone
                accept=".apk"
                label="Drop release APK here or click to browse"
                hint="Supports up to 180 MB (.apk)"
                file={apkFile}
                progress={apkProgress}
                onSelect={setApkFile}
              />
              <button className="btn btn-primary" disabled={!apkFile || apkProgress !== null} onClick={uploadApk}>
                {apkProgress !== null ? `Uploading ${apkProgress}%` : 'Upload APK'}
              </button>
            </div>

            <form
              className="card"
              onSubmit={(e) => {
                e.preventDefault();
                publishVerMut.mutate();
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              <div>
                <h2 className="card-title">2. Publish Version Record</h2>
                <p className="card-sub">
                  Latest is <span className="mono">v{latestApkVersion || '—'}</span>
                  {latestApkCode > 0 ? ` (code ${latestApkCode})` : ''} — updates clients immediately
                </p>
              </div>

              <div className="grid-2" style={{ gap: 10 }}>
                <div className="field">
                  <label className="field-label">Next Version</label>
                  <input
                    className="input mono"
                    value={version}
                    onChange={(e) => setVersion(e.target.value)}
                    required
                    placeholder={suggestedApkVersion}
                  />
                </div>
                <div className="field">
                  <label className="field-label">Build Code (versionCode)</label>
                  <input
                    className="input mono"
                    type="number"
                    min={1}
                    value={versionCode}
                    onChange={(e) => setVersionCode(e.target.value)}
                    placeholder={suggestedApkCode || 'e.g. 6'}
                  />
                </div>
              </div>

              {computedNewApkRuntime && (
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 8 }}>
                  Future OTAs will auto-match runtime:
                  <StatusPill label={computedNewApkRuntime} tone="sky" />
                </div>
              )}

              <div className="field">
                <label className="field-label">Download URL</label>
                <input
                  className="input mono"
                  value={downloadUrl}
                  onChange={(e) => setDownloadUrl(e.target.value)}
                  placeholder={apkInfo?.defaultUrl || 'https://YOUR-DOMAIN/downloads/beside-latest.apk'}
                />
              </div>
              <div className="field">
                <label className="field-label">Release Notes</label>
                <textarea
                  className="textarea"
                  value={releaseNotes}
                  onChange={(e) => setReleaseNotes(e.target.value)}
                  required
                  placeholder="Describe what changed for users…"
                />
              </div>

              <ToggleSwitch
                checked={notifyUsers}
                onChange={setNotifyUsers}
                tone="mint"
                label="Notify users immediately"
                description="Pushes an instant update alert to open apps and background services."
              />
              <ToggleSwitch
                checked={isForced}
                onChange={setIsForced}
                tone="danger"
                label="Force update"
                description="Requires older clients to install this release before continuing."
              />

              <button className="btn btn-primary" type="submit" disabled={publishVerMut.isPending} style={{ marginTop: 4 }}>
                {publishVerMut.isPending ? 'Publishing…' : `Publish v${version || suggestedApkVersion}`}
              </button>
            </form>
          </div>

          <div className="card">
            <div className="card-header">
              <h2 className="card-title">APK Release History</h2>
            </div>
            <DataTable rows={versionsQ.data?.versions ?? []} columns={versionCols} emptyText="No version records yet." />
          </div>
        </>
      )}

      {tab === 'ota' && (
        <>
          <div className="grid-2">
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="card-header" style={{ marginBottom: 4 }}>
                <div>
                  <h2 className="card-title">Active OTA Manifest</h2>
                  <p className="card-sub">ota/manifest.json</p>
                </div>
                {manifest ? (
                  <StatusPill label={manifest.isMandatory ? 'Mandatory' : 'Active'} tone={manifest.isMandatory ? 'champagne' : 'mint'} dot />
                ) : (
                  <StatusPill label="None" tone="neutral" />
                )}
              </div>
              {manifest ? (
                <>
                  <div className="row" style={{ gap: 10 }}>
                    <Layers size={18} color="var(--accent-rose)" />
                    <span className="mono" style={{ fontSize: 20, fontWeight: 700 }}>v{manifest.version}</span>
                    <StatusPill label={manifest.runtimeVersion} tone="sky" />
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{manifest.releaseNotes}</div>
                  <div className="code-box">SHA-256: {manifest.sha256}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {formatBytes(manifest.sizeBytes)} • Published {formatDateTime(manifest.createdAt)}
                  </div>
                  <div className="row">
                    <button
                      className="btn btn-danger btn-sm"
                      onClick={() => setConfirmDelete({ kind: 'ota-clear', label: `v${manifest.version}` })}
                    >
                      <Trash2 size={13} /> Clear Active Manifest
                    </button>
                  </div>
                </>
              ) : (
                <div className="empty-state">
                  No OTA bundle active right now. Phones run the JS code bundled inside their installed APK.
                </div>
              )}

              <div
                style={{
                  marginTop: 'auto',
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border)',
                  fontSize: 12.5,
                  color: 'var(--text-secondary)',
                  lineHeight: 1.55,
                }}
              >
                <strong style={{ color: 'var(--text-primary)' }}>How versioning stays simple:</strong>
                <br />
                • Installed APK = <span className="mono">v{latestApkVersion || '1.0.3'}</span>
                <br />
                • JS-only fixes on that APK = <span className="mono">v{latestApkVersion || '1.0.3'}-ota.1</span>, <span className="mono">v{latestApkVersion || '1.0.3'}-ota.2</span>, …
                <br />
                • The <strong>target runtime</strong> is automatically pinned to <span className="mono">{latestRuntime || `${latestApkVersion || '1.0.3'}-native.<code>`}</span> so older APKs never crash loading incompatible JS.
              </div>
            </div>

            <form className="card" onSubmit={publishOta} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <h2 className="card-title">Publish OTA JS Bundle</h2>
                <p className="card-sub">
                  Auto-paired with your latest APK (<span className="mono">v{latestApkVersion || '—'}</span>)
                </p>
              </div>
              <FileDropzone
                accept=".bundle,.js,.hbc"
                label="Drop JS/Hermes bundle here"
                hint="Max 32 MB (.bundle, .hbc, .js)"
                file={otaFile}
                progress={otaProgress}
                onSelect={setOtaFile}
              />

              <div className="field">
                <label className="field-label">OTA Version (auto-follows APK)</label>
                <input
                  className="input mono"
                  value={otaVersion}
                  onChange={(e) => setOtaVersion(e.target.value)}
                  required
                  placeholder={suggestedOtaVersion}
                />
              </div>

              <div
                style={{
                  padding: '10px 13px',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div className="row" style={{ gap: 8, fontSize: 12.5 }}>
                  <Lock size={14} color={latestRuntime ? 'var(--accent-mint)' : 'var(--accent-champagne)'} />
                  <span>Target APK runtime:</span>
                </div>
                {effectiveOtaRuntime ? (
                  <StatusPill label={effectiveOtaRuntime} tone={overrideRuntime ? 'champagne' : 'mint'} />
                ) : (
                  <StatusPill label="Needs build code" tone="champagne" />
                )}
              </div>

              <ToggleSwitch
                checked={overrideRuntime}
                onChange={setOverrideRuntime}
                tone="champagne"
                label="Override target runtime (advanced)"
                description="Leave off to auto-match the latest published APK automatically."
              />

              {overrideRuntime && (
                <div className="field">
                  <label className="field-label">Custom Target Runtime</label>
                  <input
                    className="input mono"
                    value={customOtaRuntime}
                    onChange={(e) => setCustomOtaRuntime(e.target.value)}
                    required
                    placeholder={`${latestApkVersion || '1.0.0'}-native.<code>`}
                  />
                </div>
              )}

              <div className="field">
                <label className="field-label">Release Notes</label>
                <textarea
                  className="textarea"
                  value={otaNotes}
                  onChange={(e) => setOtaNotes(e.target.value)}
                  placeholder="JS-only bug fixes and improvements…"
                />
              </div>

              <ToggleSwitch
                checked={otaMandatory}
                onChange={setOtaMandatory}
                tone="champagne"
                label="Mandatory OTA update"
                description="Marks this JS bundle as required for matching APKs."
              />

              <button className="btn btn-primary" type="submit" disabled={!otaFile || otaProgress !== null} style={{ marginTop: 4 }}>
                {otaProgress !== null ? `Uploading ${otaProgress}%` : `Publish OTA v${otaVersion || suggestedOtaVersion}`}
              </button>
            </form>
          </div>

          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Stored OTA Bundles</h2>
            </div>
            <DataTable
              rows={(otaQ.data?.bundles ?? []).map((b) => ({ ...b, id: b.name }))}
              columns={bundleCols}
              emptyText="No stored OTA bundles found."
            />
          </div>
        </>
      )}

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="Confirm Deletion"
        message={`Are you sure you want to delete ${confirmDelete?.label ?? ''}?`}
        confirmLabel="Delete"
        danger
        loading={deleteMut.isPending}
        onConfirm={() => deleteMut.mutate()}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  );
}
