package database

import (
	"database/sql"
	"fmt"

	_ "modernc.org/sqlite"
)

func Open(path string) (*sql.DB, error) {
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	if _, err := db.Exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;`); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("configure pragmas: %w", err)
	}
	if err := migrate(db); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate: %w", err)
	}
	return db, nil
}

func migrate(db *sql.DB) error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS users (
			id TEXT PRIMARY KEY,
			email TEXT UNIQUE NOT NULL,
			name TEXT NOT NULL,
			password_hash TEXT NOT NULL,
			created_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS pairs (
			id TEXT PRIMARY KEY,
			user_a TEXT NOT NULL,
			user_b TEXT,
			invite_code TEXT UNIQUE NOT NULL,
			status TEXT NOT NULL,
			created_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS locations (
			id TEXT PRIMARY KEY,
			pair_id TEXT NOT NULL,
			user_id TEXT NOT NULL,
			latitude REAL NOT NULL,
			longitude REAL NOT NULL,
			accuracy_meters REAL NOT NULL,
			speed_mps REAL,
			confidence TEXT NOT NULL,
			recorded_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_srv_loc_pair ON locations(pair_id, recorded_at DESC);`,
		`CREATE TABLE IF NOT EXISTS places (
			id TEXT PRIMARY KEY,
			pair_id TEXT NOT NULL,
			owner_user_id TEXT NOT NULL,
			name TEXT NOT NULL,
			category TEXT NOT NULL,
			latitude REAL NOT NULL,
			longitude REAL NOT NULL,
			radius_meters INTEGER NOT NULL,
			created_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS messages (
			id TEXT PRIMARY KEY,
			pair_id TEXT NOT NULL,
			sender_id TEXT NOT NULL,
			text TEXT NOT NULL,
			created_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS sleep_sessions (
			id TEXT PRIMARY KEY,
			pair_id TEXT NOT NULL,
			user_id TEXT NOT NULL,
			date_key TEXT NOT NULL,
			sleep_start TEXT NOT NULL,
			wake_time TEXT NOT NULL,
			duration_minutes INTEGER NOT NULL,
			is_ongoing INTEGER NOT NULL DEFAULT 0,
			confidence_note TEXT NOT NULL DEFAULT '',
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_srv_sleep_pair ON sleep_sessions(pair_id, date_key DESC);`,
		`CREATE TABLE IF NOT EXISTS app_versions (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			version TEXT NOT NULL,
			is_forced INTEGER NOT NULL DEFAULT 0,
			release_notes TEXT NOT NULL,
			download_url TEXT NOT NULL,
			created_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS password_resets (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			email TEXT NOT NULL,
			code TEXT NOT NULL,
			expires_at TEXT NOT NULL,
			used INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS audit_logs (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			level TEXT NOT NULL,
			action TEXT NOT NULL,
			detail TEXT NOT NULL,
			created_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS sessions (
			id TEXT PRIMARY KEY,
			user_id TEXT NOT NULL,
			token_hash TEXT UNIQUE NOT NULL,
			device_label TEXT NOT NULL DEFAULT 'Android device',
			created_at TEXT NOT NULL,
			last_used_at TEXT NOT NULL,
			expires_at TEXT NOT NULL,
			revoked_at TEXT NOT NULL DEFAULT ''
		);`,
		`CREATE INDEX IF NOT EXISTS idx_srv_sessions_user ON sessions(user_id, revoked_at);`,
		`CREATE TABLE IF NOT EXISTS share_links (
			id TEXT PRIMARY KEY,
			pair_id TEXT NOT NULL,
			owner_user_id TEXT NOT NULL,
			token_hash TEXT UNIQUE NOT NULL,
			label TEXT NOT NULL DEFAULT 'Temporary share',
			expires_at TEXT NOT NULL,
			revoked_at TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_srv_share_links_pair ON share_links(pair_id, created_at DESC);`,
		`CREATE TABLE IF NOT EXISTS pair_notes (
			pair_id TEXT PRIMARY KEY,
			text TEXT NOT NULL DEFAULT '',
			updated_by TEXT NOT NULL DEFAULT '',
			updated_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS pair_countdowns (
			id TEXT PRIMARY KEY,
			pair_id TEXT NOT NULL,
			title TEXT NOT NULL,
			target_at TEXT NOT NULL,
			emoji TEXT NOT NULL DEFAULT '✨',
			created_by TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_srv_countdowns_pair ON pair_countdowns(pair_id, target_at ASC);`,
		`CREATE TABLE IF NOT EXISTS pair_checklist_items (
			id TEXT PRIMARY KEY,
			pair_id TEXT NOT NULL,
			text TEXT NOT NULL,
			completed INTEGER NOT NULL DEFAULT 0,
			created_by TEXT NOT NULL DEFAULT '',
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_srv_checklist_pair ON pair_checklist_items(pair_id, completed ASC, updated_at DESC);`,
		`CREATE TABLE IF NOT EXISTS pair_webhooks (
			id TEXT PRIMARY KEY,
			pair_id TEXT NOT NULL,
			owner_user_id TEXT NOT NULL,
			url TEXT NOT NULL,
			secret TEXT NOT NULL,
			events_csv TEXT NOT NULL DEFAULT 'arrival,departure,together,battery_low',
			include_coords INTEGER NOT NULL DEFAULT 0,
			enabled INTEGER NOT NULL DEFAULT 1,
			allow_lan INTEGER NOT NULL DEFAULT 0,
			last_status TEXT NOT NULL DEFAULT '',
			last_error TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS proximity_settings (
			user_id TEXT PRIMARY KEY,
			enabled INTEGER NOT NULL DEFAULT 1,
			radius_meters INTEGER NOT NULL DEFAULT 500,
			updated_at TEXT NOT NULL
		);`,
	}

	for _, s := range stmts {
		if _, err := db.Exec(s); err != nil {
			return err
		}
	}

	// Additive columns for live partner profile, network details, phone activity, sleep, privacy, mood, and backfill safety
	alterStmts := []string{
		`ALTER TABLE users ADD COLUMN avatar_id TEXT NOT NULL DEFAULT 'bunny';`,
		`ALTER TABLE users ADD COLUMN battery_percent INTEGER NOT NULL DEFAULT 100;`,
		`ALTER TABLE users ADD COLUMN is_charging INTEGER NOT NULL DEFAULT 0;`,
		`ALTER TABLE users ADD COLUMN network_type TEXT NOT NULL DEFAULT 'wifi';`,
		`ALTER TABLE users ADD COLUMN carrier_name TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE users ADD COLUMN wifi_ssid TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE users ADD COLUMN signal_strength INTEGER NOT NULL DEFAULT 3;`,
		`ALTER TABLE users ADD COLUMN movement_status TEXT NOT NULL DEFAULT 'stationary';`,
		`ALTER TABLE users ADD COLUMN tracking_status TEXT NOT NULL DEFAULT 'sharing_active';`,
		`ALTER TABLE users ADD COLUMN last_seen_at TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE users ADD COLUMN is_phone_active INTEGER NOT NULL DEFAULT 0;`,
		`ALTER TABLE users ADD COLUMN last_phone_activity_at TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE users ADD COLUMN is_likely_sleeping INTEGER NOT NULL DEFAULT 0;`,
		`ALTER TABLE users ADD COLUMN sleep_started_at TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE users ADD COLUMN current_app_name TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE users ADD COLUMN mood_emoji TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE users ADD COLUMN mood_text TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE users ADD COLUMN mood_expires_at TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE users ADD COLUMN low_battery_alert_sent INTEGER NOT NULL DEFAULT 0;`,
		`ALTER TABLE users ADD COLUMN privacy_mode TEXT NOT NULL DEFAULT 'exact';`,
		`ALTER TABLE users ADD COLUMN privacy_radius_m INTEGER NOT NULL DEFAULT 1500;`,
		`ALTER TABLE users ADD COLUMN quiet_start TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE users ADD COLUMN quiet_end TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE locations ADD COLUMN received_at TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE locations ADD COLUMN is_backfill INTEGER NOT NULL DEFAULT 0;`,
		`ALTER TABLE locations ADD COLUMN is_imported INTEGER NOT NULL DEFAULT 0;`,
		`CREATE INDEX IF NOT EXISTS idx_srv_loc_user_time ON locations(user_id, recorded_at DESC);`,
		`ALTER TABLE sleep_sessions ADD COLUMN sleep_start_at TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE sleep_sessions ADD COLUMN wake_at TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE app_versions ADD COLUMN sha256 TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE app_versions ADD COLUMN size_bytes INTEGER NOT NULL DEFAULT 0;`,
		`ALTER TABLE app_versions ADD COLUMN notify_users INTEGER NOT NULL DEFAULT 1;`,
		`ALTER TABLE app_versions ADD COLUMN version_code INTEGER NOT NULL DEFAULT 0;`,
		`ALTER TABLE app_versions ADD COLUMN runtime_version TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE pair_notes ADD COLUMN font_style TEXT NOT NULL DEFAULT 'modern';`,
		`ALTER TABLE pair_notes ADD COLUMN theme_color TEXT NOT NULL DEFAULT 'rose';`,
		`ALTER TABLE pair_notes ADD COLUMN drawing_json TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE pair_notes ADD COLUMN elements_json TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE pair_countdowns ADD COLUMN repeat TEXT NOT NULL DEFAULT 'none';`,
		`ALTER TABLE places ADD COLUMN color TEXT NOT NULL DEFAULT '#F08A9D';`,
		`ALTER TABLE places ADD COLUMN notify_arrival INTEGER NOT NULL DEFAULT 1;`,
		`ALTER TABLE places ADD COLUMN notify_departure INTEGER NOT NULL DEFAULT 1;`,
	}
	for _, s := range alterStmts {
		_, _ = db.Exec(s)
	}

	return nil
}
