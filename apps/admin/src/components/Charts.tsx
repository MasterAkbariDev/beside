import { SeriesBucket } from '../lib/api';

export function AreaSparkChart({
  data,
  dataKey,
  color = 'var(--accent-rose)',
  height = 170,
  idSuffix = 'a',
}: {
  data: SeriesBucket[];
  dataKey: keyof Pick<SeriesBucket, 'users' | 'locations' | 'messages' | 'sleepSessions'>;
  color?: string;
  height?: number;
  idSuffix?: string;
}) {
  if (!data.length) {
    return <div className="empty-state">No data for this period.</div>;
  }
  const width = 620;
  const padL = 36;
  const padR = 14;
  const padT = 16;
  const padB = 28;
  const chartW = width - padL - padR;
  const chartH = height - padT - padB;
  const values = data.map((d) => Number(d[dataKey] ?? 0));
  const maxVal = Math.max(2, ...values);

  const pts = data.map((d, i) => {
    const x = padL + (data.length === 1 ? chartW / 2 : (i / (data.length - 1)) * chartW);
    const y = padT + chartH - (values[i] / maxVal) * chartH;
    return { x, y, v: values[i], label: d.label };
  });

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + chartH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + chartH).toFixed(1)} Z`;

  const step = Math.max(1, Math.ceil(data.length / 7));
  const gradId = `area-grad-${idSuffix}`;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.32" />
          <stop offset="100%" stopColor={color} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      {[0, 0.5, 1].map((t) => {
        const y = padT + chartH * (1 - t);
        const val = Math.round(maxVal * t);
        return (
          <g key={t}>
            <line
              x1={padL}
              y1={y}
              x2={width - padR}
              y2={y}
              stroke="var(--border-subtle)"
              strokeDasharray={t === 0 ? undefined : '4 4'}
            />
            <text
              x={padL - 8}
              y={y + 4}
              textAnchor="end"
              fill="var(--text-muted)"
              fontSize="10"
              fontFamily="var(--font-mono)"
            >
              {val}
            </text>
          </g>
        );
      })}
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path d={linePath} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      {pts.map((p, i) => (
        <g key={p.label}>
          {(pts.length <= 16 || p.v > 0) && (
            <circle cx={p.x} cy={p.y} r="3" fill={color}>
              <title>{`${p.label}: ${p.v}`}</title>
            </circle>
          )}
          {(i % step === 0 || i === pts.length - 1) && (
            <text
              x={p.x}
              y={height - 8}
              textAnchor="middle"
              fill="var(--text-muted)"
              fontSize="10"
              fontFamily="var(--font-mono)"
            >
              {p.label.length > 5 ? p.label.slice(5) : p.label}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

export function BarSeriesChart({
  data,
  dataKey,
  color = 'var(--accent-mint)',
  height = 170,
}: {
  data: SeriesBucket[];
  dataKey: keyof Pick<SeriesBucket, 'users' | 'locations' | 'messages' | 'sleepSessions'>;
  color?: string;
  height?: number;
}) {
  if (!data.length) {
    return <div className="empty-state">No data for this period.</div>;
  }
  const width = 620;
  const padL = 36;
  const padR = 14;
  const padT = 16;
  const padB = 28;
  const chartW = width - padL - padR;
  const chartH = height - padT - padB;
  const values = data.map((d) => Number(d[dataKey] ?? 0));
  const maxVal = Math.max(2, ...values);
  const slotW = chartW / data.length;
  const barW = Math.max(4, Math.min(28, slotW * 0.62));
  const step = Math.max(1, Math.ceil(data.length / 7));

  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
      {[0, 0.5, 1].map((t) => {
        const y = padT + chartH * (1 - t);
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="var(--border-subtle)" strokeDasharray={t === 0 ? undefined : '4 4'} />
            <text x={padL - 8} y={y + 4} textAnchor="end" fill="var(--text-muted)" fontSize="10" fontFamily="var(--font-mono)">
              {Math.round(maxVal * t)}
            </text>
          </g>
        );
      })}
      {data.map((d, i) => {
        const v = values[i];
        const h = Math.max(v > 0 ? 3 : 0, (v / maxVal) * chartH);
        const x = padL + i * slotW + (slotW - barW) / 2;
        const y = padT + chartH - h;
        return (
          <g key={d.label}>
            <rect x={x} y={y} width={barW} height={h} rx="4" fill={color} opacity="0.88">
              <title>{`${d.label}: ${v}`}</title>
            </rect>
            {(i % step === 0 || i === data.length - 1) && (
              <text x={x + barW / 2} y={height - 8} textAnchor="middle" fill="var(--text-muted)" fontSize="10" fontFamily="var(--font-mono)">
                {d.label.length > 5 ? d.label.slice(5) : d.label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function DistributionBars({
  counts,
  colors,
}: {
  counts: Record<string, number>;
  colors?: Record<string, string>;
}) {
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((sum, [, c]) => sum + c, 0);
  if (entries.length === 0 || total === 0) {
    return <div className="empty-state">No distribution data yet.</div>;
  }
  const palette = ['var(--accent-rose)', 'var(--accent-mint)', 'var(--accent-sky)', 'var(--accent-champagne)', 'var(--text-muted)'];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {entries.map(([key, count], idx) => {
        const pct = Math.round((count / total) * 100);
        const col = colors?.[key] ?? palette[idx % palette.length];
        return (
          <div key={key}>
            <div className="row-between" style={{ fontSize: 12, marginBottom: 5 }}>
              <span style={{ textTransform: 'capitalize', fontWeight: 500 }}>{key}</span>
              <span className="mono" style={{ color: 'var(--text-secondary)' }}>
                {count} ({pct}%)
              </span>
            </div>
            <div style={{ height: 8, background: 'var(--bg-input)', borderRadius: 999, overflow: 'hidden' }}>
              <div style={{ width: `${pct}%`, height: '100%', background: col, borderRadius: 999 }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
