import { Coordinates, PlaceSuggestion, SavedPlace } from '../../types/domain';
import { haversineDistanceMeters } from '../location-intelligence/quality';

export interface VisitRecordInput {
  coordinates: Coordinates;
  arrivedAt: string;
  dwellMinutes: number;
  confidence: 'high' | 'medium' | 'low' | 'unavailable';
}

export interface PlaceRecognitionThresholds {
  minVisits: number;
  minDistinctDays: number;
  minDwellMinutes: number;
  clusterRadiusMeters: number;
}

export const DEFAULT_PLACE_THRESHOLDS: PlaceRecognitionThresholds = {
  minVisits: 5,
  minDistinctDays: 3,
  minDwellMinutes: 15,
  clusterRadiusMeters: 160,
};

/**
 * Spatial clustering over partner visit records to surface recurring-place suggestions
 * without auto-assigning names. Excludes areas already covered by SavedPlaces.
 */
export function detectRecurringPartnerPlaces(
  visits: VisitRecordInput[],
  existingPlaces: SavedPlace[],
  thresholds: PlaceRecognitionThresholds = DEFAULT_PLACE_THRESHOLDS,
): PlaceSuggestion[] {
  const qualified = visits.filter(
    (v) =>
      v.dwellMinutes >= thresholds.minDwellMinutes &&
      (v.confidence === 'high' || v.confidence === 'medium'),
  );

  const clusters: { center: Coordinates; items: VisitRecordInput[] }[] = [];

  for (const v of qualified) {
    const alreadySaved = existingPlaces.some(
      (p) =>
        haversineDistanceMeters(v.coordinates, p.coordinates) <=
        p.radiusMeters + 50,
    );
    if (alreadySaved) continue;

    const match = clusters.find(
      (c) =>
        haversineDistanceMeters(v.coordinates, c.center) <=
        thresholds.clusterRadiusMeters,
    );
    if (match) {
      match.items.push(v);
      const n = match.items.length;
      match.center = {
        latitude:
          match.items.reduce((acc, i) => acc + i.coordinates.latitude, 0) / n,
        longitude:
          match.items.reduce((acc, i) => acc + i.coordinates.longitude, 0) / n,
      };
    } else {
      clusters.push({ center: { ...v.coordinates }, items: [v] });
    }
  }

  const suggestions: PlaceSuggestion[] = [];
  for (let i = 0; i < clusters.length; i++) {
    const c = clusters[i];
    const distinctDays = new Set(c.items.map((x) => x.arrivedAt.slice(0, 10)))
      .size;
    if (
      c.items.length >= thresholds.minVisits &&
      distinctDays >= thresholds.minDistinctDays
    ) {
      const avgDwellMinutes = Math.round(
        c.items.reduce((acc, x) => acc + x.dwellMinutes, 0) / c.items.length,
      );
      suggestions.push({
        id: `auto-sug-${i + 1}`,
        coordinates: c.center,
        visitCount: c.items.length,
        distinctDays,
        windowDays: 14,
        avgDwellMinutes,
        suggestedCategory: 'custom',
        areaLabel: 'Frequent Partner Area',
      });
    }
  }

  return suggestions;
}
