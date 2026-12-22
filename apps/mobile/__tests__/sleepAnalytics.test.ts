import { describe, expect, it } from 'vitest';
import {
  analyzeSleepNights,
  getSleepConfidenceTier,
  isDaytimeNap,
} from '../src/features/device-status/sleepAnalytics';
import { formatDurationMinutes } from '../src/utils/format';
import { SleepSessionRecord } from '../src/types/domain';

describe('sleepAnalytics', () => {
  it('separates daytime naps from overnight bouts', () => {
    expect(isDaytimeNap('14:15')).toBe(true);
    expect(isDaytimeNap('23:40')).toBe(false);
    expect(isDaytimeNap('02:10')).toBe(false);
  });

  it('merges brief <= 12 min midnight unlock gaps into primary overnight summary', () => {
    const sessions: SleepSessionRecord[] = [
      {
        id: 'b1',
        userId: 'me',
        dateKey: '2026-12-22',
        sleepStart: '23:30',
        wakeTime: '02:00',
        sleepStartAt: '2026-12-21T20:00:00Z',
        wakeAt: '2026-12-21T22:30:00Z',
        durationMinutes: 150,
        isOngoing: false,
        confidenceNote: '',
        updatedAt: '2026-12-21T22:30:00Z',
      },
      {
        id: 'b2',
        userId: 'me',
        dateKey: '2026-12-22',
        sleepStart: '02:08',
        wakeTime: '07:08',
        sleepStartAt: '2026-12-21T22:38:00Z',
        wakeAt: '2026-12-22T03:38:00Z',
        durationMinutes: 300,
        isOngoing: false,
        confidenceNote: '',
        updatedAt: '2026-12-22T03:38:00Z',
      },
    ];
    const nights = analyzeSleepNights(sessions, 'me');
    expect(nights).toHaveLength(1);
    expect(nights[0].selfMain?.durationMinutes).toBe(450);
    expect(nights[0].selfBouts).toHaveLength(2);
    expect(nights[0].syncScore).toBeNull();
  });

  it('computes honest overlap and score only when both partners have sleep data', () => {
    const sessions: SleepSessionRecord[] = [
      {
        id: 's1',
        userId: 'me',
        dateKey: '2026-12-22',
        sleepStart: '23:00',
        wakeTime: '07:00',
        sleepStartAt: '2026-12-21T19:30:00Z',
        wakeAt: '2026-12-22T03:30:00Z',
        durationMinutes: 480,
        isOngoing: false,
        confidenceNote: '',
        updatedAt: '2026-12-22T03:30:00Z',
      },
      {
        id: 'p1',
        userId: 'partner',
        dateKey: '2026-12-22',
        sleepStart: '00:00',
        wakeTime: '07:30',
        sleepStartAt: '2026-12-21T20:30:00Z',
        wakeAt: '2026-12-22T04:00:00Z',
        durationMinutes: 450,
        isOngoing: false,
        confidenceNote: '',
        updatedAt: '2026-12-22T04:00:00Z',
      },
    ];
    const nights = analyzeSleepNights(sessions, 'me');
    expect(nights[0].overlapMinutes).toBe(420);
    expect(nights[0].bedDeltaMinutes).toBe(60);
    expect(nights[0].syncScore).not.toBeNull();
  });

  it('assigns honest confidence tiers', () => {
    expect(getSleepConfidenceTier(420, false)).toBe('pattern_likely');
    expect(getSleepConfidenceTier(90, false)).toBe('estimated_rest');
    expect(getSleepConfidenceTier(30, false)).toBe('brief_idle');
  });

  it('formats durations cleanly as hours and minutes', () => {
    expect(formatDurationMinutes(85, 'en')).toBe('1h 25m');
    expect(formatDurationMinutes(435, 'en')).toBe('7h 15m');
    expect(formatDurationMinutes(120, 'en')).toBe('2h');
    expect(formatDurationMinutes(45, 'en')).toBe('45 min');
    expect(formatDurationMinutes(85, 'fa')).toBe('1 ساعت و 25 دقیقه');
    expect(formatDurationMinutes(-5, 'en')).toBe('—');
  });
});
