import {
  SCHEMA_V1_STATEMENTS,
  SCHEMA_V2_STATEMENTS,
  SCHEMA_V3_STATEMENTS,
  SCHEMA_V4_STATEMENTS,
  SCHEMA_V5_STATEMENTS,
} from './schema';

export interface SqliteExecutor {
  execAsync: (sql: string) => Promise<void>;
  getFirstAsync: <T>(sql: string, params?: unknown[]) => Promise<T | null>;
  getAllAsync: <T>(sql: string, params?: unknown[]) => Promise<T[]>;
  runAsync: (sql: string, params?: unknown[]) => Promise<unknown>;
}

export interface Migration {
  version: number;
  name: string;
  statements: readonly string[];
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'initial_beside_schema',
    statements: SCHEMA_V1_STATEMENTS,
  },
  {
    version: 2,
    name: 'partner_messages_table',
    statements: SCHEMA_V2_STATEMENTS,
  },
  {
    version: 3,
    name: 'partner_messages_kind_column',
    statements: SCHEMA_V3_STATEMENTS,
  },
  {
    version: 4,
    name: 'persistent_geo_cache_and_queue_backoff',
    statements: SCHEMA_V4_STATEMENTS,
  },
  {
    version: 5,
    name: 'map_style_cache',
    statements: SCHEMA_V5_STATEMENTS,
  },
];

export async function configureWalMode(db: SqliteExecutor): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync('PRAGMA foreign_keys = ON;');
  await db.execAsync('PRAGMA synchronous = NORMAL;');
}

export async function runMigrations(db: SqliteExecutor): Promise<number> {
  await configureWalMode(db);
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS _migrations (
      version INTEGER PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const row = await db.getFirstAsync<{ max_version: number | null }>(
    'SELECT MAX(version) as max_version FROM _migrations;',
  );
  let currentVersion = row?.max_version ?? 0;

  for (const migration of MIGRATIONS) {
    if (migration.version <= currentVersion) continue;
    for (const stmt of migration.statements) {
      await db.execAsync(stmt);
    }
    await db.runAsync(
      'INSERT INTO _migrations (version, name, applied_at) VALUES (?, ?, ?);',
      [migration.version, migration.name, new Date().toISOString()],
    );
    currentVersion = migration.version;
  }

  return currentVersion;
}
