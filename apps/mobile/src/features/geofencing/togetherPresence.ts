import { LocationSample } from '../../types/domain';
import {
  hasUsableLocation,
  haversineDistanceMeters,
  LOCATION_LAST_KNOWN_MS,
} from '../location-intelligence/quality';

export type TogetherState =
  | 'together'
  | 'nearby'
  | 'moving_apart'
  | 'separated'
  | 'unknown';

export interface TogetherPresenceSnapshot {
  state: TogetherState;
  distanceMeters: number | null;
  togetherConsecutive: number;
  separatedConsecutive: number;
  proximityAlertArmed: boolean;
  lastTransitionAt: string | null;
}

export interface EvaluateTogetherInput {
  previous: TogetherPresenceSnapshot | null;
  selfLocation: LocationSample;
  partnerLocation: LocationSample;
  partnerOnline: boolean;
  partnerSharingPaused?: boolean;
  proximityRadiusMeters?: number;
  nowMs?: number;
}

export interface EvaluateTogetherResult {
  snapshot: TogetherPresenceSnapshot;
  proximityAlertFired: boolean;
}

const MAX_RELIABLE_ACCURACY_M = 100;
const TOGETHER_ENTER_M = 120;
const TOGETHER_EXIT_M = 220;
const NEARBY_ENTER_M = 600;
const NEARBY_EXIT_M = 850;
const REQUIRED_SAMPLES = 2;

export const INITIAL_TOGETHER_SNAPSHOT: TogetherPresenceSnapshot = {
  state: 'unknown',
  distanceMeters: null,
  togetherConsecutive: 0,
  separatedConsecutive: 0,
  proximityAlertArmed: true,
  lastTransitionAt: null,
};

/**
 * Hysteresis-backed state machine for partner proximity & together status.
 * Never treats a single noisy/inaccurate/stale GPS reading as proof partners are together.
 */
export function evaluateTogetherPresence(
  input: EvaluateTogetherInput,
): EvaluateTogetherResult {
  const prev = input.previous ?? INITIAL_TOGETHER_SNAPSHOT;
  const nowMs = input.nowMs ?? Date.now();
  const radius = Math.max(100, Math.min(5000, input.proximityRadiusMeters ?? 500));
  const rearmRadius = radius + Math.max(150, radius * 0.4);

  if (input.partnerSharingPaused || !input.partnerOnline) {
    return {
      snapshot: {
        ...prev,
        state: 'unknown',
        distanceMeters: null,
        togetherConsecutive: 0,
        separatedConsecutive: 0,
      },
      proximityAlertFired: false,
    };
  }

  const selfOk = hasUsableLocation(input.selfLocation);
  const partnerOk = hasUsableLocation(input.partnerLocation);
  if (!selfOk || !partnerOk) {
    return {
      snapshot: {
        ...prev,
        state: 'unknown',
        distanceMeters: null,
        togetherConsecutive: 0,
        separatedConsecutive: 0,
      },
      proximityAlertFired: false,
    };
  }

  const selfAge = nowMs - Date.parse(input.selfLocation.timestamp);
  const partnerAge = nowMs - Date.parse(input.partnerLocation.timestamp);
  const bothFresh =
    Number.isFinite(selfAge) &&
    Number.isFinite(partnerAge) &&
    selfAge <= LOCATION_LAST_KNOWN_MS &&
    partnerAge <= LOCATION_LAST_KNOWN_MS;
  const bothAccurate =
    input.selfLocation.accuracyMeters <= MAX_RELIABLE_ACCURACY_M &&
    input.partnerLocation.accuracyMeters <= MAX_RELIABLE_ACCURACY_M;

  if (!bothFresh || !bothAccurate) {
    return {
      snapshot: {
        ...prev,
        state: 'unknown',
        distanceMeters: null,
        togetherConsecutive: 0,
        separatedConsecutive: 0,
      },
      proximityAlertFired: false,
    };
  }

  const dist = haversineDistanceMeters(
    input.selfLocation.coordinates,
    input.partnerLocation.coordinates,
  );
  const nowIso = new Date(nowMs).toISOString();

  let togetherConsecutive = dist <= TOGETHER_ENTER_M ? prev.togetherConsecutive + 1 : 0;
  let separatedConsecutive = dist >= TOGETHER_EXIT_M ? prev.separatedConsecutive + 1 : 0;

  let nextState: TogetherState = prev.state;
  if (dist <= TOGETHER_ENTER_M) {
    if (prev.state === 'together' || togetherConsecutive >= REQUIRED_SAMPLES) {
      nextState = 'together';
    } else {
      nextState = 'nearby';
    }
  } else if (dist <= NEARBY_ENTER_M) {
    if (prev.state === 'together' && dist < TOGETHER_EXIT_M) {
      nextState = 'together';
    } else if (prev.state === 'together' && separatedConsecutive >= REQUIRED_SAMPLES) {
      nextState = 'moving_apart';
    } else {
      nextState = 'nearby';
    }
  } else if (dist <= NEARBY_EXIT_M && prev.state === 'nearby') {
    nextState = 'moving_apart';
  } else {
    nextState = 'separated';
  }

  let proximityAlertArmed = prev.proximityAlertArmed;
  let proximityAlertFired = false;
  if (dist <= radius && proximityAlertArmed && prev.distanceMeters !== null && prev.distanceMeters > radius) {
    proximityAlertFired = true;
    proximityAlertArmed = false;
  } else if (dist >= rearmRadius) {
    proximityAlertArmed = true;
  }

  return {
    snapshot: {
      state: nextState,
      distanceMeters: Math.round(dist),
      togetherConsecutive,
      separatedConsecutive,
      proximityAlertArmed,
      lastTransitionAt: nextState !== prev.state ? nowIso : prev.lastTransitionAt,
    },
    proximityAlertFired,
  };
}

export function translateTogetherState(
  state: TogetherState,
  lang: 'en' | 'fa',
): string {
  switch (state) {
    case 'together':
      return lang === 'fa' ? 'کنار هم' : 'Together';
    case 'nearby':
      return lang === 'fa' ? 'نزدیک هم' : 'Nearby';
    case 'moving_apart':
      return lang === 'fa' ? 'در حال دور شدن' : 'Moving apart';
    case 'separated':
      return lang === 'fa' ? 'دور از هم' : 'Apart';
    default:
      return lang === 'fa' ? 'نامشخص' : 'Unknown';
  }
}

export function isWithinQuietHours(
  quietStart: string,
  quietEnd: string,
  date = new Date(),
): boolean {
  if (!quietStart || !quietEnd || quietStart.length !== 5 || quietEnd.length !== 5) {
    return false;
  }
  const [sh, sm] = quietStart.split(':').map(Number);
  const [eh, em] = quietEnd.split(':').map(Number);
  if ([sh, sm, eh, em].some((n) => !Number.isFinite(n))) return false;
  const startMin = sh * 60 + sm;
  const endMin = eh * 60 + em;
  const curMin = date.getHours() * 60 + date.getMinutes();
  if (startMin === endMin) return false;
  if (startMin < endMin) {
    return curMin >= startMin && curMin < endMin;
  }
  return curMin >= startMin || curMin < endMin;
}
