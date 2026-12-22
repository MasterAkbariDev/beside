package transport

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/beside/server/internal/auth"
	"github.com/beside/server/internal/database"
)

func (s *Server) withAdminAPI(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.isAdminAuthenticated(r) {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			return
		}
		next(w, r)
	}
}

func (s *Server) registerAdminAPIRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /admin/api/login", s.handleAdminAPILogin)
	mux.HandleFunc("POST /admin/api/logout", s.handleAdminAPILogout)
	mux.HandleFunc("GET /admin/api/session", s.handleAdminAPISession)

	mux.HandleFunc("GET /admin/api/overview", s.withAdminAPI(s.handleAdminAPIOverview))
	mux.HandleFunc("GET /admin/api/analytics", s.withAdminAPI(s.handleAdminAPIAnalytics))

	mux.HandleFunc("GET /admin/api/users", s.withAdminAPI(s.handleAdminAPIListUsers))
	mux.HandleFunc("POST /admin/api/users", s.withAdminAPI(s.handleAdminAPICreateUser))
	mux.HandleFunc("POST /admin/api/users/{id}/reset-password", s.withAdminAPI(s.handleAdminAPIResetUserPassword))
	mux.HandleFunc("DELETE /admin/api/users/{id}", s.withAdminAPI(s.handleAdminAPIDeleteUser))

	mux.HandleFunc("GET /admin/api/pairs", s.withAdminAPI(s.handleAdminAPIListPairs))
	mux.HandleFunc("DELETE /admin/api/pairs/{id}", s.withAdminAPI(s.handleAdminAPIDeletePair))

	mux.HandleFunc("GET /admin/api/resets", s.withAdminAPI(s.handleAdminAPIListResets))
	mux.HandleFunc("DELETE /admin/api/resets/{id}", s.withAdminAPI(s.handleAdminAPIRevokeReset))

	mux.HandleFunc("GET /admin/api/versions", s.withAdminAPI(s.handleAdminAPIListVersions))
	mux.HandleFunc("POST /admin/api/versions", s.withAdminAPI(s.handleAdminAPIPublishVersion))
	mux.HandleFunc("DELETE /admin/api/versions/{id}", s.withAdminAPI(s.handleAdminAPIDeleteVersion))
	mux.HandleFunc("POST /admin/api/apk/upload", s.withAdminAPI(s.handleAdminAPIUploadApk))

	mux.HandleFunc("GET /admin/api/ota", s.withAdminAPI(s.handleAdminAPIGetOta))
	mux.HandleFunc("POST /admin/api/ota/publish", s.withAdminAPI(s.handleAdminAPIPublishOta))
	mux.HandleFunc("DELETE /admin/api/ota", s.withAdminAPI(s.handleAdminAPIDeleteOta))
	mux.HandleFunc("DELETE /admin/api/ota/bundles/{name}", s.withAdminAPI(s.handleAdminAPIDeleteOtaBundle))

	mux.HandleFunc("GET /admin/api/logs/audit", s.withAdminAPI(s.handleAdminAPIAuditLogs))
	mux.HandleFunc("GET /admin/api/logs/server", s.withAdminAPI(s.handleAdminAPIServerLogs))
	mux.HandleFunc("GET /admin/api/settings", s.withAdminAPI(s.handleAdminAPISettings))
	mux.HandleFunc("POST /admin/api/backup", s.withAdminAPI(s.handleAdminAPIBackup))
}

func (s *Server) handleAdminAPILogin(w http.ResponseWriter, r *http.Request) {
	if !s.getLimiter().allow("admin_login:"+clientIP(r), 10, 15*time.Minute) {
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "too many login attempts, try again later"})
		return
	}
	var req struct {
		Secret string `json:"secret"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request body"})
		return
	}
	if s.AdminSecret == "" || subtle.ConstantTimeCompare([]byte(req.Secret), []byte(s.AdminSecret)) != 1 {
		s.logAudit("WARN", "admin.login_failed", "Invalid admin secret attempt from "+clientIP(r))
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid admin secret"})
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     "beside_admin_session",
		Value:    s.signAdminSession(),
		Path:     "/",
		HttpOnly: true,
		Secure:   isRequestHTTPS(r),
		SameSite: http.SameSiteStrictMode,
		MaxAge:   int(adminSessionTTL.Seconds()),
	})
	s.logAudit("INFO", "admin.login", "Admin signed in via console API")
	writeJSON(w, http.StatusOK, map[string]any{"authenticated": true})
}

func (s *Server) handleAdminAPILogout(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:     "beside_admin_session",
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		Secure:   isRequestHTTPS(r),
		SameSite: http.SameSiteStrictMode,
		MaxAge:   -1,
	})
	writeJSON(w, http.StatusOK, map[string]any{"authenticated": false})
}

func (s *Server) handleAdminAPISession(w http.ResponseWriter, r *http.Request) {
	if !s.isAdminAuthenticated(r) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"authenticated": false})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"authenticated": true})
}

func fileInfoWithSha(path string) (exists bool, size int64, modTime string, sha string) {
	info, err := os.Stat(path)
	if err != nil || info.IsDir() {
		return false, 0, "", ""
	}
	f, err := os.Open(path)
	if err == nil {
		defer f.Close()
		h := sha256.New()
		if _, err := io.Copy(h, f); err == nil {
			sha = hex.EncodeToString(h.Sum(nil))
		}
	}
	return true, info.Size(), info.ModTime().UTC().Format(time.RFC3339), sha
}

func dirSizeBytes(dir string) int64 {
	var total int64
	_ = filepath.Walk(dir, func(_ string, info os.FileInfo, err error) error {
		if err == nil && !info.IsDir() {
			total += info.Size()
		}
		return nil
	})
	return total
}

func (s *Server) resolvedDownloadURL(path string) string {
	if base := strings.TrimRight(strings.TrimSpace(s.PublicBaseURL), "/"); base != "" {
		return base + path
	}
	return path
}

func (s *Server) handleAdminAPIOverview(w http.ResponseWriter, r *http.Request) {
	var users, activePairs, pendingPairs, locations, messages, sleepSessions, resets int
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&users)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM pairs WHERE status = 'active'`).Scan(&activePairs)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM pairs WHERE status = 'pending'`).Scan(&pendingPairs)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM locations`).Scan(&locations)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM messages`).Scan(&messages)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM sleep_sessions`).Scan(&sleepSessions)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM password_resets WHERE used = 0`).Scan(&resets)

	var version, notes, dlURL, verCreated string
	var forced int
	_ = s.DB.QueryRow(`SELECT version, is_forced, release_notes, download_url, created_at FROM app_versions ORDER BY id DESC LIMIT 1`).
		Scan(&version, &forced, &notes, &dlURL, &verCreated)
	apkExists, apkSize, apkMod, apkSha := fileInfoWithSha(filepath.Join("downloads", "beside-latest.apk"))

	var otaManifest *OtaManifest
	if raw, err := os.ReadFile(otaManifestPath); err == nil {
		var m OtaManifest
		if json.Unmarshal(raw, &m) == nil && m.Version != "" {
			otaManifest = &m
		}
	}

	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	var dbSize int64
	if info, err := os.Stat("beside.db"); err == nil {
		dbSize = info.Size()
	}

	series := s.buildTimeSeries(7)

	writeJSON(w, http.StatusOK, map[string]any{
		"counts": map[string]int{
			"users":         users,
			"activePairs":   activePairs,
			"pendingPairs":  pendingPairs,
			"locations":     locations,
			"messages":      messages,
			"sleepSessions": sleepSessions,
			"activeResets":  resets,
		},
		"apk": map[string]any{
			"version":     version,
			"isForced":    forced == 1,
			"notes":       notes,
			"downloadUrl": dlURL,
			"defaultUrl":  s.resolvedDownloadURL("/downloads/beside-latest.apk"),
			"publishedAt": verCreated,
			"exists":      apkExists,
			"sizeBytes":   apkSize,
			"modifiedAt":  apkMod,
			"sha256":      apkSha,
		},
		"ota": otaManifest,
		"runtime": map[string]any{
			"uptimeSeconds": int64(time.Since(serverStartTime).Seconds()),
			"goroutines":    runtime.NumGoroutine(),
			"heapBytes":     mem.HeapAlloc,
			"sysBytes":      mem.Sys,
			"dbSizeBytes":   dbSize,
			"goVersion":     runtime.Version(),
			"hub":           s.Hub.Stats(),
		},
		"series7d": series,
	})
}

type seriesBucket struct {
	Label         string `json:"label"`
	Users         int    `json:"users"`
	Locations     int    `json:"locations"`
	Messages      int    `json:"messages"`
	SleepSessions int    `json:"sleepSessions"`
}

func (s *Server) buildTimeSeries(days int) []seriesBucket {
	now := time.Now().UTC()
	buckets := make([]seriesBucket, 0, days)
	index := make(map[string]int, days)
	for i := days - 1; i >= 0; i-- {
		key := now.AddDate(0, 0, -i).Format("2006-01-02")
		index[key] = len(buckets)
		buckets = append(buckets, seriesBucket{Label: key})
	}
	cutoff := now.AddDate(0, 0, -(days - 1)).Format("2006-01-02")
	fill := func(query string, apply func(b *seriesBucket, cnt int)) {
		rows, err := s.DB.Query(query, cutoff)
		if err != nil {
			return
		}
		defer rows.Close()
		for rows.Next() {
			var day string
			var cnt int
			if rows.Scan(&day, &cnt) == nil {
				if idx, ok := index[day]; ok {
					apply(&buckets[idx], cnt)
				}
			}
		}
	}
	fill(`SELECT substr(created_at,1,10), COUNT(*) FROM users WHERE substr(created_at,1,10) >= ? GROUP BY 1`, func(b *seriesBucket, c int) { b.Users = c })
	fill(`SELECT substr(recorded_at,1,10), COUNT(*) FROM locations WHERE substr(recorded_at,1,10) >= ? GROUP BY 1`, func(b *seriesBucket, c int) { b.Locations = c })
	fill(`SELECT substr(created_at,1,10), COUNT(*) FROM messages WHERE substr(created_at,1,10) >= ? GROUP BY 1`, func(b *seriesBucket, c int) { b.Messages = c })
	fill(`SELECT date_key, COUNT(*) FROM sleep_sessions WHERE date_key >= ? GROUP BY 1`, func(b *seriesBucket, c int) { b.SleepSessions = c })
	return buckets
}

func (s *Server) handleAdminAPIAnalytics(w http.ResponseWriter, r *http.Request) {
	rng := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("range")))
	days := 7
	if rng == "30d" {
		days = 30
	} else if rng == "24h" {
		days = 1
	}

	var series []seriesBucket
	if days == 1 {
		now := time.Now().UTC()
		series = make([]seriesBucket, 0, 24)
		idxMap := make(map[string]int, 24)
		for i := 23; i >= 0; i-- {
			h := now.Add(-time.Duration(i) * time.Hour).Format("2006-01-02T15")
			idxMap[h] = len(series)
			series = append(series, seriesBucket{Label: h[11:] + ":00"})
		}
		cutoff := now.Add(-24 * time.Hour).Format(time.RFC3339)
		fillHour := func(query string, apply func(b *seriesBucket, cnt int)) {
			rows, err := s.DB.Query(query, cutoff)
			if err != nil {
				return
			}
			defer rows.Close()
			for rows.Next() {
				var hr string
				var cnt int
				if rows.Scan(&hr, &cnt) == nil {
					if idx, ok := idxMap[hr]; ok {
						apply(&series[idx], cnt)
					}
				}
			}
		}
		fillHour(`SELECT substr(created_at,1,13), COUNT(*) FROM users WHERE created_at >= ? GROUP BY 1`, func(b *seriesBucket, c int) { b.Users = c })
		fillHour(`SELECT substr(recorded_at,1,13), COUNT(*) FROM locations WHERE recorded_at >= ? GROUP BY 1`, func(b *seriesBucket, c int) { b.Locations = c })
		fillHour(`SELECT substr(created_at,1,13), COUNT(*) FROM messages WHERE created_at >= ? GROUP BY 1`, func(b *seriesBucket, c int) { b.Messages = c })
	} else {
		series = s.buildTimeSeries(days)
	}

	movement := map[string]int{}
	if rows, err := s.DB.Query(`SELECT COALESCE(NULLIF(movement_status, ''), 'unknown'), COUNT(*) FROM users GROUP BY 1`); err == nil {
		defer rows.Close()
		for rows.Next() {
			var k string
			var c int
			if rows.Scan(&k, &c) == nil {
				movement[k] = c
			}
		}
	}

	networks := map[string]int{}
	if rows, err := s.DB.Query(`SELECT COALESCE(NULLIF(network_type, ''), 'offline'), COUNT(*) FROM users GROUP BY 1`); err == nil {
		defer rows.Close()
		for rows.Next() {
			var k string
			var c int
			if rows.Scan(&k, &c) == nil {
				networks[k] = c
			}
		}
	}

	var activePairs, totalUsers int
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM pairs WHERE status = 'active'`).Scan(&activePairs)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&totalUsers)

	writeJSON(w, http.StatusOK, map[string]any{
		"range":       rng,
		"series":      series,
		"movement":    movement,
		"networks":    networks,
		"activePairs": activePairs,
		"totalUsers":  totalUsers,
	})
}

func (s *Server) handleAdminAPIListUsers(w http.ResponseWriter, r *http.Request) {
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	rows, err := s.DB.Query(`SELECT u.id, u.name, u.email, u.created_at, u.battery_percent, u.is_charging, u.network_type, u.movement_status, u.tracking_status, u.last_seen_at, u.is_likely_sleeping,
		COALESCE((SELECT p.id FROM pairs p WHERE (p.user_a = u.id OR p.user_b = u.id) AND p.status = 'active' LIMIT 1), '')
		FROM users u ORDER BY u.created_at DESC LIMIT 500`)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "query failed"})
		return
	}
	defer rows.Close()
	type item struct {
		ID               string `json:"id"`
		Name             string `json:"name"`
		Email            string `json:"email"`
		CreatedAt        string `json:"createdAt"`
		BatteryPercent   int    `json:"batteryPercent"`
		IsCharging       bool   `json:"isCharging"`
		NetworkType      string `json:"networkType"`
		MovementStatus   string `json:"movementStatus"`
		TrackingStatus   string `json:"trackingStatus"`
		LastSeenAt       string `json:"lastSeenAt"`
		IsLikelySleeping bool   `json:"isLikelySleeping"`
		PairID           string `json:"pairId"`
	}
	out := []item{}
	for rows.Next() {
		var u item
		var chg, slp int
		if rows.Scan(&u.ID, &u.Name, &u.Email, &u.CreatedAt, &u.BatteryPercent, &chg, &u.NetworkType, &u.MovementStatus, &u.TrackingStatus, &u.LastSeenAt, &slp, &u.PairID) == nil {
			u.IsCharging = chg == 1
			u.IsLikelySleeping = slp == 1
			if q != "" && !strings.Contains(strings.ToLower(u.Name), q) && !strings.Contains(strings.ToLower(u.Email), q) && !strings.Contains(strings.ToLower(u.ID), q) {
				continue
			}
			out = append(out, u)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"users": out})
}

func (s *Server) handleAdminAPICreateUser(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name     string `json:"name"`
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	name := strings.TrimSpace(req.Name)
	if email == "" || len(req.Password) < 4 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "email and password (min 4 chars) required"})
		return
	}
	uid := randomID("u")
	now := time.Now().UTC().Format(time.RFC3339)
	if _, err := s.DB.Exec(
		`INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)`,
		uid, email, name, auth.HashPassword(req.Password), now,
	); err != nil {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "email already exists"})
		return
	}
	s.logAudit("INFO", "admin.user_create", "Created user "+email)
	writeJSON(w, http.StatusCreated, map[string]any{"id": uid, "email": email, "name": name, "createdAt": now})
}

func (s *Server) handleAdminAPIResetUserPassword(w http.ResponseWriter, r *http.Request) {
	uid := r.PathValue("id")
	var req struct {
		NewPassword string `json:"newPassword"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || len(req.NewPassword) < 4 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "newPassword (min 4 chars) required"})
		return
	}
	res, err := s.DB.Exec(`UPDATE users SET password_hash = ? WHERE id = ?`, auth.HashPassword(req.NewPassword), uid)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to reset password"})
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "user not found"})
		return
	}
	s.logAudit("WARN", "admin.user_password_reset", "Reset password for "+uid)
	writeJSON(w, http.StatusOK, map[string]string{"status": "updated"})
}

func (s *Server) handleAdminAPIDeleteUser(w http.ResponseWriter, r *http.Request) {
	uid := r.PathValue("id")
	tx, err := s.DB.Begin()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "transaction failed"})
		return
	}
	defer func() { _ = tx.Rollback() }()
	if rows, qErr := tx.Query(`SELECT id FROM pairs WHERE user_a = ? OR user_b = ?`, uid, uid); qErr == nil {
		var pids []string
		for rows.Next() {
			var pid string
			if rows.Scan(&pid) == nil {
				pids = append(pids, pid)
			}
		}
		_ = rows.Close()
		for _, pid := range pids {
			_, _ = tx.Exec(`DELETE FROM locations WHERE pair_id = ?`, pid)
			_, _ = tx.Exec(`DELETE FROM messages WHERE pair_id = ?`, pid)
			_, _ = tx.Exec(`DELETE FROM places WHERE pair_id = ?`, pid)
			_, _ = tx.Exec(`DELETE FROM sleep_sessions WHERE pair_id = ?`, pid)
			s.deletePairExtrasTx(tx, pid)
		}
	}
	s.deleteUserExtrasTx(tx, uid)
	_, _ = tx.Exec(`DELETE FROM pairs WHERE user_a = ? OR user_b = ?`, uid, uid)
	_, _ = tx.Exec(`DELETE FROM users WHERE id = ?`, uid)
	if err := tx.Commit(); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "delete failed"})
		return
	}
	s.logAudit("WARN", "admin.user_delete", "Deleted user "+uid)
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

func (s *Server) handleAdminAPIListPairs(w http.ResponseWriter, r *http.Request) {
	rows, err := s.DB.Query(`SELECT p.id, p.user_a, COALESCE(p.user_b, ''), p.invite_code, p.status, p.created_at,
		COALESCE((SELECT email FROM users WHERE id = p.user_a), ''),
		COALESCE((SELECT email FROM users WHERE id = p.user_b), ''),
		(SELECT COUNT(*) FROM locations l WHERE l.pair_id = p.id),
		(SELECT COUNT(*) FROM messages m WHERE m.pair_id = p.id)
		FROM pairs p ORDER BY p.created_at DESC LIMIT 200`)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "query failed"})
		return
	}
	defer rows.Close()
	type item struct {
		ID            string `json:"id"`
		UserA         string `json:"userA"`
		UserB         string `json:"userB"`
		UserAEmail    string `json:"userAEmail"`
		UserBEmail    string `json:"userBEmail"`
		InviteCode    string `json:"inviteCode"`
		Status        string `json:"status"`
		CreatedAt     string `json:"createdAt"`
		LocationCount int    `json:"locationCount"`
		MessageCount  int    `json:"messageCount"`
	}
	out := []item{}
	for rows.Next() {
		var p item
		if rows.Scan(&p.ID, &p.UserA, &p.UserB, &p.InviteCode, &p.Status, &p.CreatedAt, &p.UserAEmail, &p.UserBEmail, &p.LocationCount, &p.MessageCount) == nil {
			out = append(out, p)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"pairs": out})
}

func (s *Server) handleAdminAPIDeletePair(w http.ResponseWriter, r *http.Request) {
	pid := r.PathValue("id")
	tx, err := s.DB.Begin()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "transaction failed"})
		return
	}
	defer func() { _ = tx.Rollback() }()
	_, _ = tx.Exec(`DELETE FROM locations WHERE pair_id = ?`, pid)
	_, _ = tx.Exec(`DELETE FROM messages WHERE pair_id = ?`, pid)
	_, _ = tx.Exec(`DELETE FROM places WHERE pair_id = ?`, pid)
	_, _ = tx.Exec(`DELETE FROM sleep_sessions WHERE pair_id = ?`, pid)
	s.deletePairExtrasTx(tx, pid)
	_, _ = tx.Exec(`DELETE FROM pairs WHERE id = ?`, pid)
	if err := tx.Commit(); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "delete failed"})
		return
	}
	s.logAudit("WARN", "admin.pair_delete", "Removed pair "+pid)
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

func (s *Server) handleAdminAPIListResets(w http.ResponseWriter, r *http.Request) {
	rows, err := s.DB.Query(`SELECT id, email, expires_at, used, created_at FROM password_resets ORDER BY id DESC LIMIT 100`)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "query failed"})
		return
	}
	defer rows.Close()
	type item struct {
		ID         int    `json:"id"`
		Email      string `json:"email"`
		MaskedCode string `json:"maskedCode"`
		ExpiresAt  string `json:"expiresAt"`
		Used       bool   `json:"used"`
		CreatedAt  string `json:"createdAt"`
	}
	out := []item{}
	for rows.Next() {
		var it item
		var used int
		if rows.Scan(&it.ID, &it.Email, &it.ExpiresAt, &used, &it.CreatedAt) == nil {
			it.MaskedCode = "••••••"
			it.Used = used == 1
			out = append(out, it)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"resets": out})
}

func (s *Server) handleAdminAPIRevokeReset(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	_, err := s.DB.Exec(`UPDATE password_resets SET used = 1 WHERE id = ?`, id)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "revoke failed"})
		return
	}
	s.logAudit("WARN", "admin.reset_revoke", "Revoked password reset #"+id)
	writeJSON(w, http.StatusOK, map[string]string{"status": "revoked"})
}

func (s *Server) latestApkMeta() (version string, versionCode int, runtimeVersion string) {
	_ = s.DB.QueryRow(
		`SELECT version, version_code, runtime_version FROM app_versions ORDER BY id DESC LIMIT 1`,
	).Scan(&version, &versionCode, &runtimeVersion)
	version = strings.TrimSpace(version)
	runtimeVersion = strings.TrimSpace(runtimeVersion)
	if runtimeVersion == "" && version != "" && versionCode > 0 {
		runtimeVersion = fmt.Sprintf("%s-native.%d", version, versionCode)
	}
	return version, versionCode, runtimeVersion
}

func computeSuggestedOtaVersion(apkVersion string, currentManifest *OtaManifest) string {
	base := strings.TrimSpace(apkVersion)
	if base == "" {
		return "1.0.0-ota.1"
	}
	prefix := base + "-ota."
	if currentManifest != nil && strings.HasPrefix(currentManifest.Version, prefix) {
		suffix := strings.TrimPrefix(currentManifest.Version, prefix)
		var n int
		if _, err := fmt.Sscanf(suffix, "%d", &n); err == nil && n >= 1 {
			return fmt.Sprintf("%s%d", prefix, n+1)
		}
	}
	return prefix + "1"
}

func (s *Server) handleAdminAPIListVersions(w http.ResponseWriter, r *http.Request) {
	rows, err := s.DB.Query(`SELECT id, version, version_code, runtime_version, is_forced, release_notes, download_url, created_at FROM app_versions ORDER BY id DESC LIMIT 50`)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "query failed"})
		return
	}
	defer rows.Close()
	type ver struct {
		ID             int    `json:"id"`
		Version        string `json:"version"`
		VersionCode    int    `json:"versionCode"`
		RuntimeVersion string `json:"runtimeVersion"`
		IsForced       bool   `json:"isForced"`
		ReleaseNotes   string `json:"releaseNotes"`
		DownloadURL    string `json:"downloadUrl"`
		CreatedAt      string `json:"createdAt"`
	}
	versions := []ver{}
	for rows.Next() {
		var v ver
		var f int
		if rows.Scan(&v.ID, &v.Version, &v.VersionCode, &v.RuntimeVersion, &f, &v.ReleaseNotes, &v.DownloadURL, &v.CreatedAt) == nil {
			v.IsForced = f == 1
			if v.RuntimeVersion == "" && v.Version != "" && v.VersionCode > 0 {
				v.RuntimeVersion = fmt.Sprintf("%s-native.%d", v.Version, v.VersionCode)
			}
			versions = append(versions, v)
		}
	}
	latestVer, latestCode, latestRuntime := s.latestApkMeta()
	exists, size, mod, sha := fileInfoWithSha(filepath.Join("downloads", "beside-latest.apk"))
	writeJSON(w, http.StatusOK, map[string]any{
		"versions":             versions,
		"latestApkVersion":     latestVer,
		"latestApkVersionCode": latestCode,
		"latestRuntimeVersion": latestRuntime,
		"apk": map[string]any{
			"exists":     exists,
			"sizeBytes":  size,
			"modifiedAt": mod,
			"sha256":     sha,
			"defaultUrl": s.resolvedDownloadURL("/downloads/beside-latest.apk"),
		},
	})
}

func (s *Server) handleAdminAPIPublishVersion(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Version        string `json:"version"`
		VersionCode    int    `json:"versionCode"`
		RuntimeVersion string `json:"runtimeVersion"`
		DownloadURL    string `json:"downloadUrl"`
		ReleaseNotes   string `json:"releaseNotes"`
		IsForced       bool   `json:"isForced"`
		NotifyUsers    *bool  `json:"notifyUsers"`
		Sha256         string `json:"sha256"`
		SizeBytes      int64  `json:"sizeBytes"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Version) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "version is required"})
		return
	}
	notifyUsers := true
	if req.NotifyUsers != nil {
		notifyUsers = *req.NotifyUsers
	}
	forced := 0
	if req.IsForced {
		forced = 1
	}
	notifyInt := 0
	if notifyUsers {
		notifyInt = 1
	}
	dl := strings.TrimSpace(req.DownloadURL)
	if dl == "" {
		dl = s.resolvedDownloadURL("/downloads/beside-latest.apk")
	}
	sha := strings.TrimSpace(req.Sha256)
	sizeBytes := req.SizeBytes
	if sha == "" || sizeBytes <= 0 {
		if exists, sz, _, fileSha := fileInfoWithSha(filepath.Join("downloads", "beside-latest.apk")); exists {
			if sha == "" {
				sha = fileSha
			}
			if sizeBytes <= 0 {
				sizeBytes = sz
			}
		}
	}
	ver := strings.TrimSpace(req.Version)
	verCode := req.VersionCode
	if verCode < 0 {
		verCode = 0
	}
	rtVer := strings.TrimSpace(req.RuntimeVersion)
	if rtVer == "" && verCode > 0 {
		rtVer = fmt.Sprintf("%s-native.%d", ver, verCode)
	}
	notes := strings.TrimSpace(req.ReleaseNotes)
	now := time.Now().UTC().Format(time.RFC3339)
	res, err := s.DB.Exec(
		`INSERT INTO app_versions (version, version_code, runtime_version, is_forced, release_notes, download_url, sha256, size_bytes, notify_users, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		ver, verCode, rtVer, forced, notes, dl, sha, sizeBytes, notifyInt, now,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to publish version"})
		return
	}
	id, _ := res.LastInsertId()
	s.broadcastAppUpdate(ver, req.IsForced, notes, dl, sha, sizeBytes, notifyUsers, now)
	s.logAudit("INFO", "admin.version_publish", fmt.Sprintf("Published v%s (runtime=%s, notify=%v)", ver, rtVer, notifyUsers))
	writeJSON(w, http.StatusCreated, map[string]any{
		"id":             id,
		"version":        ver,
		"versionCode":    verCode,
		"runtimeVersion": rtVer,
		"sha256":         sha,
		"sizeBytes":      sizeBytes,
		"notifyUsers":    notifyUsers,
		"createdAt":      now,
	})
}

func (s *Server) handleAdminAPIDeleteVersion(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	_, _ = s.DB.Exec(`DELETE FROM app_versions WHERE id = ?`, id)
	s.logAudit("WARN", "admin.version_delete", "Deleted version ID "+id)
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

func (s *Server) handleAdminAPIUploadApk(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseMultipartForm(180 << 20); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "upload too large or invalid multipart"})
		return
	}
	file, _, err := r.FormFile("apk")
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "missing apk file"})
		return
	}
	defer file.Close()
	if err := os.MkdirAll("downloads", 0o755); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to create downloads dir"})
		return
	}
	dest := filepath.Join("downloads", "beside-latest.apk")
	tmp := dest + ".tmp"
	dst, err := os.Create(tmp)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to save apk"})
		return
	}
	h := sha256.New()
	written, copyErr := io.Copy(io.MultiWriter(dst, h), file)
	closeErr := dst.Close()
	if copyErr != nil || closeErr != nil || written == 0 {
		_ = os.Remove(tmp)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to write apk"})
		return
	}
	if err := os.Rename(tmp, dest); err != nil {
		_ = os.Remove(tmp)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to finalize apk"})
		return
	}
	sha := hex.EncodeToString(h.Sum(nil))
	s.logAudit("INFO", "admin.apk_upload", fmt.Sprintf("Uploaded beside-latest.apk (%.2f MB, sha256 %s...)", float64(written)/(1024*1024), sha[:12]))
	writeJSON(w, http.StatusOK, map[string]any{
		"sizeBytes":  written,
		"sha256":     sha,
		"defaultUrl": s.resolvedDownloadURL("/downloads/beside-latest.apk"),
	})
}

func (s *Server) handleAdminAPIGetOta(w http.ResponseWriter, r *http.Request) {
	var manifest *OtaManifest
	if raw, err := os.ReadFile(otaManifestPath); err == nil {
		var m OtaManifest
		if json.Unmarshal(raw, &m) == nil && m.Version != "" {
			manifest = &m
		}
	}
	type bundleInfo struct {
		Name       string `json:"name"`
		SizeBytes  int64  `json:"sizeBytes"`
		ModifiedAt string `json:"modifiedAt"`
		Sha256     string `json:"sha256"`
		Active     bool   `json:"active"`
	}
	bundles := []bundleInfo{}
	if entries, err := os.ReadDir(otaBundlesDir); err == nil {
		for _, e := range entries {
			if e.IsDir() || strings.HasSuffix(e.Name(), ".tmp") {
				continue
			}
			_, sz, mod, sha := fileInfoWithSha(filepath.Join(otaBundlesDir, e.Name()))
			bundles = append(bundles, bundleInfo{
				Name:       e.Name(),
				SizeBytes:  sz,
				ModifiedAt: mod,
				Sha256:     sha,
				Active:     manifest != nil && manifest.BundlePath == "/ota/bundles/"+e.Name(),
			})
		}
		sort.Slice(bundles, func(i, j int) bool {
			return bundles[i].ModifiedAt > bundles[j].ModifiedAt
		})
	}
	latestVer, latestCode, latestRuntime := s.latestApkMeta()
	writeJSON(w, http.StatusOK, map[string]any{
		"manifest":             manifest,
		"bundles":              bundles,
		"latestApkVersion":     latestVer,
		"latestApkVersionCode": latestCode,
		"latestRuntimeVersion": latestRuntime,
		"suggestedOtaVersion":  computeSuggestedOtaVersion(latestVer, manifest),
	})
}

func (s *Server) handleAdminAPIPublishOta(w http.ResponseWriter, r *http.Request) {
	// Cookie-authenticated wrapper around the same logic as handlePublishOta.
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid multipart form"})
		return
	}
	latestVer, _, latestRuntime := s.latestApkMeta()
	version := strings.TrimSpace(r.FormValue("version"))
	if version == "" {
		var currentManifest *OtaManifest
		if raw, err := os.ReadFile(otaManifestPath); err == nil {
			var m OtaManifest
			if json.Unmarshal(raw, &m) == nil && m.Version != "" {
				currentManifest = &m
			}
		}
		version = computeSuggestedOtaVersion(latestVer, currentManifest)
	}
	runtimeVersion := strings.TrimSpace(r.FormValue("runtimeVersion"))
	if runtimeVersion == "" {
		runtimeVersion = latestRuntime
	}
	if runtimeVersion == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "target runtime could not be determined automatically; set a build code on the latest APK or specify runtimeVersion"})
		return
	}
	releaseNotes := strings.TrimSpace(r.FormValue("releaseNotes"))
	if releaseNotes == "" {
		releaseNotes = "Instant OTA update for Beside."
	}
	isMandatory := strings.EqualFold(strings.TrimSpace(r.FormValue("isMandatory")), "true")
	file, _, err := r.FormFile("bundle")
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bundle file is required"})
		return
	}
	defer file.Close()
	if err := os.MkdirAll(otaBundlesDir, 0o755); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to create ota directory"})
		return
	}
	safeVer := safeVersionRe.ReplaceAllString(version, "_")
	fileName := fmt.Sprintf("beside-ota-%s.bundle", safeVer)
	destPath := filepath.Join(otaBundlesDir, fileName)
	tmpPath := destPath + ".tmp"
	out, err := os.Create(tmpPath)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to create bundle file"})
		return
	}
	h := sha256.New()
	written, copyErr := io.Copy(io.MultiWriter(out, h), file)
	closeErr := out.Close()
	if copyErr != nil || closeErr != nil || written == 0 {
		_ = os.Remove(tmpPath)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to write bundle file"})
		return
	}
	if err := os.Rename(tmpPath, destPath); err != nil {
		_ = os.Remove(tmpPath)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to finalize bundle file"})
		return
	}
	manifest := OtaManifest{
		Version:        version,
		RuntimeVersion: runtimeVersion,
		Sha256:         hex.EncodeToString(h.Sum(nil)),
		SizeBytes:      written,
		BundlePath:     "/ota/bundles/" + fileName,
		ReleaseNotes:   releaseNotes,
		IsMandatory:    isMandatory,
		CreatedAt:      time.Now().UTC().Format(time.RFC3339),
	}
	manifestBytes, _ := json.MarshalIndent(manifest, "", "  ")
	if err := os.WriteFile(otaManifestPath+".tmp", manifestBytes, 0o644); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to save manifest"})
		return
	}
	if err := os.Rename(otaManifestPath+".tmp", otaManifestPath); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to finalize manifest"})
		return
	}
	s.logAudit("INFO", "admin.ota_publish", fmt.Sprintf("Published OTA v%s for %s", version, runtimeVersion))
	writeJSON(w, http.StatusOK, map[string]any{"status": "published", "manifest": manifest})
}

func (s *Server) handleAdminAPIDeleteOta(w http.ResponseWriter, r *http.Request) {
	if err := os.Remove(otaManifestPath); err != nil && !os.IsNotExist(err) {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to clear manifest"})
		return
	}
	s.logAudit("WARN", "admin.ota_clear", "Cleared active OTA manifest")
	writeJSON(w, http.StatusOK, map[string]string{"status": "cleared"})
}

func (s *Server) handleAdminAPIDeleteOtaBundle(w http.ResponseWriter, r *http.Request) {
	name := filepath.Base(r.PathValue("name"))
	if name == "" || name == "." || name == ".." {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid bundle name"})
		return
	}
	_ = os.Remove(filepath.Join(otaBundlesDir, name))
	s.logAudit("WARN", "admin.ota_bundle_delete", "Deleted OTA bundle "+name)
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

func (s *Server) handleAdminAPIAuditLogs(w http.ResponseWriter, r *http.Request) {
	level := strings.ToUpper(strings.TrimSpace(r.URL.Query().Get("level")))
	limit := 100
	if l, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && l > 0 && l <= 500 {
		limit = l
	}
	query := `SELECT id, level, action, detail, created_at FROM audit_logs`
	args := []any{}
	if level != "" && level != "ALL" {
		query += ` WHERE level = ?`
		args = append(args, level)
	}
	query += ` ORDER BY id DESC LIMIT ?`
	args = append(args, limit)
	rows, err := s.DB.Query(query, args...)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "query failed"})
		return
	}
	defer rows.Close()
	type entry struct {
		ID        int    `json:"id"`
		Level     string `json:"level"`
		Action    string `json:"action"`
		Detail    string `json:"detail"`
		CreatedAt string `json:"createdAt"`
	}
	out := []entry{}
	for rows.Next() {
		var e entry
		if rows.Scan(&e.ID, &e.Level, &e.Action, &e.Detail, &e.CreatedAt) == nil {
			out = append(out, e)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"logs": out})
}

func (s *Server) handleAdminAPIServerLogs(w http.ResponseWriter, r *http.Request) {
	lines := []string{}
	if data, err := os.ReadFile("server.log"); err == nil {
		raw := string(data)
		if len(raw) > 64_000 {
			raw = raw[len(raw)-64_000:]
		}
		lines = strings.Split(strings.TrimRight(raw, "\r\n"), "\n")
	}
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	writeJSON(w, http.StatusOK, map[string]any{
		"lines": lines,
		"runtime": map[string]any{
			"goroutines": runtime.NumGoroutine(),
			"heapBytes":  mem.HeapAlloc,
			"goVersion":  runtime.Version(),
			"hub":        s.Hub.Stats(),
		},
	})
}

func (s *Server) resolveWebDistDir() string {
	candidates := []string{
		os.Getenv("WEB_DIST_DIR"),
		"web_dist",
		filepath.Join("..", "web"),
		filepath.Join("apps", "web"),
	}
	for _, c := range candidates {
		if c == "" {
			continue
		}
		if info, err := os.Stat(filepath.Join(c, "index.html")); err == nil && !info.IsDir() {
			return c
		}
	}
	return ""
}

func (s *Server) handleLandingPage(w http.ResponseWriter, r *http.Request) {
	dir := s.resolveWebDistDir()
	if dir == "" {
		writeJSON(w, http.StatusOK, map[string]string{
			"service": "beside-server",
			"status":  "ok",
			"admin":   "/admin/",
		})
		return
	}
	http.ServeFile(w, r, filepath.Join(dir, "index.html"))
}

func (s *Server) handleWebStaticAsset(fileName string) http.HandlerFunc {
	safeName := filepath.Base(fileName)
	return func(w http.ResponseWriter, r *http.Request) {
		dir := s.resolveWebDistDir()
		if dir == "" {
			http.NotFound(w, r)
			return
		}
		target := filepath.Join(dir, safeName)
		if info, err := os.Stat(target); err != nil || info.IsDir() {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "public, max-age=86400")
		http.ServeFile(w, r, target)
	}
}

func (s *Server) resolveAdminDistDir() string {
	candidates := []string{
		os.Getenv("ADMIN_DIST_DIR"),
		"admin_dist",
		filepath.Join("..", "admin", "dist"),
		filepath.Join("apps", "admin", "dist"),
	}
	for _, c := range candidates {
		if c == "" {
			continue
		}
		if info, err := os.Stat(filepath.Join(c, "index.html")); err == nil && !info.IsDir() {
			return c
		}
	}
	return ""
}

func (s *Server) handleAdminSPAOrLegacy(w http.ResponseWriter, r *http.Request) {
	rel := strings.TrimPrefix(r.URL.Path, "/admin/")
	dist := s.resolveAdminDistDir()
	if dist == "" {
		s.handleAdminVersionsPage(w, r)
		return
	}
	if rel != "" && !strings.Contains(rel, "..") {
		clean := filepath.Clean(filepath.FromSlash(rel))
		full := filepath.Join(dist, clean)
		if info, err := os.Stat(full); err == nil && !info.IsDir() {
			http.ServeFile(w, r, full)
			return
		}
	}
	http.ServeFile(w, r, filepath.Join(dist, "index.html"))
}

func (s *Server) handleAdminAPISettings(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"publicBaseUrl":     s.PublicBaseURL,
		"httpsRequest":      isRequestHTTPS(r),
		"secureCookie":      isRequestHTTPS(r),
		"jwtUsingDefault":   s.JWTSecret == "" || s.JWTSecret == "beside-dev-jwt-secret-change-in-prod",
		"adminUsingDefault": s.AdminSecret == "" || s.AdminSecret == "beside-admin",
		"sessionTtlHours":   int(adminSessionTTL.Hours()),
		"goVersion":         runtime.Version(),
		"uptimeSeconds":     int64(time.Since(serverStartTime).Seconds()),
		"diskUsage": map[string]int64{
			"downloadsBytes":  dirSizeBytes("downloads"),
			"otaBundlesBytes": dirSizeBytes(otaBundlesDir),
		},
	})
}

func (s *Server) handleAdminAPIBackup(w http.ResponseWriter, r *http.Request) {
	dest, size, err := database.BackupSQLite(s.DB, "backups")
	if err != nil {
		s.logAudit("ERROR", "admin.backup_failed", err.Error())
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "backup failed"})
		return
	}
	s.logAudit("INFO", "admin.backup", fmt.Sprintf("Created verified snapshot %s (%d bytes)", filepath.Base(dest), size))
	writeJSON(w, http.StatusOK, map[string]any{
		"file":      filepath.Base(dest),
		"sizeBytes": size,
		"createdAt": time.Now().UTC().Format(time.RFC3339),
	})
}
