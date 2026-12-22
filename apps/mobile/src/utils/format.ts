import { Coordinates, TrackingAvailabilityStatus } from '../types/domain';

export function formatLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatRelativeTime(
  isoString: string,
  nowMs = Date.now(),
  lang: 'en' | 'fa' = 'en',
): string {
  const parsed = isoString ? Date.parse(isoString) : NaN;
  if (Number.isNaN(parsed) || parsed < 946684800000) {
    return lang === 'fa' ? 'نامشخص' : 'Not synced';
  }
  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (lang === 'fa') {
    if (diffSec < 15) return 'هم‌اکنون';
    if (diffSec < 60) return `${diffSec} ثانیه پیش`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} دقیقه پیش`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr} ساعت پیش`;
    return `${Math.floor(diffHr / 24)} روز پیش`;
  }
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

export function formatCompactTime(
  isoString: string,
  nowMs = Date.now(),
  lang: 'en' | 'fa' = 'en',
): string {
  const parsed = isoString ? Date.parse(isoString) : NaN;
  if (Number.isNaN(parsed) || parsed < 946684800000) {
    return '—';
  }
  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (lang === 'fa') {
    if (diffSec < 15) return 'الان';
    if (diffSec < 60) return `${diffSec} ث`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} د`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr} س`;
    return `${Math.floor(diffHr / 24)} ر`;
  }
  if (diffSec < 15) return 'now';
  if (diffSec < 60) return `${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return `${Math.floor(diffHr / 24)}d`;
}

export function formatDurationMinutes(
  minutes: number,
  lang: 'en' | 'fa' = 'en',
): string {
  if (!Number.isFinite(minutes) || minutes < 0) return '—';
  const rounded = Math.round(minutes);
  if (lang === 'fa') {
    if (rounded < 60) return `${rounded} دقیقه`;
    const h = Math.floor(rounded / 60);
    const m = rounded % 60;
    return m > 0 ? `${h} ساعت و ${m} دقیقه` : `${h} ساعت`;
  }
  if (rounded < 60) return `${rounded} min`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function formatDistance(
  meters: number,
  lang: 'en' | 'fa' = 'en',
): string {
  if (lang === 'fa') {
    if (meters < 1000) return `${Math.round(meters)} متر`;
    return `${(meters / 1000).toFixed(1)} کیلومتر`;
  }
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatTrackingStatus(status: TrackingAvailabilityStatus): {
  label: string;
  isHealthy: boolean;
} {
  switch (status) {
    case 'sharing_active':
      return { label: 'Sharing active', isHealthy: true };
    case 'sharing_paused':
      return { label: 'Sharing paused', isHealthy: true };
    case 'tracking_resumed':
      return { label: 'Tracking resumed', isHealthy: true };
    case 'permission_revoked':
      return { label: 'Location permission revoked', isHealthy: false };
    case 'precise_unavailable':
      return { label: 'Precise location unavailable', isHealthy: false };
    case 'location_services_disabled':
      return { label: 'Device location services off', isHealthy: false };
    case 'tracking_unavailable':
      return { label: 'Tracking temporarily unavailable', isHealthy: false };
    case 'background_restricted':
      return { label: 'Background tracking restricted', isHealthy: false };
    case 'device_offline':
      return { label: 'Device offline', isHealthy: false };
    case 'location_stale':
      return { label: 'Location stale', isHealthy: false };
    case 'location_unavailable':
      return { label: 'Location unavailable', isHealthy: false };
  }
}

/**
 * Generates a GeoJSON Polygon approximating a geographic circle in meters
 * for MapLibre ShapeSource rendering (accuracy rings & geofence boundaries).
 */
export function createGeoJsonCircle(
  center: Coordinates,
  radiusMeters: number,
  steps = 28,
) {
  const coords: [number, number][] = [];
  const earthRadius = 6_371_000;
  const latRad = (center.latitude * Math.PI) / 180;
  const lonRad = (center.longitude * Math.PI) / 180;
  const angularDist = radiusMeters / earthRadius;

  for (let i = 0; i <= steps; i++) {
    const bearing = (i * 2 * Math.PI) / steps;
    const pLat = Math.asin(
      Math.sin(latRad) * Math.cos(angularDist) +
        Math.cos(latRad) * Math.sin(angularDist) * Math.cos(bearing),
    );
    const pLon =
      lonRad +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angularDist) * Math.cos(latRad),
        Math.cos(angularDist) - Math.sin(latRad) * Math.sin(pLat),
      );
    coords.push([(pLon * 180) / Math.PI, (pLat * 180) / Math.PI]);
  }

  return {
    type: 'Feature' as const,
    properties: {},
    geometry: {
      type: 'Polygon' as const,
      coordinates: [coords],
    },
  };
}
