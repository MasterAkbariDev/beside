import {
  Coordinates,
  OfflineRegionPackage,
  SavedPlace,
  TimelineEntry,
} from '../../types/domain';
import { haversineDistanceMeters } from '../location-intelligence/quality';

export interface GeoBounds {
  ne: Coordinates;
  sw: Coordinates;
}

/**
 * Estimates offline vector tile package size in MB for a bounding box and zoom range.
 * Caps zoom appropriately to prevent tile-pyramid explosion.
 */
export function estimateRegionSizeMb(
  bounds: GeoBounds,
  minZoom: number,
  maxZoom: number,
): number {
  const latSpanKm =
    (Math.abs(bounds.ne.latitude - bounds.sw.latitude) * 111.32);
  const midLatRad =
    (((bounds.ne.latitude + bounds.sw.latitude) / 2) * Math.PI) / 180;
  const lonSpanKm =
    Math.abs(bounds.ne.longitude - bounds.sw.longitude) *
    111.32 *
    Math.cos(midLatRad);

  const areaKm2 = Math.max(1, latSpanKm * lonSpanKm);
  const zoomFactor = Math.pow(1.65, Math.max(0, maxZoom - 12));
  const estMb = areaKm2 * 0.24 * zoomFactor + (maxZoom - minZoom + 1) * 0.8;
  return Number(Math.max(4.5, estMb).toFixed(1));
}

export function isBoundsCoveredByExisting(
  candidate: GeoBounds,
  existing: OfflineRegionPackage[],
): boolean {
  return existing.some((pkg) => {
    if (pkg.status !== 'downloaded') return false;
    return (
      candidate.sw.latitude >= pkg.bounds.sw.latitude - 0.005 &&
      candidate.sw.longitude >= pkg.bounds.sw.longitude - 0.005 &&
      candidate.ne.latitude <= pkg.bounds.ne.latitude + 0.005 &&
      candidate.ne.longitude <= pkg.bounds.ne.longitude + 0.005
    );
  });
}

/**
 * Analyzes saved places and trip corridors locally to generate user-approved
 * offline map download suggestions without transferring raw history.
 */
export function generateSmartOfflineSuggestions(
  savedPlaces: SavedPlace[],
  trips: TimelineEntry[],
  existingPackages: OfflineRegionPackage[],
  availableStorageMb: number,
): OfflineRegionPackage[] {
  const suggestions: OfflineRegionPackage[] = [];

  for (const place of savedPlaces) {
    const bounds: GeoBounds = {
      ne: {
        latitude: place.coordinates.latitude + 0.025,
        longitude: place.coordinates.longitude + 0.03,
      },
      sw: {
        latitude: place.coordinates.latitude - 0.025,
        longitude: place.coordinates.longitude - 0.03,
      },
    };
    if (isBoundsCoveredByExisting(bounds, existingPackages)) continue;

    const estMb = estimateRegionSizeMb(bounds, 10, 15);
    if (estMb > availableStorageMb * 0.5) continue;

    suggestions.push({
      id: `smart-place-${place.id}`,
      name: `${place.name} Surroundings`,
      subtitle: 'Covers ~5 km around saved place',
      reason: `Saved Place: ${place.name}`,
      bounds,
      minZoom: 10,
      maxZoom: 15,
      estimatedSizeMb: estMb,
      status: 'suggested',
      progress: 0,
    });
  }

  for (const trip of trips) {
    if (trip.type !== 'trip' || !trip.routePoints || trip.routePoints.length < 2) {
      continue;
    }
    const lats = trip.routePoints.map((p) => p.coordinates.latitude);
    const lons = trip.routePoints.map((p) => p.coordinates.longitude);
    const bounds: GeoBounds = {
      ne: { latitude: Math.max(...lats) + 0.01, longitude: Math.max(...lons) + 0.01 },
      sw: { latitude: Math.min(...lats) - 0.01, longitude: Math.min(...lons) - 0.01 },
    };
    if (isBoundsCoveredByExisting(bounds, existingPackages)) continue;

    const span = haversineDistanceMeters(bounds.sw, bounds.ne);
    if (span < 1500) continue;

    const estMb = estimateRegionSizeMb(bounds, 10, 14);
    if (estMb > availableStorageMb * 0.6) continue;

    suggestions.push({
      id: `smart-corridor-${trip.id}`,
      name: `${trip.originName ?? 'Origin'} ↔ ${trip.destinationName ?? 'Destination'}`,
      subtitle: 'Frequent travel corridor',
      reason: `Recurring route (${trip.distanceKm ?? 0} km)`,
      bounds,
      minZoom: 10,
      maxZoom: 14,
      estimatedSizeMb: estMb,
      status: 'suggested',
      progress: 0,
    });
  }

  return suggestions;
}
