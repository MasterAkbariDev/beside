import { formatDurationMinutes } from '../../utils/format';
import { ServerLocationItem } from '../../services/apiClient';
import { AppLanguage } from '../../i18n/translations';
import { haversineDistanceMeters } from '../location-intelligence/quality';
import { sanitizeLocationHistory } from '../location-intelligence/gpsSanitizer';
import { getDatabase } from '../../database/client';
import { SqliteExecutor } from '../../database/migrations';
import {
  getGeocodeCache,
  getOsrmRouteCache,
  setGeocodeCache,
  setOsrmRouteCache,
} from '../../database/repository';
import {
  Coordinates,
  JourneyPoint,
  SavedPlace,
  TimelineEntry,
  TransportMode,
} from '../../types/domain';

const geocodeCache = new Map<string, string>();
const osrmRouteCache = new Map<string, Coordinates[]>();
const NOMINATIM_MIN_INTERVAL_MS = 1100;
let lastNominatimRequestAt = 0;

async function throttleNominatim(): Promise<void> {
  const waitMs = NOMINATIM_MIN_INTERVAL_MS - (Date.now() - lastNominatimRequestAt);
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  lastNominatimRequestAt = Date.now();
}

function cacheKey(coords: Coordinates, lang: AppLanguage): string {
  return `${coords.latitude.toFixed(3)},${coords.longitude.toFixed(3)},${lang}`;
}

function labelForPoint(
  coords: Coordinates,
  savedPlaces: SavedPlace[],
  lang: AppLanguage,
): string {
  const matched = savedPlaces.find(
    (p) => haversineDistanceMeters(p.coordinates, coords) <= p.radiusMeters,
  );
  if (matched) return matched.name;
  const cached = geocodeCache.get(cacheKey(coords, lang));
  if (cached) return cached;
  return lang === 'fa' ? 'در حال دریافت نام خیابان...' : 'Resolving street...';
}

export async function resolveStreetName(
  coords: Coordinates,
  lang: AppLanguage,
): Promise<string | null> {
  const key = cacheKey(coords, lang);
  const existing = geocodeCache.get(key);
  if (existing) return existing;
  try {
    const db = (await getDatabase()) as unknown as SqliteExecutor;
    const persisted = await getGeocodeCache(db, key);
    if (persisted) {
      geocodeCache.set(key, persisted);
      return persisted;
    }
  } catch {
    // Ignore when SQLite unavailable in tests
  }
  try {
    await throttleNominatim();
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${coords.latitude}&lon=${coords.longitude}&zoom=16&accept-language=${lang}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'BesideApp/1.0' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      address?: {
        road?: string;
        neighbourhood?: string;
        suburb?: string;
        city?: string;
        town?: string;
      };
    };
    const road = data.address?.road;
    const area =
      data.address?.neighbourhood ||
      data.address?.suburb ||
      data.address?.city ||
      data.address?.town;
    const label = [road, area].filter(Boolean).join(lang === 'fa' ? '، ' : ', ');
    if (label) {
      geocodeCache.set(key, label);
      getDatabase()
        .then((db) => setGeocodeCache(db as unknown as SqliteExecutor, key, label))
        .catch(() => {});
      return label;
    }
    return null;
  } catch {
    return null;
  }
}

async function snapRouteToStreets(
  waypoints: Coordinates[],
  mode: TransportMode | undefined,
): Promise<Coordinates[] | null> {
  if (waypoints.length < 2) return null;
  // Take up to 12 evenly spaced waypoints for OSRM
  const sampled =
    waypoints.length <= 12
      ? waypoints
      : Array.from({ length: 12 }, (_, idx) =>
          waypoints[Math.round((idx * (waypoints.length - 1)) / 11)],
        );
  const profile = mode === 'walking' ? 'foot' : mode === 'cycling' ? 'bicycle' : 'driving';
  const coordsStr = sampled.map((c) => `${c.longitude},${c.latitude}`).join(';');
  const key = `${profile}:${coordsStr}`;
  const cached = osrmRouteCache.get(key);
  if (cached) return cached;
  try {
    const db = (await getDatabase()) as unknown as SqliteExecutor;
    const persisted = await getOsrmRouteCache(db, key);
    if (persisted && persisted.length >= 2) {
      osrmRouteCache.set(key, persisted);
      return persisted;
    }
  } catch {
    // Ignore when SQLite unavailable in tests
  }
  try {
    const res = await fetch(
      `https://router.project-osrm.org/route/v1/${profile}/${coordsStr}?overview=full&geometries=geojson`,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      routes?: { geometry?: { coordinates?: [number, number][] } }[];
    };
    const rawCoords = data.routes?.[0]?.geometry?.coordinates;
    if (!rawCoords || rawCoords.length < 2) return null;
    const snapped = rawCoords.map(([lon, lat]) => ({
      latitude: lat,
      longitude: lon,
    }));
    osrmRouteCache.set(key, snapped);
    getDatabase()
      .then((db) => setOsrmRouteCache(db as unknown as SqliteExecutor, key, snapped))
      .catch(() => {});
    return snapped;
  } catch {
    return null;
  }
}

export async function enrichTimelineStreetNames(
  entries: TimelineEntry[],
  savedPlaces: SavedPlace[],
  lang: AppLanguage,
): Promise<TimelineEntry[]> {
  const updated: TimelineEntry[] = [];
  for (const entry of entries) {
    if (entry.type === 'trip' && entry.routePoints && entry.routePoints.length >= 2) {
      const startCoords = entry.routePoints[0].coordinates;
      const endCoords = entry.routePoints[entry.routePoints.length - 1].coordinates;
      const originMatched = savedPlaces.some(
        (p) => haversineDistanceMeters(p.coordinates, startCoords) <= p.radiusMeters,
      );
      const destMatched = savedPlaces.some(
        (p) => haversineDistanceMeters(p.coordinates, endCoords) <= p.radiusMeters,
      );
      const originName = originMatched
        ? entry.originName
        : (await resolveStreetName(startCoords, lang)) || entry.originName;
      const destName = destMatched
        ? entry.destinationName
        : (await resolveStreetName(endCoords, lang)) || entry.destinationName;

      let nextRoutePoints: JourneyPoint[] = entry.routePoints;
      if (entry.routePoints.length < 15) {
        const snapped = await snapRouteToStreets(
          entry.routePoints.map((rp) => rp.coordinates),
          entry.transportMode,
        );
        if (snapped && snapped.length > entry.routePoints.length) {
          const baseFirst = entry.routePoints[0];
          const baseLast = entry.routePoints[entry.routePoints.length - 1];
          const startMs = Date.parse(baseFirst.timestamp);
          const endMs = Date.parse(baseLast.timestamp);
          const validSpan = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs;
          const denom = Math.max(1, snapped.length - 1);
          nextRoutePoints = snapped.map((coords, idx) => {
            const frac = idx / denom;
            const ts = validSpan
              ? new Date(startMs + Math.round((endMs - startMs) * frac)).toISOString()
              : baseFirst.timestamp;
            return {
              coordinates: coords,
              timestamp: ts,
              accuracyMeters: baseFirst.accuracyMeters,
              confidence: baseFirst.confidence,
              speedMps: null,
            };
          });
        }
      }

      updated.push({
        ...entry,
        originName,
        destinationName: destName,
        title: `${originName} → ${destName}`,
        routePoints: nextRoutePoints,
      });
    } else if (entry.type === 'stay' && entry.coordinates) {
      const stayMatched = savedPlaces.some(
        (p) => haversineDistanceMeters(p.coordinates, entry.coordinates!) <= p.radiusMeters,
      );
      const stayName = stayMatched
        ? entry.title
        : (await resolveStreetName(entry.coordinates, lang)) || entry.title;
      updated.push({
        ...entry,
        title: stayName,
      });
    } else {
      updated.push(entry);
    }
  }
  return updated;
}

function formatHm(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function inferTransport(avgSpeedMps: number): TransportMode {
  if (avgSpeedMps >= 5.0) return 'driving';
  if (avgSpeedMps >= 2.2) return 'cycling';
  if (avgSpeedMps >= 0.4) return 'walking';
  return 'unknown';
}

/**
 * Reconstructs partner trips and stays from raw server location history,
 * filtering out impossible GPS teleports, synthetic GNSS spoofing bursts
 * (e.g. Mehrabad Airport ~10 m/s loops), stationary Wi-Fi jitter ("Home → Home"),
 * and trimming stationary lead/tail wait points so trip timings match reality.
 */
export function reconstructPartnerTimeline(
  partnerLocations: ServerLocationItem[],
  savedPlaces: SavedPlace[],
  lang: AppLanguage = 'en',
): TimelineEntry[] {
  const { points: sorted } = sanitizeLocationHistory(partnerLocations);
  if (sorted.length === 0) return [];

  const entries: TimelineEntry[] = [];
  let segPoints: ServerLocationItem[] = [sorted[0]];

  const trimStationaryEdges = (pts: ServerLocationItem[]): ServerLocationItem[] => {
    if (pts.length <= 2) return pts;
    const isMovingPoint = (p: ServerLocationItem, prev: ServerLocationItem | null) => {
      if (typeof p.speedMps === 'number' && Number.isFinite(p.speedMps) && p.speedMps >= 0.8) {
        return true;
      }
      if (prev) {
        const d = haversineDistanceMeters(
          { latitude: prev.latitude, longitude: prev.longitude },
          { latitude: p.latitude, longitude: p.longitude },
        );
        const radius = Math.max(65, Math.min(120, Math.max(p.accuracyMeters, prev.accuracyMeters) * 1.2));
        if (d > radius) return true;
      }
      return false;
    };
    let startIdx = 0;
    while (startIdx < pts.length - 2) {
      const next = pts[startIdx + 1];
      const moved = isMovingPoint(next, pts[startIdx]);
      const distFromFirst = haversineDistanceMeters(
        { latitude: pts[0].latitude, longitude: pts[0].longitude },
        { latitude: next.latitude, longitude: next.longitude },
      );
      if (!moved && distFromFirst <= Math.max(70, pts[0].accuracyMeters * 1.3)) {
        startIdx++;
      } else {
        break;
      }
    }
    let endIdx = pts.length - 1;
    while (endIdx > startIdx + 1) {
      const prev = pts[endIdx - 1];
      const moved = isMovingPoint(pts[endIdx], prev);
      const distFromLast = haversineDistanceMeters(
        { latitude: pts[pts.length - 1].latitude, longitude: pts[pts.length - 1].longitude },
        { latitude: prev.latitude, longitude: prev.longitude },
      );
      if (!moved && distFromLast <= Math.max(70, pts[pts.length - 1].accuracyMeters * 1.3)) {
        endIdx--;
      } else {
        break;
      }
    }
    return pts.slice(startIdx, endIdx + 1);
  };

  const makeStay = (pts: ServerLocationItem[], centerCoords: Coordinates, matchedPlace: SavedPlace | undefined) => {
    const first = pts[0];
    const last = pts[pts.length - 1];
    const durationMin = Math.max(
      1,
      Math.round((Date.parse(last.recordedAt) - Date.parse(first.recordedAt)) / 60000),
    );
    const label = matchedPlace?.name ?? labelForPoint(centerCoords, savedPlaces, lang);
    return {
      id: `stay-${first.id}`,
      type: 'stay' as const,
      title: label,
      subtitle:
        lang === 'fa'
          ? `توقف • ${formatDurationMinutes(durationMin, lang)} (${formatHm(first.recordedAt)})`
          : `Stayed • ${formatDurationMinutes(durationMin, lang)} (${formatHm(first.recordedAt)})`,
      startTime: first.recordedAt,
      endTime: last.recordedAt,
      durationMinutes: durationMin,
      placeId: matchedPlace?.id ?? null,
      coordinates: centerCoords,
      confidenceSummary: (last.confidence === 'high' ? 'high' : 'medium') as 'high' | 'medium',
    };
  };

  const flushSegment = (rawPts: ServerLocationItem[]) => {
    if (rawPts.length === 0) return;
    const pts = trimStationaryEdges(rawPts);
    const first = pts[0];
    const last = pts[pts.length - 1];
    const firstCoords: Coordinates = {
      latitude: first.latitude,
      longitude: first.longitude,
    };
    const lastCoords: Coordinates = {
      latitude: last.latitude,
      longitude: last.longitude,
    };

    let totalMeters = 0;
    let speedSum = 0;
    let speedCount = 0;
    let maxSpanMeters = 0;
    let hasMissingDataGap = false;
    for (let i = 1; i < pts.length; i++) {
      const stepDist = haversineDistanceMeters(
        { latitude: pts[i - 1].latitude, longitude: pts[i - 1].longitude },
        { latitude: pts[i].latitude, longitude: pts[i].longitude },
      );
      totalMeters += stepDist;
      const dtMs = Date.parse(pts[i].recordedAt) - Date.parse(pts[i - 1].recordedAt);
      if (dtMs > 6 * 60_000) hasMissingDataGap = true;
      const fromStart = haversineDistanceMeters(firstCoords, {
        latitude: pts[i].latitude,
        longitude: pts[i].longitude,
      });
      if (fromStart > maxSpanMeters) maxSpanMeters = fromStart;
      if (typeof pts[i].speedMps === 'number' && Number.isFinite(pts[i].speedMps) && pts[i].speedMps! >= 0) {
        speedSum += pts[i].speedMps!;
        speedCount += 1;
      }
    }
    const netDisplacementMeters = haversineDistanceMeters(firstCoords, lastCoords);
    const avgAccuracy =
      pts.reduce((acc, p) => acc + (Number.isFinite(p.accuracyMeters) ? p.accuracyMeters : 50), 0) /
      Math.max(1, pts.length);

    const originPlace = savedPlaces.find(
      (p) => haversineDistanceMeters(p.coordinates, firstCoords) <= p.radiusMeters + Math.min(35, first.accuracyMeters * 0.4),
    );
    const destPlace = savedPlaces.find(
      (p) => haversineDistanceMeters(p.coordinates, lastCoords) <= p.radiusMeters + Math.min(35, last.accuracyMeters * 0.4),
    );

    const sameSavedPlace = Boolean(originPlace && destPlace && originPlace.id === destPlace.id);
    const minRealNet = Math.max(140, avgAccuracy * 2.2);
    // Use accuracy-aware span so good-GPS Work -> delivery (250m-1km) -> Work round trips
    // are PRESERVED, while indoor 100m Wi-Fi jitter around Home (<= 400m) is SUPPRESSED.
    const minRealSpan = sameSavedPlace
      ? Math.max(250, avgAccuracy * 4)
      : Math.max(200, avgAccuracy * 2.6);

    const durationMin = Math.max(
      1,
      Math.round((Date.parse(last.recordedAt) - Date.parse(first.recordedAt)) / 60000),
    );
    const originLabel = originPlace?.name ?? labelForPoint(firstCoords, savedPlaces, lang);
    const destLabel = destPlace?.name ?? labelForPoint(lastCoords, savedPlaces, lang);

    // Suppress "Home -> Home" GPS jitter loops unless user genuinely travelled beyond minRealSpan.
    const sameResolvedArea =
      (sameSavedPlace || netDisplacementMeters <= Math.max(120, avgAccuracy * 1.8)) &&
      maxSpanMeters < minRealSpan;

    const isRealTrip =
      pts.length >= 2 &&
      !sameResolvedArea &&
      totalMeters >= Math.max(180, avgAccuracy * 2.4) &&
      (netDisplacementMeters >= minRealNet || maxSpanMeters >= minRealSpan);

    if (isRealTrip) {
      // Split off leading stationary stay if we trimmed points before departure
      const leadPts = rawPts.slice(0, rawPts.indexOf(first) + 1);
      if (leadPts.length >= 2) {
        const leadMin = (Date.parse(leadPts[leadPts.length - 1].recordedAt) - Date.parse(leadPts[0].recordedAt)) / 60000;
        if (leadMin >= 3) {
          entries.push(makeStay(leadPts, { latitude: leadPts[0].latitude, longitude: leadPts[0].longitude }, originPlace));
        }
      }

      const avgSpeed = speedCount > 0 ? speedSum / speedCount : 0;
      const mode = inferTransport(
        avgSpeed > 0 ? avgSpeed : hasMissingDataGap ? 0 : totalMeters / Math.max(60, durationMin * 60),
      );
      const distKm = Number((totalMeters / 1000).toFixed(2));
      const distText =
        totalMeters < 1000
          ? lang === 'fa'
            ? `${Math.round(totalMeters)} متر`
            : `${Math.round(totalMeters)} m`
          : lang === 'fa'
            ? `${distKm.toFixed(1)} کیلومتر`
            : `${distKm.toFixed(1)} km`;
      entries.push({
        id: `trip-${first.id}`,
        type: 'trip',
        title: `${originLabel} → ${destLabel}`,
        subtitle: `${distText} • ${formatDurationMinutes(durationMin, lang)}`,
        startTime: first.recordedAt,
        endTime: last.recordedAt,
        durationMinutes: durationMin,
        originName: originLabel,
        destinationName: destLabel,
        distanceKm: distKm,
        transportMode: mode,
        confidenceSummary: last.confidence === 'high' ? 'high' : 'medium',
        hasMissingDataGap,
        stops: [],
        routePoints: pts.map((p) => ({
          coordinates: {
            latitude: p.latitude,
            longitude: p.longitude,
          },
          timestamp: p.recordedAt,
          accuracyMeters: p.accuracyMeters,
          confidence:
            p.confidence === 'high' ||
            p.confidence === 'medium' ||
            p.confidence === 'low'
              ? p.confidence
              : 'medium',
          speedMps: p.speedMps,
        })),
      });

      const tailStart = rawPts.indexOf(last);
      const tailPts = tailStart >= 0 ? rawPts.slice(tailStart) : [];
      if (tailPts.length >= 2) {
        const tailMin = (Date.parse(tailPts[tailPts.length - 1].recordedAt) - Date.parse(tailPts[0].recordedAt)) / 60000;
        if (tailMin >= 3) {
          entries.push(makeStay(tailPts, lastCoords, destPlace));
        }
      }
    } else if (
      Math.max(
        1,
        Math.round((Date.parse(rawPts[rawPts.length - 1].recordedAt) - Date.parse(rawPts[0].recordedAt)) / 60000),
      ) >= 3 ||
      entries.length === 0
    ) {
      // Use median coordinate for stationary stay so indoor drift doesn't skew the pin.
      const lats = rawPts.map((p) => p.latitude).sort((a, b) => a - b);
      const lons = rawPts.map((p) => p.longitude).sort((a, b) => a - b);
      const medCoords: Coordinates = {
        latitude: lats[Math.floor(lats.length / 2)],
        longitude: lons[Math.floor(lons.length / 2)],
      };
      const matchedMed = savedPlaces.find(
        (p) => haversineDistanceMeters(p.coordinates, medCoords) <= p.radiusMeters + 35,
      );
      entries.push(makeStay(rawPts, medCoords, matchedMed));
    }
  };

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    const dtSec = Math.max(
      1,
      (Date.parse(curr.recordedAt) - Date.parse(prev.recordedAt)) / 1000,
    );
    const gapMin = dtSec / 60;
    const stepMeters = haversineDistanceMeters(
      { latitude: prev.latitude, longitude: prev.longitude },
      { latitude: curr.latitude, longitude: curr.longitude },
    );
    const impliedSpeedMps = stepMeters / dtSec;

    if (gapMin > 12 || impliedSpeedMps > 42 || stepMeters > 15000) {
      flushSegment(segPoints);
      segPoints = [curr];
    } else {
      segPoints.push(curr);
    }
  }
  flushSegment(segPoints);

  // Merge consecutive stays at the same place/area (within 250m or same saved place)
  const merged: TimelineEntry[] = [];
  for (const item of entries) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.type === 'stay' &&
      item.type === 'stay' &&
      prev.coordinates &&
      item.coordinates &&
      (haversineDistanceMeters(prev.coordinates, item.coordinates) <= 250 ||
        (prev.placeId && prev.placeId === item.placeId))
    ) {
      const totalMin = Math.max(
        1,
        Math.round((Date.parse(item.endTime) - Date.parse(prev.startTime)) / 60000),
      );
      prev.endTime = item.endTime;
      prev.durationMinutes = totalMin;
      prev.subtitle =
        lang === 'fa'
          ? `توقف • ${formatDurationMinutes(totalMin, lang)} (${formatHm(prev.startTime)})`
          : `Stayed • ${formatDurationMinutes(totalMin, lang)} (${formatHm(prev.startTime)})`;
    } else {
      merged.push(item);
    }
  }

  return merged.reverse();
}
