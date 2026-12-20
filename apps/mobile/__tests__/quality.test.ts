import { describe, expect, it } from 'vitest';
import {
  assessLocationQuality,
  haversineDistanceMeters,
} from '../src/features/location-intelligence/quality';
import { LocationSample } from '../src/types/domain';

describe('Location Intelligence quality & jump detection', () => {
  it('classifies accurate recent fix as high confidence / fresh', () => {
    const res = assessLocationQuality({
      accuracyMeters: 12,
      ageSeconds: 10,
      trackingStatus: 'sharing_active',
      currentCoordinates: { latitude: 35.7219, longitude: 51.3347 },
      timestampMs: 1_700_000_010_000,
    });
    expect(res.confidence).toBe('high');
    expect(res.presentationState).toBe('fresh');
    expect(res.isJumpOutlier).toBe(false);
  });

  it('classifies degraded accuracy (85m) as medium confidence / approximate', () => {
    const res = assessLocationQuality({
      accuracyMeters: 85,
      ageSeconds: 20,
      trackingStatus: 'sharing_active',
      currentCoordinates: { latitude: 35.7219, longitude: 51.3347 },
      timestampMs: 1_700_000_020_000,
    });
    expect(res.confidence).toBe('medium');
    expect(res.presentationState).toBe('approximate');
  });

  it('flags impossible coordinate jumps as low confidence outlier', () => {
    const prev: LocationSample = {
      id: 'p1',
      coordinates: { latitude: 35.7219, longitude: 51.3347 },
      accuracyMeters: 12,
      timestamp: new Date(1_700_000_000_000).toISOString(),
      provider: 'gnss',
      speedMps: 5,
      headingDeg: 0,
      confidence: 'high',
      presentationState: 'fresh',
      isFiltered: true,
    };

    const res = assessLocationQuality({
      accuracyMeters: 15,
      ageSeconds: 5,
      trackingStatus: 'sharing_active',
      previous: prev,
      currentCoordinates: { latitude: 35.9, longitude: 51.5 }, // > 20km away in 10s
      timestampMs: 1_700_000_010_000,
    });

    expect(res.isJumpOutlier).toBe(true);
    expect(res.confidence).toBe('low');
    expect(res.suspiciousReason).toContain('Implausible coordinate jump');
  });

  it('returns unavailable when permission is revoked', () => {
    const res = assessLocationQuality({
      accuracyMeters: 10,
      ageSeconds: 5,
      trackingStatus: 'permission_revoked',
      currentCoordinates: { latitude: 35.7219, longitude: 51.3347 },
      timestampMs: 1_700_000_010_000,
    });
    expect(res.confidence).toBe('unavailable');
    expect(res.presentationState).toBe('unavailable');
  });

  it('computes haversine distance accurately', () => {
    const d = haversineDistanceMeters(
      { latitude: 35.7219, longitude: 51.3347 },
      { latitude: 35.7219, longitude: 51.3347 },
    );
    expect(d).toBe(0);
  });

  it('detects ping-pong oscillation across three rapid fixes', () => {
    const baseMs = 1_700_000_000_000;
    const p0: LocationSample = {
      id: 'p0',
      coordinates: { latitude: 35.7219, longitude: 51.3347 },
      accuracyMeters: 15,
      timestamp: new Date(baseMs).toISOString(),
      provider: 'wifi',
      speedMps: 0,
      headingDeg: 0,
      confidence: 'high',
      presentationState: 'fresh',
      isFiltered: true,
    };
    const p1: LocationSample = {
      id: 'p1',
      coordinates: { latitude: 35.7229, longitude: 51.3347 }, // ~111m north
      accuracyMeters: 20,
      timestamp: new Date(baseMs + 5_000).toISOString(),
      provider: 'wifi',
      speedMps: 0,
      headingDeg: 0,
      confidence: 'high',
      presentationState: 'fresh',
      isFiltered: true,
    };

    const res = assessLocationQuality({
      accuracyMeters: 20,
      ageSeconds: 2,
      trackingStatus: 'sharing_active',
      previousBefore: p0,
      previous: p1,
      currentCoordinates: { latitude: 35.72195, longitude: 51.3347 }, // snaps back south
      timestampMs: baseMs + 10_000,
    });
    expect(res.isOscillation).toBe(true);
    expect(res.confidence).toBe('low');
  });

  it('reports elevated probabilistic spoof risk when OS flags mock provider', () => {
    const res = assessLocationQuality({
      accuracyMeters: 10,
      ageSeconds: 2,
      isMockProvider: true,
      trackingStatus: 'sharing_active',
      currentCoordinates: { latitude: 35.7219, longitude: 51.3347 },
      timestampMs: 1_700_000_000_000,
    });
    expect(res.spoofRisk).toBe('elevated');
    expect(res.confidence).toBe('medium');
    expect(res.suspiciousReason).toContain('Mock location provider');
  });
});
