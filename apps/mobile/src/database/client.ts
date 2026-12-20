import * as SQLite from 'expo-sqlite';
import { runMigrations, SqliteExecutor } from './migrations';

const DB_NAME = 'beside.db';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DB_NAME);
      await runMigrations(db as unknown as SqliteExecutor);
      return db;
    })();
  }
  return dbPromise;
}
