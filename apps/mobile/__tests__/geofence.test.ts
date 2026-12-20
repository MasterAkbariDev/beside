import { describe, expect, it } from 'vitest';
import {
  evaluateGeofenceTransition,
  GeofenceState,
} from '../src/features/geofencing/stateMachine';
import { SavedPlace } from '../src/types/domain';

const HOME_PLACE: SavedPlace = {
  id: 'place-home',
  name: 'Home',
  category: 'home',
  coordinates: { latitude: 35.7219, longitude: 51.3347 },
  radiusMeters: 150,
  color: '#72D6B0',
  notifyArrival: true,
  notifyDeparture: true,
  monitoredPartnerId: 'partner-sara',
  createdAt: '2026-11-01T00:00:00Z',
};

describe('Geofence state machine', () => {
  it('ignores low-confidence coordinates', () => {
    const initial: GeofenceState = {
      occupancy: 'outside',
      pendingTransition: null,
      pendingSinceMs: null,
      lastEventTimestampMs: null,
    };
    const res = evaluateGeofenceTransition({
      place: HOME_PLACE,
      coordinates: HOME_PLACE.coordinates,
      accuracyMeters: 250,
      confidence: 'low',
      timestampMs: 1_000_000,
      state: initial,
    });
    expect(res.emittedEvent).toBeNull();
    expect(res.nextState.occupancy).toBe('outside');
  });

  it('requires dwell confirmation before emitting arrived', () => {
    const s0: GeofenceState = {
      occupancy: 'outside',
      pendingTransition: null,
      pendingSinceMs: null,
      lastEventTimestampMs: null,
    };

    const r1 = evaluateGeofenceTransition({
      place: HOME_PLACE,
      coordinates: HOME_PLACE.coordinates,
      accuracyMeters: 12,
      confidence: 'high',
      timestampMs: 1_000_000,
      state: s0,
      dwellThresholdMs: 45_000,
    });
    expect(r1.emittedEvent).toBeNull();
    expect(r1.nextState.pendingTransition).toBe('entering');

    const r2 = evaluateGeofenceTransition({
      place: HOME_PLACE,
      coordinates: HOME_PLACE.coordinates,
      accuracyMeters: 12,
      confidence: 'high',
      timestampMs: 1_046_000,
      state: r1.nextState,
      dwellThresholdMs: 45_000,
    });
    expect(r2.emittedEvent).toBe('arrived');
    expect(r2.nextState.occupancy).toBe('inside');
  });
});
