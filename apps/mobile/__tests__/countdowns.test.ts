import { describe, expect, it } from 'vitest';
import { resolveNextOccurrence } from '../src/features/hub/countdownUtils';

describe('resolveNextOccurrence', () => {
  it('keeps one-off countdown past dates marked as past', () => {
    const now = Date.UTC(2026, 11, 22, 12, 0, 0);
    const res = resolveNextOccurrence('2026-12-20T12:00:00Z', 'none', now);
    expect(res).not.toBeNull();
    expect(res!.isPast).toBe(true);
    expect(res!.days).toBe(2);
    expect(res!.displayDate).toBe('2026-12-20');
  });

  it('rolls yearly recurring birthdays forward to next year once passed', () => {
    const now = Date.UTC(2026, 11, 22, 12, 0, 0);
    const res = resolveNextOccurrence('1998-05-10T12:00:00Z', 'yearly', now);
    expect(res).not.toBeNull();
    expect(res!.isPast).toBe(false);
    expect(res!.displayDate).toBe('2027-05-10');
    expect(res!.days).toBeGreaterThan(130);
  });

  it('keeps upcoming yearly anniversary in current year', () => {
    const now = Date.UTC(2026, 11, 22, 12, 0, 0);
    const res = resolveNextOccurrence('2022-12-28T12:00:00Z', 'yearly', now);
    expect(res).not.toBeNull();
    expect(res!.isPast).toBe(false);
    expect(res!.displayDate).toBe('2026-12-28');
    expect(res!.days).toBe(6);
  });

  it('maps Feb 29 yearly date safely to Feb 28 on non-leap years', () => {
    const now = Date.UTC(2026, 0, 10, 12, 0, 0);
    const res = resolveNextOccurrence('2024-02-29T12:00:00Z', 'yearly', now);
    expect(res).not.toBeNull();
    expect(res!.displayDate).toBe('2026-02-28');
    expect(res!.isPast).toBe(false);
  });

  it('returns null for invalid ISO date', () => {
    expect(resolveNextOccurrence('not-a-date', 'yearly')).toBeNull();
  });
});
