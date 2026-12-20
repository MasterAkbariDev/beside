import { describe, expect, it } from 'vitest';
import { evaluateTrackingPolicy } from '../src/features/tracking/policy';
import { assessLocationQuality } from '../src/features/location-intelligence/quality';
import {
  evaluateGeofenceTransition,
  GeofenceState,
} from '../src/features/geofencing/stateMachine';
import { SavedPlace } from '../src/types/domain';

const WORK_PLACE: SavedPlace = {
  id: 'place-work',
  name: 'Design Studio',
  category: 'work',
  coordinates: { latitude: 35.756, longitude: 51.409 },
  radiusMeters: 200,
  color: '#F497AA',
  notifyArrival: true,
  notifyDeparture: true,
  monitoredPartnerId: 'partner-sara',
  createdAt: '2026-11-01T00:00:00Z',
};

describe('Phase 11 — Production Hardening Scenarios', () => {
  it('adapts seamlessly from stationary hours to active movement and offline batching', () => {
    const stationaryOffline = evaluateTrackingPolicy({
      profile: 'balanced',
      isMoving: false,
      batteryPercent: 64,
      isCharging: false,
      isOnline: false,
      nearGeofence: false,
    });
    expect(stationaryOffline.useContinuousGps).toBe(false);
    expect(stationaryOffline.targetIntervalSec).toBeGreaterThanOrEqual(120);

    const movingOffline = evaluateTrackingPolicy({
      profile: 'balanced',
      isMoving: true,
      batteryPercent: 62,
      isCharging: false,
      isOnline: false,
      nearGeofence: true,
    });
    expect(movingOffline.useContinuousGps).toBe(false);
    expect(movingOffline.desiredAccuracy).toBe('high');
    expect(movingOffline.targetIntervalSec).toBeLessThanOrEqual(30);
    expect(movingOffline.syncBatchIntervalSec).toBe(0);
  });

  it('rejects impossible GPS jumps and classifies deteriorated accuracy honestly', () => {
    const prevSample = {
      id: 'p0',
      coordinates: { latitude: 35.7, longitude: 51.4 },
      accuracyMeters: 10,
      timestamp: '2026-12-18T08:00:00Z',
      provider: 'gnss' as const,
      speedMps: 4,
      headingDeg: 0,
      confidence: 'high' as const,
      presentationState: 'fresh' as const,
      isFiltered: true,
    };

    // 500 km jump in 10 seconds -> impossible speed outlier
    const jumpAssessment = assessLocationQuality({
      accuracyMeters: 15,
      ageSeconds: 1,
      trackingStatus: 'sharing_active',
      currentCoordinates: { latitude: 39.7, longitude: 55.4 },
      timestampMs: Date.parse('2026-12-18T08:00:10Z'),
      previous: prevSample,
    });
    expect(jumpAssessment.isJumpOutlier).toBe(true);
    expect(jumpAssessment.confidence).toBe('low');

    // Accuracy deteriorates to 180m -> low confidence, approximate presentation
    const poorAccuracy = assessLocationQuality({
      accuracyMeters: 180,
      ageSeconds: 1,
      trackingStatus: 'sharing_active',
      currentCoordinates: { latitude: 35.7002, longitude: 51.4002 },
      timestampMs: Date.parse('2026-12-18T08:00:25Z'),
      previous: prevSample,
    });
    expect(poorAccuracy.confidence).toBe('low');
    expect(poorAccuracy.presentationState).toBe('last_known');
  });

  it('handles full geofence entry and exit cycle with dwell hysteresis', () => {
    let state: GeofenceState = {
      occupancy: 'outside',
      pendingTransition: null,
      pendingSinceMs: null,
      lastEventTimestampMs: null,
    };

    // Initial high-confidence entry begins pending dwell
    const enter1 = evaluateGeofenceTransition({
      place: WORK_PLACE,
      coordinates: WORK_PLACE.coordinates,
      accuracyMeters: 10,
      confidence: 'high',
      timestampMs: 1_000_000,
      state,
    });
    expect(enter1.emittedEvent).toBeNull();
    state = enter1.nextState;

    // After dwell threshold (e.g. +90s), confirms arrival
    const enter2 = evaluateGeofenceTransition({
      place: WORK_PLACE,
      coordinates: WORK_PLACE.coordinates,
      accuracyMeters: 10,
      confidence: 'high',
      timestampMs: 1_090_000,
      state,
    });
    expect(enter2.emittedEvent).toBe('arrived');
    state = enter2.nextState;
    expect(state.occupancy).toBe('inside');

    // Exit well beyond radius + hysteresis
    const farPoint = { latitude: 35.77, longitude: 51.43 };
    const exit1 = evaluateGeofenceTransition({
      place: WORK_PLACE,
      coordinates: farPoint,
      accuracyMeters: 12,
      confidence: 'high',
      timestampMs: 1_200_000,
      state,
    });
    state = exit1.nextState;

    const exit2 = evaluateGeofenceTransition({
      place: WORK_PLACE,
      coordinates: farPoint,
      accuracyMeters: 12,
      confidence: 'high',
      timestampMs: 1_300_000,
      state,
    });
    expect(exit2.emittedEvent).toBe('departed');
    expect(exit2.nextState.occupancy).toBe('outside');
  });
});
