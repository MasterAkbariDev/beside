import { SleepSessionRecord } from '../../types/domain';

export type SleepConfidenceTier = 'pattern_likely' | 'estimated_rest' | 'brief_idle';
export type SleepSourceKind = 'sleep_api' | 'manual' | 'screen_stillness';

export interface AnalyzedBout {
  id: string;
  userId: string;
  dateKey: string;
  startHHmm: string;
  wakeHHmm: string;
  startMs: number | null;
  endMs: number | null;
  durationMinutes: number;
  isOngoing: boolean;
  isNap: boolean;
  isDaytimeSleep: boolean;
  source: SleepSourceKind;
  tier: SleepConfidenceTier;
  confidenceNote: string;
}

export interface NightBucketSummary {
  dateKey: string;
  selfMain: AnalyzedBout | null;
  partnerMain: AnalyzedBout | null;
  selfBouts: AnalyzedBout[];
  partnerBouts: AnalyzedBout[];
  naps: AnalyzedBout[];
  overlapMinutes: number;
  bedDeltaMinutes: number | null;
  syncScore: number | null;
  timelineMode: 'overnight' | 'full24h';
}

const NIGHT_WINDOW_START_MIN = 21 * 60; // 21:00
const NIGHT_WINDOW_TOTAL_MIN = 13 * 60; // 21:00 -> 10:00 (780m)
const MAX_MICRO_WAKE_MERGE_MS = 12 * 60 * 1000;
const MAIN_SLEEP_MIN_DURATION_MINUTES = 180; // >= 3h is always a primary sleep bout regardless of start hour

export function parseHHmmToMinutes(hhmm: string): number | null {
  if (!hhmm || !hhmm.includes(':')) return null;
  const [hStr, mStr] = hhmm.split(':');
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

export function formatLocalHHmmFromMs(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Maps a time-of-day (HH:mm) onto the 21:00 (0) -> 10:00 (780) overnight timeline axis. */
export function mapToOvernightMinutes(hhmm: string): number | null {
  const m = parseHHmmToMinutes(hhmm);
  if (m === null) return null;
  if (m >= NIGHT_WINDOW_START_MIN) return m - NIGHT_WINDOW_START_MIN;
  if (m <= 12 * 60 + 30) return m + (24 * 60 - NIGHT_WINDOW_START_MIN);
  return null;
}

export function isDaytimeWindow(hhmm: string): boolean {
  const m = parseHHmmToMinutes(hhmm);
  if (m === null) return false;
  return m >= 10 * 60 && m < 21 * 60;
}

/** Legacy helper preserved for tests/callers: a daytime nap is a short bout (<3h) starting 10:00-21:00. */
export function isDaytimeNap(hhmm: string, durationMinutes?: number): boolean {
  if (typeof durationMinutes === 'number' && durationMinutes >= MAIN_SLEEP_MIN_DURATION_MINUTES) {
    return false;
  }
  return isDaytimeWindow(hhmm);
}

export function detectSleepSource(note: string | undefined): SleepSourceKind {
  const lower = (note ?? '').toLowerCase();
  if (lower.includes('sleep api') || lower.includes('light')) return 'sleep_api';
  if (lower.includes('manual') || lower.includes('logged by')) return 'manual';
  return 'screen_stillness';
}

export function getSleepConfidenceTier(
  durationMinutes: number,
  isOngoing: boolean,
  source: SleepSourceKind = 'screen_stillness',
): SleepConfidenceTier {
  if (source === 'manual') return 'pattern_likely';
  if (durationMinutes >= 180) return 'pattern_likely';
  if (durationMinutes >= 60 || isOngoing) return 'estimated_rest';
  return 'brief_idle';
}

export function getOvernightBarRange(bout: AnalyzedBout | null): {
  startPct: number;
  widthPct: number;
} {
  if (!bout || bout.durationMinutes <= 0) return { startPct: 0, widthPct: 0 };
  const start = mapToOvernightMinutes(bout.startHHmm);
  if (start === null) return { startPct: 0, widthPct: 0 };
  const clampedStart = Math.max(0, Math.min(NIGHT_WINDOW_TOTAL_MIN - 10, start));
  const startPct = (clampedStart / NIGHT_WINDOW_TOTAL_MIN) * 100;
  const widthPct = Math.max(
    4,
    Math.min(100 - startPct, (bout.durationMinutes / NIGHT_WINDOW_TOTAL_MIN) * 100),
  );
  return { startPct, widthPct };
}

/**
 * Maps a bout onto a full 24-hour axis (00:00 -> 24:00 = 1440m), returning
 * 1 or 2 segments (handles sessions crossing midnight cleanly).
 */
export function get24hBarSegments(
  bout: AnalyzedBout | null,
): { startPct: number; widthPct: number }[] {
  if (!bout || bout.durationMinutes <= 0) return [];
  const startMin = parseHHmmToMinutes(bout.startHHmm);
  if (startMin === null) return [];
  const dur = Math.min(1440, Math.max(15, bout.durationMinutes));
  const endMin = startMin + dur;
  if (endMin <= 1440) {
    return [{ startPct: (startMin / 1440) * 100, widthPct: Math.max(3, (dur / 1440) * 100) }];
  }
  const firstDur = 1440 - startMin;
  const secondDur = endMin - 1440;
  return [
    { startPct: (startMin / 1440) * 100, widthPct: Math.max(2, (firstDur / 1440) * 100) },
    { startPct: 0, widthPct: Math.max(2, (secondDur / 1440) * 100) },
  ];
}

function toBout(rec: SleepSessionRecord): AnalyzedBout {
  const startMsRaw = rec.sleepStartAt ? Date.parse(rec.sleepStartAt) : NaN;
  const wakeMsRaw = rec.wakeAt ? Date.parse(rec.wakeAt) : NaN;
  const startMs = Number.isFinite(startMsRaw) ? startMsRaw : null;
  const endMs = Number.isFinite(wakeMsRaw)
    ? wakeMsRaw
    : startMs !== null && rec.durationMinutes > 0
      ? startMs + rec.durationMinutes * 60_000
      : null;

  // Prefer accurate local HH:mm derived from ISO timestamps whenever available,
  // avoiding UTC/blank wake_time bugs from legacy closed sessions.
  const startHHmm =
    startMs !== null
      ? formatLocalHHmmFromMs(startMs)
      : rec.sleepStart || '—';
  const wakeHHmm = rec.isOngoing
    ? ''
    : endMs !== null
      ? formatLocalHHmmFromMs(endMs)
      : rec.wakeTime || '';

  const dur =
    rec.durationMinutes > 0
      ? Math.round(rec.durationMinutes)
      : startMs !== null && endMs !== null && endMs > startMs
        ? Math.round((endMs - startMs) / 60_000)
        : 0;

  const source = detectSleepSource(rec.confidenceNote);
  const daytime = isDaytimeWindow(startHHmm);
  const isNap = dur < MAIN_SLEEP_MIN_DURATION_MINUTES && daytime;

  return {
    id: rec.id,
    userId: rec.userId,
    dateKey: rec.dateKey,
    startHHmm,
    wakeHHmm,
    startMs,
    endMs,
    durationMinutes: Math.max(0, dur),
    isOngoing: rec.isOngoing,
    isNap,
    isDaytimeSleep: daytime && dur >= MAIN_SLEEP_MIN_DURATION_MINUTES,
    source,
    tier: getSleepConfidenceTier(dur, rec.isOngoing, source),
    confidenceNote: rec.confidenceNote || '',
  };
}

/**
 * Selects & merges the primary sleep bout for a day.
 * Crucially preserves LONG daytime/shifted sleep sessions (>= 3h, e.g. 11:35 -> 21:30)
 * instead of silently dropping them into the nap bucket.
 */
function mergeMainSleep(bouts: AnalyzedBout[]): AnalyzedBout | null {
  const candidates = bouts
    .filter((b) => !b.isNap && b.durationMinutes > 0)
    .sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0));
  if (candidates.length === 0) return null;

  let merged: AnalyzedBout = { ...candidates[0] };
  for (let i = 1; i < candidates.length; i++) {
    const cur = candidates[i];
    const gapOk =
      merged.endMs !== null &&
      cur.startMs !== null &&
      cur.startMs - merged.endMs <= MAX_MICRO_WAKE_MERGE_MS &&
      cur.startMs >= (merged.startMs ?? 0);
    if (gapOk) {
      const nextEnd = cur.endMs ?? merged.endMs;
      const nextDur = merged.durationMinutes + cur.durationMinutes;
      merged = {
        ...merged,
        wakeHHmm: cur.wakeHHmm || merged.wakeHHmm,
        endMs: nextEnd,
        durationMinutes: nextDur,
        isOngoing: cur.isOngoing || merged.isOngoing,
        tier: getSleepConfidenceTier(nextDur, cur.isOngoing || merged.isOngoing, merged.source),
      };
    } else if (cur.durationMinutes > merged.durationMinutes) {
      merged = { ...cur };
    }
  }
  return merged;
}

export function analyzeSleepNights(
  sessions: SleepSessionRecord[],
  authUserId: string | null,
): NightBucketSummary[] {
  const grouped = new Map<string, { self: AnalyzedBout[]; partner: AnalyzedBout[] }>();
  for (const s of sessions) {
    if (!s.dateKey) continue;
    const bucket = grouped.get(s.dateKey) ?? { self: [], partner: [] };
    const bout = toBout(s);
    if (authUserId && s.userId === authUserId) {
      bucket.self.push(bout);
    } else {
      bucket.partner.push(bout);
    }
    grouped.set(s.dateKey, bucket);
  }

  const keys = Array.from(grouped.keys()).sort().slice(-14);
  return keys.map((dateKey) => {
    const bucket = grouped.get(dateKey)!;
    const selfMain = mergeMainSleep(bucket.self);
    const partnerMain = mergeMainSleep(bucket.partner);
    const naps = [...bucket.self, ...bucket.partner].filter((b) => b.isNap);

    let overlapMinutes = 0;
    let bedDeltaMinutes: number | null = null;
    let syncScore: number | null = null;

    if (selfMain && partnerMain) {
      if (
        selfMain.startMs !== null &&
        selfMain.endMs !== null &&
        partnerMain.startMs !== null &&
        partnerMain.endMs !== null
      ) {
        const ovMs =
          Math.min(selfMain.endMs, partnerMain.endMs) -
          Math.max(selfMain.startMs, partnerMain.startMs);
        overlapMinutes = Math.max(0, Math.round(ovMs / 60_000));
        bedDeltaMinutes = Math.round(
          Math.abs(selfMain.startMs - partnerMain.startMs) / 60_000,
        );
      } else {
        const sStart = mapToOvernightMinutes(selfMain.startHHmm);
        const pStart = mapToOvernightMinutes(partnerMain.startHHmm);
        if (sStart !== null && pStart !== null) {
          const sEnd = sStart + selfMain.durationMinutes;
          const pEnd = pStart + partnerMain.durationMinutes;
          overlapMinutes = Math.max(0, Math.min(sEnd, pEnd) - Math.max(sStart, pStart));
          bedDeltaMinutes = Math.abs(sStart - pStart);
        }
      }
      if (bedDeltaMinutes !== null) {
        syncScore = Math.max(
          20,
          Math.min(99, Math.round(58 + (overlapMinutes / 480) * 42 - bedDeltaMinutes * 0.12)),
        );
      }
    }

    const needs24h = Boolean(
      selfMain?.isDaytimeSleep ||
        partnerMain?.isDaytimeSleep ||
        (selfMain && mapToOvernightMinutes(selfMain.startHHmm) === null) ||
        (partnerMain && mapToOvernightMinutes(partnerMain.startHHmm) === null) ||
        naps.length > 0,
    );

    return {
      dateKey,
      selfMain,
      partnerMain,
      selfBouts: bucket.self,
      partnerBouts: bucket.partner,
      naps,
      overlapMinutes,
      bedDeltaMinutes,
      syncScore,
      timelineMode: needs24h ? 'full24h' : 'overnight',
    };
  });
}

export function averageDuration(bouts: (AnalyzedBout | null)[]): number | null {
  const valid = bouts.filter((b): b is AnalyzedBout => Boolean(b && b.durationMinutes > 0));
  if (valid.length === 0) return null;
  const total = valid.reduce((sum, b) => sum + b.durationMinutes, 0);
  return Math.round(total / valid.length);
}
