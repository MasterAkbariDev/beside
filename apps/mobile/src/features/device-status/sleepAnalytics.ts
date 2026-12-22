import { SleepSessionRecord } from '../../types/domain';

export type SleepConfidenceTier = 'pattern_likely' | 'estimated_rest' | 'brief_idle';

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
  tier: SleepConfidenceTier;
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
}

const NIGHT_WINDOW_START_MIN = 21 * 60; // 21:00
const NIGHT_WINDOW_TOTAL_MIN = 13 * 60; // 21:00 -> 10:00 (780m)
const MAX_MICRO_WAKE_MERGE_MS = 12 * 60 * 1000;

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

/** Maps a time-of-day (HH:mm) onto the 21:00 (0) -> 10:00 (780) overnight timeline axis. */
export function mapToOvernightMinutes(hhmm: string): number | null {
  const m = parseHHmmToMinutes(hhmm);
  if (m === null) return null;
  if (m >= NIGHT_WINDOW_START_MIN) return m - NIGHT_WINDOW_START_MIN;
  if (m <= 12 * 60 + 30) return m + (24 * 60 - NIGHT_WINDOW_START_MIN);
  return null;
}

export function isDaytimeNap(hhmm: string): boolean {
  const m = parseHHmmToMinutes(hhmm);
  if (m === null) return false;
  return m >= 10 * 60 && m < 21 * 60;
}

export function getSleepConfidenceTier(durationMinutes: number, isOngoing: boolean): SleepConfidenceTier {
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

function toBout(rec: SleepSessionRecord): AnalyzedBout {
  const startMsRaw = rec.sleepStartAt ? Date.parse(rec.sleepStartAt) : NaN;
  const wakeMsRaw = rec.wakeAt ? Date.parse(rec.wakeAt) : NaN;
  const startMs = Number.isFinite(startMsRaw) ? startMsRaw : null;
  const endMs = Number.isFinite(wakeMsRaw)
    ? wakeMsRaw
    : startMs !== null && rec.durationMinutes > 0
      ? startMs + rec.durationMinutes * 60_000
      : null;
  const dur = Math.max(0, Math.round(rec.durationMinutes || 0));
  return {
    id: rec.id,
    userId: rec.userId,
    dateKey: rec.dateKey,
    startHHmm: rec.sleepStart || '—',
    wakeHHmm: rec.wakeTime || '',
    startMs,
    endMs,
    durationMinutes: dur,
    isOngoing: rec.isOngoing,
    isNap: isDaytimeNap(rec.sleepStart),
    tier: getSleepConfidenceTier(dur, rec.isOngoing),
  };
}

/**
 * Merges consecutive overnight bouts separated by a brief unlock check (<= 12 min)
 * into a primary overnight sleep summary while keeping every raw bout intact.
 */
function mergeOvernightMain(bouts: AnalyzedBout[]): AnalyzedBout | null {
  const nightBouts = bouts
    .filter((b) => !b.isNap && b.durationMinutes > 0)
    .sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0));
  if (nightBouts.length === 0) return null;

  let merged: AnalyzedBout = { ...nightBouts[0] };
  for (let i = 1; i < nightBouts.length; i++) {
    const cur = nightBouts[i];
    const gapOk =
      merged.endMs !== null &&
      cur.startMs !== null &&
      cur.startMs - merged.endMs <= MAX_MICRO_WAKE_MERGE_MS &&
      cur.startMs >= merged.startMs!;
    if (gapOk) {
      const nextEnd = cur.endMs ?? merged.endMs;
      merged = {
        ...merged,
        wakeHHmm: cur.wakeHHmm || merged.wakeHHmm,
        endMs: nextEnd,
        durationMinutes: merged.durationMinutes + cur.durationMinutes,
        isOngoing: cur.isOngoing || merged.isOngoing,
        tier: getSleepConfidenceTier(
          merged.durationMinutes + cur.durationMinutes,
          cur.isOngoing || merged.isOngoing,
        ),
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

  const keys = Array.from(grouped.keys()).sort().slice(-7);
  return keys.map((dateKey) => {
    const bucket = grouped.get(dateKey)!;
    const selfMain = mergeOvernightMain(bucket.self);
    const partnerMain = mergeOvernightMain(bucket.partner);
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
          35,
          Math.min(99, Math.round(58 + (overlapMinutes / 480) * 42 - bedDeltaMinutes * 0.12)),
        );
      }
    }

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
    };
  });
}

export function averageDuration(bouts: (AnalyzedBout | null)[]): number | null {
  const valid = bouts.filter((b): b is AnalyzedBout => Boolean(b && b.durationMinutes > 0));
  if (valid.length === 0) return null;
  const total = valid.reduce((sum, b) => sum + b.durationMinutes, 0);
  return Math.round(total / valid.length);
}
