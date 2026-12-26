import {
  HistoryRetention,
  LocationSample,
  OfflineRegionPackage,
  PairAlert,
  PartnerMessage,
  SavedPlace,
  TimelineEntry,
  TrackingProfile,
} from '../types/domain';
import { SqliteExecutor } from './migrations';
import { formatDurationMinutes } from '../utils/format';

interface PlaceRow {
  id: string;
  name: string;
  category: SavedPlace['category'];
  latitude: number;
  longitude: number;
  radius_meters: number;
  color: string;
  notify_arrival: number;
  notify_departure: number;
  monitored_partner_id: string;
  created_at: string;
}

interface PackageRow {
  id: string;
  name: string;
  subtitle: string;
  reason: string;
  ne_lat: number;
  ne_lon: number;
  sw_lat: number;
  sw_lon: number;
  min_zoom: number;
  max_zoom: number;
  estimated_size_mb: number;
  status: OfflineRegionPackage['status'];
  progress: number;
  downloaded_at: string | null;
}

interface NotificationRow {
  id: string;
  category: PairAlert['category'];
  title: string;
  description: string;
  timestamp: string;
  is_read: number;
  severity: PairAlert['severity'];
  place_name: string | null;
}

interface PreferencesRow {
  raw_points_retention: HistoryRetention;
  tracking_profile: TrackingProfile;
}

export async function seedInitialDataIfEmpty(db: SqliteExecutor): Promise<void> {
  // Purge legacy mock rows if upgrading from an older pre-release install
  await db.runAsync(
    "DELETE FROM places WHERE id IN ('place-home', 'place-work', 'place-uni');",
  );
  await db.runAsync(
    "DELETE FROM notifications WHERE id IN ('alert-1', 'alert-2', 'alert-3', 'alert-4', 'alert-5');",
  );
  await db.runAsync(
    "DELETE FROM trips WHERE id IN ('tl-1', 'tl-2', 'tl-3', 'tl-4');",
  );
  await db.runAsync(
    "DELETE FROM place_visits WHERE id IN ('tl-1', 'tl-2', 'tl-3', 'tl-4');",
  );

  await db.runAsync(
    "DELETE FROM map_packages WHERE id IN ('pkg-home', 'pkg-corridor', 'pkg-uni', 'pkg-tehran-city');",
  );

  const existingPrefs = await db.getFirstAsync<{ cnt: number }>(
    'SELECT COUNT(*) as cnt FROM history_preferences;',
  );
  if ((existingPrefs?.cnt ?? 0) === 0) {
    await savePreferences(db, 'balanced', '30d');
  }
}

export async function listPlaces(db: SqliteExecutor): Promise<SavedPlace[]> {
  const rows = await db.getAllAsync<PlaceRow>(
    'SELECT * FROM places ORDER BY created_at ASC;',
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    category: r.category,
    coordinates: { latitude: r.latitude, longitude: r.longitude },
    radiusMeters: r.radius_meters,
    color: r.color,
    notifyArrival: r.notify_arrival === 1,
    notifyDeparture: r.notify_departure === 1,
    monitoredPartnerId: r.monitored_partner_id,
    createdAt: r.created_at,
  }));
}

export async function upsertPlace(
  db: SqliteExecutor,
  place: SavedPlace,
): Promise<void> {
  await db.runAsync(
    `INSERT INTO places (
      id, name, category, latitude, longitude, radius_meters, color,
      notify_arrival, notify_departure, monitored_partner_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      category = excluded.category,
      latitude = excluded.latitude,
      longitude = excluded.longitude,
      radius_meters = excluded.radius_meters,
      color = excluded.color,
      notify_arrival = excluded.notify_arrival,
      notify_departure = excluded.notify_departure;`,
    [
      place.id,
      place.name,
      place.category,
      place.coordinates.latitude,
      place.coordinates.longitude,
      place.radiusMeters,
      place.color,
      place.notifyArrival ? 1 : 0,
      place.notifyDeparture ? 1 : 0,
      place.monitoredPartnerId,
      place.createdAt,
    ],
  );
}

export async function deletePlace(
  db: SqliteExecutor,
  placeId: string,
): Promise<void> {
  await db.runAsync('DELETE FROM places WHERE id = ?;', [placeId]);
}

interface PartnerMessageRow {
  id: string;
  sender: 'self' | 'partner' | 'system';
  kind?: 'text' | 'check_in' | 'system';
  text: string;
  timestamp: string;
  synced: number;
}

export async function listPartnerMessages(
  db: SqliteExecutor,
): Promise<PartnerMessage[]> {
  const rows = await db.getAllAsync<PartnerMessageRow>(
    `SELECT * FROM (
       SELECT * FROM partner_messages ORDER BY timestamp DESC LIMIT 200
     ) ORDER BY timestamp ASC;`,
  );
  return rows.map((r) => ({
    id: r.id,
    sender: r.sender,
    kind: r.kind ?? (r.sender === 'system' ? 'system' : 'text'),
    text: r.text,
    timestamp: r.timestamp,
    synced: r.synced === 1,
  }));
}

export async function listPartnerMessagesPage(
  db: SqliteExecutor,
  opts: { limit?: number; before?: string } = {},
): Promise<{ messages: PartnerMessage[]; hasMore: boolean; nextBefore?: string }> {
  const limit = Math.max(10, Math.min(200, opts.limit ?? 40));
  const rows = opts.before
    ? await db.getAllAsync<PartnerMessageRow>(
        `SELECT * FROM (
           SELECT * FROM partner_messages WHERE timestamp < ? ORDER BY timestamp DESC LIMIT ?
         ) ORDER BY timestamp ASC;`,
        [opts.before, limit + 1],
      )
    : await db.getAllAsync<PartnerMessageRow>(
        `SELECT * FROM (
           SELECT * FROM partner_messages ORDER BY timestamp DESC LIMIT ?
         ) ORDER BY timestamp ASC;`,
        [limit + 1],
      );
  const hasMore = rows.length > limit;
  const trimmed = hasMore ? rows.slice(rows.length - limit) : rows;
  const messages = trimmed.map((r) => ({
    id: r.id,
    sender: r.sender,
    kind: r.kind ?? (r.sender === 'system' ? 'system' : 'text'),
    text: r.text,
    timestamp: r.timestamp,
    synced: r.synced === 1,
  }));
  return {
    messages,
    hasMore,
    nextBefore: hasMore && messages.length > 0 ? messages[0].timestamp : undefined,
  };
}

export async function insertPartnerMessage(
  db: SqliteExecutor,
  msg: PartnerMessage,
): Promise<void> {
  await db.runAsync(
    `INSERT OR IGNORE INTO partner_messages (
      id, sender, kind, text, timestamp, synced
    ) VALUES (?, ?, ?, ?, ?, ?);`,
    [
      msg.id,
      msg.sender,
      msg.kind ?? (msg.sender === 'system' ? 'system' : 'text'),
      msg.text,
      msg.timestamp,
      msg.synced ? 1 : 0,
    ],
  );
}

export async function listMapPackages(
  db: SqliteExecutor,
): Promise<OfflineRegionPackage[]> {
  const rows = await db.getAllAsync<PackageRow>(
    'SELECT * FROM map_packages ORDER BY name ASC;',
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    subtitle: r.subtitle,
    reason: r.reason,
    bounds: {
      ne: { latitude: r.ne_lat, longitude: r.ne_lon },
      sw: { latitude: r.sw_lat, longitude: r.sw_lon },
    },
    minZoom: r.min_zoom,
    maxZoom: r.max_zoom,
    estimatedSizeMb: r.estimated_size_mb,
    status: r.status,
    progress: r.progress,
    downloadedAt: r.downloaded_at ?? undefined,
  }));
}

export async function upsertMapPackage(
  db: SqliteExecutor,
  pkg: OfflineRegionPackage,
): Promise<void> {
  await db.runAsync(
    `INSERT INTO map_packages (
      id, name, subtitle, reason, ne_lat, ne_lon, sw_lat, sw_lon,
      min_zoom, max_zoom, estimated_size_mb, status, progress, downloaded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      status = excluded.status,
      progress = excluded.progress,
      downloaded_at = excluded.downloaded_at;`,
    [
      pkg.id,
      pkg.name,
      pkg.subtitle,
      pkg.reason,
      pkg.bounds.ne.latitude,
      pkg.bounds.ne.longitude,
      pkg.bounds.sw.latitude,
      pkg.bounds.sw.longitude,
      pkg.minZoom,
      pkg.maxZoom,
      pkg.estimatedSizeMb,
      pkg.status,
      pkg.progress,
      pkg.downloadedAt ?? null,
    ],
  );
}

export async function listNotifications(
  db: SqliteExecutor,
): Promise<PairAlert[]> {
  const rows = await db.getAllAsync<NotificationRow>(
    'SELECT * FROM notifications ORDER BY timestamp DESC LIMIT 100;',
  );
  return rows.map((r) => ({
    id: r.id,
    category: r.category,
    title: r.title,
    description: r.description,
    timestamp: r.timestamp,
    isRead: r.is_read === 1,
    severity: r.severity,
    placeName: r.place_name ?? undefined,
  }));
}

export async function upsertNotification(
  db: SqliteExecutor,
  alert: PairAlert,
): Promise<void> {
  await db.runAsync(
    `INSERT INTO notifications (
      id, category, title, description, timestamp, is_read, severity, place_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET is_read = excluded.is_read;`,
    [
      alert.id,
      alert.category,
      alert.title,
      alert.description,
      alert.timestamp,
      alert.isRead ? 1 : 0,
      alert.severity,
      alert.placeName ?? null,
    ],
  );
}

export async function markNotificationRead(
  db: SqliteExecutor,
  alertId: string,
): Promise<void> {
  await db.runAsync('UPDATE notifications SET is_read = 1 WHERE id = ?;', [
    alertId,
  ]);
}

export async function markAllNotificationsRead(
  db: SqliteExecutor,
): Promise<void> {
  await db.runAsync('UPDATE notifications SET is_read = 1 WHERE is_read = 0;');
}

export async function clearUserData(db: SqliteExecutor): Promise<void> {
  const tables = [
    'places',
    'place_visits',
    'trips',
    'trip_segments',
    'location_points',
    'location_sync_queue',
    'notifications',
    'partner_messages',
    'geofence_events',
    'partners',
    'locations',
    'device_status',
  ];
  for (const table of tables) {
    await db.runAsync(`DELETE FROM ${table};`);
  }
}

export interface QueuedLocationRow {
  id: string;
  payload_json: string;
  created_at: string;
  attempts: number;
  next_retry_at?: string;
}

export async function listPendingLocationQueue(
  db: SqliteExecutor,
  limit = 50,
  nowIso = new Date().toISOString(),
): Promise<QueuedLocationRow[]> {
  return db.getAllAsync<QueuedLocationRow>(
    `SELECT id, payload_json, created_at, attempts, COALESCE(next_retry_at, '') AS next_retry_at
     FROM location_sync_queue
     WHERE next_retry_at = '' OR next_retry_at <= ?
     ORDER BY created_at ASC LIMIT ?;`,
    [nowIso, limit],
  );
}

export async function markQueuedLocationsFailed(
  db: SqliteExecutor,
  rows: Array<{ id: string; attempts: number }>,
  nowMs = Date.now(),
): Promise<void> {
  const nowIso = new Date(nowMs).toISOString();
  for (const row of rows) {
    const nextAttempt = row.attempts + 1;
    // Bounded exponential backoff: 15s, 30s, 60s, ..., capped at 30 min, plus ±15% jitter.
    const baseMs = Math.min(30 * 60_000, 15_000 * Math.pow(2, Math.min(7, nextAttempt - 1)));
    const jitter = 0.85 + Math.random() * 0.3;
    const retryAtIso = new Date(nowMs + Math.round(baseMs * jitter)).toISOString();
    await db.runAsync(
      `UPDATE location_sync_queue
       SET attempts = ?, last_attempt_at = ?, next_retry_at = ?
       WHERE id = ?;`,
      [nextAttempt, nowIso, retryAtIso, row.id],
    );
  }
}

export async function getLocationQueueStats(
  db: SqliteExecutor,
): Promise<{ count: number; oldestCreatedAt: string | null }> {
  const row = await db.getFirstAsync<{ cnt: number; oldest: string | null }>(
    'SELECT COUNT(*) as cnt, MIN(created_at) as oldest FROM location_sync_queue;',
  );
  return {
    count: row?.cnt ?? 0,
    oldestCreatedAt: row?.oldest ?? null,
  };
}

export async function deleteQueuedLocations(
  db: SqliteExecutor,
  ids: string[],
): Promise<void> {
  for (const id of ids) {
    await db.runAsync('DELETE FROM location_sync_queue WHERE id = ?;', [id]);
  }
}

const GEO_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export async function getGeocodeCache(
  db: SqliteExecutor,
  key: string,
  nowMs = Date.now(),
): Promise<string | null> {
  const row = await db.getFirstAsync<{ label: string; updated_at: number }>(
    'SELECT label, updated_at FROM geocode_cache WHERE cache_key = ?;',
    [key],
  );
  if (!row || nowMs - row.updated_at > GEO_CACHE_TTL_MS) return null;
  return row.label;
}

export async function setGeocodeCache(
  db: SqliteExecutor,
  key: string,
  label: string,
  nowMs = Date.now(),
): Promise<void> {
  await db.runAsync(
    `INSERT INTO geocode_cache (cache_key, label, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET label = excluded.label, updated_at = excluded.updated_at;`,
    [key, label, nowMs],
  );
}

export async function getOsrmRouteCache(
  db: SqliteExecutor,
  key: string,
  nowMs = Date.now(),
): Promise<Array<{ latitude: number; longitude: number }> | null> {
  const row = await db.getFirstAsync<{ coords_json: string; updated_at: number }>(
    'SELECT coords_json, updated_at FROM osrm_route_cache WHERE cache_key = ?;',
    [key],
  );
  if (!row || nowMs - row.updated_at > GEO_CACHE_TTL_MS) return null;
  try {
    const parsed = JSON.parse(row.coords_json);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function setOsrmRouteCache(
  db: SqliteExecutor,
  key: string,
  coords: Array<{ latitude: number; longitude: number }>,
  nowMs = Date.now(),
): Promise<void> {
  await db.runAsync(
    `INSERT INTO osrm_route_cache (cache_key, coords_json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET coords_json = excluded.coords_json, updated_at = excluded.updated_at;`,
    [key, JSON.stringify(coords), nowMs],
  );
}

export async function loadPreferences(db: SqliteExecutor): Promise<{
  trackingProfile: TrackingProfile;
  historyRetention: HistoryRetention;
}> {
  const row = await db.getFirstAsync<PreferencesRow>(
    "SELECT raw_points_retention, tracking_profile FROM history_preferences WHERE id = 'default';",
  );
  return {
    trackingProfile: row?.tracking_profile ?? 'balanced',
    historyRetention: row?.raw_points_retention ?? '30d',
  };
}

export async function savePreferences(
  db: SqliteExecutor,
  trackingProfile: TrackingProfile,
  historyRetention: HistoryRetention,
): Promise<void> {
  await db.runAsync(
    `INSERT INTO history_preferences (
      id, raw_points_retention, trip_summaries_retention, tracking_profile, updated_at
    ) VALUES ('default', ?, 'unlimited', ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      raw_points_retention = excluded.raw_points_retention,
      tracking_profile = excluded.tracking_profile,
      updated_at = excluded.updated_at;`,
    [historyRetention, trackingProfile, new Date().toISOString()],
  );
}

export function retentionToDays(retention: HistoryRetention): number | null {
  switch (retention) {
    case '7d':
      return 7;
    case '30d':
      return 30;
    case '90d':
      return 90;
    case 'unlimited':
      return null;
  }
}

export async function pruneExpiredLocationPoints(
  db: SqliteExecutor,
  retention: HistoryRetention,
  nowMs = Date.now(),
): Promise<number> {
  const days = retentionToDays(retention);
  if (days === null) return 0;

  const cutoffIso = new Date(nowMs - days * 86_400_000).toISOString();
  const before = await db.getFirstAsync<{ cnt: number }>(
    'SELECT COUNT(*) as cnt FROM location_points WHERE recorded_at < ?;',
    [cutoffIso],
  );
  await db.runAsync('DELETE FROM location_points WHERE recorded_at < ?;', [
    cutoffIso,
  ]);
  return before?.cnt ?? 0;
}

export async function insertLocationPoint(
  db: SqliteExecutor,
  partnerId: string,
  sample: LocationSample,
  isOutlier: boolean,
): Promise<void> {
  await db.runAsync(
    `INSERT OR IGNORE INTO location_points (
      id, partner_id, latitude, longitude, raw_latitude, raw_longitude,
      accuracy_meters, speed_mps, heading_deg, provider, confidence,
      is_outlier, recorded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
    [
      sample.id,
      partnerId,
      sample.coordinates.latitude,
      sample.coordinates.longitude,
      sample.rawCoordinates?.latitude ?? sample.coordinates.latitude,
      sample.rawCoordinates?.longitude ?? sample.coordinates.longitude,
      sample.accuracyMeters,
      sample.speedMps,
      sample.headingDeg,
      sample.provider,
      sample.confidence,
      isOutlier ? 1 : 0,
      sample.timestamp,
    ],
  );

  if (!isOutlier) {
    await db.runAsync(
      `INSERT OR IGNORE INTO location_sync_queue (
        id, payload_json, created_at, attempts
      ) VALUES (?, ?, ?, 0);`,
      [sample.id, JSON.stringify(sample), sample.timestamp],
    );
  }
}

interface TripRow {
  id: string;
  title: string;
  origin_name: string | null;
  destination_name: string | null;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  distance_km: number;
  transport_mode: TimelineEntry['transportMode'];
  confidence_summary: TimelineEntry['confidenceSummary'];
  has_missing_data_gap: number;
}

interface SegmentRow {
  id: string;
  latitude: number;
  longitude: number;
  speed_mps: number;
  accuracy_meters: number;
  confidence: LocationSample['confidence'];
  recorded_at: string;
  is_stop: number;
  stop_label: string | null;
  dwell_minutes: number | null;
}

interface VisitRow {
  id: string;
  place_id: string | null;
  place_name: string;
  arrived_at: string;
  departed_at: string;
  dwell_minutes: number;
  confidence_summary: TimelineEntry['confidenceSummary'];
}

export async function saveTimelineEntries(
  db: SqliteExecutor,
  partnerId: string,
  dateKey: string,
  entries: TimelineEntry[],
): Promise<void> {
  for (const entry of entries) {
    if (entry.type === 'stay') {
      await db.runAsync(
        `INSERT OR REPLACE INTO place_visits (
          id, partner_id, place_id, place_name, arrived_at, departed_at,
          dwell_minutes, date_key, confidence_summary
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          entry.id,
          partnerId,
          entry.placeId ?? null,
          entry.title,
          entry.startTime,
          entry.endTime,
          entry.durationMinutes,
          dateKey,
          entry.confidenceSummary ?? 'high',
        ],
      );
    } else {
      await db.runAsync(
        `INSERT OR REPLACE INTO trips (
          id, partner_id, title, origin_name, destination_name,
          start_time, end_time, duration_minutes, distance_km,
          transport_mode, confidence_summary, has_missing_data_gap, date_key
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          entry.id,
          partnerId,
          entry.title,
          entry.originName ?? null,
          entry.destinationName ?? null,
          entry.startTime,
          entry.endTime,
          entry.durationMinutes,
          entry.distanceKm ?? 0,
          entry.transportMode ?? 'unknown',
          entry.confidenceSummary ?? 'high',
          entry.hasMissingDataGap ? 1 : 0,
          dateKey,
        ],
      );

      const points = entry.routePoints ?? [];
      for (let i = 0; i < points.length; i++) {
        const pt = points[i];
        await db.runAsync(
          `INSERT OR REPLACE INTO trip_segments (
            id, trip_id, seq, latitude, longitude, speed_mps,
            accuracy_meters, confidence, recorded_at, is_stop, stop_label, dwell_minutes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL);`,
          [
            `${entry.id}-seg-${i}`,
            entry.id,
            i,
            pt.coordinates.latitude,
            pt.coordinates.longitude,
            pt.speedMps,
            pt.accuracyMeters,
            pt.confidence,
            pt.timestamp,
          ],
        );
      }
    }
  }
}

export async function listTimelineForDate(
  db: SqliteExecutor,
  dateKey: string,
): Promise<TimelineEntry[]> {
  const visits = await db.getAllAsync<VisitRow>(
    'SELECT * FROM place_visits WHERE date_key = ? ORDER BY arrived_at ASC;',
    [dateKey],
  );
  const trips = await db.getAllAsync<TripRow>(
    'SELECT * FROM trips WHERE date_key = ? ORDER BY start_time ASC;',
    [dateKey],
  );

  const stayEntries: TimelineEntry[] = visits.map((v) => ({
    id: v.id,
    type: 'stay',
    title: v.place_name,
    subtitle: `Still • ${formatDurationMinutes(v.dwell_minutes)}`,
    startTime: v.arrived_at,
    endTime: v.departed_at,
    durationMinutes: v.dwell_minutes,
    placeId: v.place_id,
    confidenceSummary: v.confidence_summary,
  }));

  const tripEntries: TimelineEntry[] = [];
  for (const t of trips) {
    const segs = await db.getAllAsync<SegmentRow>(
      'SELECT * FROM trip_segments WHERE trip_id = ? ORDER BY seq ASC;',
      [t.id],
    );
    tripEntries.push({
      id: t.id,
      type: 'trip',
      title: t.title,
      subtitle: `${t.distance_km} km • ${t.transport_mode ?? 'unknown'} (est.)`,
      startTime: t.start_time,
      endTime: t.end_time,
      durationMinutes: t.duration_minutes,
      originName: t.origin_name ?? undefined,
      destinationName: t.destination_name ?? undefined,
      distanceKm: t.distance_km,
      transportMode: t.transport_mode,
      confidenceSummary: t.confidence_summary,
      hasMissingDataGap: t.has_missing_data_gap === 1,
      stops: [],
      routePoints: segs.map((s) => ({
        coordinates: { latitude: s.latitude, longitude: s.longitude },
        timestamp: s.recorded_at,
        speedMps: s.speed_mps,
        accuracyMeters: s.accuracy_meters,
        confidence: s.confidence,
      })),
    });
  }

  return [...stayEntries, ...tripEntries].sort((a, b) =>
    a.startTime.localeCompare(b.startTime),
  );
}

export async function getCachedMapStyle(
  db: SqliteExecutor,
  mode: string,
): Promise<{ styleJson: string; updatedAt: number } | null> {
  const row = await db.getFirstAsync<{ style_json: string; updated_at: number }>(
    'SELECT style_json, updated_at FROM map_style_cache WHERE mode = ?;',
    [mode],
  );
  if (!row?.style_json) return null;
  return { styleJson: row.style_json, updatedAt: row.updated_at };
}

export async function saveCachedMapStyle(
  db: SqliteExecutor,
  mode: string,
  styleJson: string,
  updatedAt = Date.now(),
): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO map_style_cache (mode, style_json, updated_at)
     VALUES (?, ?, ?);`,
    [mode, styleJson, updatedAt],
  );
}
