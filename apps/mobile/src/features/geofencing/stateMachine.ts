import { Coordinates, LocationConfidence, SavedPlace } from '../../types/domain';
import { haversineDistanceMeters } from '../location-intelligence/quality';

export type GeofenceOccupancy = 'inside' | 'outside' | 'unknown';

export interface GeofenceState {
  occupancy: GeofenceOccupancy;
  pendingTransition: 'entering' | 'exiting' | null;
  pendingSinceMs: number | null;
  lastEventTimestampMs: number | null;
}

export interface GeofenceEvaluationInput {
  place: SavedPlace;
  coordinates: Coordinates;
  accuracyMeters: number;
  confidence: LocationConfidence;
  timestampMs: number;
  state: GeofenceState;
  dwellThresholdMs?: number;
  hysteresisMeters?: number;
  dedupCooldownMs?: number;
}

export interface GeofenceEvaluationResult {
  nextState: GeofenceState;
  emittedEvent: 'arrived' | 'departed' | null;
}

const DEFAULT_DWELL_MS = 45_000;
const DEFAULT_HYSTERESIS_M = 25;
const DEFAULT_DEDUP_COOLDOWN_MS = 120_000;

/**
 * Evaluates geofence transitions with accuracy validation, hysteresis,
 * dwell confirmation, and duplicate event prevention.
 */
export function evaluateGeofenceTransition(
  input: GeofenceEvaluationInput,
): GeofenceEvaluationResult {
  const {
    place,
    coordinates,
    accuracyMeters,
    confidence,
    timestampMs,
    state,
    dwellThresholdMs = DEFAULT_DWELL_MS,
    hysteresisMeters = DEFAULT_HYSTERESIS_M,
    dedupCooldownMs = DEFAULT_DEDUP_COOLDOWN_MS,
  } = input;

  // Reject unreliable coordinates to avoid false arrival/departure notifications
  if (confidence === 'low' || confidence === 'unavailable' || accuracyMeters > 100) {
    return { nextState: state, emittedEvent: null };
  }

  const distance = haversineDistanceMeters(coordinates, place.coordinates);
  const enterBoundary = place.radiusMeters;
  const exitBoundary = place.radiusMeters + hysteresisMeters;

  const isWithinEnter = distance <= enterBoundary;
  const isBeyondExit = distance > exitBoundary;

  if (state.occupancy === 'unknown') {
    return {
      nextState: {
        ...state,
        occupancy: isWithinEnter ? 'inside' : 'outside',
        pendingTransition: null,
        pendingSinceMs: null,
      },
      emittedEvent: null,
    };
  }

  const inCooldown =
    state.lastEventTimestampMs !== null &&
    timestampMs - state.lastEventTimestampMs < dedupCooldownMs;

  if (state.occupancy === 'outside' && isWithinEnter) {
    if (state.pendingTransition !== 'entering') {
      return {
        nextState: {
          ...state,
          pendingTransition: 'entering',
          pendingSinceMs: timestampMs,
        },
        emittedEvent: null,
      };
    }

    const elapsed = timestampMs - (state.pendingSinceMs ?? timestampMs);
    if (elapsed >= dwellThresholdMs && !inCooldown) {
      return {
        nextState: {
          occupancy: 'inside',
          pendingTransition: null,
          pendingSinceMs: null,
          lastEventTimestampMs: timestampMs,
        },
        emittedEvent: 'arrived',
      };
    }
    return { nextState: state, emittedEvent: null };
  }

  if (state.occupancy === 'inside' && isBeyondExit) {
    if (state.pendingTransition !== 'exiting') {
      return {
        nextState: {
          ...state,
          pendingTransition: 'exiting',
          pendingSinceMs: timestampMs,
        },
        emittedEvent: null,
      };
    }

    const elapsed = timestampMs - (state.pendingSinceMs ?? timestampMs);
    if (elapsed >= dwellThresholdMs && !inCooldown) {
      return {
        nextState: {
          occupancy: 'outside',
          pendingTransition: null,
          pendingSinceMs: null,
          lastEventTimestampMs: timestampMs,
        },
        emittedEvent: 'departed',
      };
    }
    return { nextState: state, emittedEvent: null };
  }

  // Clear pending transition if user moved back before dwell completed
  if (state.pendingTransition !== null) {
    return {
      nextState: {
        ...state,
        pendingTransition: null,
        pendingSinceMs: null,
      },
      emittedEvent: null,
    };
  }

  return { nextState: state, emittedEvent: null };
}
