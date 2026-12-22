import {
  JourneyPoint,
  LocationConfidence,
  LocationSample,
  SavedPlace,
  TimelineEntry,
  TransportMode,
  TripStop,
} from '../../types/domain';
import { haversineDistanceMeters } from '../location-intelligence/quality';
import { formatDurationMinutes } from '../../utils/format';

const STATIONARY_RADIUS_M = 75;
const DEPARTURE_DISTANCE_M = 120;
const MIN_STAY_MINUTES = 4;
const MIN_INTERMEDIATE_STOP_MIN = 2;
const MISSING_DATA_GAP_MS = 5 * 60_000;

function formatHHMM(iso: string): string {
  const d = new Date(iso);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function estimateTransportMode(
  avgSpeedMps: number,
  maxSpeedMps: number,
): TransportMode {
  if (maxSpeedMps <= 0.6) return 'unknown';
  if (avgSpeedMps <= 2.1 && maxSpeedMps <= 2.8) return 'walking';
  if (avgSpeedMps <= 6.5 && maxSpeedMps <= 9.5) return 'cycling';
  if (maxSpeedMps > 8.0) return 'driving';
  return 'unknown';
}

function matchSavedPlace(
  sample: LocationSample,
  places: SavedPlace[],
): SavedPlace | null {
  for (const place of places) {
    const dist = haversineDistanceMeters(sample.coordinates, place.coordinates);
    if (dist <= place.radiusMeters + 25) {
      return place;
    }
  }
  return null;
}

function summarizeConfidence(samples: LocationSample[]): LocationConfidence {
  if (samples.some((s) => s.confidence === 'high')) return 'high';
  if (samples.some((s) => s.confidence === 'medium')) return 'medium';
  return 'low';
}

function buildTripEntry(
  id: string,
  samples: LocationSample[],
  originPlace: SavedPlace | null,
  destPlace: SavedPlace | null,
): TimelineEntry {
  let distanceMeters = 0;
  let speedSum = 0;
  let maxSpeed = 0;
  let hasMissingDataGap = false;
  const stops: TripStop[] = [];
  const routePoints: JourneyPoint[] = [];

  for (let i = 0; i < samples.length; i++) {
    const cur = samples[i];
    const spd = cur.speedMps ?? 0;
    speedSum += spd;
    if (spd > maxSpeed) maxSpeed = spd;

    routePoints.push({
      coordinates: cur.coordinates,
      timestamp: formatHHMM(cur.timestamp),
      speedMps: spd,
      accuracyMeters: cur.accuracyMeters,
      confidence: cur.confidence,
    });

    if (i > 0) {
      const prev = samples[i - 1];
      distanceMeters += haversineDistanceMeters(prev.coordinates, cur.coordinates);
      const dtMs = Date.parse(cur.timestamp) - Date.parse(prev.timestamp);
      if (dtMs > MISSING_DATA_GAP_MS) {
        hasMissingDataGap = true;
      }
      if (i < samples.length - 1 && spd < 0.7 && dtMs >= MIN_INTERMEDIATE_STOP_MIN * 60_000) {
        stops.push({
          id: `stop-${id}-${i}`,
          coordinates: cur.coordinates,
          label: `Stop (${formatDurationMinutes(Math.round(dtMs / 60_000))})`,
          arrivedAt: formatHHMM(prev.timestamp),
          departedAt: formatHHMM(cur.timestamp),
          dwellMinutes: Math.round(dtMs / 60_000),
        });
      }
    }
  }

  const startIso = samples[0].timestamp;
  const endIso = samples[samples.length - 1].timestamp;
  const durationMinutes = Math.max(
    1,
    Math.round((Date.parse(endIso) - Date.parse(startIso)) / 60_000),
  );
  const distanceKm = Number((distanceMeters / 1000).toFixed(1));
  const avgSpeed = speedSum / Math.max(1, samples.length);
  const transportMode = estimateTransportMode(avgSpeed, maxSpeed);

  const originName = originPlace?.name ?? 'Previous location';
  const destinationName = destPlace?.name ?? 'Destination';
  const title = destPlace
    ? `Journey to ${destPlace.name}`
    : originPlace
      ? `Journey from ${originPlace.name}`
      : 'Recorded Journey';

  const modeLabel =
    transportMode === 'unknown' ? 'Mode unknown' : `${transportMode} (est.)`;

  return {
    id,
    type: 'trip',
    title,
    subtitle: `${distanceKm} km • ${modeLabel}${stops.length > 0 ? ` • ${stops.length} stop` : ''}`,
    startTime: formatHHMM(startIso),
    endTime: formatHHMM(endIso),
    durationMinutes,
    originName,
    destinationName,
    distanceKm,
    transportMode,
    confidenceSummary: summarizeConfidence(samples),
    hasMissingDataGap,
    stops,
    routePoints,
  };
}

/**
 * Reconstructs stationary stays and trips from chronological LocationSamples.
 * Ignores brief GPS fluctuations that do not sustain >120m departure.
 */
export function reconstructTimelineFromSamples(
  rawSamples: LocationSample[],
  savedPlaces: SavedPlace[],
): TimelineEntry[] {
  const samples = [...rawSamples]
    .filter((s) => s.confidence !== 'unavailable')
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));

  if (samples.length < 2) return [];

  const entries: TimelineEntry[] = [];
  let mode: 'stay' | 'trip' = 'stay';
  let segmentSamples: LocationSample[] = [samples[0]];
  let anchor = samples[0];
  let lastStayPlace: SavedPlace | null = matchSavedPlace(samples[0], savedPlaces);

  for (let i = 1; i < samples.length; i++) {
    const cur = samples[i];
    const distFromAnchor = haversineDistanceMeters(
      anchor.coordinates,
      cur.coordinates,
    );

    if (mode === 'stay') {
      if (distFromAnchor > DEPARTURE_DISTANCE_M) {
        const stayDurationMin = Math.round(
          (Date.parse(segmentSamples[segmentSamples.length - 1].timestamp) -
            Date.parse(segmentSamples[0].timestamp)) /
            60_000,
        );
        if (stayDurationMin >= MIN_STAY_MINUTES) {
          const matched = matchSavedPlace(anchor, savedPlaces);
          lastStayPlace = matched;
          entries.push({
            id: `stay-${entries.length + 1}`,
            type: 'stay',
            title: matched?.name ?? 'Stationary Area',
            subtitle: `Still • ${formatDurationMinutes(stayDurationMin)}`,
            startTime: formatHHMM(segmentSamples[0].timestamp),
            endTime: formatHHMM(
              segmentSamples[segmentSamples.length - 1].timestamp,
            ),
            durationMinutes: stayDurationMin,
            placeId: matched?.id ?? null,
            confidenceSummary: summarizeConfidence(segmentSamples),
          });
        }
        mode = 'trip';
        segmentSamples = [
          segmentSamples[segmentSamples.length - 1],
          cur,
        ];
        anchor = cur;
      } else {
        segmentSamples.push(cur);
      }
    } else {
      // Currently in 'trip' mode: check if dwelling within STATIONARY_RADIUS_M
      const distFromTripAnchor = haversineDistanceMeters(
        anchor.coordinates,
        cur.coordinates,
      );
      if (distFromTripAnchor <= STATIONARY_RADIUS_M) {
        const dwellMin =
          (Date.parse(cur.timestamp) - Date.parse(anchor.timestamp)) / 60_000;
        if (dwellMin >= MIN_STAY_MINUTES) {
          // Finalize trip up to anchor
          const anchorIdx = segmentSamples.indexOf(anchor);
          const tripSamples =
            anchorIdx > 0
              ? segmentSamples.slice(0, anchorIdx + 1)
              : segmentSamples;
          const destPlace = matchSavedPlace(anchor, savedPlaces);
          if (tripSamples.length >= 2) {
            entries.push(
              buildTripEntry(
                `trip-${entries.length + 1}`,
                tripSamples,
                lastStayPlace,
                destPlace,
              ),
            );
          }
          mode = 'stay';
          segmentSamples = [anchor, cur];
          lastStayPlace = destPlace;
        } else {
          segmentSamples.push(cur);
        }
      } else {
        anchor = cur;
        segmentSamples.push(cur);
      }
    }
  }

  // Finalize trailing segment
  if (mode === 'stay') {
    const stayDurationMin = Math.round(
      (Date.parse(segmentSamples[segmentSamples.length - 1].timestamp) -
        Date.parse(segmentSamples[0].timestamp)) /
        60_000,
    );
    if (stayDurationMin >= MIN_STAY_MINUTES) {
      const matched = matchSavedPlace(anchor, savedPlaces);
      entries.push({
        id: `stay-${entries.length + 1}`,
        type: 'stay',
        title: matched?.name ?? 'Stationary Area',
        subtitle: `Still • ${formatDurationMinutes(stayDurationMin)}`,
        startTime: formatHHMM(segmentSamples[0].timestamp),
        endTime: formatHHMM(segmentSamples[segmentSamples.length - 1].timestamp),
        durationMinutes: stayDurationMin,
        placeId: matched?.id ?? null,
        confidenceSummary: summarizeConfidence(segmentSamples),
      });
    }
  } else if (segmentSamples.length >= 2) {
    const destPlace = matchSavedPlace(
      segmentSamples[segmentSamples.length - 1],
      savedPlaces,
    );
    entries.push(
      buildTripEntry(
        `trip-${entries.length + 1}`,
        segmentSamples,
        lastStayPlace,
        destPlace,
      ),
    );
  }

  return entries;
}
