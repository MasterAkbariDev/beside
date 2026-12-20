import { describe, expect, it } from 'vitest';
import { calculateHonestEta } from '../src/features/safety/etaCalculator';
import {
  createSafetyCheckIn,
  evaluateSafetyCheckIn,
  SAFETY_NON_EMERGENCY_DISCLAIMER,
} from '../src/features/safety/safetyCheckIn';
import { computeJourneyAnalytics } from '../src/features/journey-history/analytics';
import { IOS_PLATFORM_LIMITATIONS } from '../src/features/tracking/providers/iosNativeContract';
import { TimelineEntry } from '../src/types/domain';

describe('Phase 10 — ETA, Safety Check-ins, Journey Analytics, iOS Contract', () => {
  it('calculates honest ETA only when moving and location is available', () => {
    const moving = calculateHonestEta({
      current: { latitude: 35.695, longitude: 51.39 },
      destination: { latitude: 35.73, longitude: 51.42 },
      speedMps: 10,
      confidence: 'high',
    });
    expect(moving.status).toBe('estimated');
    expect(moving.etaMinutes).toBeGreaterThan(0);
    expect(moving.distanceKm).toBeGreaterThan(4);

    const stationary = calculateHonestEta({
      current: { latitude: 35.695, longitude: 51.39 },
      destination: { latitude: 35.73, longitude: 51.42 },
      speedMps: 0.1,
      confidence: 'high',
    });
    expect(stationary.status).toBe('stationary');
    expect(stationary.etaMinutes).toBeNull();

    const arrived = calculateHonestEta({
      current: { latitude: 35.73, longitude: 51.42 },
      destination: { latitude: 35.7302, longitude: 51.4202 },
      speedMps: 5,
      confidence: 'high',
    });
    expect(arrived.status).toBe('arrived');
    expect(arrived.etaMinutes).toBe(0);

    const unavailable = calculateHonestEta({
      current: { latitude: 35.695, longitude: 51.39 },
      destination: { latitude: 35.73, longitude: 51.42 },
      speedMps: 12,
      confidence: 'unavailable',
    });
    expect(unavailable.status).toBe('unavailable');
    expect(unavailable.etaMinutes).toBeNull();
  });

  it('tracks safety check-in lifecycle with explicit non-emergency disclaimer', () => {
    const startMs = Date.parse('2026-12-18T18:00:00Z');
    const checkIn = createSafetyCheckIn('Walking home', 30, undefined, startMs);

    const active = evaluateSafetyCheckIn(checkIn, startMs + 10 * 60_000);
    expect(active.state).toBe('active');
    expect(active.remainingMinutes).toBe(20);
    expect(active.disclaimer).toBe(SAFETY_NON_EMERGENCY_DISCLAIMER);

    const missed = evaluateSafetyCheckIn(checkIn, startMs + 35 * 60_000);
    expect(missed.state).toBe('missed');
    expect(missed.disclaimer).toBe(SAFETY_NON_EMERGENCY_DISCLAIMER);

    const confirmed = evaluateSafetyCheckIn(
      { ...checkIn, confirmedAt: '2026-12-18T18:20:00Z' },
      startMs + 40 * 60_000,
    );
    expect(confirmed.state).toBe('confirmed');
  });

  it('computes journey analytics summary across trips and stays', () => {
    const entries: TimelineEntry[] = [
      {
        id: 'stay-1',
        type: 'stay',
        title: 'Home',
        subtitle: 'Morning',
        startTime: '2026-12-18T07:00:00Z',
        endTime: '2026-12-18T08:00:00Z',
        durationMinutes: 60,
      },
      {
        id: 'trip-1',
        type: 'trip',
        title: 'Commute',
        subtitle: 'Driving',
        startTime: '2026-12-18T08:00:00Z',
        endTime: '2026-12-18T08:30:00Z',
        durationMinutes: 30,
        distanceKm: 8.5,
        transportMode: 'driving',
      },
      {
        id: 'trip-2',
        type: 'trip',
        title: 'Evening Walk',
        subtitle: 'Walking',
        startTime: '2026-12-18T18:00:00Z',
        endTime: '2026-12-18T18:20:00Z',
        durationMinutes: 20,
        distanceKm: 1.6,
        transportMode: 'walking',
      },
    ];

    const summary = computeJourneyAnalytics(entries);
    expect(summary.totalTrips).toBe(2);
    expect(summary.totalStays).toBe(1);
    expect(summary.totalDistanceKm).toBe(10.1);
    expect(summary.totalTravelMinutes).toBe(50);
    expect(summary.totalStationaryMinutes).toBe(60);
    expect(summary.modeBreakdown.driving).toBe(1);
    expect(summary.modeBreakdown.walking).toBe(1);
  });

  it('documents iOS platform limits without claiming Android parity', () => {
    expect(IOS_PLATFORM_LIMITATIONS.maxMonitoredRegions).toBe(20);
    expect(IOS_PLATFORM_LIMITATIONS.supportsPersistentForegroundNotificationService).toBe(false);
    expect(IOS_PLATFORM_LIMITATIONS.supportsArbitraryAppUsageStats).toBe(false);
  });
});
