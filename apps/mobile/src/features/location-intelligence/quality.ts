import {
  Coordinates,
  LocationConfidence,
  LocationPresentationState,
  LocationSample,
  TrackingAvailabilityStatus,
} from '../../types/domain';

const EARTH_RADIUS_M = 6_371_000;
const MAX_PLAUSIBLE_GROUND_SPEED_MPS = 55; // ~198 km/h
export const LOCATION_FRESH_MS = 180_000; // 3 minutes
export const LOCATION_LAST_KNOWN_MS = 900_000; // 15 minutes
export const MOVEMENT_FRESH_MS = 180_000; // 3 minutes

export function isValidCoordinates(
  coords: Coordinates | null | undefined,
): coords is Coordinates {
  return Boolean(
    coords &&
      Number.isFinite(coords.latitude) &&
      Number.isFinite(coords.longitude) &&
      coords.latitude >= -90 &&
      coords.latitude <= 90 &&
      coords.longitude >= -180 &&
      coords.longitude <= 180,
  );
}

export function hasUsableLocation(
  sample: LocationSample | null | undefined,
): boolean {
  if (!sample) return false;
  if (
    sample.confidence === 'unavailable' ||
    sample.presentationState === 'unavailable'
  ) {
    return false;
  }
  const ts = sample.timestamp ? Date.parse(sample.timestamp) : NaN;
  if (!Number.isFinite(ts) || ts < 946_684_800_000) return false;
  return isValidCoordinates(sample.coordinates);
}

/**
 * Determines whether foreground tracking should force a fresh location acquisition
 * even when the user appears stationary (missing, invalid, or stale cached fix).
 */
export function shouldForceStationaryRefresh(
  sample: LocationSample | null | undefined,
  nowMs = Date.now(),
  maxAgeMs = LOCATION_FRESH_MS,
): boolean {
  if (!hasUsableLocation(sample)) return true;
  const ts = sample?.timestamp ? Date.parse(sample.timestamp) : NaN;
  if (!Number.isFinite(ts)) return true;
  return nowMs - ts >= maxAgeMs;
}

export function computeLocationPresentationState(
  recordedAtIso: string,
  isOnline: boolean,
  accuracyMeters = 0,
  nowMs = Date.now(),
): LocationPresentationState {
  const ts = recordedAtIso ? Date.parse(recordedAtIso) : NaN;
  if (!Number.isFinite(ts) || ts < 946_684_800_000) return 'unavailable';
  const ageMs = Math.max(0, nowMs - ts);
  if (ageMs >= LOCATION_LAST_KNOWN_MS) return 'stale';
  if (!isOnline || ageMs >= LOCATION_FRESH_MS) return 'last_known';
  if (accuracyMeters > 25) return 'approximate';
  return 'fresh';
}

export function haversineDistanceMeters(a: Coordinates, b: Coordinates): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export type SpoofRiskLevel = 'none' | 'low' | 'elevated';

export interface QualityInput {
  accuracyMeters: number;
  ageSeconds: number;
  isMockProvider?: boolean;
  trackingStatus: TrackingAvailabilityStatus;
  previous?: LocationSample;
  previousBefore?: LocationSample;
  currentCoordinates: Coordinates;
  timestampMs: number;
}

export interface QualityAssessment {
  confidence: LocationConfidence;
  presentationState: LocationPresentationState;
  isJumpOutlier: boolean;
  isOscillation: boolean;
  spoofRisk: SpoofRiskLevel;
  suspiciousReason: string | null;
}

function bearingRad(a: Coordinates, b: Coordinates): number {
  const dLon = ((b.longitude - a.longitude) * Math.PI) / 180;
  const lat1 = (a.latitude * Math.PI) / 180;
  const lat2 = (b.latitude * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return Math.atan2(y, x);
}

/**
 * Evaluates raw location measurement quality without fabricating confidence percentages.
 * Detects impossible jumps, cell/Wi-Fi ping-pong oscillations, late fixes, and probabilistic spoof risk.
 */
export function assessLocationQuality(input: QualityInput): QualityAssessment {
  const {
    accuracyMeters,
    ageSeconds,
    isMockProvider = false,
    trackingStatus,
    previous,
    previousBefore,
    currentCoordinates,
    timestampMs,
  } = input;

  if (
    trackingStatus === 'permission_revoked' ||
    trackingStatus === 'location_services_disabled' ||
    trackingStatus === 'location_unavailable' ||
    trackingStatus === 'tracking_unavailable'
  ) {
    return {
      confidence: 'unavailable',
      presentationState: 'unavailable',
      isJumpOutlier: false,
      isOscillation: false,
      spoofRisk: 'none',
      suspiciousReason: null,
    };
  }

  let isJumpOutlier = false;
  let isOscillation = false;
  let spoofRisk: SpoofRiskLevel = isMockProvider ? 'elevated' : 'none';
  let suspiciousReason: string | null = isMockProvider
    ? 'Mock location provider flag reported by OS'
    : null;

  if (previous) {
    const prevMs = Date.parse(previous.timestamp);
    const dtSeconds = (timestampMs - prevMs) / 1000;
    if (dtSeconds < 0) {
      isJumpOutlier = true;
      spoofRisk = spoofRisk === 'elevated' ? 'elevated' : 'low';
      suspiciousReason = 'Late-arriving measurement older than latest accepted fix';
    } else if (dtSeconds > 0 && dtSeconds < 120) {
      const dist = haversineDistanceMeters(previous.coordinates, currentCoordinates);
      const impliedSpeed = dist / dtSeconds;
      if (impliedSpeed > MAX_PLAUSIBLE_GROUND_SPEED_MPS && dist > 350) {
        isJumpOutlier = true;
        spoofRisk = 'elevated';
        suspiciousReason = `Implausible coordinate jump (${Math.round(impliedSpeed * 3.6)} km/h)`;
      } else if (previousBefore && dtSeconds < 30 && dist > 60) {
        const leg1 = haversineDistanceMeters(
          previousBefore.coordinates,
          previous.coordinates,
        );
        if (leg1 > 60) {
          const b1 = bearingRad(previousBefore.coordinates, previous.coordinates);
          const b2 = bearingRad(previous.coordinates, currentCoordinates);
          const angleDiff = Math.abs(Math.atan2(Math.sin(b2 - b1), Math.cos(b2 - b1)));
          if (angleDiff > (140 * Math.PI) / 180) {
            isOscillation = true;
            suspiciousReason = 'Repeated position oscillation detected';
          }
        }
      }
    }
  }

  if (isJumpOutlier || isOscillation || accuracyMeters > 100 || ageSeconds > 600) {
    return {
      confidence: 'low',
      presentationState: ageSeconds > 300 ? 'stale' : 'last_known',
      isJumpOutlier,
      isOscillation,
      spoofRisk,
      suspiciousReason,
    };
  }

  if (accuracyMeters > 25 || ageSeconds > 60 || isMockProvider) {
    return {
      confidence: 'medium',
      presentationState: ageSeconds > 180 ? 'last_known' : 'approximate',
      isJumpOutlier: false,
      isOscillation: false,
      spoofRisk,
      suspiciousReason,
    };
  }

  return {
    confidence: 'high',
    presentationState: 'fresh',
    isJumpOutlier: false,
    isOscillation: false,
    spoofRisk,
    suspiciousReason,
  };
}

export function formatConfidenceLabel(confidence: LocationConfidence): string {
  switch (confidence) {
    case 'high':
      return 'High confidence';
    case 'medium':
      return 'Medium confidence';
    case 'low':
      return 'Low confidence';
    case 'unavailable':
      return 'Unavailable';
  }
}

export function formatPresentationLabel(state: LocationPresentationState): string {
  switch (state) {
    case 'fresh':
      return 'Live';
    case 'approximate':
      return 'Approximate';
    case 'last_known':
      return 'Last known';
    case 'stale':
      return 'Outdated';
    case 'unavailable':
      return 'Unavailable';
  }
}
