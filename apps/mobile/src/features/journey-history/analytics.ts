import { TimelineEntry, TransportMode } from '../../types/domain';

export interface JourneyAnalyticsSummary {
  totalTrips: number;
  totalStays: number;
  totalDistanceKm: number;
  totalTravelMinutes: number;
  totalStationaryMinutes: number;
  modeBreakdown: Record<TransportMode, number>;
}

export function computeJourneyAnalytics(
  entries: TimelineEntry[],
): JourneyAnalyticsSummary {
  const modeBreakdown: Record<TransportMode, number> = {
    walking: 0,
    running: 0,
    cycling: 0,
    driving: 0,
    transit: 0,
    unknown: 0,
  };

  let totalTrips = 0;
  let totalStays = 0;
  let totalDistanceKm = 0;
  let totalTravelMinutes = 0;
  let totalStationaryMinutes = 0;

  for (const entry of entries) {
    if (entry.type === 'trip') {
      totalTrips += 1;
      totalDistanceKm += entry.distanceKm ?? 0;
      totalTravelMinutes += entry.durationMinutes;
      const mode: TransportMode = entry.transportMode ?? 'unknown';
      modeBreakdown[mode] += 1;
    } else {
      totalStays += 1;
      totalStationaryMinutes += entry.durationMinutes;
    }
  }

  return {
    totalTrips,
    totalStays,
    totalDistanceKm: Number(totalDistanceKm.toFixed(2)),
    totalTravelMinutes,
    totalStationaryMinutes,
    modeBreakdown,
  };
}
