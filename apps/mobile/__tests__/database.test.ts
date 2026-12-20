import { describe, expect, it, vi } from 'vitest';
import { MIGRATIONS, runMigrations, SqliteExecutor } from '../src/database/migrations';
import { SCHEMA_V1_STATEMENTS } from '../src/database/schema';
import {
  pruneExpiredLocationPoints,
  retentionToDays,
} from '../src/database/repository';

describe('SQLite Schema, Migrations, and Retention', () => {
  it('defines all 15 required Beside tables in Schema V1', () => {
    const joined = SCHEMA_V1_STATEMENTS.join('\n');
    const requiredTables = [
      'partners',
      'locations',
      'location_points',
      'trips',
      'trip_segments',
      'place_visits',
      'places',
      'geofence_events',
      'device_status',
      'tracking_sessions',
      'location_sync_queue',
      'map_packages',
      'map_download_suggestions',
      'notifications',
      'history_preferences',
    ];
    for (const table of requiredTables) {
      expect(joined).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
    }
  });

  it('enables WAL mode and executes migrations idempotently', async () => {
    const executed: string[] = [];
    const mockDb: SqliteExecutor = {
      execAsync: vi.fn(async (sql: string) => {
        executed.push(sql);
      }),
      getFirstAsync: vi.fn(async () => ({ max_version: 0 })) as SqliteExecutor['getFirstAsync'],
      getAllAsync: vi.fn(async () => []) as SqliteExecutor['getAllAsync'],
      runAsync: vi.fn(async () => ({})),
    };

    const version = await runMigrations(mockDb);
    expect(version).toBe(MIGRATIONS[MIGRATIONS.length - 1].version);
    expect(executed[0]).toContain('PRAGMA journal_mode = WAL');
    expect(executed[1]).toContain('PRAGMA foreign_keys = ON');
    expect(mockDb.runAsync).toHaveBeenCalledTimes(MIGRATIONS.length);
  });

  it('maps retention policies to day counts and skips deletion for unlimited', async () => {
    expect(retentionToDays('7d')).toBe(7);
    expect(retentionToDays('30d')).toBe(30);
    expect(retentionToDays('90d')).toBe(90);
    expect(retentionToDays('unlimited')).toBeNull();

    const mockDb: SqliteExecutor = {
      execAsync: vi.fn(async () => {}),
      getFirstAsync: vi.fn(async () => ({ cnt: 4 })) as SqliteExecutor['getFirstAsync'],
      getAllAsync: vi.fn(async () => []) as SqliteExecutor['getAllAsync'],
      runAsync: vi.fn(async () => ({})),
    };

    const skipped = await pruneExpiredLocationPoints(mockDb, 'unlimited');
    expect(skipped).toBe(0);
    expect(mockDb.runAsync).not.toHaveBeenCalled();

    const pruned = await pruneExpiredLocationPoints(mockDb, '30d', 1_700_000_000_000);
    expect(pruned).toBe(4);
    expect(mockDb.runAsync).toHaveBeenCalledTimes(1);
  });
});
