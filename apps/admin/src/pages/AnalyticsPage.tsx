import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch, AnalyticsResponse } from '../lib/api';
import { Tabs, KpiCard } from '../components/UI';
import { AreaSparkChart, BarSeriesChart, DistributionBars } from '../components/Charts';
import { Users, HeartHandshake, MapPin, Moon } from 'lucide-react';

export function AnalyticsPage() {
  const [range, setRange] = useState<'24h' | '7d' | '30d'>('7d');
  const { data, isLoading } = useQuery({
    queryKey: ['admin-analytics', range],
    queryFn: () => apiFetch<AnalyticsResponse>(`/analytics?range=${range}`),
  });

  const totals = (data?.series ?? []).reduce(
    (acc, b) => ({
      users: acc.users + b.users,
      locations: acc.locations + b.locations,
      messages: acc.messages + b.messages,
      sleep: acc.sleep + b.sleepSessions,
    }),
    { users: 0, locations: 0, messages: 0, sleep: 0 },
  );

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Analytics</h1>
          <p className="page-desc">
            Time-series registrations, GPS ingestion, movement states, and network distribution.
          </p>
        </div>
        <Tabs
          value={range}
          onChange={setRange}
          options={[
            { value: '24h', label: '24h' },
            { value: '7d', label: '7d' },
            { value: '30d', label: '30d' },
          ]}
        />
      </div>

      {isLoading || !data ? (
        <div className="empty-state">Loading analytics…</div>
      ) : (
        <>
          <div className="grid-kpis">
            <KpiCard label="New Users" value={totals.users} meta={`${data.totalUsers} total`} icon={<Users size={15} />} accent="rose" />
            <KpiCard label="Active Pairs" value={data.activePairs} meta="Currently linked" icon={<HeartHandshake size={15} />} accent="mint" />
            <KpiCard label="GPS Samples" value={totals.locations.toLocaleString()} meta={`In last ${range}`} icon={<MapPin size={15} />} accent="sky" />
            <KpiCard label="Sleep Bouts" value={totals.sleep.toLocaleString()} meta={`In last ${range}`} icon={<Moon size={15} />} accent="champagne" />
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">GPS Ingestion</h2>
                  <p className="card-sub">Location samples received ({range})</p>
                </div>
              </div>
              <AreaSparkChart data={data.series} dataKey="locations" color="var(--accent-sky)" idSuffix={`an-loc-${range}`} />
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">User Registrations</h2>
                  <p className="card-sub">New accounts created ({range})</p>
                </div>
              </div>
              <BarSeriesChart data={data.series} dataKey="users" color="var(--accent-rose)" />
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Messages</h2>
                  <p className="card-sub">Sent across all pairs ({range})</p>
                </div>
              </div>
              <AreaSparkChart data={data.series} dataKey="messages" color="var(--accent-mint)" idSuffix={`an-msg-${range}`} />
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Sleep Sessions</h2>
                  <p className="card-sub">Estimated rest bouts ({range})</p>
                </div>
              </div>
              <BarSeriesChart data={data.series} dataKey="sleepSessions" color="var(--accent-champagne)" />
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <h2 className="card-title">Movement Status Distribution</h2>
              </div>
              <DistributionBars
                counts={data.movement}
                colors={{
                  stationary: 'var(--accent-mint)',
                  walking: 'var(--accent-sky)',
                  running: 'var(--accent-champagne)',
                  cycling: 'var(--accent-rose)',
                  driving: 'var(--accent-rose)',
                  unknown: 'var(--text-muted)',
                }}
              />
            </div>

            <div className="card">
              <div className="card-header">
                <h2 className="card-title">Network Type Distribution</h2>
              </div>
              <DistributionBars
                counts={data.networks}
                colors={{
                  wifi: 'var(--accent-mint)',
                  '5g': 'var(--accent-sky)',
                  '4.5g': 'var(--accent-sky)',
                  '4g': 'var(--accent-champagne)',
                  '3g': 'var(--accent-rose)',
                  offline: 'var(--accent-danger)',
                }}
              />
            </div>
          </div>
        </>
      )}
    </>
  );
}
