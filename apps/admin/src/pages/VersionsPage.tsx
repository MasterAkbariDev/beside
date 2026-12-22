import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, Trash2, CheckCircle2, Layers } from 'lucide-react';
import {
  apiFetch,
  AppVersionRow,
  OtaBundleInfo,
  OtaManifest,
  uploadWithProgress,
} from '../lib/api';
import { copyToClipboard, formatBytes, formatDateTime, shortSha } from '../lib/format';
import { ConfirmDialog, FileDropzone, StatusPill, Tabs } from '../components/UI';
import { DataTable, Column } from '../components/DataTable';
import { useToast } from '../components/Toast';

export function VersionsPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'apk' | 'ota'>('apk');

  // APK state
  const [apkFile, setApkFile] = useState<File | null>(null);
  const [apkProgress, setApkProgress] = useState<number | null>(null);
  const [version, setVersion] = useState('1.0.2');
  const [downloadUrl, setDownloadUrl] = useState('');
  const [releaseNotes, setReleaseNotes] = useState('');
  const [isForced, setIsForced] = useState(false);
  const [notifyUsers, setNotifyUsers] = useState(true);

  // OTA state
  const [otaFile, setOtaFile] = useState<File | null>(null);
  const [otaProgress, setOtaProgress] = useState<number | null>(null);
  const [otaVersion, setOtaVersion] = useState('1.0.3');
  const [otaRuntime, setOtaRuntime] = useState('1.0.2-native.4');
  const [otaNotes, setOtaNotes] = useState('');
  const [otaMandatory, setOtaMandatory] = useState(false);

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
        apk: { exists: boolean; sizeBytes: number; modifiedAt: string; sha256: string; defaultUrl: string };
      }>('/versions'),
  });

  const otaQ = useQuery({
    queryKey: ['admin-ota'],
    queryFn: () => apiFetch<{ manifest: OtaManifest | null; bundles: OtaBundleInfo[] }>('/ota'),
  });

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
    mutationFn: () =>
      apiFetch('/versions', {
        method: 'POST',
        body: JSON.stringify({
          version,
          downloadUrl: downloadUrl || versionsQ.data?.apk.defaultUrl || '',
          releaseNotes,
          isForced,
          notifyUsers,
          sha256: versionsQ.data?.apk.sha256 || '',
          sizeBytes: versionsQ.data?.apk.sizeBytes || 0,
        }),
      }),
    onSuccess: () => {
      toast.push(
        notifyUsers
          ? `Published APK v${version} & notified connected users`
          : `Published APK v${version} silently`,
      );
      setReleaseNotes('');
      qc.invalidateQueries({ queryKey: ['admin-versions'] });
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
    setOtaProgress(0);
    try {
      const fd = new FormData();
      fd.append('bundle', otaFile);
      fd.append('version', otaVersion);
      fd.append('runtimeVersion', otaRuntime);
      fd.append('releaseNotes', otaNotes);
      fd.append('isMandatory', otaMandatory ? 'true' : 'false');
      await uploadWithProgress('/ota/publish', fd, setOtaProgress);
      toast.push(`Published OTA v${otaVersion} for ${otaRuntime}`);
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
    { key: 'version', label: 'Version', sortValue: (v) => v.version, render: (v) => <span className="mono" style={{ fontWeight: 600 }}>v{v.version}</span> },
    {
      key: 'forced',
      label: 'Type',
      sortValue: (v) => (v.isForced ? 1 : 0),
      render: (v) => <StatusPill label={v.isForced ? 'Forced' : 'Optional'} tone={v.isForced ? 'danger' : 'mint'} />,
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

  const apkInfo = versionsQ.data?.apk;
  const manifest = otaQ.data?.manifest;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">APK &amp; OTA Releases</h1>
          <p className="page-desc">
            Upload native APKs, publish version records, and manage runtime-pinned JS OTA bundles.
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
                <h2 className="card-title">Upload APK File</h2>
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
                <h2 className="card-title">Publish Version Record</h2>
                <p className="card-sub">Updates GET /v1/app/version for mobile clients</p>
              </div>
              <div className="field">
                <label className="field-label">Version</label>
                <input className="input mono" value={version} onChange={(e) => setVersion(e.target.value)} required placeholder="1.0.2" />
              </div>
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
                <textarea className="textarea" value={releaseNotes} onChange={(e) => setReleaseNotes(e.target.value)} required placeholder="Describe what changed…" />
              </div>
              <label className="row" style={{ fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={isForced} onChange={(e) => setIsForced(e.target.checked)} />
                <span>Force update (blocks older clients)</span>
              </label>
              <label className="row" style={{ fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={notifyUsers} onChange={(e) => setNotifyUsers(e.target.checked)} />
                <span>Notify users immediately (SSE push + background alert)</span>
              </label>
              <button className="btn btn-primary" type="submit" disabled={publishVerMut.isPending}>
                {publishVerMut.isPending ? 'Publishing…' : 'Publish Version'}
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
                <div className="empty-state">No OTA manifest active. Clients receive hasUpdate: false.</div>
              )}
            </div>

            <form className="card" onSubmit={publishOta} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <h2 className="card-title">Publish OTA JS Bundle</h2>
                <p className="card-sub">Only JS changes compatible with the target native runtime</p>
              </div>
              <FileDropzone
                accept=".bundle,.js,.hbc"
                label="Drop JS/Hermes bundle here"
                hint="Max 32 MB (.bundle, .hbc, .js)"
                file={otaFile}
                progress={otaProgress}
                onSelect={setOtaFile}
              />
              <div className="grid-2" style={{ gap: 10 }}>
                <div className="field">
                  <label className="field-label">OTA Version</label>
                  <input className="input mono" value={otaVersion} onChange={(e) => setOtaVersion(e.target.value)} required placeholder="1.0.3" />
                </div>
                <div className="field">
                  <label className="field-label">Native Runtime</label>
                  <input className="input mono" value={otaRuntime} onChange={(e) => setOtaRuntime(e.target.value)} required placeholder="1.0.2-native.4" />
                </div>
              </div>
              <div className="field">
                <label className="field-label">Release Notes</label>
                <textarea className="textarea" value={otaNotes} onChange={(e) => setOtaNotes(e.target.value)} placeholder="Bug fixes and improvements…" />
              </div>
              <label className="row" style={{ fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={otaMandatory} onChange={(e) => setOtaMandatory(e.target.checked)} />
                <span>Mandatory OTA update</span>
              </label>
              <button className="btn btn-primary" type="submit" disabled={!otaFile || otaProgress !== null}>
                {otaProgress !== null ? `Uploading ${otaProgress}%` : 'Publish OTA Bundle'}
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
