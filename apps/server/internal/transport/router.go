package transport

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"html/template"
	"io"
	"math"
	"math/big"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/beside/server/internal/auth"
	"github.com/beside/server/internal/events"
)

func randomID(prefix string) string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return prefix + "-" + hex.EncodeToString(b)
}

func randomInviteCode() string {
	const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	buf := make([]byte, 8)
	for i := range buf {
		n, _ := rand.Int(rand.Reader, big.NewInt(int64(len(alphabet))))
		buf[i] = alphabet[n.Int64()]
	}
	return fmt.Sprintf("BS-%s-%s", string(buf[:4]), string(buf[4:]))
}

const movementFreshnessWindow = 3 * time.Minute

type rateLimiter struct {
	mu      sync.Mutex
	buckets map[string][]time.Time
}

func (rl *rateLimiter) allow(key string, limit int, window time.Duration) bool {
	if rl == nil {
		return true
	}
	now := time.Now()
	cutoff := now.Add(-window)
	rl.mu.Lock()
	defer rl.mu.Unlock()
	if rl.buckets == nil {
		rl.buckets = make(map[string][]time.Time)
	}
	kept := rl.buckets[key][:0]
	for _, ts := range rl.buckets[key] {
		if ts.After(cutoff) {
			kept = append(kept, ts)
		}
	}
	if len(kept) >= limit {
		rl.buckets[key] = kept
		return false
	}
	rl.buckets[key] = append(kept, now)
	return true
}

func clientIP(r *http.Request) string {
	if fwd := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); fwd != "" {
		parts := strings.Split(fwd, ",")
		if ip := strings.TrimSpace(parts[0]); ip != "" {
			return ip
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil {
		return host
	}
	return r.RemoteAddr
}

func isRequestHTTPS(r *http.Request) bool {
	return r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
}

func parseTimestamp(raw string) (time.Time, bool) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return time.Time{}, false
	}
	if t, err := time.Parse(time.RFC3339Nano, raw); err == nil {
		return t.UTC(), true
	}
	if t, err := time.Parse(time.RFC3339, raw); err == nil {
		return t.UTC(), true
	}
	return time.Time{}, false
}

func isValidCoord(lat, lon float64) bool {
	return !math.IsNaN(lat) && !math.IsInf(lat, 0) &&
		!math.IsNaN(lon) && !math.IsInf(lon, 0) &&
		lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180
}

type Server struct {
	DB            *sql.DB
	Hub           *events.Hub
	JWTSecret     string
	AdminSecret   string
	PublicBaseURL string
	partnerViews  partnerViewStore
	limiterOnce   sync.Once
	authLimiter   *rateLimiter
}

func (s *Server) getLimiter() *rateLimiter {
	s.limiterOnce.Do(func() {
		s.authLimiter = &rateLimiter{}
	})
	return s.authLimiter
}

func (s *Server) latestPartnerLocationAt(pairID, userID string) (string, time.Time, bool) {
	rows, err := s.DB.Query(
		`SELECT recorded_at FROM locations WHERE pair_id = ? AND user_id = ? ORDER BY recorded_at DESC LIMIT 20`,
		pairID, userID,
	)
	if err != nil {
		return "", time.Time{}, false
	}
	defer rows.Close()
	var bestTime time.Time
	var bestRaw string
	for rows.Next() {
		var raw string
		if err := rows.Scan(&raw); err != nil {
			continue
		}
		if t, ok := parseTimestamp(raw); ok && (bestRaw == "" || t.After(bestTime)) {
			bestTime = t
			bestRaw = t.Format(time.RFC3339)
		}
	}
	return bestRaw, bestTime, bestRaw != ""
}

func NewRouter(s *Server) http.Handler {
	mux := http.NewServeMux()

	// Landing Page, Brand Assets, Health, Auto-Updater, APK Downloads & Authenticated Admin Console
	mux.HandleFunc("GET /{$}", s.handleLandingPage)
	mux.HandleFunc("GET /brand-icon.png", s.handleWebStaticAsset("brand-icon.png"))
	mux.HandleFunc("GET /favicon.png", s.handleWebStaticAsset("favicon.png"))
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{
			"status":  "ok",
			"service": "beside-server",
		})
	})

	// Auth
	mux.HandleFunc("POST /v1/auth/register", s.handleRegister)
	mux.HandleFunc("POST /v1/auth/login", s.handleLogin)
	mux.HandleFunc("POST /v1/auth/refresh", s.handleRefresh)
	mux.HandleFunc("POST /v1/auth/forgot-password", s.handleForgotPassword)
	mux.HandleFunc("POST /v1/auth/reset-password", s.handleResetPassword)

	// Pairing & Profile
	mux.HandleFunc("GET /v1/pairing/status", s.withAuth(s.handlePairingStatus))
	mux.HandleFunc("POST /v1/pairing/invite", s.withAuth(s.handleCreateInvite))
	mux.HandleFunc("POST /v1/pairing/accept", s.withAuth(s.handleAcceptInvite))
	mux.HandleFunc("DELETE /v1/pairing", s.withAuth(s.handleUnpair))
	mux.HandleFunc("PATCH /v1/profile", s.withAuth(s.handleUpdateProfile))
	mux.HandleFunc("POST /v1/status", s.withAuth(s.handleUpdateStatus))
	mux.HandleFunc("GET /v1/partner-view", s.withAuth(s.handleGetPartnerView))
	mux.HandleFunc("POST /v1/partner-view", s.withAuth(s.handleSetPartnerView))
	mux.HandleFunc("DELETE /v1/partner-view", s.withAuth(s.handleSetPartnerView))
	mux.HandleFunc("POST /v1/active-app", s.withAuth(s.handleActiveApp))

	// Sync & SSE
	mux.HandleFunc("POST /v1/sync/locations", s.withAuth(s.handleSyncLocations))
	mux.HandleFunc("GET /v1/history", s.withAuth(s.handleGetHistory))
	mux.HandleFunc("GET /v1/messages", s.withAuth(s.handleListMessages))
	mux.HandleFunc("POST /v1/messages", s.withAuth(s.handlePostMessage))
	mux.HandleFunc("GET /v1/events/stream", s.withAuth(s.handleSSE))
	mux.HandleFunc("GET /v1/sleep", s.withAuth(s.handleListSleep))
	mux.HandleFunc("POST /v1/sleep", s.withAuth(s.handleUpsertSleep))

	// Auto-Updater, APK Downloads & Authenticated Admin Console
	mux.HandleFunc("GET /v1/app/version", s.handleGetAppVersion)
	mux.HandleFunc("GET /v1/events/updates", s.handleUpdatesSSE)
	s.registerAdminAPIRoutes(mux)
	mux.HandleFunc("GET /admin", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/admin/", http.StatusFound)
	})
	mux.HandleFunc("GET /admin/{path...}", s.handleAdminSPAOrLegacy)
	mux.HandleFunc("POST /admin/login", s.handleAdminLogin)
	mux.HandleFunc("POST /admin/logout", s.handleAdminLogout)
	mux.HandleFunc("POST /admin/versions", s.withAdmin(s.handleAdminPublishVersion))
	mux.HandleFunc("POST /admin/versions/delete", s.withAdmin(s.handleAdminDeleteVersion))
	mux.HandleFunc("POST /admin/upload-apk", s.withAdmin(s.handleAdminUploadApk))
	mux.HandleFunc("POST /admin/users/create", s.withAdmin(s.handleAdminCreateUser))
	mux.HandleFunc("POST /admin/users/reset-password", s.withAdmin(s.handleAdminResetUserPassword))
	mux.HandleFunc("POST /admin/users/delete", s.withAdmin(s.handleAdminDeleteUser))
	mux.HandleFunc("POST /admin/pairs/delete", s.withAdmin(s.handleAdminDeletePair))
	mux.Handle("GET /downloads/", http.StripPrefix("/downloads/", http.FileServer(http.Dir("downloads"))))

	// Self-hosted OTA JS Bundle Updates
	mux.HandleFunc("GET /v1/ota/latest", s.handleGetOtaLatest)
	mux.HandleFunc("POST /v1/ota/publish", s.handlePublishOta)
	mux.Handle("GET /ota/bundles/", http.StripPrefix("/ota/bundles/", http.FileServer(http.Dir("ota/bundles"))))

	// Additive Upgrade APIs (sessions, privacy, bubble mode, couple hub, share links, export/import, webhooks)
	s.registerUpgradeRoutes(mux)
	s.registerPlacesRoutes(mux)

	return mux
}

func writeJSON(w http.ResponseWriter, code int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(data)
}

func (s *Server) withAuth(next func(http.ResponseWriter, *http.Request, string)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		hdr := r.Header.Get("Authorization")
		token := strings.TrimPrefix(hdr, "Bearer ")
		uid, sid, err := auth.VerifyTokenSession(token, s.JWTSecret)
		if err != nil || !s.isSessionActive(uid, sid) {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			return
		}
		next(w, r, uid)
	}
}

func (s *Server) getUserPairID(userID string) (string, error) {
	var pairID string
	err := s.DB.QueryRow(
		`SELECT id FROM pairs WHERE (user_a = ? OR user_b = ?) AND status = 'active' LIMIT 1`,
		userID, userID,
	).Scan(&pairID)
	return pairID, err
}

func (s *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email       string `json:"email"`
		Name        string `json:"name"`
		Password    string `json:"password"`
		DeviceLabel string `json:"deviceLabel"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Email == "" || req.Password == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	uid := randomID("u")
	_, err := s.DB.Exec(
		`INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)`,
		uid, strings.ToLower(req.Email), req.Name, auth.HashPassword(req.Password), time.Now().UTC().Format(time.RFC3339),
	)
	if err != nil {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "email already exists"})
		return
	}
	sid, _ := s.createSession(uid, req.DeviceLabel, 30*24*time.Hour)
	access := auth.SignTokenWithSession(uid, sid, s.JWTSecret, 15*time.Minute)
	refresh := auth.SignTokenWithSession(uid, sid, s.JWTSecret, 30*24*time.Hour)
	writeJSON(w, http.StatusCreated, map[string]string{
		"userId":       uid,
		"sessionId":    sid,
		"accessToken":  access,
		"refreshToken": refresh,
	})
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email       string `json:"email"`
		Password    string `json:"password"`
		DeviceLabel string `json:"deviceLabel"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	if !s.getLimiter().allow("login:"+clientIP(r), 20, 15*time.Minute) {
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "too many login attempts"})
		return
	}
	var uid, hash string
	err := s.DB.QueryRow(`SELECT id, password_hash FROM users WHERE email = ?`, strings.ToLower(req.Email)).Scan(&uid, &hash)
	if err != nil {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid credentials"})
		return
	}
	ok, needsRehash := auth.VerifyPassword(req.Password, hash)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid credentials"})
		return
	}
	if needsRehash {
		_, _ = s.DB.Exec(`UPDATE users SET password_hash = ? WHERE id = ?`, auth.HashPassword(req.Password), uid)
	}
	sid, _ := s.createSession(uid, req.DeviceLabel, 30*24*time.Hour)
	writeJSON(w, http.StatusOK, map[string]string{
		"userId":       uid,
		"sessionId":    sid,
		"accessToken":  auth.SignTokenWithSession(uid, sid, s.JWTSecret, 15*time.Minute),
		"refreshToken": auth.SignTokenWithSession(uid, sid, s.JWTSecret, 30*24*time.Hour),
	})
}

var serverStartTime = time.Now()

func (s *Server) logAudit(level, action, detail string) {
	_, _ = s.DB.Exec(
		`INSERT INTO audit_logs (level, action, detail, created_at) VALUES (?, ?, ?, ?)`,
		level, action, detail, time.Now().UTC().Format(time.RFC3339),
	)
}

func (s *Server) handleForgotPassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email string `json:"email"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Email) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "email is required"})
		return
	}
	if !s.getLimiter().allow("reset:"+clientIP(r), 10, 15*time.Minute) {
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "too many reset attempts"})
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	var exists int
	if err := s.DB.QueryRow(`SELECT COUNT(*) FROM users WHERE email = ?`, email).Scan(&exists); err != nil || exists == 0 {
		writeJSON(w, http.StatusOK, map[string]string{"message": "If an account exists, a reset code has been generated."})
		return
	}
	n, _ := rand.Int(rand.Reader, big.NewInt(900000))
	code := fmt.Sprintf("%06d", n.Int64()+100000)
	now := time.Now().UTC()
	_, _ = s.DB.Exec(
		`INSERT INTO password_resets (email, code, expires_at, used, created_at) VALUES (?, ?, ?, 0, ?)`,
		email, code, now.Add(30*time.Minute).Format(time.RFC3339), now.Format(time.RFC3339),
	)
	s.logAudit("INFO", "auth.forgot_password", "Reset code generated for "+email)
	writeJSON(w, http.StatusOK, map[string]string{
		"message": "Reset code generated. Contact your admin or check your reset inbox.",
	})
}

func (s *Server) handleResetPassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email       string `json:"email"`
		Code        string `json:"code"`
		NewPassword string `json:"newPassword"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Email == "" || req.Code == "" || len(req.NewPassword) < 6 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload (password min 6 chars)"})
		return
	}
	if !s.getLimiter().allow("reset:"+clientIP(r), 10, 15*time.Minute) {
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "too many reset attempts"})
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	var id int
	var expiresAt string
	err := s.DB.QueryRow(
		`SELECT id, expires_at FROM password_resets WHERE email = ? AND code = ? AND used = 0 ORDER BY id DESC LIMIT 1`,
		email, strings.TrimSpace(req.Code),
	).Scan(&id, &expiresAt)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid or expired reset code"})
		return
	}
	exp, err := time.Parse(time.RFC3339, expiresAt)
	if err != nil || time.Now().UTC().After(exp) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "reset code expired"})
		return
	}
	_, _ = s.DB.Exec(`UPDATE users SET password_hash = ? WHERE email = ?`, auth.HashPassword(req.NewPassword), email)
	_, _ = s.DB.Exec(`UPDATE password_resets SET used = 1 WHERE id = ?`, id)
	s.logAudit("INFO", "auth.reset_password", "Password reset completed for "+email)
	writeJSON(w, http.StatusOK, map[string]string{"status": "password_updated"})
}

func (s *Server) handleRefresh(w http.ResponseWriter, r *http.Request) {
	var req struct {
		RefreshToken string `json:"refreshToken"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.RefreshToken == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	uid, sid, err := auth.VerifyTokenSession(req.RefreshToken, s.JWTSecret)
	if err != nil || !s.isSessionActive(uid, sid) {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid refresh token"})
		return
	}
	// Transparently upgrade legacy 2-field tokens to a single tracked session on refresh.
	if sid == "" {
		if newSID, cerr := s.createSession(uid, "Android device", 30*24*time.Hour); cerr == nil {
			sid = newSID
		}
	}
	writeJSON(w, http.StatusOK, map[string]string{
		"userId":       uid,
		"sessionId":    sid,
		"accessToken":  auth.SignTokenWithSession(uid, sid, s.JWTSecret, 15*time.Minute),
		"refreshToken": auth.SignTokenWithSession(uid, sid, s.JWTSecret, 30*24*time.Hour),
	})
}

func (s *Server) handleCreateInvite(w http.ResponseWriter, r *http.Request, uid string) {
	if _, err := s.getUserPairID(uid); err == nil {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "already paired"})
		return
	}

	var existingPairID, existingCode string
	if err := s.DB.QueryRow(
		`SELECT id, invite_code FROM pairs WHERE user_a = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1`,
		uid,
	).Scan(&existingPairID, &existingCode); err == nil && existingCode != "" {
		writeJSON(w, http.StatusOK, map[string]string{
			"pairId":     existingPairID,
			"inviteCode": existingCode,
		})
		return
	}

	var code string
	for attempt := 0; attempt < 8; attempt++ {
		candidate := randomInviteCode()
		var cnt int
		if err := s.DB.QueryRow(`SELECT COUNT(*) FROM pairs WHERE invite_code = ?`, candidate).Scan(&cnt); err == nil && cnt == 0 {
			code = candidate
			break
		}
	}
	if code == "" {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to generate unique code"})
		return
	}

	pairID := randomID("pair")
	_, err := s.DB.Exec(
		`INSERT INTO pairs (id, user_a, invite_code, status, created_at) VALUES (?, ?, ?, 'pending', ?)`,
		pairID, uid, code, time.Now().UTC().Format(time.RFC3339),
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to create invite"})
		return
	}
	s.logAudit("INFO", "pairing.invite", "Created invite "+code+" for "+uid)
	writeJSON(w, http.StatusCreated, map[string]string{
		"pairId":     pairID,
		"inviteCode": code,
	})
}

func (s *Server) handlePairingStatus(w http.ResponseWriter, r *http.Request, uid string) {
	var selfName, selfEmail, selfAvatar, selfTrack string
	_ = s.DB.QueryRow(`SELECT name, email, COALESCE(avatar_id, 'bunny'), COALESCE(tracking_status, 'sharing_active') FROM users WHERE id = ?`, uid).Scan(&selfName, &selfEmail, &selfAvatar, &selfTrack)
	selfMode, selfRadius, selfQS, selfQE := s.userPrivacySettings(uid)

	var pairID, userA, userB, inviteCode, status string
	// Prefer an active pair over any newer pending invite row.
	err := s.DB.QueryRow(
		`SELECT id, user_a, COALESCE(user_b, ''), invite_code, status FROM pairs WHERE (user_a = ? OR user_b = ?) AND status = 'active' ORDER BY created_at DESC LIMIT 1`,
		uid, uid,
	).Scan(&pairID, &userA, &userB, &inviteCode, &status)
	if err != nil {
		err = s.DB.QueryRow(
			`SELECT id, user_a, COALESCE(user_b, ''), invite_code, status FROM pairs WHERE (user_a = ? OR user_b = ?) ORDER BY created_at DESC LIMIT 1`,
			uid, uid,
		).Scan(&pairID, &userA, &userB, &inviteCode, &status)
	}

	selfPayload := map[string]any{
		"id":             uid,
		"name":           selfName,
		"email":          selfEmail,
		"avatarId":       selfAvatar,
		"trackingStatus": selfTrack,
		"privacyMode":    selfMode,
		"privacyRadiusM": selfRadius,
		"quietStart":     selfQS,
		"quietEnd":       selfQE,
	}

	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{
			"isPaired": false,
			"self":     selfPayload,
			"partner":  nil,
		})
		return
	}

	if status != "active" || userB == "" {
		writeJSON(w, http.StatusOK, map[string]any{
			"isPaired":   false,
			"pairId":     pairID,
			"inviteCode": inviteCode,
			"status":     status,
			"self":       selfPayload,
			"partner":    nil,
		})
		return
	}

	partnerID := userB
	if partnerID == uid {
		partnerID = userA
	}
	var pName, pEmail, pAvatar, pNet, pCarrier, pWifi, pMove, pTrack, pLastSeen, pLastPhoneAct, pSleepStart, pApp string
	var pMoodEmoji, pMoodText, pMoodExp, pPrivacyMode string
	var pBat, pChg, pSig, pPhoneAct, pSleeping int
	_ = s.DB.QueryRow(
		`SELECT name, email, COALESCE(avatar_id, 'kitty'), COALESCE(battery_percent, 100), COALESCE(is_charging, 0), COALESCE(network_type, 'wifi'), COALESCE(carrier_name, ''), COALESCE(wifi_ssid, ''), COALESCE(signal_strength, 3), COALESCE(movement_status, 'unknown'), COALESCE(tracking_status, 'sharing_active'), COALESCE(last_seen_at, ''), COALESCE(is_phone_active, 0), COALESCE(last_phone_activity_at, ''), COALESCE(is_likely_sleeping, 0), COALESCE(sleep_started_at, ''), COALESCE(current_app_name, ''), COALESCE(mood_emoji, ''), COALESCE(mood_text, ''), COALESCE(mood_expires_at, ''), COALESCE(NULLIF(privacy_mode, ''), 'exact') FROM users WHERE id = ?`,
		partnerID,
	).Scan(&pName, &pEmail, &pAvatar, &pBat, &pChg, &pNet, &pCarrier, &pWifi, &pSig, &pMove, &pTrack, &pLastSeen, &pPhoneAct, &pLastPhoneAct, &pSleeping, &pSleepStart, &pApp, &pMoodEmoji, &pMoodText, &pMoodExp, &pPrivacyMode)

	if pMoodExp != "" {
		if exp, ok := parseTimestamp(pMoodExp); !ok || time.Now().UTC().After(exp) {
			pMoodEmoji, pMoodText, pMoodExp = "", "", ""
		}
	}

	lastLocRaw, lastLocTime, hasLoc := s.latestPartnerLocationAt(pairID, partnerID)
	// Never report walking/driving/running/cycling without a sufficiently recent location sample.
	if !hasLoc || time.Since(lastLocTime) > movementFreshnessWindow {
		pMove = "unknown"
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"isPaired":   true,
		"pairId":     pairID,
		"inviteCode": inviteCode,
		"status":     status,
		"self":       selfPayload,
		"partner": map[string]any{
			"id":                  partnerID,
			"name":                pName,
			"email":               pEmail,
			"avatarId":            pAvatar,
			"batteryPercent":      pBat,
			"isCharging":          pChg == 1,
			"networkType":         pNet,
			"carrierName":         pCarrier,
			"wifiSsid":            pWifi,
			"signalStrengthLevel": pSig,
			"movementStatus":      pMove,
			"trackingStatus":      pTrack,
			"privacyMode":         pPrivacyMode,
			"moodEmoji":           pMoodEmoji,
			"moodText":            pMoodText,
			"moodExpiresAt":       pMoodExp,
			"lastSeenAt":          pLastSeen,
			"lastLocationAt":      lastLocRaw,
			"isPhoneActive":       pPhoneAct == 1,
			"lastPhoneActivityAt": pLastPhoneAct,
			"isLikelySleeping":    pSleeping == 1,
			"sleepStartedAt":      pSleepStart,
			"currentAppName":      s.partnerViews.currentApp(pairID, partnerID),
		},
	})
}

func (s *Server) handleUpdateStatus(w http.ResponseWriter, r *http.Request, uid string) {
	var req struct {
		TrackingStatus      string  `json:"trackingStatus"`
		BatteryPercent      *int    `json:"batteryPercent"`
		IsCharging          *bool   `json:"isCharging"`
		NetworkType         string  `json:"networkType"`
		CarrierName         string  `json:"carrierName"`
		WifiSsid            *string `json:"wifiSsid"`
		SignalStrengthLevel *int    `json:"signalStrengthLevel"`
		MovementStatus      string  `json:"movementStatus"`
		IsPhoneActive       *bool   `json:"isPhoneActive"`
		LastPhoneActivityAt string  `json:"lastPhoneActivityAt"`
		IsLikelySleeping    *bool   `json:"isLikelySleeping"`
		SleepStartedAt      string  `json:"sleepStartedAt"`
		CurrentAppName      *string `json:"currentAppName"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	nowStr := time.Now().UTC().Format(time.RFC3339)
	ts := strings.TrimSpace(req.TrackingStatus)
	if ts == "" {
		ts = "sharing_active"
	}
	phoneActInt := -1
	if req.IsPhoneActive != nil {
		if *req.IsPhoneActive {
			phoneActInt = 1
		} else {
			phoneActInt = 0
		}
	}
	sleepInt := -1
	if req.IsLikelySleeping != nil {
		if *req.IsLikelySleeping {
			sleepInt = 1
		} else {
			sleepInt = 0
		}
	}
	sleepStarted := ""
	if req.SleepStartedAt != "" {
		if parsed, ok := parseTimestamp(req.SleepStartedAt); ok {
			sleepStarted = parsed.Format(time.RFC3339)
		}
	}
	sigVal := -1
	if req.SignalStrengthLevel != nil {
		sigVal = *req.SignalStrengthLevel
	}
	updateWifi := 0
	wifiVal := ""
	if req.WifiSsid != nil {
		updateWifi = 1
		wifiVal = *req.WifiSsid
	}
	moveStatus := strings.TrimSpace(req.MovementStatus)
	pairID, pairErr := s.getUserPairID(uid)
	if moveStatus == "" && pairErr == nil {
		_, lastLocTime, hasLoc := s.latestPartnerLocationAt(pairID, uid)
		if !hasLoc || time.Since(lastLocTime) > movementFreshnessWindow {
			moveStatus = "unknown"
		}
	}
	if req.BatteryPercent != nil {
		chg := 0
		if req.IsCharging != nil && *req.IsCharging {
			chg = 1
		}
		if _, err := s.DB.Exec(
			`UPDATE users SET tracking_status = ?, battery_percent = ?, is_charging = ?, network_type = COALESCE(NULLIF(?, ''), network_type), carrier_name = CASE WHEN ? != '' THEN ? ELSE carrier_name END, wifi_ssid = CASE WHEN ? = 1 THEN ? ELSE wifi_ssid END, signal_strength = CASE WHEN ? >= 0 THEN ? ELSE signal_strength END, movement_status = COALESCE(NULLIF(?, ''), movement_status), is_phone_active = CASE WHEN ? >= 0 THEN ? ELSE is_phone_active END, last_phone_activity_at = COALESCE(NULLIF(?, ''), last_phone_activity_at), is_likely_sleeping = CASE WHEN ? >= 0 THEN ? ELSE is_likely_sleeping END, sleep_started_at = CASE WHEN ? = 0 THEN '' ELSE COALESCE(NULLIF(?, ''), sleep_started_at) END, last_seen_at = ? WHERE id = ?`,
			ts, *req.BatteryPercent, chg, req.NetworkType, req.CarrierName, req.CarrierName, updateWifi, wifiVal, sigVal, sigVal, moveStatus, phoneActInt, phoneActInt, req.LastPhoneActivityAt, sleepInt, sleepInt, sleepInt, sleepStarted, nowStr, uid,
		); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to update status"})
			return
		}
		s.maybeEmitLowBattery(pairID, uid, *req.BatteryPercent, chg == 1)
	} else {
		if _, err := s.DB.Exec(
			`UPDATE users SET tracking_status = ?, movement_status = COALESCE(NULLIF(?, ''), movement_status), is_phone_active = CASE WHEN ? >= 0 THEN ? ELSE is_phone_active END, last_phone_activity_at = COALESCE(NULLIF(?, ''), last_phone_activity_at), is_likely_sleeping = CASE WHEN ? >= 0 THEN ? ELSE is_likely_sleeping END, sleep_started_at = CASE WHEN ? = 0 THEN '' ELSE COALESCE(NULLIF(?, ''), sleep_started_at) END, last_seen_at = ? WHERE id = ?`,
			ts, moveStatus, phoneActInt, phoneActInt, req.LastPhoneActivityAt, sleepInt, sleepInt, sleepInt, sleepStarted, nowStr, uid,
		); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to update status"})
			return
		}
	}
	if sleepInt == 0 {
		// Close any stale ongoing sleep session whenever the user is confirmed awake again.
		_, _ = s.DB.Exec(
			`UPDATE sleep_sessions SET is_ongoing = 0, wake_at = CASE WHEN COALESCE(wake_at, '') = '' THEN ? ELSE wake_at END, updated_at = ? WHERE user_id = ? AND is_ongoing = 1`,
			nowStr, nowStr, uid,
		)
	}
	if pairErr == nil {
		statusEvent := map[string]any{
			"userId":              uid,
			"trackingStatus":      ts,
			"batteryPercent":      req.BatteryPercent,
			"isCharging":          req.IsCharging,
			"networkType":         req.NetworkType,
			"carrierName":         req.CarrierName,
			"signalStrengthLevel": req.SignalStrengthLevel,
			"movementStatus":      moveStatus,
			"isPhoneActive":       req.IsPhoneActive,
			"lastPhoneActivityAt": req.LastPhoneActivityAt,
			"isLikelySleeping":    req.IsLikelySleeping,
			"sleepStartedAt":      sleepStarted,
			"lastSeenAt":          nowStr,
		}
		if req.WifiSsid != nil {
			statusEvent["wifiSsid"] = *req.WifiSsid
		}
		payload, _ := json.Marshal(statusEvent)
		s.Hub.Publish(pairID, "partner_status:"+string(payload))
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "updated"})
}

func (s *Server) handleUpdateProfile(w http.ResponseWriter, r *http.Request, uid string) {
	var req struct {
		Name     string `json:"name"`
		AvatarID string `json:"avatarId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	name := strings.TrimSpace(req.Name)
	avatar := strings.TrimSpace(req.AvatarID)
	if name != "" && avatar != "" {
		_, _ = s.DB.Exec(`UPDATE users SET name = ?, avatar_id = ? WHERE id = ?`, name, avatar, uid)
	} else if name != "" {
		_, _ = s.DB.Exec(`UPDATE users SET name = ? WHERE id = ?`, name, uid)
	} else if avatar != "" {
		_, _ = s.DB.Exec(`UPDATE users SET avatar_id = ? WHERE id = ?`, avatar, uid)
	}
	if pairID, err := s.getUserPairID(uid); err == nil {
		payload, _ := json.Marshal(map[string]string{
			"userId":   uid,
			"name":     name,
			"avatarId": avatar,
		})
		s.Hub.Publish(pairID, "partner_profile:"+string(payload))
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "updated"})
}

func (s *Server) handleAcceptInvite(w http.ResponseWriter, r *http.Request, uid string) {
	var req struct {
		InviteCode string `json:"inviteCode"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.InviteCode == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "inviteCode required"})
		return
	}
	if _, err := s.getUserPairID(uid); err == nil {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "already paired"})
		return
	}
	res, err := s.DB.Exec(
		`UPDATE pairs SET user_b = ?, status = 'active' WHERE invite_code = ? AND status = 'pending' AND user_a != ?`,
		uid, req.InviteCode, uid,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "accept failed"})
		return
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "invalid or already used invite"})
		return
	}
	var pairID string
	_ = s.DB.QueryRow(`SELECT id FROM pairs WHERE invite_code = ? LIMIT 1`, req.InviteCode).Scan(&pairID)
	writeJSON(w, http.StatusOK, map[string]string{"pairId": pairID, "status": "paired"})
}

func (s *Server) handleUnpair(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "no active pair"})
		return
	}
	tx, err := s.DB.Begin()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "unpair failed"})
		return
	}
	defer func() { _ = tx.Rollback() }()
	for _, stmt := range []string{
		`DELETE FROM locations WHERE pair_id = ?`,
		`DELETE FROM messages WHERE pair_id = ?`,
		`DELETE FROM places WHERE pair_id = ?`,
		`DELETE FROM sleep_sessions WHERE pair_id = ?`,
		`DELETE FROM pairs WHERE id = ?`,
	} {
		if _, err := tx.Exec(stmt, pairID); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "unpair failed"})
			return
		}
	}
	s.deletePairExtrasTx(tx, pairID)
	if err := tx.Commit(); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "unpair failed"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "unpaired"})
}

func (s *Server) handleSyncLocations(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	type syncSample struct {
		ID             string  `json:"id"`
		Latitude       float64 `json:"latitude"`
		Longitude      float64 `json:"longitude"`
		AccuracyMeters float64 `json:"accuracyMeters"`
		SpeedMps       float64 `json:"speedMps"`
		Confidence     string  `json:"confidence"`
		RecordedAt     string  `json:"recordedAt"`
		IsBackfill     bool    `json:"isBackfill"`
		IsImported     bool    `json:"isImported"`
	}
	var req struct {
		BatteryPercent      *int         `json:"batteryPercent"`
		IsCharging          *bool        `json:"isCharging"`
		NetworkType         string       `json:"networkType"`
		CarrierName         string       `json:"carrierName"`
		WifiSsid            *string      `json:"wifiSsid"`
		SignalStrengthLevel *int         `json:"signalStrengthLevel"`
		MovementStatus      string       `json:"movementStatus"`
		IsPhoneActive       *bool        `json:"isPhoneActive"`
		LastPhoneActivityAt string       `json:"lastPhoneActivityAt"`
		IsLikelySleeping    *bool        `json:"isLikelySleeping"`
		SleepStartedAt      string       `json:"sleepStartedAt"`
		CurrentAppName      *string      `json:"currentAppName"`
		IsBackfill          bool         `json:"isBackfill"`
		IsImported          bool         `json:"isImported"`
		Samples             []syncSample `json:"samples"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	now := time.Now().UTC()
	nowStr := now.Format(time.RFC3339)

	// Validate and normalize incoming GPS samples before storing or broadcasting.
	maxFuture := now.Add(5 * time.Minute)
	validSamples := make([]syncSample, 0, len(req.Samples))
	validTimes := make([]time.Time, 0, len(req.Samples))
	rejected := 0
	for _, sp := range req.Samples {
		if strings.TrimSpace(sp.ID) == "" || !isValidCoord(sp.Latitude, sp.Longitude) {
			rejected++
			continue
		}
		if math.IsNaN(sp.AccuracyMeters) || math.IsInf(sp.AccuracyMeters, 0) || sp.AccuracyMeters < 0 || sp.AccuracyMeters > 5000 {
			rejected++
			continue
		}
		if math.IsNaN(sp.SpeedMps) || math.IsInf(sp.SpeedMps, 0) || sp.SpeedMps < 0 {
			sp.SpeedMps = -1
		}
		t, ok := parseTimestamp(sp.RecordedAt)
		if !ok || t.After(maxFuture) {
			rejected++
			continue
		}
		sp.RecordedAt = t.Format(time.RFC3339)
		if sp.Confidence != "high" && sp.Confidence != "medium" && sp.Confidence != "low" {
			sp.Confidence = "medium"
		}
		if req.IsBackfill {
			sp.IsBackfill = true
		}
		if req.IsImported {
			sp.IsImported = true
			sp.IsBackfill = true
		}
		validSamples = append(validSamples, sp)
		validTimes = append(validTimes, t)
	}
	if len(req.Samples) > 0 && len(validSamples) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "no valid location samples"})
		return
	}

	hasLiveSample := false
	for _, sp := range validSamples {
		if !sp.IsBackfill && !sp.IsImported {
			hasLiveSample = true
			break
		}
	}
	onlyHistorical := len(validSamples) > 0 && !hasLiveSample

	sleepStarted := ""
	if req.SleepStartedAt != "" {
		if parsed, ok := parseTimestamp(req.SleepStartedAt); ok {
			sleepStarted = parsed.Format(time.RFC3339)
		}
	}
	updateWifi := 0
	wifiVal := ""
	if req.WifiSsid != nil {
		updateWifi = 1
		wifiVal = *req.WifiSsid
	}
	if !onlyHistorical {
		if req.BatteryPercent != nil {
			chg := 0
			if req.IsCharging != nil && *req.IsCharging {
				chg = 1
			}
			netType := req.NetworkType
			if netType == "" {
				netType = "wifi"
			}
			moveStatus := strings.TrimSpace(req.MovementStatus)
			if moveStatus == "" {
				moveStatus = "unknown"
			}
			sigVal := -1
			if req.SignalStrengthLevel != nil {
				sigVal = *req.SignalStrengthLevel
			}
			phoneActInt := -1
			if req.IsPhoneActive != nil {
				if *req.IsPhoneActive {
					phoneActInt = 1
				} else {
					phoneActInt = 0
				}
			}
			sleepInt := -1
			if req.IsLikelySleeping != nil {
				if *req.IsLikelySleeping {
					sleepInt = 1
				} else {
					sleepInt = 0
				}
			}
			_, _ = s.DB.Exec(
				`UPDATE users SET battery_percent = ?, is_charging = ?, network_type = ?, carrier_name = CASE WHEN ? != '' THEN ? ELSE carrier_name END, wifi_ssid = CASE WHEN ? = 1 THEN ? ELSE wifi_ssid END, signal_strength = CASE WHEN ? >= 0 THEN ? ELSE signal_strength END, movement_status = ?, is_phone_active = CASE WHEN ? >= 0 THEN ? ELSE is_phone_active END, last_phone_activity_at = COALESCE(NULLIF(?, ''), last_phone_activity_at), is_likely_sleeping = CASE WHEN ? >= 0 THEN ? ELSE is_likely_sleeping END, sleep_started_at = CASE WHEN ? = 0 THEN '' ELSE COALESCE(NULLIF(?, ''), sleep_started_at) END, last_seen_at = ? WHERE id = ?`,
				*req.BatteryPercent, chg, netType, req.CarrierName, req.CarrierName, updateWifi, wifiVal, sigVal, sigVal, moveStatus, phoneActInt, phoneActInt, req.LastPhoneActivityAt, sleepInt, sleepInt, sleepInt, sleepStarted, nowStr, uid,
			)
			s.maybeEmitLowBattery(pairID, uid, *req.BatteryPercent, chg == 1)
		} else if hasLiveSample {
			_, _ = s.DB.Exec(`UPDATE users SET last_seen_at = ?, movement_status = COALESCE(NULLIF(?, ''), movement_status) WHERE id = ?`, nowStr, strings.TrimSpace(req.MovementStatus), uid)
		}
	}

	inserted := 0
	duplicated := 0
	newestLiveIdx := -1
	for i, sp := range validSamples {
		var speedVal any
		if sp.SpeedMps >= 0 {
			speedVal = sp.SpeedMps
		}
		backfillInt, importedInt := 0, 0
		if sp.IsBackfill {
			backfillInt = 1
		}
		if sp.IsImported {
			importedInt = 1
		}
		res, execErr := s.DB.Exec(
			`INSERT OR IGNORE INTO locations (id, pair_id, user_id, latitude, longitude, accuracy_meters, speed_mps, confidence, recorded_at, received_at, is_backfill, is_imported) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			sp.ID, pairID, uid, sp.Latitude, sp.Longitude, sp.AccuracyMeters, speedVal, sp.Confidence, sp.RecordedAt, nowStr, backfillInt, importedInt,
		)
		if execErr != nil {
			rejected++
			continue
		}
		if n, _ := res.RowsAffected(); n == 1 {
			inserted++
		} else {
			duplicated++
		}
		if !sp.IsBackfill && !sp.IsImported {
			if newestLiveIdx == -1 || validTimes[i].After(validTimes[newestLiveIdx]) {
				newestLiveIdx = i
			}
		}
	}
	if newestLiveIdx >= 0 {
		last := validSamples[newestLiveIdx]
		privMode, privRadius, _, _ := s.userPrivacySettings(uid)
		outLat, outLon := applyBubblePrivacy(last.Latitude, last.Longitude, privMode, privRadius)
		var speedOut any
		if last.SpeedMps >= 0 {
			speedOut = last.SpeedMps
		}
		payload := map[string]any{
			"id":                  last.ID,
			"userId":              uid,
			"latitude":            outLat,
			"longitude":           outLon,
			"accuracyMeters":      last.AccuracyMeters,
			"speedMps":            speedOut,
			"confidence":          last.Confidence,
			"recordedAt":          last.RecordedAt,
			"receivedAt":          nowStr,
			"privacyMode":         privMode,
			"batteryPercent":      req.BatteryPercent,
			"isCharging":          req.IsCharging,
			"networkType":         req.NetworkType,
			"carrierName":         req.CarrierName,
			"signalStrengthLevel": req.SignalStrengthLevel,
			"movementStatus":      strings.TrimSpace(req.MovementStatus),
			"isPhoneActive":       req.IsPhoneActive,
			"lastPhoneActivityAt": req.LastPhoneActivityAt,
			"isLikelySleeping":    req.IsLikelySleeping,
			"sleepStartedAt":      sleepStarted,
			"lastSeenAt":          nowStr,
		}
		if req.WifiSsid != nil {
			payload["wifiSsid"] = *req.WifiSsid
		}
		if req.BatteryPercent == nil {
			for _, key := range []string{"batteryPercent", "isCharging", "networkType", "carrierName", "wifiSsid", "signalStrengthLevel", "isPhoneActive", "lastPhoneActivityAt", "isLikelySleeping", "sleepStartedAt"} {
				delete(payload, key)
			}
		}
		b, _ := json.Marshal(payload)
		s.Hub.Publish(pairID, "partner_location:"+string(b))
	}
	writeJSON(w, http.StatusOK, map[string]int{
		"accepted":   inserted,
		"inserted":   inserted,
		"duplicated": duplicated,
		"rejected":   rejected,
	})
}

func (s *Server) handleGetHistory(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	var ua, ub string
	_ = s.DB.QueryRow(`SELECT user_a, COALESCE(user_b, '') FROM pairs WHERE id = ?`, pairID).Scan(&ua, &ub)
	partnerID := ub
	if partnerID == uid {
		partnerID = ua
	}
	partnerMode, partnerRadius, _, _ := "exact", defaultBubbleRadius, "", ""
	if partnerID != "" {
		partnerMode, partnerRadius, _, _ = s.userPrivacySettings(partnerID)
	}
	q := r.URL.Query()
	limitPerUser := 1500
	if rawLimit := strings.TrimSpace(q.Get("limit")); rawLimit != "" {
		if parsed, err := strconv.Atoi(rawLimit); err == nil && parsed > 0 {
			if parsed > 5000 {
				parsed = 5000
			}
			limitPerUser = parsed
		}
	}
	beforeClause := ""
	beforeArgs := []any{}
	if rawSince := strings.TrimSpace(q.Get("since")); rawSince != "" {
		if t, ok := parseTimestamp(rawSince); ok {
			beforeClause = " AND recorded_at > ?"
			beforeArgs = append(beforeArgs, t.Format(time.RFC3339))
		}
	} else if rawBefore := strings.TrimSpace(q.Get("before")); rawBefore != "" {
		if t, ok := parseTimestamp(rawBefore); ok {
			beforeClause = " AND recorded_at < ?"
			beforeArgs = append(beforeArgs, t.Format(time.RFC3339))
		}
	} else if rawDays := strings.TrimSpace(q.Get("days")); rawDays != "" {
		if d, err := strconv.Atoi(rawDays); err == nil && d > 0 {
			if d > 365 {
				d = 365
			}
			cutoff := time.Now().UTC().Add(-time.Duration(d) * 24 * time.Hour).Format(time.RFC3339)
			beforeClause = " AND recorded_at >= ?"
			beforeArgs = append(beforeArgs, cutoff)
		}
	}
	querySQL := fmt.Sprintf(
		`SELECT id, user_id, latitude, longitude, accuracy_meters, speed_mps, confidence, recorded_at, COALESCE(is_backfill, 0), COALESCE(is_imported, 0) FROM (
			SELECT id, user_id, latitude, longitude, accuracy_meters, speed_mps, confidence, recorded_at, is_backfill, is_imported FROM (
				SELECT id, user_id, latitude, longitude, accuracy_meters, speed_mps, confidence, recorded_at, COALESCE(is_backfill, 0) AS is_backfill, COALESCE(is_imported, 0) AS is_imported
				FROM locations WHERE pair_id = ? AND user_id = ?%s ORDER BY recorded_at DESC LIMIT ?
			)
			UNION ALL
			SELECT id, user_id, latitude, longitude, accuracy_meters, speed_mps, confidence, recorded_at, is_backfill, is_imported FROM (
				SELECT id, user_id, latitude, longitude, accuracy_meters, speed_mps, confidence, recorded_at, COALESCE(is_backfill, 0) AS is_backfill, COALESCE(is_imported, 0) AS is_imported
				FROM locations WHERE pair_id = ? AND user_id != ?%s ORDER BY recorded_at DESC LIMIT ?
			)
		) ORDER BY recorded_at DESC`,
		beforeClause, beforeClause,
	)
	queryArgs := make([]any, 0, 8)
	queryArgs = append(queryArgs, pairID, uid)
	queryArgs = append(queryArgs, beforeArgs...)
	queryArgs = append(queryArgs, limitPerUser+1)
	queryArgs = append(queryArgs, pairID, uid)
	queryArgs = append(queryArgs, beforeArgs...)
	queryArgs = append(queryArgs, limitPerUser+1)

	rows, err := s.DB.Query(querySQL, queryArgs...)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "query failed"})
		return
	}
	defer rows.Close()

	type locItem struct {
		ID             string   `json:"id"`
		UserID         string   `json:"userId"`
		Latitude       float64  `json:"latitude"`
		Longitude      float64  `json:"longitude"`
		AccuracyMeters float64  `json:"accuracyMeters"`
		SpeedMps       *float64 `json:"speedMps"`
		Confidence     string   `json:"confidence"`
		RecordedAt     string   `json:"recordedAt"`
		IsBackfill     bool     `json:"isBackfill"`
		IsImported     bool     `json:"isImported"`
		parsedTime     time.Time
	}
	selfItems := []locItem{}
	partnerItems := []locItem{}
	for rows.Next() {
		var it locItem
		var spd sql.NullFloat64
		var bf, imp int
		if err := rows.Scan(&it.ID, &it.UserID, &it.Latitude, &it.Longitude, &it.AccuracyMeters, &spd, &it.Confidence, &it.RecordedAt, &bf, &imp); err == nil {
			if it.UserID != uid && partnerMode == "bubble" {
				it.Latitude, it.Longitude = applyBubblePrivacy(it.Latitude, it.Longitude, partnerMode, partnerRadius)
			}
			it.IsBackfill = bf == 1
			it.IsImported = imp == 1
			if spd.Valid {
				v := spd.Float64
				it.SpeedMps = &v
			}
			if t, ok := parseTimestamp(it.RecordedAt); ok {
				it.parsedTime = t
				it.RecordedAt = t.Format(time.RFC3339)
			}
			if it.UserID == uid {
				selfItems = append(selfItems, it)
			} else {
				partnerItems = append(partnerItems, it)
			}
		}
	}
	hasMore := false
	if len(selfItems) > limitPerUser {
		hasMore = true
		selfItems = selfItems[:limitPerUser]
	}
	if len(partnerItems) > limitPerUser {
		hasMore = true
		partnerItems = partnerItems[:limitPerUser]
	}
	items := make([]locItem, 0, len(selfItems)+len(partnerItems))
	items = append(items, selfItems...)
	items = append(items, partnerItems...)
	sort.Slice(items, func(i, j int) bool {
		return items[i].parsedTime.After(items[j].parsedTime)
	})
	nextBefore := ""
	if hasMore && len(partnerItems) > 0 {
		sort.Slice(partnerItems, func(i, j int) bool {
			return partnerItems[i].parsedTime.Before(partnerItems[j].parsedTime)
		})
		nextBefore = partnerItems[0].RecordedAt
	} else if hasMore && len(items) > 0 {
		nextBefore = items[len(items)-1].RecordedAt
	}
	payloadBytes, err := json.Marshal(map[string]any{
		"locations":  items,
		"hasMore":    hasMore,
		"nextBefore": nextBefore,
	})
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "encode failed"})
		return
	}
	sum := sha256.Sum256(payloadBytes)
	etag := `"` + hex.EncodeToString(sum[:8]) + `"`
	w.Header().Set("ETag", etag)
	w.Header().Set("Cache-Control", "private, no-cache")
	if inm := strings.TrimSpace(r.Header.Get("If-None-Match")); inm != "" && inm == etag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(payloadBytes)
}

func (s *Server) handleListMessages(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	q := r.URL.Query()
	limit := 50
	if rawLimit := strings.TrimSpace(q.Get("limit")); rawLimit != "" {
		if parsed, err := strconv.Atoi(rawLimit); err == nil && parsed > 0 {
			if parsed > 200 {
				parsed = 200
			}
			limit = parsed
		}
	}
	var rows *sql.Rows
	if rawBefore := strings.TrimSpace(q.Get("before")); rawBefore != "" {
		if t, ok := parseTimestamp(rawBefore); ok {
			rows, err = s.DB.Query(
				`SELECT id, sender_id, text, created_at FROM (
					SELECT id, sender_id, text, created_at FROM messages WHERE pair_id = ? AND created_at < ? ORDER BY created_at DESC LIMIT ?
				) ORDER BY created_at ASC`,
				pairID, t.Format(time.RFC3339), limit+1,
			)
		} else {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid before cursor"})
			return
		}
	} else {
		rows, err = s.DB.Query(
			`SELECT id, sender_id, text, created_at FROM (
				SELECT id, sender_id, text, created_at FROM messages WHERE pair_id = ? ORDER BY created_at DESC LIMIT ?
			) ORDER BY created_at ASC`,
			pairID, limit+1,
		)
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "query failed"})
		return
	}
	defer rows.Close()
	type msgItem struct {
		ID        string `json:"id"`
		SenderID  string `json:"senderId"`
		Text      string `json:"text"`
		CreatedAt string `json:"createdAt"`
	}
	items := []msgItem{}
	for rows.Next() {
		var m msgItem
		if err := rows.Scan(&m.ID, &m.SenderID, &m.Text, &m.CreatedAt); err == nil {
			items = append(items, m)
		}
	}
	hasMore := false
	if len(items) > limit {
		hasMore = true
		items = items[len(items)-limit:]
	}
	nextBefore := ""
	if hasMore && len(items) > 0 {
		nextBefore = items[0].CreatedAt
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"messages":   items,
		"hasMore":    hasMore,
		"nextBefore": nextBefore,
	})
}

func (s *Server) handlePostMessage(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	var req struct {
		ID   string `json:"id"`
		Text string `json:"text"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Text) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "text required"})
		return
	}
	if req.ID == "" {
		req.ID = randomID("msg")
	}
	now := time.Now().UTC().Format(time.RFC3339)
	_, _ = s.DB.Exec(`INSERT OR IGNORE INTO messages (id, pair_id, sender_id, text, created_at) VALUES (?, ?, ?, ?, ?)`, req.ID, pairID, uid, req.Text, now)
	msgPayload, _ := json.Marshal(map[string]string{
		"id":        req.ID,
		"senderId":  uid,
		"text":      req.Text,
		"createdAt": now,
	})
	s.Hub.Publish(pairID, "partner_message:"+string(msgPayload))
	writeJSON(w, http.StatusCreated, map[string]string{"id": req.ID, "createdAt": now})
}

func writeSSEFrame(w http.ResponseWriter, msg string) {
	if strings.HasPrefix(msg, "id: ") {
		if idx := strings.IndexByte(msg, '\n'); idx > 0 {
			idLine := msg[:idx]
			payload := msg[idx+1:]
			_, _ = fmt.Fprintf(w, "%s\ndata: %s\n\n", idLine, payload)
			return
		}
	}
	_, _ = fmt.Fprintf(w, "data: %s\n\n", msg)
}

func (s *Server) handleSSE(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")

	ch := s.Hub.Subscribe(pairID)
	defer s.Hub.Unsubscribe(pairID, ch)

	_, _ = fmt.Fprintf(w, "event: connected\ndata: {\"pairId\":%q}\n\n", pairID)
	if lastRaw := strings.TrimSpace(r.Header.Get("Last-Event-ID")); lastRaw != "" {
		if lastSeq, err := strconv.ParseInt(lastRaw, 10, 64); err == nil && lastSeq > 0 {
			for _, ev := range s.Hub.ReplaySince(pairID, lastSeq) {
				_, _ = fmt.Fprintf(w, "id: %d\ndata: %s\n\n", ev.Seq, ev.Payload)
			}
		}
	} else if qRaw := strings.TrimSpace(r.URL.Query().Get("lastEventId")); qRaw != "" {
		if lastSeq, err := strconv.ParseInt(qRaw, 10, 64); err == nil && lastSeq > 0 {
			for _, ev := range s.Hub.ReplaySince(pairID, lastSeq) {
				_, _ = fmt.Fprintf(w, "id: %d\ndata: %s\n\n", ev.Seq, ev.Payload)
			}
		}
	}
	flusher.Flush()

	keepalive := time.NewTicker(25 * time.Second)
	defer keepalive.Stop()

	for {
		select {
		case <-r.Context().Done():
			return
		case <-keepalive.C:
			_, _ = fmt.Fprintf(w, ": keepalive\n\n")
			flusher.Flush()
		case msg := <-ch:
			writeSSEFrame(w, msg)
			flusher.Flush()
		}
	}
}

func (s *Server) handleUpsertSleep(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	var req struct {
		ID              string `json:"id"`
		DateKey         string `json:"dateKey"`
		SleepStart      string `json:"sleepStart"`
		WakeTime        string `json:"wakeTime"`
		SleepStartAt    string `json:"sleepStartAt"`
		WakeAt          string `json:"wakeAt"`
		DurationMinutes int    `json:"durationMinutes"`
		IsOngoing       bool   `json:"isOngoing"`
		ConfidenceNote  string `json:"confidenceNote"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.SleepStart == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid sleep payload"})
		return
	}
	if req.DateKey == "" {
		req.DateKey = time.Now().UTC().Format("2006-01-02")
	}
	if req.ID == "" {
		req.ID = fmt.Sprintf("sleep-%s-%s", uid, req.DateKey)
	}
	sleepStartAt := ""
	if parsed, ok := parseTimestamp(req.SleepStartAt); ok {
		sleepStartAt = parsed.Format(time.RFC3339)
	}
	wakeAt := ""
	if parsed, ok := parseTimestamp(req.WakeAt); ok {
		wakeAt = parsed.Format(time.RFC3339)
	}
	now := time.Now().UTC().Format(time.RFC3339)
	ongoingInt := 0
	if req.IsOngoing {
		ongoingInt = 1
	}
	_, err = s.DB.Exec(
		`INSERT INTO sleep_sessions (id, pair_id, user_id, date_key, sleep_start, wake_time, duration_minutes, is_ongoing, confidence_note, updated_at, sleep_start_at, wake_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET wake_time = excluded.wake_time, duration_minutes = excluded.duration_minutes, is_ongoing = excluded.is_ongoing, confidence_note = excluded.confidence_note, updated_at = excluded.updated_at, sleep_start_at = COALESCE(NULLIF(excluded.sleep_start_at, ''), sleep_sessions.sleep_start_at), wake_at = excluded.wake_at`,
		req.ID, pairID, uid, req.DateKey, req.SleepStart, req.WakeTime, req.DurationMinutes, ongoingInt, req.ConfidenceNote, now, sleepStartAt, wakeAt,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to store sleep session"})
		return
	}
	// Never overwrite users.sleep_started_at (ISO UTC) with an "HH:mm" display string.
	if ongoingInt == 1 {
		if sleepStartAt != "" {
			_, _ = s.DB.Exec(`UPDATE users SET is_likely_sleeping = 1, sleep_started_at = ? WHERE id = ?`, sleepStartAt, uid)
		} else {
			_, _ = s.DB.Exec(`UPDATE users SET is_likely_sleeping = 1 WHERE id = ?`, uid)
		}
	} else {
		_, _ = s.DB.Exec(`UPDATE users SET is_likely_sleeping = 0, sleep_started_at = '' WHERE id = ?`, uid)
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": req.ID, "status": "saved"})
}

func (s *Server) handleListSleep(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	rows, err := s.DB.Query(
		`SELECT id, user_id, date_key, sleep_start, wake_time, duration_minutes, is_ongoing, confidence_note, updated_at, COALESCE(sleep_start_at, ''), COALESCE(wake_at, '') FROM sleep_sessions WHERE pair_id = ? ORDER BY date_key DESC, sleep_start DESC LIMIT 30`,
		pairID,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "query failed"})
		return
	}
	defer rows.Close()
	type sleepItem struct {
		ID              string `json:"id"`
		UserID          string `json:"userId"`
		DateKey         string `json:"dateKey"`
		SleepStart      string `json:"sleepStart"`
		WakeTime        string `json:"wakeTime"`
		SleepStartAt    string `json:"sleepStartAt,omitempty"`
		WakeAt          string `json:"wakeAt,omitempty"`
		DurationMinutes int    `json:"durationMinutes"`
		IsOngoing       bool   `json:"isOngoing"`
		ConfidenceNote  string `json:"confidenceNote"`
		UpdatedAt       string `json:"updatedAt"`
	}
	items := []sleepItem{}
	for rows.Next() {
		var it sleepItem
		var ongoing int
		if err := rows.Scan(&it.ID, &it.UserID, &it.DateKey, &it.SleepStart, &it.WakeTime, &it.DurationMinutes, &ongoing, &it.ConfidenceNote, &it.UpdatedAt, &it.SleepStartAt, &it.WakeAt); err == nil {
			it.IsOngoing = ongoing == 1
			items = append(items, it)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"sessions": items})
}

func (s *Server) handleUpdatesSSE(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")

	ch := s.Hub.Subscribe("__updates__")
	defer s.Hub.Unsubscribe("__updates__", ch)

	_, _ = fmt.Fprintf(w, "event: connected\ndata: {\"channel\":\"updates\"}\n\n")
	flusher.Flush()

	keepalive := time.NewTicker(25 * time.Second)
	defer keepalive.Stop()

	for {
		select {
		case <-r.Context().Done():
			return
		case <-keepalive.C:
			_, _ = fmt.Fprintf(w, ": keepalive\n\n")
			flusher.Flush()
		case msg := <-ch:
			if strings.HasPrefix(msg, "id: ") {
				if idx := strings.IndexByte(msg, '\n'); idx > 0 {
					msg = msg[idx+1:]
				}
			}
			if strings.HasPrefix(msg, "app_update:") {
				_, _ = fmt.Fprintf(w, "data: %s\n\n", msg)
				flusher.Flush()
			}
		}
	}
}

func (s *Server) broadcastAppUpdate(version string, forced bool, notes, dlURL, sha string, sizeBytes int64, notifyUsers bool, publishedAt string) {
	if !notifyUsers {
		return
	}
	payload, _ := json.Marshal(map[string]any{
		"latestVersion": version,
		"isForced":      forced,
		"releaseNotes":  notes,
		"downloadUrl":   dlURL,
		"sha256":        sha,
		"sizeBytes":     sizeBytes,
		"notifyUsers":   notifyUsers,
		"publishedAt":   publishedAt,
	})
	s.Hub.PublishAll("app_update:" + string(payload))
}

func (s *Server) handleGetAppVersion(w http.ResponseWriter, r *http.Request) {
	var version, notes, url, sha, createdAt string
	var forced, notify int
	var sizeBytes int64
	err := s.DB.QueryRow(
		`SELECT version, is_forced, release_notes, download_url, COALESCE(sha256, ''), COALESCE(size_bytes, 0), COALESCE(notify_users, 1), created_at FROM app_versions ORDER BY id DESC LIMIT 1`,
	).Scan(&version, &forced, &notes, &url, &sha, &sizeBytes, &notify, &createdAt)
	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{
			"latestVersion": "1.0.0",
			"isForced":      false,
			"releaseNotes":  "Initial release",
			"downloadUrl":   "",
			"sha256":        "",
			"sizeBytes":     0,
			"notifyUsers":   false,
			"publishedAt":   "",
		})
		return
	}
	if sizeBytes <= 0 || sha == "" {
		if exists, sz, _, fileSha := fileInfoWithSha(filepath.Join("downloads", "beside-latest.apk")); exists {
			if sizeBytes <= 0 {
				sizeBytes = sz
			}
			if sha == "" {
				sha = fileSha
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"latestVersion": version,
		"isForced":      forced == 1,
		"releaseNotes":  notes,
		"downloadUrl":   url,
		"sha256":        sha,
		"sizeBytes":     sizeBytes,
		"notifyUsers":   notify == 1,
		"publishedAt":   createdAt,
	})
}

const adminSessionTTL = 7 * 24 * time.Hour

func (s *Server) signAdminSession() string {
	return s.signAdminSessionAt(time.Now().UTC())
}

func (s *Server) signAdminSessionAt(now time.Time) string {
	iat := now.Unix()
	exp := now.Add(adminSessionTTL).Unix()
	payload := fmt.Sprintf("admin|%d|%d", iat, exp)
	mac := hmac.New(sha256.New, []byte(s.AdminSecret+"|beside_admin"))
	_, _ = mac.Write([]byte(payload))
	sig := hex.EncodeToString(mac.Sum(nil))
	return payload + "|" + sig
}

func (s *Server) verifyAdminSessionAt(token string, now time.Time) bool {
	if s.AdminSecret == "" || token == "" {
		return false
	}
	parts := strings.Split(token, "|")
	if len(parts) != 4 || parts[0] != "admin" {
		return false
	}
	var iat, exp int64
	if _, err := fmt.Sscanf(parts[1], "%d", &iat); err != nil {
		return false
	}
	if _, err := fmt.Sscanf(parts[2], "%d", &exp); err != nil {
		return false
	}
	if exp <= now.Unix() || iat > now.Add(5*time.Minute).Unix() || exp <= iat {
		return false
	}
	payload := parts[0] + "|" + parts[1] + "|" + parts[2]
	mac := hmac.New(sha256.New, []byte(s.AdminSecret+"|beside_admin"))
	_, _ = mac.Write([]byte(payload))
	expected := hex.EncodeToString(mac.Sum(nil))
	return subtle.ConstantTimeCompare([]byte(parts[3]), []byte(expected)) == 1
}

func (s *Server) isAdminAuthenticated(r *http.Request) bool {
	c, err := r.Cookie("beside_admin_session")
	if err != nil || c.Value == "" {
		return false
	}
	return s.verifyAdminSessionAt(c.Value, time.Now().UTC())
}

func (s *Server) withAdmin(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.isAdminAuthenticated(r) {
			http.Redirect(w, r, "/admin/versions?err=unauthorized", http.StatusSeeOther)
			return
		}
		next(w, r)
	}
}

var adminLoginTmpl = template.Must(template.New("admin_login").Parse(`<!doctype html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Beside — Admin Sign In</title>
<style>
body { font-family: system-ui, -apple-system, sans-serif; background: #16131F; color: #F6F2F4; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 16px; }
.card { width: 100%; max-width: 390px; background: #242032; border: 1px solid #3E3754; border-radius: 20px; padding: 26px; box-sizing: border-box; }
h2 { margin: 0 0 6px; }
p { color: #B9AFC2; font-size: 13px; margin: 0 0 18px; }
input { width: 100%; box-sizing: border-box; padding: 11px 12px; border-radius: 10px; border: 1px solid #3E3754; background: #16131F; color: #F6F2F4; margin: 6px 0 16px; }
button { width: 100%; background: #F08A9D; color: #121016; font-weight: 700; border: none; padding: 12px; border-radius: 12px; cursor: pointer; font-size: 14px; }
.err { color: #F08A9D; font-size: 12px; margin-bottom: 12px; }
</style></head>
<body>
<form class="card" method="POST" action="/admin/login">
  <h2>Beside Admin</h2>
  <p>Enter your Admin Secret to access the Beside Console.</p>
  {{if .Error}}<div class="err">{{.Error}}</div>{{end}}
  <label style="font-size:12px;color:#B9AFC2">Admin Secret</label>
  <input type="password" name="secret" placeholder="Enter admin secret…" required autofocus />
  <button type="submit">Sign In to Console</button>
</form>
</body></html>`))

func (s *Server) handleAdminLogin(w http.ResponseWriter, r *http.Request) {
	if !s.getLimiter().allow("admin_login:"+clientIP(r), 10, 15*time.Minute) {
		http.Redirect(w, r, "/admin/versions?err=invalid", http.StatusSeeOther)
		return
	}
	_ = r.ParseForm()
	secret := r.FormValue("secret")
	if subtle.ConstantTimeCompare([]byte(secret), []byte(s.AdminSecret)) != 1 {
		s.logAudit("WARN", "admin.login_failed", "Invalid admin secret attempt from "+r.RemoteAddr)
		http.Redirect(w, r, "/admin/versions?err=invalid", http.StatusSeeOther)
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     "beside_admin_session",
		Value:    s.signAdminSession(),
		Path:     "/",
		HttpOnly: true,
		Secure:   isRequestHTTPS(r),
		SameSite: http.SameSiteStrictMode,
		MaxAge:   86400 * 7,
	})
	s.logAudit("INFO", "admin.login", "Admin signed in")
	http.Redirect(w, r, "/admin/versions", http.StatusSeeOther)
}

func (s *Server) handleAdminLogout(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:     "beside_admin_session",
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		MaxAge:   -1,
	})
	http.Redirect(w, r, "/admin/versions", http.StatusSeeOther)
}

var adminTmpl = template.Must(template.New("admin").Parse(`<!doctype html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Beside — Admin Console</title>
<style>
body { font-family: system-ui, -apple-system, sans-serif; background: #16131F; color: #F6F2F4; max-width: 1080px; margin: 24px auto; padding: 0 16px 40px; }
.topbar { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
h2 { margin: 0 0 4px; }
.sub { color: #B9AFC2; font-size: 13px; }
.tabs { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 18px; }
.tab { background: #242032; color: #B9AFC2; border: 1px solid #3E3754; padding: 9px 15px; border-radius: 10px; cursor: pointer; font-weight: 600; font-size: 13px; }
.tab.active { background: #F08A9D; color: #121016; border-color: #F08A9D; }
.panel { display: none; }
.panel.active { display: block; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(155px, 1fr)); gap: 12px; margin-bottom: 18px; }
.stat { background: #242032; border: 1px solid #3E3754; border-radius: 14px; padding: 14px; }
.stat .num { font-size: 24px; font-weight: 800; color: #72D6B0; }
.stat .lbl { font-size: 12px; color: #B9AFC2; margin-top: 2px; }
.card { background: #242032; border: 1px solid #3E3754; border-radius: 16px; padding: 18px; margin-bottom: 16px; overflow-x: auto; }
.row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: 10px; }
.dl-box { flex: 1; background: #16131F; border: 1px solid #3E3754; border-radius: 10px; padding: 10px 12px; color: #72D6B0; font-family: monospace; font-size: 13px; overflow-wrap: anywhere; }
input, textarea { width: 100%; box-sizing: border-box; padding: 9px 10px; margin: 4px 0 12px; border-radius: 10px; border: 1px solid #3E3754; background: #16131F; color: #F6F2F4; }
.inline-input { width: 130px; margin: 0; padding: 5px 8px; font-size: 12px; }
button, .btn { background: #F08A9D; color: #121016; font-weight: 700; border: none; padding: 9px 14px; border-radius: 10px; cursor: pointer; text-decoration: none; font-size: 12px; display: inline-block; }
.btn-secondary { background: #3E3754; color: #F6F2F4; }
.btn-danger { background: rgba(232,124,136,0.18); color: #E87C88; border: 1px solid #E87C88; }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td { text-align: left; padding: 9px 8px; border-bottom: 1px solid #3E3754; vertical-align: middle; }
th { color: #B9AFC2; font-weight: 600; }
.badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; background: rgba(114,214,176,0.16); color: #72D6B0; }
pre { background: #16131F; border: 1px solid #3E3754; border-radius: 12px; padding: 12px; font-size: 12px; color: #B9AFC2; overflow-x: auto; max-height: 320px; }
</style></head>
<body>
<div class="topbar">
  <div>
    <h2>Beside — Admin Console</h2>
    <div class="sub">beside-server • Latest: v{{.Version}} • Uptime: {{.Uptime}}</div>
  </div>
  <form method="POST" action="/admin/logout"><button class="btn-secondary" type="submit">Sign Out</button></form>
</div>

<div class="tabs">
  <button class="tab active" onclick="showTab('overview', this)">Overview &amp; Analytics</button>
  <button class="tab" onclick="showTab('users', this)">Users &amp; Pairs</button>
  <button class="tab" onclick="showTab('versions', this)">Versions &amp; APK</button>
  <button class="tab" onclick="showTab('logs', this)">Logs &amp; Diagnostics</button>
</div>

<div id="tab-overview" class="panel active">
  <div class="grid">
    <div class="stat"><div class="num">{{.UserCount}}</div><div class="lbl">Registered Users</div></div>
    <div class="stat"><div class="num">{{.ActivePairCount}}</div><div class="lbl">Active Pairs</div></div>
    <div class="stat"><div class="num">{{.PendingPairCount}}</div><div class="lbl">Pending Invites</div></div>
    <div class="stat"><div class="num">{{.LocationCount}}</div><div class="lbl">Synced Locations</div></div>
    <div class="stat"><div class="num">{{.MessageCount}}</div><div class="lbl">Chat Messages</div></div>
    <div class="stat"><div class="num">{{.ResetCount}}</div><div class="lbl">Active Reset Codes</div></div>
  </div>
  <div class="card">
    <strong>Quick APK Download</strong>
    <div class="row">
      <div class="dl-box" id="apkLinkTop">{{.DownloadURL}}</div>
      <button type="button" class="btn-secondary" onclick="copyText('apkLinkTop', this)">Copy Link</button>
      <a class="btn" href="{{.DownloadURL}}" download>Download APK</a>
    </div>
    <div style="margin-top:8px;font-size:12px;color:#B9AFC2">{{.ApkStatus}}</div>
  </div>
</div>

<div id="tab-users" class="panel">
  <div class="card">
    <strong>Create User</strong>
    <form class="row" method="POST" action="/admin/users/create">
      <input class="inline-input" style="flex:1" type="text" name="name" placeholder="Name" required />
      <input class="inline-input" style="flex:1" type="email" name="email" placeholder="Email" required />
      <input class="inline-input" style="flex:1" type="password" name="password" placeholder="Password" required />
      <button type="submit">Create User</button>
    </form>
  </div>
  <div class="card">
    <strong>User Management</strong>
    <input type="text" id="userSearch" placeholder="Filter users by name or email…" onkeyup="filterUsers()" style="margin-top:10px" />
    <table id="usersTable">
      <tr><th>Name</th><th>Email</th><th>Reset Password</th><th>Delete</th></tr>
      {{range .Users}}
      <tr>
        <td>{{.Name}}<br><small style="color:#B9AFC2">{{.ID}}</small></td>
        <td>{{.Email}}<br><small style="color:#B9AFC2">{{.CreatedAt}}</small></td>
        <td>
          <form class="row" style="margin:0" method="POST" action="/admin/users/reset-password">
            <input type="hidden" name="user_id" value="{{.ID}}" />
            <input class="inline-input" type="password" name="new_password" placeholder="New pass" required />
            <button class="btn-secondary" type="submit">Set</button>
          </form>
        </td>
        <td>
          <form method="POST" action="/admin/users/delete" onsubmit="return confirm('Delete user {{.Email}}?')">
            <input type="hidden" name="user_id" value="{{.ID}}" />
            <button class="btn-danger" type="submit">Delete</button>
          </form>
        </td>
      </tr>
      {{end}}
    </table>
  </div>
  <div class="card">
    <strong>Pairs &amp; Invite Codes</strong>
    <table>
      <tr><th>Pair ID</th><th>Code</th><th>Status</th><th>Created</th><th>Action</th></tr>
      {{range .Pairs}}
      <tr>
        <td>{{.ID}}</td>
        <td><code>{{.InviteCode}}</code></td>
        <td><span class="badge">{{.Status}}</span></td>
        <td>{{.CreatedAt}}</td>
        <td>
          <form method="POST" action="/admin/pairs/delete">
            <input type="hidden" name="pair_id" value="{{.ID}}" />
            <button class="btn-danger" type="submit">Remove</button>
          </form>
        </td>
      </tr>
      {{end}}
    </table>
  </div>
  <div class="card">
    <strong>Active Password Reset Codes</strong>
    <table>
      <tr><th>Email</th><th>Code</th><th>Expires</th></tr>
      {{range .Resets}}<tr><td>{{.Email}}</td><td><code>{{.Code}}</code></td><td>{{.ExpiresAt}}</td></tr>{{end}}
    </table>
  </div>
</div>

<div id="tab-versions" class="panel">
  <div class="card">
    <strong>Current Published:</strong> v{{.Version}} ({{if .Forced}}FORCED{{else}}Optional{{end}})<br>
    <small style="color:#B9AFC2">{{.Notes}}</small>
    <div class="row">
      <div class="dl-box" id="apkLink">{{.DownloadURL}}</div>
      <button type="button" class="btn-secondary" onclick="copyText('apkLink', this)">Copy Link</button>
      <a class="btn" href="{{.DownloadURL}}" download>Download APK</a>
    </div>
    <div style="margin-top:8px;font-size:12px;color:#B9AFC2">{{.ApkStatus}}</div>
  </div>
  <form class="card" method="POST" action="/admin/upload-apk" enctype="multipart/form-data">
    <strong>Upload New Release APK (beside-latest.apk)</strong>
    <input type="file" name="apk" accept=".apk" required style="margin-top:10px" />
    <button type="submit">Upload APK</button>
  </form>
  <form class="card" method="POST" action="/admin/versions">
    <strong>Publish Version Metadata</strong>
    <label style="display:block;margin-top:10px">Version (e.g. 1.0.1)</label><input type="text" name="version" value="{{.Version}}" required />
    <label>Download URL (APK)</label><input type="text" name="download_url" value="{{.DownloadURL}}" required />
    <label>Release Notes</label><textarea name="release_notes" rows="3" required>{{.Notes}}</textarea>
    <label><input type="checkbox" name="is_forced" value="1" style="width:auto" /> Force Update</label><br><br>
    <button type="submit">Publish Version</button>
  </form>
  <div class="card">
    <strong>Release History</strong>
    <table>
      <tr><th>Version</th><th>Type</th><th>Notes</th><th>Published</th><th>Action</th></tr>
      {{range .Versions}}
      <tr>
        <td>v{{.Version}}</td>
        <td>{{if .Forced}}Forced{{else}}Optional{{end}}</td>
        <td>{{.Notes}}</td>
        <td>{{.CreatedAt}}</td>
        <td>
          <form method="POST" action="/admin/versions/delete">
            <input type="hidden" name="id" value="{{.ID}}" />
            <button class="btn-danger" type="submit">Delete</button>
          </form>
        </td>
      </tr>
      {{end}}
    </table>
  </div>
</div>

<div id="tab-logs" class="panel">
  <div class="grid">
    <div class="stat"><div class="num">{{.Goroutines}}</div><div class="lbl">Goroutines</div></div>
    <div class="stat"><div class="num">{{.HeapMB}} MB</div><div class="lbl">Go Heap Alloc</div></div>
    <div class="stat"><div class="num">{{.DbSizeMB}} MB</div><div class="lbl">SQLite DB Size</div></div>
    <div class="stat"><div class="num">{{.GoVersion}}</div><div class="lbl">Runtime</div></div>
  </div>
  <div class="card">
    <strong>Recent Audit Events</strong>
    <table>
      <tr><th>Level</th><th>Action</th><th>Detail</th><th>Time</th></tr>
      {{range .AuditLogs}}<tr><td><span class="badge">{{.Level}}</span></td><td><code>{{.Action}}</code></td><td>{{.Detail}}</td><td>{{.CreatedAt}}</td></tr>{{end}}
    </table>
  </div>
  <div class="card">
    <strong>Server Log Tail</strong>
    <pre>{{.ServerLogTail}}</pre>
  </div>
</div>

<script>
function showTab(name, btn) {
  document.querySelectorAll('.panel').forEach(function(p){ p.classList.remove('active'); });
  document.querySelectorAll('.tab').forEach(function(t){ t.classList.remove('active'); });
  document.getElementById('tab-' + name).classList.add('active');
  btn.classList.add('active');
}
function copyText(id, btn) {
  var txt = document.getElementById(id).textContent.trim();
  navigator.clipboard.writeText(txt).then(function() {
    btn.textContent = 'Copied!';
    setTimeout(function(){ btn.textContent = 'Copy Link'; }, 1600);
  });
}
function filterUsers() {
  var q = document.getElementById('userSearch').value.toLowerCase();
  var rows = document.querySelectorAll('#usersTable tr');
  for (var i = 1; i < rows.length; i++) {
    rows[i].style.display = rows[i].innerText.toLowerCase().indexOf(q) >= 0 ? '' : 'none';
  }
}
</script>
</body></html>`))

func (s *Server) handleAdminVersionsPage(w http.ResponseWriter, r *http.Request) {
	if !s.isAdminAuthenticated(r) {
		errMsg := ""
		if r.URL.Query().Get("err") == "invalid" {
			errMsg = "Invalid admin secret."
		} else if r.URL.Query().Get("err") == "unauthorized" {
			errMsg = "Please sign in to continue."
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_ = adminLoginTmpl.Execute(w, map[string]any{"Error": errMsg})
		return
	}

	var version, notes, url string
	var forced int
	_ = s.DB.QueryRow(`SELECT version, is_forced, release_notes, download_url FROM app_versions ORDER BY id DESC LIMIT 1`).Scan(&version, &forced, &notes, &url)
	if version == "" {
		version = "1.0.0"
		notes = "Initial Beside release"
	}
	if url == "" {
		if base := strings.TrimRight(strings.TrimSpace(s.PublicBaseURL), "/"); base != "" {
			url = base + "/downloads/beside-latest.apk"
		}
	}
	apkStatus := "APK file not uploaded yet (place file at downloads/beside-latest.apk)"
	if info, err := os.Stat(filepath.Join("downloads", "beside-latest.apk")); err == nil {
		mb := float64(info.Size()) / (1024.0 * 1024.0)
		apkStatus = fmt.Sprintf("APK ready on server: beside-latest.apk (%.1f MB)", mb)
	}

	var userCount, activePairCount, pendingPairCount, locationCount, messageCount, resetCount int
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&userCount)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM pairs WHERE status = 'active'`).Scan(&activePairCount)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM pairs WHERE status = 'pending'`).Scan(&pendingPairCount)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM locations`).Scan(&locationCount)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM messages`).Scan(&messageCount)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM password_resets WHERE used = 0`).Scan(&resetCount)

	type userRow struct{ ID, Name, Email, CreatedAt string }
	var users []userRow
	if rows, err := s.DB.Query(`SELECT id, name, email, created_at FROM users ORDER BY created_at DESC LIMIT 50`); err == nil {
		defer rows.Close()
		for rows.Next() {
			var u userRow
			_ = rows.Scan(&u.ID, &u.Name, &u.Email, &u.CreatedAt)
			users = append(users, u)
		}
	}

	type pairRow struct{ ID, InviteCode, Status, CreatedAt string }
	var pairs []pairRow
	if rows, err := s.DB.Query(`SELECT id, invite_code, status, created_at FROM pairs ORDER BY created_at DESC LIMIT 30`); err == nil {
		defer rows.Close()
		for rows.Next() {
			var p pairRow
			_ = rows.Scan(&p.ID, &p.InviteCode, &p.Status, &p.CreatedAt)
			pairs = append(pairs, p)
		}
	}

	type resetRow struct{ Email, Code, ExpiresAt string }
	var resets []resetRow
	if rows, err := s.DB.Query(`SELECT email, expires_at FROM password_resets WHERE used = 0 ORDER BY id DESC LIMIT 20`); err == nil {
		defer rows.Close()
		for rows.Next() {
			var rr resetRow
			_ = rows.Scan(&rr.Email, &rr.ExpiresAt)
			rr.Code = "••••••"
			resets = append(resets, rr)
		}
	}

	type verRow struct {
		ID                        int
		Version, Notes, CreatedAt string
		Forced                    bool
	}
	var versions []verRow
	if rows, err := s.DB.Query(`SELECT id, version, is_forced, release_notes, created_at FROM app_versions ORDER BY id DESC LIMIT 20`); err == nil {
		defer rows.Close()
		for rows.Next() {
			var v verRow
			var f int
			_ = rows.Scan(&v.ID, &v.Version, &f, &v.Notes, &v.CreatedAt)
			v.Forced = f == 1
			versions = append(versions, v)
		}
	}

	type auditRow struct{ Level, Action, Detail, CreatedAt string }
	var auditLogs []auditRow
	if rows, err := s.DB.Query(`SELECT level, action, detail, created_at FROM audit_logs ORDER BY id DESC LIMIT 40`); err == nil {
		defer rows.Close()
		for rows.Next() {
			var a auditRow
			_ = rows.Scan(&a.Level, &a.Action, &a.Detail, &a.CreatedAt)
			auditLogs = append(auditLogs, a)
		}
	}

	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	dbSizeMB := "0.0"
	if info, err := os.Stat("beside.db"); err == nil {
		dbSizeMB = fmt.Sprintf("%.2f", float64(info.Size())/(1024.0*1024.0))
	}
	serverLogTail := "No log file yet."
	if data, err := os.ReadFile("server.log"); err == nil {
		sLog := string(data)
		if len(sLog) > 4000 {
			sLog = sLog[len(sLog)-4000:]
		}
		serverLogTail = sLog
	}

	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_ = adminTmpl.Execute(w, map[string]any{
		"Version":          version,
		"Forced":           forced == 1,
		"Notes":            notes,
		"DownloadURL":      url,
		"ApkStatus":        apkStatus,
		"Uptime":           time.Since(serverStartTime).Round(time.Second).String(),
		"UserCount":        userCount,
		"ActivePairCount":  activePairCount,
		"PendingPairCount": pendingPairCount,
		"LocationCount":    locationCount,
		"MessageCount":     messageCount,
		"ResetCount":       resetCount,
		"Users":            users,
		"Pairs":            pairs,
		"Resets":           resets,
		"Versions":         versions,
		"Goroutines":       runtime.NumGoroutine(),
		"HeapMB":           fmt.Sprintf("%.1f", float64(mem.HeapAlloc)/(1024.0*1024.0)),
		"DbSizeMB":         dbSizeMB,
		"GoVersion":        runtime.Version(),
		"AuditLogs":        auditLogs,
		"ServerLogTail":    serverLogTail,
	})
}

func (s *Server) handleAdminPublishVersion(w http.ResponseWriter, r *http.Request) {
	_ = r.ParseForm()
	forced := 0
	if r.FormValue("is_forced") == "1" {
		forced = 1
	}
	notifyUsers := r.FormValue("notify_users") != "0"
	notifyInt := 0
	if notifyUsers {
		notifyInt = 1
	}
	ver := strings.TrimSpace(r.FormValue("version"))
	notes := strings.TrimSpace(r.FormValue("release_notes"))
	dl := strings.TrimSpace(r.FormValue("download_url"))
	var sha string
	var sizeBytes int64
	if exists, sz, _, fileSha := fileInfoWithSha(filepath.Join("downloads", "beside-latest.apk")); exists {
		sha = fileSha
		sizeBytes = sz
	}
	now := time.Now().UTC().Format(time.RFC3339)
	_, _ = s.DB.Exec(
		`INSERT INTO app_versions (version, is_forced, release_notes, download_url, sha256, size_bytes, notify_users, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		ver, forced, notes, dl, sha, sizeBytes, notifyInt, now,
	)
	s.broadcastAppUpdate(ver, forced == 1, notes, dl, sha, sizeBytes, notifyUsers, now)
	s.logAudit("INFO", "admin.version_publish", "Published v"+ver)
	http.Redirect(w, r, "/admin/versions", http.StatusSeeOther)
}

func (s *Server) handleAdminDeleteVersion(w http.ResponseWriter, r *http.Request) {
	_ = r.ParseForm()
	_, _ = s.DB.Exec(`DELETE FROM app_versions WHERE id = ?`, r.FormValue("id"))
	s.logAudit("WARN", "admin.version_delete", "Deleted version ID "+r.FormValue("id"))
	http.Redirect(w, r, "/admin/versions", http.StatusSeeOther)
}

func (s *Server) handleAdminUploadApk(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseMultipartForm(160 << 20); err != nil {
		http.Error(w, "upload too large", http.StatusBadRequest)
		return
	}
	file, _, err := r.FormFile("apk")
	if err != nil {
		http.Error(w, "missing apk file", http.StatusBadRequest)
		return
	}
	defer file.Close()
	_ = os.MkdirAll("downloads", 0755)
	dst, err := os.Create(filepath.Join("downloads", "beside-latest.apk"))
	if err != nil {
		http.Error(w, "failed to save apk", http.StatusInternalServerError)
		return
	}
	defer dst.Close()
	_, _ = io.Copy(dst, file)
	s.logAudit("INFO", "admin.apk_upload", "Uploaded new beside-latest.apk")
	http.Redirect(w, r, "/admin/versions", http.StatusSeeOther)
}

func (s *Server) handleAdminCreateUser(w http.ResponseWriter, r *http.Request) {
	_ = r.ParseForm()
	email := strings.ToLower(strings.TrimSpace(r.FormValue("email")))
	name := strings.TrimSpace(r.FormValue("name"))
	pass := r.FormValue("password")
	if email != "" && pass != "" {
		uid := randomID("u")
		_, _ = s.DB.Exec(
			`INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)`,
			uid, email, name, auth.HashPassword(pass), time.Now().UTC().Format(time.RFC3339),
		)
		s.logAudit("INFO", "admin.user_create", "Created user "+email)
	}
	http.Redirect(w, r, "/admin/versions", http.StatusSeeOther)
}

func (s *Server) handleAdminResetUserPassword(w http.ResponseWriter, r *http.Request) {
	_ = r.ParseForm()
	uid := r.FormValue("user_id")
	newPass := r.FormValue("new_password")
	if uid != "" && len(newPass) >= 4 {
		_, _ = s.DB.Exec(`UPDATE users SET password_hash = ? WHERE id = ?`, auth.HashPassword(newPass), uid)
		s.logAudit("WARN", "admin.user_password_reset", "Reset password for "+uid)
	}
	http.Redirect(w, r, "/admin/versions", http.StatusSeeOther)
}

func (s *Server) handleAdminDeleteUser(w http.ResponseWriter, r *http.Request) {
	_ = r.ParseForm()
	uid := r.FormValue("user_id")
	if uid != "" {
		tx, err := s.DB.Begin()
		if err == nil {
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
			if tx.Commit() == nil {
				s.logAudit("WARN", "admin.user_delete", "Deleted user "+uid)
			}
		}
	}
	http.Redirect(w, r, "/admin/versions", http.StatusSeeOther)
}

func (s *Server) handleAdminDeletePair(w http.ResponseWriter, r *http.Request) {
	_ = r.ParseForm()
	pid := r.FormValue("pair_id")
	if pid != "" {
		tx, err := s.DB.Begin()
		if err == nil {
			defer func() { _ = tx.Rollback() }()
			_, _ = tx.Exec(`DELETE FROM locations WHERE pair_id = ?`, pid)
			_, _ = tx.Exec(`DELETE FROM messages WHERE pair_id = ?`, pid)
			_, _ = tx.Exec(`DELETE FROM places WHERE pair_id = ?`, pid)
			_, _ = tx.Exec(`DELETE FROM sleep_sessions WHERE pair_id = ?`, pid)
			s.deletePairExtrasTx(tx, pid)
			_, _ = tx.Exec(`DELETE FROM pairs WHERE id = ?`, pid)
			if tx.Commit() == nil {
				s.logAudit("WARN", "admin.pair_delete", "Removed pair "+pid)
			}
		}
	}
	http.Redirect(w, r, "/admin/versions", http.StatusSeeOther)
}
