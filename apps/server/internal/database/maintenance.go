package database

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// BackupSQLite creates a WAL-safe, consistent snapshot using SQLite VACUUM INTO,
// sets restrictive permissions, and runs PRAGMA integrity_check on the backup copy.
func BackupSQLite(db *sql.DB, backupDir string) (string, int64, error) {
	if err := os.MkdirAll(backupDir, 0o700); err != nil {
		return "", 0, fmt.Errorf("create backup dir: %w", err)
	}
	name := fmt.Sprintf("beside-backup-%s.db", time.Now().UTC().Format("20060102-150405"))
	dest := filepath.Join(backupDir, name)
	escaped := strings.ReplaceAll(dest, "'", "''")
	if _, err := db.Exec(fmt.Sprintf("VACUUM INTO '%s';", escaped)); err != nil {
		_ = os.Remove(dest)
		return "", 0, fmt.Errorf("vacuum into: %w", err)
	}
	_ = os.Chmod(dest, 0o600)

	// Verify snapshot integrity read-only.
	chk, err := sql.Open("sqlite", dest)
	if err != nil {
		return "", 0, fmt.Errorf("verify open: %w", err)
	}
	defer chk.Close()
	var result string
	if err := chk.QueryRow(`PRAGMA integrity_check;`).Scan(&result); err != nil || result != "ok" {
		return "", 0, fmt.Errorf("integrity check failed: %v (%s)", err, result)
	}
	info, err := os.Stat(dest)
	if err != nil {
		return dest, 0, nil
	}
	return dest, info.Size(), nil
}

// DownsampleOldLocations deterministically thins raw location points older than olderThanDays
// by keeping the first and last record in each (user_id, pair_id, bucketMinutes) window,
// preserving overall trip boundaries and imported records untouched. Safe to run repeatedly.
func DownsampleOldLocations(db *sql.DB, olderThanDays int, bucketMinutes int) (int64, error) {
	if olderThanDays < 7 {
		olderThanDays = 7
	}
	if bucketMinutes < 5 {
		bucketMinutes = 10
	}
	cutoff := time.Now().UTC().AddDate(0, 0, -olderThanDays).Format(time.RFC3339)
	res, err := db.Exec(`
		DELETE FROM locations
		WHERE recorded_at < ?
		  AND is_imported = 0
		  AND id NOT IN (
			SELECT MIN(id) FROM locations
			WHERE recorded_at < ? AND is_imported = 0
			GROUP BY user_id, pair_id, substr(recorded_at, 1, 13), (CAST(substr(recorded_at, 15, 2) AS INTEGER) / ?)
			UNION
			SELECT MAX(id) FROM locations
			WHERE recorded_at < ? AND is_imported = 0
			GROUP BY user_id, pair_id, substr(recorded_at, 1, 13), (CAST(substr(recorded_at, 15, 2) AS INTEGER) / ?)
		  );
	`, cutoff, cutoff, bucketMinutes, cutoff, bucketMinutes)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	return n, nil
}
