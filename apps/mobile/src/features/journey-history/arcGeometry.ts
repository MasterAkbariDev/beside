import { Coordinates } from '../../types/domain';
import { isValidCoordinates } from '../location-intelligence/quality';

export interface ElevatedArcData {
  /** Elevated Bezier curve in the "air" above the ground */
  airArc: [number, number][];
  /** Flat direct line directly underneath on the ground plane */
  groundShadow: [number, number][];
  origin: Coordinates;
  destination: Coordinates;
}

/**
 * Generates an elevated 3D-style curved arc between origin and destination plus a
 * corresponding flat ground shadow directly beneath it so users instantly read
 * "went from A → to B".
 */
export function buildElevatedArc(
  origin: Coordinates,
  destination: Coordinates,
  steps = 36,
): ElevatedArcData | null {
  if (!isValidCoordinates(origin) || !isValidCoordinates(destination)) {
    return null;
  }

  const dLat = destination.latitude - origin.latitude;
  const dLon = destination.longitude - origin.longitude;
  const distDeg = Math.hypot(dLat, dLon);
  const liftLat =
    distDeg < 0.0002
      ? 0.0008
      : Math.min(0.08, Math.max(0.0022, distDeg * 0.32));

  // Quadratic Bezier control point lifted "northward" in map latitude to evoke aerial height.
  const ctrlLon = (origin.longitude + destination.longitude) / 2;
  const ctrlLat = (origin.latitude + destination.latitude) / 2 + liftLat;

  const airArc: [number, number][] = [];
  const groundShadow: [number, number][] = [];
  const count = Math.max(8, steps);

  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const inv = 1 - t;
    const lon =
      inv * inv * origin.longitude +
      2 * inv * t * ctrlLon +
      t * t * destination.longitude;
    const lat =
      inv * inv * origin.latitude +
      2 * inv * t * ctrlLat +
      t * t * destination.latitude;
    airArc.push([lon, lat]);

    groundShadow.push([
      origin.longitude + dLon * t,
      origin.latitude + dLat * t,
    ]);
  }

  return { airArc, groundShadow, origin, destination };
}

export function samplePointAt(
  points: [number, number][],
  progress: number,
): Coordinates | null {
  if (!points || points.length === 0) return null;
  const clamped = Math.max(0, Math.min(1, progress));
  const scaled = clamped * (points.length - 1);
  const idx = Math.floor(scaled);
  const nextIdx = Math.min(points.length - 1, idx + 1);
  const frac = scaled - idx;
  const p0 = points[idx];
  const p1 = points[nextIdx];
  return {
    longitude: p0[0] + (p1[0] - p0[0]) * frac,
    latitude: p0[1] + (p1[1] - p0[1]) * frac,
  };
}
