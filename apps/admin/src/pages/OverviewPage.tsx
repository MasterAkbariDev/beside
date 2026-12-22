import { useQuery } from '@tanstack/react-query';
import {
  Users,
  HeartHandshake,
  MapPin,
  MessageSquare,
  Moon,
  Activity,
  Copy,
  Download,
  RefreshCw,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiFetch, OverviewResponse } from '../lib/api';
import { copyToClipboard, formatBytes, formatDateTime, formatUptime, shortSha } from '../lib/format';
import { KpiCard, StatusPill } from '../components/UI';
import { AreaSparkChart, BarSeriesChart } from '../components/Charts';
import { useToast } from '../components/Toast';

export function OverviewPage() {
  const toast = useToast();
  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => apiFetch<OverviewResponse>('/overview'),
    refetchInterval: 30_000,
  });

  if (isLoading || !data) {
    return <div className="empty-state">Loading overview…</div>;
  }

  const { counts, apk, ota, runtime, series7d } = data;
  const dlUrl = apk.downloadUrl || apk.defaultUrl;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Overview</h1>
          <p className="page-desc">
            Live snapshot of accounts, pairing, telemetry ingestion, and active releases.
          </p>
        </div>
        <button className="btn btn-secondary" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>

      <div className="grid-kpis">
        <KpiCard
          label="Registered Users"
          value={counts.users}
          meta={`${counts.activeResets} active reset codes`}
          icon={<Users size={15} />}
          accent="rose"
        />
        <KpiCard
          label="Active Pairs"
          value={counts.activePairs}
          meta={`${counts.pendingPairs} pending invites`}
          icon={<HeartHandshake size={15} />}
          accent="mint"
        />
        <KpiCard
          label="Synced Locations"
          value={counts.locations.toLocaleString()}
          meta="SQLite history"
          icon={<MapPin size={15} />}
          accent="sky"
        />
        <KpiCard
          label="Chat Messages"
          value={counts.messages.toLocaleString()}
          meta="Across all pairs"
          icon={<MessageSquare size={15} />}
          accent="champagne"
        />
        <KpiCard
          label="Sleep Sessions"
          value={counts.sleepSessions.toLocaleString()}
          meta="Estimated rest bouts"
          icon={<Moon size={15} />}
          accent="sky"
        />
        <KpiCard
          label="SSE Subscribers"
          value={runtime.hub.activeSubscribers}
          meta={`${runtime.hub.activeRooms} rooms • ${runtime.hub.droppedCount} dropped`}
          icon={<Activity size={15} />}
          accent={runtime.hub.droppedCount > 0 ? 'champagne' : 'mint'}
        />
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Location Ingestion (7d)</h2>
              <p className="card-sub">Daily valid GPS samples stored</p>
            </div>
            <Link to="/analytics" style={{ fontSize: 12, fontWeight: 600 }}>Full analytics →</Link>
          </div>
          <AreaSparkChart data={series7d} dataKey="locations" color="var(--accent-rose)" idSuffix="ov-loc" />
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Messages (7d)</h2>
              <p className="card-sub">Daily partner messages persisted</p>
            </div>
          </div>
          <BarSeriesChart data={series7d} dataKey="messages" color="var(--accent-mint)" />
        </div>
      </div>

      <div className="grid-3">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Active APK Release</h2>
              <p className="card-sub">{apk.publishedAt ? formatDateTime(apk.publishedAt) : 'Not published'}</p>
            </div>
            <StatusPill
              label={apk.isForced ? 'Forced' : 'Optional'}
              tone={apk.isForced ? 'danger' : 'mint'}
            />
          </div>
          <div className="mono" style={{ fontSize: 22, fontWeight: 700, marginBottom: 8 }}>
            v{apk.version || '—'}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 12 }}>
            {apk.exists
              ? `File ready: ${formatBytes(apk.sizeBytes)} • SHA-256 ${shortSha(apk.sha256)}`
              : 'APK file not uploaded yet.'}
          </div>
          {dlUrl && (
            <div className="row">
              <button
                className="btn btn-secondary btn-sm"
                onClick={async () => {
                  const ok = await copyToClipboard(dlUrl);
                  toast.push(ok ? 'Download URL copied' : 'Copy failed', ok ? 'success' : 'error');
                }}
              >
                <Copy size={13} /> Copy URL
              </button>
              <a className="btn btn-primary btn-sm" href={dlUrl} download>
                <Download size={13} /> Download
              </a>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Active OTA Bundle</h2>
              <p className="card-sub">{ota ? formatDateTime(ota.createdAt) : 'No active manifest'}</p>
            </div>
            <StatusPill
              label={ota ? (ota.isMandatory ? 'Mandatory' : 'Active') : 'None'}
              tone={ota ? (ota.isMandatory ? 'champagne' : 'sky') : 'neutral'}
            />
          </div>
          {ota ? (
            <>
              <div className="mono" style={{ fontSize: 22, fontWeight: 700, marginBottom: 6 }}>
                v{ota.version}
              </div>
              <div className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
                runtime: {ota.runtimeVersion}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {formatBytes(ota.sizeBytes)} • SHA-256 {shortSha(ota.sha256)}
              </div>
            </>
          ) : (
            <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>
              No OTA bundle currently published. Manage bundles under <Link to="/versions">APK &amp; OTA</Link>.
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Server Runtime</h2>
              <p className="card-sub">{runtime.goVersion}</p>
            </div>
            <StatusPill label={`Up ${formatUptime(runtime.uptimeSeconds)}`} tone="mint" dot />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
            <div className="row-between">
              <span style={{ color: 'var(--text-secondary)' }}>Goroutines</span>
              <span className="mono">{runtime.goroutines}</span>
            </div>
            <div className="row-between">
              <span style={{ color: 'var(--text-secondary)' }}>Heap Alloc</span>
              <span className="mono">{formatBytes(runtime.heapBytes)}</span>
            </div>
            <div className="row-between">
              <span style={{ color: 'var(--text-secondary)' }}>SQLite DB Size</span>
              <span className="mono">{formatBytes(runtime.dbSizeBytes)}</span>
            </div>
            <div className="row-between">
              <span style={{ color: 'var(--text-secondary)' }}>Events Published</span>
              <span className="mono">{runtime.hub.publishedCount.toLocaleString()}</span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
