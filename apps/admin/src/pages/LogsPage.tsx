import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Pause, Play, Copy, Download, RefreshCw, Activity, Cpu, Database } from 'lucide-react';
import { apiFetch, AuditLogRow } from '../lib/api';
import { copyToClipboard, formatBytes, formatDateTime } from '../lib/format';
import { KpiCard, StatusPill, Tabs } from '../components/UI';
import { DataTable, Column } from '../components/DataTable';
import { useToast } from '../components/Toast';

export function LogsPage() {
  const toast = useToast();
  const [level, setLevel] = useState<'ALL' | 'INFO' | 'WARN' | 'ERROR'>('ALL');
  const [paused, setPaused] = useState(false);

  const auditQ = useQuery({
    queryKey: ['admin-audit', level],
    queryFn: () => apiFetch<{ logs: AuditLogRow[] }>(`/logs/audit?level=${level}&limit=200`),
    refetchInterval: paused ? false : 15_000,
  });

  const srvQ = useQuery({
    queryKey: ['admin-server-logs'],
    queryFn: () =>
      apiFetch<{
        lines: string[];
        runtime: {
          goroutines: number;
          heapBytes: number;
          goVersion: string;
          hub: { activeRooms: number; activeSubscribers: number; publishedCount: number; droppedCount: number };
        };
      }>('/logs/server'),
    refetchInterval: paused ? false : 8_000,
  });

  const lines = srvQ.data?.lines ?? [];
  const runtime = srvQ.data?.runtime;

  const cols: Column<AuditLogRow>[] = [
    {
      key: 'level',
      label: 'Level',
      sortValue: (l) => l.level,
      render: (l) => (
        <StatusPill
          label={l.level}
          tone={l.level === 'ERROR' ? 'danger' : l.level === 'WARN' ? 'champagne' : 'mint'}
        />
      ),
    },
    { key: 'action', label: 'Action', sortValue: (l) => l.action, render: (l) => <code className="mono">{l.action}</code> },
    { key: 'detail', label: 'Detail', render: (l) => <span style={{ color: 'var(--text-secondary)' }}>{l.detail}</span> },
    { key: 'createdAt', label: 'Time', sortValue: (l) => l.createdAt, render: (l) => <span className="mono" style={{ fontSize: 12 }}>{formatDateTime(l.createdAt)}</span> },
  ];

  const downloadLogs = () => {
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'beside-server.log';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Logs &amp; Health</h1>
          <p className="page-desc">
            Audit trail, server log tail, Go runtime metrics, and SSE hub backpressure diagnostics.
          </p>
        </div>
        <div className="row">
          <button className="btn btn-secondary" onClick={() => setPaused((p) => !p)}>
            {paused ? <Play size={14} /> : <Pause size={14} />}
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button className="btn btn-secondary" onClick={() => { auditQ.refetch(); srvQ.refetch(); }}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {runtime && (
        <div className="grid-kpis">
          <KpiCard label="Goroutines" value={runtime.goroutines} meta={runtime.goVersion} icon={<Cpu size={15} />} accent="sky" />
          <KpiCard label="Heap Alloc" value={formatBytes(runtime.heapBytes)} meta="Live Go heap" icon={<Database size={15} />} accent="rose" />
          <KpiCard label="SSE Rooms / Subs" value={`${runtime.hub.activeRooms} / ${runtime.hub.activeSubscribers}`} meta={`${runtime.hub.publishedCount} published`} icon={<Activity size={15} />} accent="mint" />
          <KpiCard
            label="SSE Dropped"
            value={runtime.hub.droppedCount}
            meta={runtime.hub.droppedCount > 0 ? 'Slow subscriber backpressure' : 'Zero drops'}
            icon={<Activity size={15} />}
            accent={runtime.hub.droppedCount > 0 ? 'danger' : 'mint'}
          />
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Audit Log</h2>
          <Tabs
            value={level}
            onChange={setLevel}
            options={[
              { value: 'ALL', label: 'All' },
              { value: 'INFO', label: 'Info' },
              { value: 'WARN', label: 'Warn' },
              { value: 'ERROR', label: 'Error' },
            ]}
          />
        </div>
        <DataTable
          rows={auditQ.data?.logs ?? []}
          columns={cols}
          searchPlaceholder="Filter action or detail…"
          searchFilter={(l, q) => l.action.toLowerCase().includes(q) || l.detail.toLowerCase().includes(q)}
          emptyText="No audit log entries."
        />
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Server Log Tail</h2>
            <p className="card-sub">server.log ({lines.length} lines)</p>
          </div>
          <div className="row">
            <button
              className="btn btn-secondary btn-sm"
              onClick={async () => {
                const ok = await copyToClipboard(lines.join('\n'));
                toast.push(ok ? 'Copied log tail' : 'Copy failed', ok ? 'success' : 'error');
              }}
            >
              <Copy size={13} /> Copy
            </button>
            <button className="btn btn-secondary btn-sm" onClick={downloadLogs} disabled={!lines.length}>
              <Download size={13} /> Download
            </button>
          </div>
        </div>
        <div className="log-viewer">
          {lines.length === 0 ? (
            <span style={{ color: 'var(--text-muted)' }}>No server.log file present yet.</span>
          ) : (
            lines.map((line, i) => {
              const cls = /ERROR|FATAL/i.test(line)
                ? 'log-line-error'
                : /WARN/i.test(line)
                  ? 'log-line-warn'
                  : 'log-line-info';
              return (
                <div key={i} className={cls}>
                  {line}
                </div>
              );
            })
          )}
        </div>
      </div>
    </>
  );
}
