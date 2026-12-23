/**
 * Beside Local SQLite Schema (Version 1)
 * Configured with WAL mode and foreign keys for offline-first reliability.
 */
export const SCHEMA_V1_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS partners (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    initials TEXT NOT NULL,
    avatar_color TEXT NOT NULL,
    is_online INTEGER NOT NULL DEFAULT 0,
    last_updated_at TEXT NOT NULL,
    tracking_status TEXT NOT NULL,
    movement_status TEXT NOT NULL,
    current_place_name TEXT,
    eta_minutes INTEGER,
    eta_distance_km REAL,
    eta_destination_name TEXT,
    last_check_in_message TEXT,
    last_check_in_at TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS locations (
    partner_id TEXT PRIMARY KEY NOT NULL,
    latitude REAL NOT NULL,
    longitude REAL NOT NULL,
    accuracy_meters REAL NOT NULL,
    timestamp TEXT NOT NULL,
    provider TEXT NOT NULL,
    speed_mps REAL,
    heading_deg REAL,
    confidence TEXT NOT NULL,
    presentation_state TEXT NOT NULL,
    is_filtered INTEGER NOT NULL DEFAULT 1,
    raw_latitude REAL,
    raw_longitude REAL,
    suspicious_reason TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS location_points (
    id TEXT PRIMARY KEY NOT NULL,
    partner_id TEXT NOT NULL,
    latitude REAL NOT NULL,
    longitude REAL NOT NULL,
    raw_latitude REAL,
    raw_longitude REAL,
    accuracy_meters REAL NOT NULL,
    speed_mps REAL,
    heading_deg REAL,
    provider TEXT NOT NULL,
    confidence TEXT NOT NULL,
    is_outlier INTEGER NOT NULL DEFAULT 0,
    recorded_at TEXT NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_location_points_partner_time ON location_points(partner_id, recorded_at DESC);`,

  `CREATE TABLE IF NOT EXISTS trips (
    id TEXT PRIMARY KEY NOT NULL,
    partner_id TEXT NOT NULL,
    title TEXT NOT NULL,
    origin_name TEXT,
    destination_name TEXT,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL,
    distance_km REAL NOT NULL,
    transport_mode TEXT NOT NULL,
    confidence_summary TEXT NOT NULL,
    has_missing_data_gap INTEGER NOT NULL DEFAULT 0,
    date_key TEXT NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_trips_date ON trips(date_key, start_time);`,

  `CREATE TABLE IF NOT EXISTS trip_segments (
    id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    latitude REAL NOT NULL,
    longitude REAL NOT NULL,
    speed_mps REAL NOT NULL,
    accuracy_meters REAL NOT NULL,
    confidence TEXT NOT NULL,
    recorded_at TEXT NOT NULL,
    is_stop INTEGER NOT NULL DEFAULT 0,
    stop_label TEXT,
    dwell_minutes INTEGER,
    FOREIGN KEY (trip_id) REFERENCES trips(id) ON DELETE CASCADE
  );`,
  `CREATE INDEX IF NOT EXISTS idx_trip_segments_trip ON trip_segments(trip_id, seq);`,

  `CREATE TABLE IF NOT EXISTS places (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    latitude REAL NOT NULL,
    longitude REAL NOT NULL,
    radius_meters INTEGER NOT NULL,
    color TEXT NOT NULL,
    notify_arrival INTEGER NOT NULL DEFAULT 1,
    notify_departure INTEGER NOT NULL DEFAULT 1,
    monitored_partner_id TEXT NOT NULL,
    created_at TEXT NOT NULL
  );`,

  `CREATE TABLE IF NOT EXISTS place_visits (
    id TEXT PRIMARY KEY NOT NULL,
    partner_id TEXT NOT NULL,
    place_id TEXT,
    place_name TEXT NOT NULL,
    arrived_at TEXT NOT NULL,
    departed_at TEXT NOT NULL,
    dwell_minutes INTEGER NOT NULL,
    date_key TEXT NOT NULL,
    confidence_summary TEXT NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_place_visits_date ON place_visits(date_key, arrived_at);`,

  `CREATE TABLE IF NOT EXISTS geofence_events (
    id TEXT PRIMARY KEY NOT NULL,
    place_id TEXT NOT NULL,
    partner_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    accuracy_meters REAL NOT NULL,
    occurred_at TEXT NOT NULL,
    synced INTEGER NOT NULL DEFAULT 0
  );`,
  `CREATE INDEX IF NOT EXISTS idx_geofence_events_time ON geofence_events(occurred_at DESC);`,

  `CREATE TABLE IF NOT EXISTS device_status (
    partner_id TEXT PRIMARY KEY NOT NULL,
    battery_percent INTEGER NOT NULL,
    is_charging INTEGER NOT NULL DEFAULT 0,
    network_type TEXT NOT NULL,
    last_sync_at TEXT NOT NULL,
    tracking_status TEXT NOT NULL
  );`,

  `CREATE TABLE IF NOT EXISTS tracking_sessions (
    id TEXT PRIMARY KEY NOT NULL,
    profile TEXT NOT NULL,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    requests_count INTEGER NOT NULL DEFAULT 0,
    updates_count INTEGER NOT NULL DEFAULT 0,
    interruptions_count INTEGER NOT NULL DEFAULT 0
  );`,

  `CREATE TABLE IF NOT EXISTS location_sync_queue (
    id TEXT PRIMARY KEY NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_attempt_at TEXT
  );`,
  `CREATE INDEX IF NOT EXISTS idx_sync_queue_created ON location_sync_queue(created_at ASC);`,

  `CREATE TABLE IF NOT EXISTS map_packages (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    subtitle TEXT NOT NULL,
    reason TEXT NOT NULL,
    ne_lat REAL NOT NULL,
    ne_lon REAL NOT NULL,
    sw_lat REAL NOT NULL,
    sw_lon REAL NOT NULL,
    min_zoom INTEGER NOT NULL,
    max_zoom INTEGER NOT NULL,
    estimated_size_mb REAL NOT NULL,
    status TEXT NOT NULL,
    progress REAL NOT NULL DEFAULT 0,
    downloaded_at TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS map_download_suggestions (
    id TEXT PRIMARY KEY NOT NULL,
    region_name TEXT NOT NULL,
    reason TEXT NOT NULL,
    ne_lat REAL NOT NULL,
    ne_lon REAL NOT NULL,
    sw_lat REAL NOT NULL,
    sw_lon REAL NOT NULL,
    estimated_size_mb REAL NOT NULL,
    dismissed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );`,

  `CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY NOT NULL,
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    severity TEXT NOT NULL,
    place_name TEXT
  );`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_time ON notifications(timestamp DESC);`,

  `CREATE TABLE IF NOT EXISTS history_preferences (
    id TEXT PRIMARY KEY NOT NULL,
    raw_points_retention TEXT NOT NULL DEFAULT '30d',
    trip_summaries_retention TEXT NOT NULL DEFAULT 'unlimited',
    tracking_profile TEXT NOT NULL DEFAULT 'balanced',
    updated_at TEXT NOT NULL
  );`,
];

export const SCHEMA_V2_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS partner_messages (
    id TEXT PRIMARY KEY NOT NULL,
    sender TEXT NOT NULL,
    text TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    synced INTEGER NOT NULL DEFAULT 0
  );`,
  `CREATE INDEX IF NOT EXISTS idx_partner_messages_time ON partner_messages(timestamp ASC);`,
];

export const SCHEMA_V3_STATEMENTS: readonly string[] = [
  `ALTER TABLE partner_messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'text';`,
];

export const SCHEMA_V4_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS geocode_cache (
    cache_key TEXT PRIMARY KEY NOT NULL,
    label TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS osrm_route_cache (
    cache_key TEXT PRIMARY KEY NOT NULL,
    coords_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );`,
  `ALTER TABLE location_sync_queue ADD COLUMN next_retry_at TEXT NOT NULL DEFAULT '';`,
];

export const SCHEMA_V5_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS map_style_cache (
    mode TEXT PRIMARY KEY NOT NULL,
    style_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );`,
];
