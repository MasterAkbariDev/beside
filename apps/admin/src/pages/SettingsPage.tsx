import { useQuery } from '@tanstack/react-query';
import { ShieldAlert, ShieldCheck, HardDrive, Globe } from 'lucide-react';
import { apiFetch, SettingsResponse } from '../lib/api';
import { formatBytes, formatUptime } from '../lib/format';
import { KpiCard, StatusPill } from '../components/UI';

export function SettingsPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['admin-settings'],
    queryFn: () => apiFetch<SettingsResponse>('/settings'),
  });

  if (isLoading || !data) {
    return <div className="empty-state">Loading security posture…</div>;
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Settings &amp; Security Posture</h1>
          <p className="page-desc">
            Read-only environment flags and disk usage. Secret values are never transmitted or rendered.
          </p>
        </div>
      </div>

      <div className="grid-kpis">
        <KpiCard
          label="APK Disk Usage"
          value={formatBytes(data.diskUsage.downloadsBytes)}
          meta="downloads/"
          icon={<HardDrive size={15} />}
          accent="sky"
        />
        <KpiCard
          label="OTA Bundles Usage"
          value={formatBytes(data.diskUsage.otaBundlesBytes)}
          meta="ota/bundles/"
          icon={<HardDrive size={15} />}
          accent="champagne"
        />
        <KpiCard
          label="Session TTL"
          value={`${data.sessionTtlHours}h`}
          meta="Expiring HMAC cookie"
          icon={<ShieldCheck size={15} />}
          accent="mint"
        />
        <KpiCard
          label="Server Uptime"
          value={formatUptime(data.uptimeSeconds)}
          meta={data.goVersion}
          icon={<Globe size={15} />}
          accent="rose"
        />
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Security Checks</h2>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {[
            {
              label: 'JWT_SECRET configured',
              ok: !data.jwtUsingDefault,
              okText: 'Custom secret set',
              badText: 'Using dev default — set JWT_SECRET in production',
            },
            {
              label: 'ADMIN_SECRET configured',
              ok: !data.adminUsingDefault,
              okText: 'Custom secret set',
              badText: 'Using dev default — set ADMIN_SECRET in production',
            },
            {
              label: 'HTTPS / Secure cookie',
              ok: data.secureCookie,
              okText: 'Secure + HttpOnly + SameSite=Strict',
              badText: 'Plain HTTP request (expected on localhost only)',
            },
            {
              label: 'PUBLIC_BASE_URL configured',
              ok: Boolean(data.publicBaseUrl),
              okText: data.publicBaseUrl,
              badText: 'Unset — set PUBLIC_BASE_URL in production',
            },
          ].map((item) => (
            <div
              key={item.label}
              className="row-between"
              style={{ borderBottom: '1px solid var(--border-subtle)', paddingBottom: 12 }}
            >
              <div className="row">
                {item.ok ? (
                  <ShieldCheck size={16} color="var(--accent-mint)" />
                ) : (
                  <ShieldAlert size={16} color="var(--accent-champagne)" />
                )}
                <span style={{ fontWeight: 500 }}>{item.label}</span>
              </div>
              <StatusPill label={item.ok ? item.okText : item.badText} tone={item.ok ? 'mint' : 'champagne'} />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
