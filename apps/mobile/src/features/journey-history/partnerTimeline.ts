import { formatDurationMinutes } from '../../utils/format';
import { ServerLocationItem } from '../../services/apiClient';
import { AppLanguage } from '../../i18n/translations';
import { haversineDistanceMeters } from '../location-intelligence/quality';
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
 * filtering out impossible GPS teleports and capturing movements between
 * both named Saved Places and unnamed streets/areas.
 */
export function reconstructPartnerTimeline(
  partnerLocations: ServerLocationItem[],
  savedPlaces: SavedPlace[],
  lang: AppLanguage = 'en',
): TimelineEntry[] {
  const clean = partnerLocations.filter(
    (p) => p.accuracyMeters <= 250 && p.confidence !== 'unavailable',
  );
  if (clean.length === 0) return [];

  const sorted = [...clean].sort(
    (a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt),
  );

  const entries: TimelineEntry[] = [];
  let segPoints: ServerLocationItem[] = [sorted[0]];

  const flushSegment = (pts: ServerLocationItem[]) => {
    if (pts.length === 0) return;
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
    for (let i = 1; i < pts.length; i++) {
      totalMeters += haversineDistanceMeters(
        { latitude: pts[i - 1].latitude, longitude: pts[i - 1].longitude },
        { latitude: pts[i].latitude, longitude: pts[i].longitude },
      );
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

    const durationMin = Math.max(
      1,
      Math.round((Date.parse(last.recordedAt) - Date.parse(first.recordedAt)) / 60000),
    );
    const originLabel = labelForPoint(firstCoords, savedPlaces, lang);
    const destLabel = labelForPoint(lastCoords, savedPlaces, lang);
    const matchedPlace = savedPlaces.find(
      (p) => haversineDistanceMeters(p.coordinates, firstCoords) <= p.radiusMeters,
    );

    const isRealTrip =
      pts.length >= 2 &&
      totalMeters >= 150 &&
      (netDisplacementMeters >= 80 || maxSpanMeters >= 150);

    if (isRealTrip) {
      const avgSpeed = speedCount > 0 ? speedSum / speedCount : 0;
      const mode = inferTransport(
        avgSpeed > 0 ? avgSpeed : totalMeters / Math.max(60, durationMin * 60),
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
        hasMissingDataGap: false,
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
    } else if (durationMin >= 3 || entries.length === 0) {
      entries.push({
        id: `stay-${first.id}`,
        type: 'stay',
        title: originLabel,
        subtitle:
          lang === 'fa'
            ? `توقف • ${formatDurationMinutes(durationMin, lang)} (${formatHm(first.recordedAt)})`
            : `Stayed • ${formatDurationMinutes(durationMin, lang)} (${formatHm(first.recordedAt)})`,
        startTime: first.recordedAt,
        endTime: last.recordedAt,
        durationMinutes: durationMin,
        placeId: matchedPlace?.id ?? null,
        coordinates: firstCoords,
        confidenceSummary: last.confidence === 'high' ? 'high' : 'medium',
      });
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

    if (gapMin > 15 || impliedSpeedMps > 55 || stepMeters > 20000) {
      flushSegment(segPoints);
      segPoints = [curr];
    } else {
      segPoints.push(curr);
    }
  }
  flushSegment(segPoints);

  // Merge consecutive stays at the same place/area (within 250m or same title)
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
