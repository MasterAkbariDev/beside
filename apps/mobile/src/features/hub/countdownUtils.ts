export type CountdownRepeat = 'none' | 'yearly';

export interface ResolvedCountdown {
  nextMs: number;
  displayDate: string;
  isPast: boolean;
  days: number;
  hours: number;
  mins: number;
  totalDaysCeil: number;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function makeYearCandidateMs(year: number, month0: number, day: number): number {
  const safeDay = month0 === 1 && day === 29 && !isLeapYear(year) ? 28 : day;
  return Date.UTC(year, month0, safeDay, 12, 0, 0);
}

/**
 * Resolves the next occurrence of a countdown event.
 * - For `repeat === 'yearly'`, rolls month/day forward to the current or next calendar year
 *   so birthdays and anniversaries never expire into "days ago".
 * - Handles Feb 29 safely by mapping to Feb 28 on non-leap years.
 */
export function resolveNextOccurrence(
  targetAtIso: string,
  repeat: CountdownRepeat = 'none',
  nowMs: number = Date.now(),
): ResolvedCountdown | null {
  const baseMs = Date.parse(targetAtIso);
  if (!Number.isFinite(baseMs)) return null;

  let nextMs = baseMs;
  if (repeat === 'yearly') {
    const baseDate = new Date(baseMs);
    const month0 = baseDate.getUTCMonth();
    const day = baseDate.getUTCDate();
    const nowDate = new Date(nowMs);
    const thisYear = nowDate.getUTCFullYear();
    let candMs = makeYearCandidateMs(thisYear, month0, day);
    // Keep "today" as 0 days until the day has clearly passed (12h grace past noon UTC)
    if (candMs < nowMs - 12 * 3_600_000) {
      candMs = makeYearCandidateMs(thisYear + 1, month0, day);
    }
    nextMs = candMs;
  }

  const diff = nextMs - nowMs;
  const isPast = diff < 0;
  const abs = Math.abs(diff);
  const days = Math.floor(abs / 86_400_000);
  const hours = Math.floor((abs % 86_400_000) / 3_600_000);
  const mins = Math.floor((abs % 3_600_000) / 60_000);
  const d = new Date(nextMs);
  const displayDate = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;

  return {
    nextMs,
    displayDate,
    isPast,
    days,
    hours,
    mins,
    totalDaysCeil: isPast ? 0 : Math.max(0, Math.ceil(diff / 86_400_000)),
  };
}
