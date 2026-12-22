import { Coordinates, LocationConfidence } from '../../types/domain';
import { haversineDistanceMeters } from '../location-intelligence/quality';
import { formatDurationMinutes } from '../../utils/format';

export interface EtaInput {
  current: Coordinates;
  destination: Coordinates;
  speedMps: number | null | undefined;
  confidence: LocationConfidence;
}

export interface EtaResult {
  status: 'estimated' | 'arrived' | 'stationary' | 'unavailable';
  distanceKm: number;
  etaMinutes: number | null;
  note: string;
}

/**
 * Calculates an honest route-adjusted ETA using haversine distance and current speed.
 * Never fabricates an ETA when stationary, low-speed, or when location is unavailable.
 */
export function calculateHonestEta(input: EtaInput): EtaResult {
  const distanceMeters = haversineDistanceMeters(input.current, input.destination);
  const distanceKm = Number((distanceMeters / 1000).toFixed(2));

  if (input.confidence === 'unavailable') {
    return {
      status: 'unavailable',
      distanceKm,
      etaMinutes: null,
      note: 'Location unavailable — cannot estimate arrival.',
    };
  }

  if (distanceMeters <= 75) {
    return {
      status: 'arrived',
      distanceKm: 0,
      etaMinutes: 0,
      note: 'Arrived at destination.',
    };
  }

  const speed = input.speedMps ?? 0;
  if (speed < 0.8) {
    return {
      status: 'stationary',
      distanceKm,
      etaMinutes: null,
      note: 'Currently stationary — ETA pauses until movement resumes.',
    };
  }

  // Apply 1.25x urban road-winding factor over straight-line distance
  const effectiveMeters = distanceMeters * 1.25;
  const etaMinutes = Math.max(1, Math.round(effectiveMeters / speed / 60));

  return {
    status: 'estimated',
    distanceKm,
    etaMinutes,
    note: `Estimated ~${formatDurationMinutes(etaMinutes)} (${distanceKm} km remaining).`,
  };
}
