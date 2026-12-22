import { describe, expect, it } from 'vitest';
import {
  evaluateTogetherPresence,
  isWithinQuietHours,
} from '../src/features/geofencing/togetherPresence';
import { LocationSample } from '../src/types/domain';

function sample(
  lat: number,
  lon: number,
  ageMs: number,
  accuracy = 15,
  nowMs = 1_700_000_000_000,
): LocationSample {
  return {
    id: `loc-${lat}-${lon}`,
    coordinates: { latitude: lat, longitude: lon },
    accuracyMeters: accuracy,
    timestamp: new Date(nowMs - ageMs).toISOString(),
    provider: 'fused',
    speedMps: null,
    headingDeg: null,
    confidence: accuracy <= 25 ? 'high' : 'medium',
    presentationState: 'fresh',
    isFiltered: false,
  };
}

describe('Together Presence & Quiet Hours', () => {
  const now = 1_700_000_000_000;

  it('requires consecutive close accurate observations before declaring together', () => {
    const self = sample(35.7, 51.4, 5_000, 15, now);
    const partner = sample(35.7002, 51.4002, 5_000, 15, now); // ~28m

    const first = evaluateTogetherPresence({
      previous: null,
      selfLocation: self,
      partnerLocation: partner,
      partnerOnline: true,
      nowMs: now,
    });
    expect(first.snapshot.state).toBe('nearby');

    const second = evaluateTogetherPresence({
      previous: first.snapshot,
      selfLocation: self,
      partnerLocation: partner,
      partnerOnline: true,
      nowMs: now,
    });
    expect(second.snapshot.state).toBe('together');
  });

  it('returns unknown when readings are inaccurate, stale, or sharing is paused', () => {
    const self = sample(35.7, 51.4, 5_000, 15, now);
    const inaccurate = sample(35.7, 51.4, 5_000, 150, now);
    expect(
      evaluateTogetherPresence({
        previous: null,
        selfLocation: self,
        partnerLocation: inaccurate,
        partnerOnline: true,
        nowMs: now,
      }).snapshot.state,
    ).toBe('unknown');

    const stale = sample(35.7, 51.4, 30 * 60_000, 15, now);
    expect(
      evaluateTogetherPresence({
        previous: null,
        selfLocation: self,
        partnerLocation: stale,
        partnerOnline: true,
        nowMs: now,
      }).snapshot.state,
    ).toBe('unknown');

    expect(
      evaluateTogetherPresence({
        previous: null,
        selfLocation: self,
        partnerLocation: sample(35.7, 51.4, 5_000, 15, now),
        partnerOnline: true,
        partnerSharingPaused: true,
        nowMs: now,
      }).snapshot.state,
    ).toBe('unknown');
  });

  it('fires proximity alert once on entry and rearms only after leaving rearm radius', () => {
    const self = sample(35.7, 51.4, 5_000, 15, now);
    const far = sample(35.72, 51.4, 5_000, 15, now); // ~2.2km
    const inside = sample(35.702, 51.4, 5_000, 15, now); // ~222m

    const s0 = evaluateTogetherPresence({
      previous: null,
      selfLocation: self,
      partnerLocation: far,
      partnerOnline: true,
      proximityRadiusMeters: 500,
      nowMs: now,
    });
    expect(s0.proximityAlertFired).toBe(false);

    const s1 = evaluateTogetherPresence({
      previous: s0.snapshot,
      selfLocation: self,
      partnerLocation: inside,
      partnerOnline: true,
      proximityRadiusMeters: 500,
      nowMs: now,
    });
    expect(s1.proximityAlertFired).toBe(true);
    expect(s1.snapshot.proximityAlertArmed).toBe(false);

    // Still inside -> must not re-fire
    const s2 = evaluateTogetherPresence({
      previous: s1.snapshot,
      selfLocation: self,
      partnerLocation: inside,
      partnerOnline: true,
      proximityRadiusMeters: 500,
      nowMs: now,
    });
    expect(s2.proximityAlertFired).toBe(false);

    // Moved far away -> rearms
    const s3 = evaluateTogetherPresence({
      previous: s2.snapshot,
      selfLocation: self,
      partnerLocation: far,
      partnerOnline: true,
      proximityRadiusMeters: 500,
      nowMs: now,
    });
    expect(s3.snapshot.proximityAlertArmed).toBe(true);
  });

  it('evaluates overnight and daytime quiet hours accurately', () => {
    const midnight = new Date(2026, 0, 1, 23, 30);
    const noon = new Date(2026, 0, 1, 12, 0);
    const early = new Date(2026, 0, 1, 6, 15);
    expect(isWithinQuietHours('23:00', '07:00', midnight)).toBe(true);
    expect(isWithinQuietHours('23:00', '07:00', early)).toBe(true);
    expect(isWithinQuietHours('23:00', '07:00', noon)).toBe(false);
    expect(isWithinQuietHours('09:00', '17:00', noon)).toBe(true);
    expect(isWithinQuietHours('', '', noon)).toBe(false);
  });
});
