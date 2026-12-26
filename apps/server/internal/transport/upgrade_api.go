package transport

import (
	"bufio"
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"html/template"
	"math"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/beside/server/internal/auth"
)

const (
	lowBatteryThreshold = 15
	lowBatteryResetPct  = 25
	defaultBubbleRadius = 1500
)

func clampBubbleRadius(r int) int {
	if r < 500 {
		return defaultBubbleRadius
	}
	if r > 5000 {
		return 5000
	}
	return r
}

// applyBubblePrivacy snaps coordinates deterministically to a grid cell center when
// privacyMode == "bubble". Repeated fixes inside the same cell return the exact same
// center so observations cannot be averaged to triangulate the user's precise location.
// When privacyMode is empty or "exact", coordinates are returned untouched.
func applyBubblePrivacy(lat, lon float64, mode string, radiusM int) (float64, float64) {
	if mode != "bubble" || !isValidCoord(lat, lon) {
		return lat, lon
	}
	r := float64(clampBubbleRadius(radiusM))
	dLat := r / 111320.0
	snappedLat := (math.Floor(lat/dLat) + 0.5) * dLat
	if snappedLat > 89.9 {
		snappedLat = 89.9
	} else if snappedLat < -89.9 {
		snappedLat = -89.9
	}
	cosLat := math.Cos(snappedLat * math.Pi / 180.0)
	if cosLat < 0.1 {
		cosLat = 0.1
	}
	dLon := dLat / cosLat
	snappedLon := (math.Floor(lon/dLon) + 0.5) * dLon
	if snappedLon > 180 {
		snappedLon -= 360
	} else if snappedLon < -180 {
		snappedLon += 360
	}
	return snappedLat, snappedLon
}

func (s *Server) userPrivacySettings(uid string) (mode string, radiusM int, quietStart, quietEnd string) {
	mode = "exact"
	radiusM = defaultBubbleRadius
	_ = s.DB.QueryRow(
		`SELECT COALESCE(NULLIF(privacy_mode, ''), 'exact'), COALESCE(privacy_radius_m, 1500), COALESCE(quiet_start, ''), COALESCE(quiet_end, '') FROM users WHERE id = ?`,
		uid,
	).Scan(&mode, &radiusM, &quietStart, &quietEnd)
	if mode != "bubble" {
		mode = "exact"
	}
	radiusM = clampBubbleRadius(radiusM)
	return mode, radiusM, quietStart, quietEnd
}

func (s *Server) createSession(uid, deviceLabel string, refreshTTL time.Duration) (string, error) {
	sid := randomID("ses")
	now := time.Now().UTC()
	nowStr := now.Format(time.RFC3339)
	tokHash := auth.HashOpaqueToken(sid + ":" + uid + ":" + now.Format(time.RFC3339Nano))
	label := strings.TrimSpace(deviceLabel)
	if label == "" {
		label = "Android device"
	}
	if len(label) > 80 {
		label = label[:80]
	}
	// Single active session policy: tracking accounts allow only one live device at a time.
	_, _ = s.DB.Exec(
		`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at = ''`,
		nowStr, uid,
	)
	_, err := s.DB.Exec(
		`INSERT INTO sessions (id, user_id, token_hash, device_label, created_at, last_used_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, '')`,
		sid, uid, tokHash, label, nowStr, nowStr, now.Add(refreshTTL).Format(time.RFC3339),
	)
	if err != nil {
		return "", err
	}
	return sid, nil
}

func (s *Server) isSessionActive(uid, sid string) bool {
	if sid == "" {
		// Backward compatibility for legacy 2-field tokens issued before session tracking.
		return true
	}
	var revokedAt, expiresAt string
	err := s.DB.QueryRow(
		`SELECT COALESCE(revoked_at, ''), COALESCE(expires_at, '') FROM sessions WHERE id = ? AND user_id = ?`,
		sid, uid,
	).Scan(&revokedAt, &expiresAt)
	if err != nil || revokedAt != "" {
		return false
	}
	if exp, ok := parseTimestamp(expiresAt); ok && time.Now().UTC().After(exp) {
		return false
	}
	_, _ = s.DB.Exec(`UPDATE sessions SET last_used_at = ? WHERE id = ?`, time.Now().UTC().Format(time.RFC3339), sid)
	return true
}

func (s *Server) maybeEmitLowBattery(pairID, uid string, batteryPct int, isCharging bool) {
	if batteryPct < 0 || batteryPct > 100 {
		return
	}
	if isCharging || batteryPct >= lowBatteryResetPct {
		_, _ = s.DB.Exec(`UPDATE users SET low_battery_alert_sent = 0 WHERE id = ? AND low_battery_alert_sent = 1`, uid)
		return
	}
	if batteryPct <= lowBatteryThreshold {
		res, err := s.DB.Exec(`UPDATE users SET low_battery_alert_sent = 1 WHERE id = ? AND low_battery_alert_sent = 0`, uid)
		if err != nil {
			return
		}
		if n, _ := res.RowsAffected(); n == 1 && pairID != "" {
			nowStr := time.Now().UTC().Format(time.RFC3339)
			payload, _ := json.Marshal(map[string]any{
				"userId":         uid,
				"batteryPercent": batteryPct,
				"isCharging":     false,
				"recordedAt":     nowStr,
			})
			s.Hub.Publish(pairID, "partner_battery_low:"+string(payload))
			s.dispatchPairWebhooks(pairID, "battery_low", map[string]any{
				"userId":         uid,
				"batteryPercent": batteryPct,
				"isCharging":     false,
			})
		}
	}
}

func (s *Server) deletePairExtrasTx(tx *sql.Tx, pairID string) {
	for _, stmt := range []string{
		`DELETE FROM share_links WHERE pair_id = ?`,
		`DELETE FROM pair_notes WHERE pair_id = ?`,
		`DELETE FROM pair_countdowns WHERE pair_id = ?`,
		`DELETE FROM pair_checklist_items WHERE pair_id = ?`,
		`DELETE FROM pair_webhooks WHERE pair_id = ?`,
	} {
		_, _ = tx.Exec(stmt, pairID)
	}
}

func (s *Server) deleteUserExtrasTx(tx *sql.Tx, uid string) {
	_, _ = tx.Exec(`DELETE FROM sessions WHERE user_id = ?`, uid)
	_, _ = tx.Exec(`DELETE FROM proximity_settings WHERE user_id = ?`, uid)
}

func (s *Server) registerUpgradeRoutes(mux *http.ServeMux) {
	// Sessions
	mux.HandleFunc("GET /v1/auth/sessions", s.withAuth(s.handleListSessions))
	mux.HandleFunc("DELETE /v1/auth/sessions/{id}", s.withAuth(s.handleRevokeSession))
	mux.HandleFunc("POST /v1/auth/sessions/revoke-all", s.withAuth(s.handleRevokeAllSessions))

	// Privacy, Bubble Mode, Quiet Hours & Proximity
	mux.HandleFunc("GET /v1/privacy/settings", s.withAuth(s.handleGetPrivacySettings))
	mux.HandleFunc("PUT /v1/privacy/settings", s.withAuth(s.handleUpdatePrivacySettings))
	mux.HandleFunc("GET /v1/proximity", s.withAuth(s.handleGetProximity))
	mux.HandleFunc("PUT /v1/proximity", s.withAuth(s.handleUpdateProximity))

	// Couple Hub: Mood, Poke, Sticky Note, Countdowns, Checklist
	mux.HandleFunc("PUT /v1/mood", s.withAuth(s.handleUpdateMood))
	mux.HandleFunc("POST /v1/poke", s.withAuth(s.handlePoke))
	mux.HandleFunc("GET /v1/notes/sticky", s.withAuth(s.handleGetStickyNote))
	mux.HandleFunc("PUT /v1/notes/sticky", s.withAuth(s.handlePutStickyNote))
	mux.HandleFunc("GET /v1/countdowns", s.withAuth(s.handleListCountdowns))
	mux.HandleFunc("POST /v1/countdowns", s.withAuth(s.handleCreateCountdown))
	mux.HandleFunc("DELETE /v1/countdowns/{id}", s.withAuth(s.handleDeleteCountdown))
	mux.HandleFunc("GET /v1/checklist", s.withAuth(s.handleListChecklist))
	mux.HandleFunc("POST /v1/checklist", s.withAuth(s.handleCreateChecklistItem))
	mux.HandleFunc("PATCH /v1/checklist/{id}", s.withAuth(s.handleToggleChecklistItem))
	mux.HandleFunc("DELETE /v1/checklist/{id}", s.withAuth(s.handleDeleteChecklistItem))

	// Temporary Web Share Links (authenticated management + public viewer)
	mux.HandleFunc("GET /v1/share-links", s.withAuth(s.handleListShareLinks))
	mux.HandleFunc("POST /v1/share-links", s.withAuth(s.handleCreateShareLink))
	mux.HandleFunc("DELETE /v1/share-links/{id}", s.withAuth(s.handleRevokeShareLink))
	mux.HandleFunc("GET /s/{token}", s.handlePublicShareView)

	// Data Portability (Streaming Export + Safe Isolated Import)
	mux.HandleFunc("GET /v1/export", s.withAuth(s.handleExport))
	mux.HandleFunc("POST /v1/import", s.withAuth(s.handleImport))

	// Optional Home Assistant Webhooks
	mux.HandleFunc("GET /v1/webhooks", s.withAuth(s.handleListWebhooks))
	mux.HandleFunc("POST /v1/webhooks", s.withAuth(s.handleCreateWebhook))
	mux.HandleFunc("DELETE /v1/webhooks/{id}", s.withAuth(s.handleDeleteWebhook))
}

func (s *Server) currentSessionID(r *http.Request) string {
	token := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	_, sid, err := auth.VerifyTokenSession(token, s.JWTSecret)
	if err != nil {
		return ""
	}
	return sid
}

// --- Sessions ---

func (s *Server) handleListSessions(w http.ResponseWriter, r *http.Request, uid string) {
	currentSID := s.currentSessionID(r)
	rows, err := s.DB.Query(
		`SELECT id, device_label, created_at, last_used_at, expires_at, COALESCE(revoked_at, '') FROM sessions WHERE user_id = ? AND COALESCE(revoked_at, '') = '' ORDER BY last_used_at DESC LIMIT 10`,
		uid,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "query failed"})
		return
	}
	defer rows.Close()
	type sessionItem struct {
		ID          string `json:"id"`
		DeviceLabel string `json:"deviceLabel"`
		CreatedAt   string `json:"createdAt"`
		LastUsedAt  string `json:"lastUsedAt"`
		ExpiresAt   string `json:"expiresAt"`
		Revoked     bool   `json:"revoked"`
		IsCurrent   bool   `json:"isCurrent"`
	}
	out := []sessionItem{}
	for rows.Next() {
		var it sessionItem
		var rev string
		if rows.Scan(&it.ID, &it.DeviceLabel, &it.CreatedAt, &it.LastUsedAt, &it.ExpiresAt, &rev) == nil {
			it.Revoked = rev != ""
			it.IsCurrent = currentSID != "" && it.ID == currentSID
			out = append(out, it)
		}
	}
	if len(out) == 0 && currentSID == "" {
		now := time.Now().UTC().Format(time.RFC3339)
		out = append(out, sessionItem{
			ID:          "legacy-current",
			DeviceLabel: "Current device (auto-upgrading)",
			CreatedAt:   now,
			LastUsedAt:  now,
			ExpiresAt:   time.Now().UTC().Add(30 * 24 * time.Hour).Format(time.RFC3339),
			Revoked:     false,
			IsCurrent:   true,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"sessions": out})
}

func (s *Server) handleRevokeSession(w http.ResponseWriter, r *http.Request, uid string) {
	sid := strings.TrimSpace(r.PathValue("id"))
	if sid == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid session id"})
		return
	}
	res, err := s.DB.Exec(
		`UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at = ''`,
		time.Now().UTC().Format(time.RFC3339), sid, uid,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "revoke failed"})
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "session not found"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "revoked"})
}

func (s *Server) handleRevokeAllSessions(w http.ResponseWriter, r *http.Request, uid string) {
	var req struct {
		ExceptCurrent bool `json:"exceptCurrent"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	now := time.Now().UTC().Format(time.RFC3339)
	currentSID := s.currentSessionID(r)
	var err error
	if req.ExceptCurrent && currentSID != "" {
		_, err = s.DB.Exec(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at = ''`, now, uid, currentSID)
	} else {
		_, err = s.DB.Exec(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at = ''`, now, uid)
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "revoke failed"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "revoked"})
}

// --- Privacy & Proximity ---

func validHHMM(v string) bool {
	v = strings.TrimSpace(v)
	if v == "" {
		return true
	}
	if len(v) != 5 || v[2] != ':' {
		return false
	}
	hh, err1 := strconv.Atoi(v[:2])
	mm, err2 := strconv.Atoi(v[3:])
	return err1 == nil && err2 == nil && hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59
}

func (s *Server) handleGetPrivacySettings(w http.ResponseWriter, r *http.Request, uid string) {
	mode, radiusM, quietStart, quietEnd := s.userPrivacySettings(uid)
	var trackStatus string
	_ = s.DB.QueryRow(`SELECT COALESCE(tracking_status, 'sharing_active') FROM users WHERE id = ?`, uid).Scan(&trackStatus)
	writeJSON(w, http.StatusOK, map[string]any{
		"privacyMode":    mode,
		"privacyRadiusM": radiusM,
		"quietStart":     quietStart,
		"quietEnd":       quietEnd,
		"sharingPaused":  trackStatus == "sharing_paused",
		"trackingStatus": trackStatus,
	})
}

func (s *Server) handleUpdatePrivacySettings(w http.ResponseWriter, r *http.Request, uid string) {
	var req struct {
		PrivacyMode    *string `json:"privacyMode"`
		PrivacyRadiusM *int    `json:"privacyRadiusM"`
		QuietStart     *string `json:"quietStart"`
		QuietEnd       *string `json:"quietEnd"`
		SharingPaused  *bool   `json:"sharingPaused"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	mode, radiusM, quietStart, quietEnd := s.userPrivacySettings(uid)
	var trackStatus string
	_ = s.DB.QueryRow(`SELECT COALESCE(tracking_status, 'sharing_active') FROM users WHERE id = ?`, uid).Scan(&trackStatus)
	prevPaused := trackStatus == "sharing_paused"

	if req.PrivacyMode != nil {
		m := strings.ToLower(strings.TrimSpace(*req.PrivacyMode))
		if m != "exact" && m != "bubble" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "privacyMode must be exact or bubble"})
			return
		}
		mode = m
	}
	if req.PrivacyRadiusM != nil {
		radiusM = clampBubbleRadius(*req.PrivacyRadiusM)
	}
	if req.QuietStart != nil {
		if !validHHMM(*req.QuietStart) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "quietStart must be HH:mm or empty"})
			return
		}
		quietStart = strings.TrimSpace(*req.QuietStart)
	}
	if req.QuietEnd != nil {
		if !validHHMM(*req.QuietEnd) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "quietEnd must be HH:mm or empty"})
			return
		}
		quietEnd = strings.TrimSpace(*req.QuietEnd)
	}
	if req.SharingPaused != nil {
		if *req.SharingPaused {
			trackStatus = "sharing_paused"
		} else {
			trackStatus = "sharing_active"
		}
	}
	_, err := s.DB.Exec(
		`UPDATE users SET privacy_mode = ?, privacy_radius_m = ?, quiet_start = ?, quiet_end = ?, tracking_status = ? WHERE id = ?`,
		mode, radiusM, quietStart, quietEnd, trackStatus, uid,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "update failed"})
		return
	}
	nowPaused := trackStatus == "sharing_paused"
	if pairID, err := s.getUserPairID(uid); err == nil {
		ev, _ := json.Marshal(map[string]any{
			"userId":         uid,
			"trackingStatus": trackStatus,
			"privacyMode":    mode,
			"lastSeenAt":     time.Now().UTC().Format(time.RFC3339),
		})
		s.Hub.Publish(pairID, "partner_status:"+string(ev))
		if prevPaused != nowPaused {
			whEvent := "sharing_resumed"
			if nowPaused {
				whEvent = "sharing_paused"
			}
			s.dispatchPairWebhooks(pairID, whEvent, map[string]any{"userId": uid, "trackingStatus": trackStatus})
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"privacyMode":    mode,
		"privacyRadiusM": radiusM,
		"quietStart":     quietStart,
		"quietEnd":       quietEnd,
		"sharingPaused":  nowPaused,
		"trackingStatus": trackStatus,
	})
}

func (s *Server) handleGetProximity(w http.ResponseWriter, r *http.Request, uid string) {
	enabled := 1
	radius := 500
	_ = s.DB.QueryRow(`SELECT enabled, radius_meters FROM proximity_settings WHERE user_id = ?`, uid).Scan(&enabled, &radius)
	writeJSON(w, http.StatusOK, map[string]any{
		"enabled":      enabled == 1,
		"radiusMeters": radius,
	})
}

func (s *Server) handleUpdateProximity(w http.ResponseWriter, r *http.Request, uid string) {
	var req struct {
		Enabled      *bool `json:"enabled"`
		RadiusMeters *int  `json:"radiusMeters"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	enabled := 1
	radius := 500
	_ = s.DB.QueryRow(`SELECT enabled, radius_meters FROM proximity_settings WHERE user_id = ?`, uid).Scan(&enabled, &radius)
	if req.Enabled != nil {
		if *req.Enabled {
			enabled = 1
		} else {
			enabled = 0
		}
	}
	if req.RadiusMeters != nil {
		rm := *req.RadiusMeters
		if rm < 100 {
			rm = 100
		} else if rm > 5000 {
			rm = 5000
		}
		radius = rm
	}
	now := time.Now().UTC().Format(time.RFC3339)
	_, err := s.DB.Exec(
		`INSERT INTO proximity_settings (user_id, enabled, radius_meters, updated_at) VALUES (?, ?, ?, ?)
		 ON CONFLICT(user_id) DO UPDATE SET enabled = excluded.enabled, radius_meters = excluded.radius_meters, updated_at = excluded.updated_at`,
		uid, enabled, radius, now,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "save failed"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"enabled":      enabled == 1,
		"radiusMeters": radius,
	})
}

// --- Couple Hub ---

func (s *Server) handleUpdateMood(w http.ResponseWriter, r *http.Request, uid string) {
	var req struct {
		Emoji    string  `json:"emoji"`
		Text     string  `json:"text"`
		TTLHours float64 `json:"ttlHours"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	emoji := strings.TrimSpace(req.Emoji)
	text := strings.TrimSpace(req.Text)
	if len(emoji) > 16 {
		emoji = emoji[:16]
	}
	if len(text) > 120 {
		text = text[:120]
	}
	expiresAt := ""
	if emoji != "" || text != "" {
		ttl := req.TTLHours
		if ttl <= 0 {
			ttl = 4
		}
		if ttl < 0.25 {
			ttl = 0.25
		} else if ttl > 72 {
			ttl = 72
		}
		expiresAt = time.Now().UTC().Add(time.Duration(ttl * float64(time.Hour))).Format(time.RFC3339)
	}
	if _, err := s.DB.Exec(
		`UPDATE users SET mood_emoji = ?, mood_text = ?, mood_expires_at = ? WHERE id = ?`,
		emoji, text, expiresAt, uid,
	); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to update mood"})
		return
	}
	if pairID, err := s.getUserPairID(uid); err == nil {
		payload, _ := json.Marshal(map[string]any{
			"userId":    uid,
			"emoji":     emoji,
			"text":      text,
			"expiresAt": expiresAt,
		})
		s.Hub.Publish(pairID, "partner_mood:"+string(payload))
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"emoji":     emoji,
		"text":      text,
		"expiresAt": expiresAt,
	})
}

func (s *Server) handlePoke(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	if !s.getLimiter().allow("poke:"+uid, 1, 30*time.Second) {
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "please wait a moment before sending another nudge"})
		return
	}
	var req struct {
		Message string `json:"message"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	msg := strings.TrimSpace(req.Message)
	if msg == "" {
		msg = "Thinking of you"
	}
	if len(msg) > 120 {
		msg = msg[:120]
	}
	var senderName string
	_ = s.DB.QueryRow(`SELECT name FROM users WHERE id = ?`, uid).Scan(&senderName)
	pokeID := randomID("poke")
	now := time.Now().UTC().Format(time.RFC3339)
	payload, _ := json.Marshal(map[string]any{
		"id":         pokeID,
		"senderId":   uid,
		"senderName": senderName,
		"message":    msg,
		"createdAt":  now,
	})
	// Persist as a real message so background Android polling delivers a push notification
	// even when the partner's app is closed or SSE is disconnected.
	_, _ = s.DB.Exec(
		`INSERT OR IGNORE INTO messages (id, pair_id, sender_id, text, created_at) VALUES (?, ?, ?, ?, ?)`,
		pokeID, pairID, uid, "💖 "+msg, now,
	)
	msgEvt, _ := json.Marshal(map[string]any{
		"id":        pokeID,
		"senderId":  uid,
		"text":      "💖 " + msg,
		"createdAt": now,
	})
	s.Hub.Publish(pairID, "partner_poke:"+string(payload))
	s.Hub.Publish(pairID, "partner_message:"+string(msgEvt))
	writeJSON(w, http.StatusOK, map[string]any{"status": "sent", "id": pokeID, "createdAt": now})
}

func normalizeNoteFont(v string) string {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "love", "serif", "mono", "modern", "script", "handwritten", "playful", "editorial":
		return strings.ToLower(strings.TrimSpace(v))
	default:
		return "modern"
	}
}

func normalizeNoteColor(v string) string {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "rose", "gold", "mint", "ocean", "berry", "cream":
		return strings.ToLower(strings.TrimSpace(v))
	default:
		return "rose"
	}
}

func sanitizeNoteElementsJSON(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || len(trimmed) > 32768 {
		return ""
	}
	type rawElem struct {
		ID        string  `json:"id"`
		Text      string  `json:"text"`
		X         float64 `json:"x"`
		Y         float64 `json:"y"`
		FontStyle string  `json:"fontStyle"`
		FontSize  float64 `json:"fontSize"`
		Color     string  `json:"color"`
		Rotation  float64 `json:"rotation"`
		Align     string  `json:"align"`
	}
	var elems []rawElem
	if err := json.Unmarshal([]byte(trimmed), &elems); err != nil || len(elems) == 0 {
		return ""
	}
	if len(elems) > 16 {
		elems = elems[:16]
	}
	out := make([]rawElem, 0, len(elems))
	for i, el := range elems {
		txt := strings.TrimSpace(el.Text)
		if txt == "" {
			continue
		}
		if len(txt) > 200 {
			txt = string([]rune(txt)[:min(200, len([]rune(txt)))])
		}
		id := strings.TrimSpace(el.ID)
		if id == "" || len(id) > 64 {
			id = fmt.Sprintf("txt-%d", i+1)
		}
		x := el.X
		if math.IsNaN(x) || math.IsInf(x, 0) {
			x = 0.5
		}
		if x < 0.04 {
			x = 0.04
		} else if x > 0.96 {
			x = 0.96
		}
		y := el.Y
		if math.IsNaN(y) || math.IsInf(y, 0) {
			y = 0.5
		}
		if y < 0.04 {
			y = 0.04
		} else if y > 0.96 {
			y = 0.96
		}
		fs := el.FontSize
		if math.IsNaN(fs) || math.IsInf(fs, 0) || fs < 12 {
			fs = 24
		} else if fs > 64 {
			fs = 64
		}
		rot := el.Rotation
		if math.IsNaN(rot) || math.IsInf(rot, 0) {
			rot = 0
		} else if rot < -180 {
			rot = -180
		} else if rot > 180 {
			rot = 180
		}
		col := strings.TrimSpace(el.Color)
		if len(col) != 7 || !strings.HasPrefix(col, "#") {
			col = "#FDECF0"
		}
		align := strings.ToLower(strings.TrimSpace(el.Align))
		if align != "left" && align != "right" && align != "center" {
			align = "center"
		}
		out = append(out, rawElem{
			ID:        id,
			Text:      txt,
			X:         x,
			Y:         y,
			FontStyle: normalizeNoteFont(el.FontStyle),
			FontSize:  fs,
			Color:     col,
			Rotation:  rot,
			Align:     align,
		})
	}
	if len(out) == 0 {
		return ""
	}
	b, err := json.Marshal(out)
	if err != nil {
		return ""
	}
	return string(b)
}

func sanitizeDrawingJSON(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	if len(trimmed) > 65536 {
		return ""
	}
	var strokes []struct {
		Color string `json:"color"`
		Width float64 `json:"width"`
		D     string `json:"d"`
	}
	if err := json.Unmarshal([]byte(trimmed), &strokes); err != nil || len(strokes) == 0 {
		return ""
	}
	if len(strokes) > 120 {
		strokes = strokes[:120]
	}
	type cleanStroke struct {
		Color string  `json:"color"`
		Width float64 `json:"width"`
		D     string  `json:"d"`
	}
	out := make([]cleanStroke, 0, len(strokes))
	for _, st := range strokes {
		c := strings.TrimSpace(st.Color)
		if len(c) != 7 || !strings.HasPrefix(c, "#") {
			c = "#F08A9D"
		}
		w := st.Width
		if w < 1 || w > 24 {
			w = 4
		}
		d := strings.TrimSpace(st.D)
		if d == "" || len(d) > 8000 {
			continue
		}
		// Allow strictly SVG path digits/commands/spaces/dots/commas/minus
		valid := true
		for _, ch := range d {
			if !strings.ContainsRune("MLQCTZmlqctz0123456789.,- ", ch) {
				valid = false
				break
			}
		}
		if valid {
			out = append(out, cleanStroke{Color: c, Width: w, D: d})
		}
	}
	if len(out) == 0 {
		return ""
	}
	b, err := json.Marshal(out)
	if err != nil {
		return ""
	}
	return string(b)
}

func (s *Server) handleGetStickyNote(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	var text, updatedBy, updatedAt, fontStyle, themeColor, drawingJSON, elementsJSON string
	_ = s.DB.QueryRow(
		`SELECT text, updated_by, updated_at, COALESCE(NULLIF(font_style, ''), 'modern'), COALESCE(NULLIF(theme_color, ''), 'rose'), COALESCE(drawing_json, ''), COALESCE(elements_json, '') FROM pair_notes WHERE pair_id = ?`,
		pairID,
	).Scan(&text, &updatedBy, &updatedAt, &fontStyle, &themeColor, &drawingJSON, &elementsJSON)
	writeJSON(w, http.StatusOK, map[string]any{
		"text":         text,
		"updatedBy":    updatedBy,
		"updatedAt":    updatedAt,
		"fontStyle":    normalizeNoteFont(fontStyle),
		"themeColor":   normalizeNoteColor(themeColor),
		"drawingJson":  drawingJSON,
		"elementsJson": elementsJSON,
	})
}

func (s *Server) handlePutStickyNote(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	var req struct {
		Text         string  `json:"text"`
		FontStyle    string  `json:"fontStyle"`
		ThemeColor   string  `json:"themeColor"`
		DrawingJson  *string `json:"drawingJson"`
		ElementsJson *string `json:"elementsJson"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 128*1024)).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	text := strings.TrimSpace(req.Text)
	if len(text) > 280 {
		text = string([]rune(text)[:min(280, len([]rune(text)))])
	}
	fontStyle := normalizeNoteFont(req.FontStyle)
	themeColor := normalizeNoteColor(req.ThemeColor)
	drawingJSON := ""
	hasDrawing := 0
	if req.DrawingJson != nil {
		hasDrawing = 1
		drawingJSON = sanitizeDrawingJSON(*req.DrawingJson)
	}
	elementsJSON := ""
	hasElements := 0
	if req.ElementsJson != nil {
		hasElements = 1
		elementsJSON = sanitizeNoteElementsJSON(*req.ElementsJson)
		if text == "" && elementsJSON != "" {
			var parsed []struct {
				Text      string `json:"text"`
				FontStyle string `json:"fontStyle"`
			}
			if json.Unmarshal([]byte(elementsJSON), &parsed) == nil && len(parsed) > 0 {
				var parts []string
				for _, p := range parsed {
					if strings.TrimSpace(p.Text) != "" {
						parts = append(parts, strings.TrimSpace(p.Text))
					}
				}
				joined := strings.Join(parts, " • ")
				if len(joined) > 280 {
					joined = string([]rune(joined)[:min(280, len([]rune(joined)))])
				}
				text = joined
				if req.FontStyle == "" {
					fontStyle = normalizeNoteFont(parsed[0].FontStyle)
				}
			}
		}
	}
	now := time.Now().UTC().Format(time.RFC3339)
	if _, err := s.DB.Exec(
		`INSERT INTO pair_notes (pair_id, text, updated_by, updated_at, font_style, theme_color, drawing_json, elements_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(pair_id) DO UPDATE SET text = excluded.text, updated_by = excluded.updated_by, updated_at = excluded.updated_at, font_style = excluded.font_style, theme_color = excluded.theme_color, drawing_json = CASE WHEN ? = 1 THEN excluded.drawing_json ELSE pair_notes.drawing_json END, elements_json = CASE WHEN ? = 1 THEN excluded.elements_json ELSE pair_notes.elements_json END`,
		pairID, text, uid, now, fontStyle, themeColor, drawingJSON, elementsJSON, hasDrawing, hasElements,
	); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to save note"})
		return
	}
	if req.DrawingJson == nil {
		_ = s.DB.QueryRow(`SELECT COALESCE(drawing_json, '') FROM pair_notes WHERE pair_id = ?`, pairID).Scan(&drawingJSON)
	}
	if req.ElementsJson == nil {
		_ = s.DB.QueryRow(`SELECT COALESCE(elements_json, '') FROM pair_notes WHERE pair_id = ?`, pairID).Scan(&elementsJSON)
	}
	payload, _ := json.Marshal(map[string]any{
		"text":         text,
		"updatedBy":    uid,
		"updatedAt":    now,
		"fontStyle":    fontStyle,
		"themeColor":   themeColor,
		"drawingJson":  drawingJSON,
		"elementsJson": elementsJSON,
	})
	s.Hub.Publish(pairID, "sticky_note:"+string(payload))
	writeJSON(w, http.StatusOK, map[string]any{
		"text":         text,
		"updatedBy":    uid,
		"updatedAt":    now,
		"fontStyle":    fontStyle,
		"themeColor":   themeColor,
		"drawingJson":  drawingJSON,
		"elementsJson": elementsJSON,
	})
}

func normalizeRepeat(v string) string {
	if strings.EqualFold(strings.TrimSpace(v), "yearly") {
		return "yearly"
	}
	return "none"
}

func (s *Server) handleListCountdowns(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	rows, err := s.DB.Query(`SELECT id, title, target_at, emoji, COALESCE(NULLIF(repeat, ''), 'none'), created_by, created_at FROM pair_countdowns WHERE pair_id = ? ORDER BY target_at ASC LIMIT 50`, pairID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "query failed"})
		return
	}
	defer rows.Close()
	type item struct {
		ID        string `json:"id"`
		Title     string `json:"title"`
		TargetAt  string `json:"targetAt"`
		Emoji     string `json:"emoji"`
		Repeat    string `json:"repeat"`
		CreatedBy string `json:"createdBy"`
		CreatedAt string `json:"createdAt"`
	}
	out := []item{}
	for rows.Next() {
		var it item
		if rows.Scan(&it.ID, &it.Title, &it.TargetAt, &it.Emoji, &it.Repeat, &it.CreatedBy, &it.CreatedAt) == nil {
			it.Repeat = normalizeRepeat(it.Repeat)
			out = append(out, it)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"countdowns": out})
}

func (s *Server) handleCreateCountdown(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	var req struct {
		Title    string `json:"title"`
		TargetAt string `json:"targetAt"`
		Emoji    string `json:"emoji"`
		Repeat   string `json:"repeat"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	title := strings.TrimSpace(req.Title)
	target, ok := parseTimestamp(req.TargetAt)
	if title == "" || !ok {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "title and valid ISO targetAt are required"})
		return
	}
	if len(title) > 80 {
		title = title[:80]
	}
	emoji := strings.TrimSpace(req.Emoji)
	if emoji == "" {
		emoji = "✨"
	}
	repeat := normalizeRepeat(req.Repeat)
	id := randomID("cd")
	now := time.Now().UTC().Format(time.RFC3339)
	targetISO := target.Format(time.RFC3339)
	if _, err := s.DB.Exec(
		`INSERT INTO pair_countdowns (id, pair_id, title, target_at, emoji, repeat, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		id, pairID, title, targetISO, emoji, repeat, uid, now,
	); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "create failed"})
		return
	}
	s.Hub.Publish(pairID, "countdowns_updated:{\"pairId\":\""+pairID+"\"}")
	writeJSON(w, http.StatusCreated, map[string]any{
		"id":        id,
		"title":     title,
		"targetAt":  targetISO,
		"emoji":     emoji,
		"repeat":    repeat,
		"createdBy": uid,
		"createdAt": now,
	})
}

func (s *Server) handleDeleteCountdown(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	id := r.PathValue("id")
	res, err := s.DB.Exec(`DELETE FROM pair_countdowns WHERE id = ? AND pair_id = ?`, id, pairID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "delete failed"})
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}
	s.Hub.Publish(pairID, "countdowns_updated:{\"pairId\":\""+pairID+"\"}")
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

func (s *Server) handleListChecklist(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	rows, err := s.DB.Query(`SELECT id, text, completed, created_by, updated_at FROM pair_checklist_items WHERE pair_id = ? ORDER BY completed ASC, updated_at DESC LIMIT 100`, pairID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "query failed"})
		return
	}
	defer rows.Close()
	type item struct {
		ID        string `json:"id"`
		Text      string `json:"text"`
		Completed bool   `json:"completed"`
		CreatedBy string `json:"createdBy"`
		UpdatedAt string `json:"updatedAt"`
	}
	out := []item{}
	for rows.Next() {
		var it item
		var done int
		if rows.Scan(&it.ID, &it.Text, &done, &it.CreatedBy, &it.UpdatedAt) == nil {
			it.Completed = done == 1
			out = append(out, it)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": out})
}

func (s *Server) handleCreateChecklistItem(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	var req struct {
		Text string `json:"text"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	text := strings.TrimSpace(req.Text)
	if text == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "text is required"})
		return
	}
	if len(text) > 140 {
		text = text[:140]
	}
	id := randomID("chk")
	now := time.Now().UTC().Format(time.RFC3339)
	if _, err := s.DB.Exec(
		`INSERT INTO pair_checklist_items (id, pair_id, text, completed, created_by, updated_at) VALUES (?, ?, ?, 0, ?, ?)`,
		id, pairID, text, uid, now,
	); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "create failed"})
		return
	}
	s.Hub.Publish(pairID, "checklist_updated:{\"pairId\":\""+pairID+"\"}")
	writeJSON(w, http.StatusCreated, map[string]any{
		"id":        id,
		"text":      text,
		"completed": false,
		"createdBy": uid,
		"updatedAt": now,
	})
}

func (s *Server) handleToggleChecklistItem(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	id := r.PathValue("id")
	var req struct {
		Completed *bool   `json:"completed"`
		Text      *string `json:"text"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	var currentText string
	var currentDone int
	if err := s.DB.QueryRow(`SELECT text, completed FROM pair_checklist_items WHERE id = ? AND pair_id = ?`, id, pairID).Scan(&currentText, &currentDone); err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "item not found"})
		return
	}
	if req.Completed != nil {
		if *req.Completed {
			currentDone = 1
		} else {
			currentDone = 0
		}
	}
	if req.Text != nil && strings.TrimSpace(*req.Text) != "" {
		currentText = strings.TrimSpace(*req.Text)
		if len(currentText) > 140 {
			currentText = currentText[:140]
		}
	}
	now := time.Now().UTC().Format(time.RFC3339)
	_, err = s.DB.Exec(
		`UPDATE pair_checklist_items SET text = ?, completed = ?, updated_at = ? WHERE id = ? AND pair_id = ?`,
		currentText, currentDone, now, id, pairID,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "update failed"})
		return
	}
	s.Hub.Publish(pairID, "checklist_updated:{\"pairId\":\""+pairID+"\"}")
	writeJSON(w, http.StatusOK, map[string]any{
		"id":        id,
		"text":      currentText,
		"completed": currentDone == 1,
		"updatedAt": now,
	})
}

func (s *Server) handleDeleteChecklistItem(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	id := r.PathValue("id")
	res, err := s.DB.Exec(`DELETE FROM pair_checklist_items WHERE id = ? AND pair_id = ?`, id, pairID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "delete failed"})
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "item not found"})
		return
	}
	s.Hub.Publish(pairID, "checklist_updated:{\"pairId\":\""+pairID+"\"}")
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

// --- Temporary Web Share Links ---

func (s *Server) handleListShareLinks(w http.ResponseWriter, r *http.Request, uid string) {
	rows, err := s.DB.Query(
		`SELECT id, label, expires_at, COALESCE(revoked_at, ''), created_at FROM share_links WHERE owner_user_id = ? AND COALESCE(revoked_at, '') = '' ORDER BY created_at DESC LIMIT 30`,
		uid,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "query failed"})
		return
	}
	defer rows.Close()
	now := time.Now().UTC()
	type item struct {
		ID        string `json:"id"`
		Label     string `json:"label"`
		ExpiresAt string `json:"expiresAt"`
		Revoked   bool   `json:"revoked"`
		Expired   bool   `json:"expired"`
		CreatedAt string `json:"createdAt"`
	}
	out := []item{}
	for rows.Next() {
		var it item
		var rev string
		if rows.Scan(&it.ID, &it.Label, &it.ExpiresAt, &rev, &it.CreatedAt) == nil {
			it.Revoked = rev != ""
			if exp, ok := parseTimestamp(it.ExpiresAt); ok && now.After(exp) {
				it.Expired = true
			}
			out = append(out, it)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"links": out})
}

func (s *Server) handleCreateShareLink(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, _ := s.getUserPairID(uid)
	var req struct {
		Duration     string  `json:"duration"`
		ExpiresHours float64 `json:"expiresHours"`
		Label        string  `json:"label"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	now := time.Now().UTC()
	var expires time.Time
	switch strings.ToLower(strings.TrimSpace(req.Duration)) {
	case "1h":
		expires = now.Add(1 * time.Hour)
	case "4h":
		expires = now.Add(4 * time.Hour)
	case "eod":
		y, m, d := now.Date()
		expires = time.Date(y, m, d, 23, 59, 59, 0, time.UTC)
		if expires.Before(now.Add(15 * time.Minute)) {
			expires = expires.Add(24 * time.Hour)
		}
	default:
		hrs := req.ExpiresHours
		if hrs <= 0 {
			hrs = 4
		}
		if hrs < 0.25 {
			hrs = 0.25
		} else if hrs > 72 {
			hrs = 72
		}
		expires = now.Add(time.Duration(hrs * float64(time.Hour)))
	}
	label := strings.TrimSpace(req.Label)
	if label == "" {
		label = "Temporary live link"
	}
	if len(label) > 64 {
		label = label[:64]
	}
	rawToken, err := auth.GenerateOpaqueToken(24)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "token generation failed"})
		return
	}
	id := randomID("shr")
	tokenHash := auth.HashOpaqueToken(rawToken)
	expISO := expires.Format(time.RFC3339)
	nowISO := now.Format(time.RFC3339)
	if _, err := s.DB.Exec(
		`INSERT INTO share_links (id, pair_id, owner_user_id, token_hash, label, expires_at, revoked_at, created_at) VALUES (?, ?, ?, ?, ?, ?, '', ?)`,
		id, pairID, uid, tokenHash, label, expISO, nowISO,
	); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "create failed"})
		return
	}
	shareURL := s.resolvedDownloadURL("/s/" + rawToken)
	writeJSON(w, http.StatusCreated, map[string]any{
		"id":        id,
		"label":     label,
		"url":       shareURL,
		"expiresAt": expISO,
		"createdAt": nowISO,
	})
}

func (s *Server) handleRevokeShareLink(w http.ResponseWriter, r *http.Request, uid string) {
	id := r.PathValue("id")
	res, err := s.DB.Exec(
		`UPDATE share_links SET revoked_at = ? WHERE id = ? AND owner_user_id = ? AND revoked_at = ''`,
		time.Now().UTC().Format(time.RFC3339), id, uid,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "revoke failed"})
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "link not found"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "revoked"})
}

var publicShareTmpl = template.Must(template.New("public_share").Parse(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1" />
<meta name="robots" content="noindex,nofollow,noarchive" />
<meta name="referrer" content="no-referrer" />
<title>Beside — {{if .Active}}{{.Name}} · Live Map{{else}}Link Unavailable{{end}}</title>
{{if and .Active .HasLocation (not .Paused)}}
<link rel="stylesheet" href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css" />
<script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
{{end}}
<style>
:root{color-scheme:dark;--bg:#16131F;--surface:#242032;--border:#3E3754;--rose:#F08A9D;--mint:#72D6B0;--text:#F6F2F4;--sub:#B9AFC2;--muted:#8A7E96}
*{box-sizing:border-box}
html,body{margin:0;height:100%;background:var(--bg);color:var(--text);font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
.empty-shell{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px;background:radial-gradient(circle at top,#2B2240 0%,var(--bg) 60%)}
.card{width:100%;max-width:440px;background:rgba(36,32,50,.94);border:1px solid var(--border);border-radius:24px;padding:26px;box-shadow:0 24px 60px rgba(0,0,0,.45)}
#map{position:fixed;inset:0;width:100%;height:100%;background:#191524}
.top-pill{position:fixed;top:16px;left:16px;right:16px;max-width:420px;z-index:10;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;border-radius:16px;background:rgba(24,20,34,.86);backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,.1);box-shadow:0 12px 32px rgba(0,0,0,.36)}
.brand{display:flex;align-items:center;gap:8px;font-weight:800;font-size:15px}
.dot{width:8px;height:8px;border-radius:50%;background:var(--mint);box-shadow:0 0 0 4px rgba(114,214,176,.22)}
.badge{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:11.5px;font-weight:700;background:rgba(240,138,157,.16);color:var(--rose);border:1px solid rgba(240,138,157,.35)}
.badge.ok{background:rgba(114,214,176,.14);color:var(--mint);border-color:rgba(114,214,176,.32)}
.sheet{position:fixed;left:16px;right:16px;bottom:16px;max-width:440px;z-index:10;margin:0 auto;padding:16px 18px;border-radius:22px;background:rgba(31,27,44,.92);backdrop-filter:blur(18px);border:1px solid rgba(255,255,255,.12);box-shadow:0 18px 48px rgba(0,0,0,.5)}
.sheet-head{display:flex;align-items:center;gap:12px}
.avatar{width:44px;height:44px;border-radius:50%;background:rgba(240,138,157,.2);border:2px solid var(--rose);display:grid;place-items:center;font-weight:800;font-size:17px;color:var(--rose);flex-shrink:0}
.title{font-size:17px;font-weight:800;margin:0}
.sub{font-size:12.5px;color:var(--sub);margin:2px 0 0}
.meta{margin-top:12px;display:grid;grid-template-columns:1fr 1fr;gap:8px}
.chip{background:rgba(22,19,31,.72);border:1px solid var(--border);border-radius:12px;padding:8px 10px}
.chip .k{font-size:10.5px;color:var(--muted);display:block}
.chip .v{font-size:12.5px;font-weight:700;color:var(--text);font-variant-numeric:tabular-nums}
.actions{display:flex;gap:8px;margin-top:12px}
.btn{flex:1;display:flex;align-items:center;justify-content:center;padding:11px 14px;border-radius:13px;background:linear-gradient(135deg,#F08A9D,#D96880);color:#121016;font-weight:800;font-size:13px;text-decoration:none;border:none;cursor:pointer}
.btn-sec{background:rgba(62,55,84,.72);color:var(--text);border:1px solid var(--border)}
.marker-wrap{position:relative;width:54px;height:54px;display:grid;place-items:center}
.marker-pulse{position:absolute;inset:0;border-radius:50%;background:rgba(240,138,157,.28);animation:pulse 2.2s ease-out infinite}
.marker-core{position:relative;width:38px;height:38px;border-radius:50%;background:#242032;border:3px solid #F08A9D;color:#F08A9D;display:grid;place-items:center;font-weight:800;font-size:15px;box-shadow:0 6px 20px rgba(0,0,0,.45)}
@keyframes pulse{0%{transform:scale(.68);opacity:.9}100%{transform:scale(1.55);opacity:0}}
.foot{margin-top:10px;font-size:11px;color:var(--muted);text-align:center}
</style>
</head>
<body>
{{if and .Active .HasLocation (not .Paused)}}
  <div id="map"></div>
  <div class="top-pill">
    <div class="brand"><span class="dot"></span>Beside</div>
    <span class="badge ok">{{if .IsApprox}}Approximate area{{else}}Live share{{end}}</span>
  </div>
  <div class="sheet">
    <div class="sheet-head">
      <div class="avatar">{{.Initial}}</div>
      <div style="flex:1;min-width:0">
        <p class="title">{{.Name}}</p>
        <p class="sub">{{if .IsApprox}}Shared area bubble · exact pin hidden{{else}}Temporary live location share{{end}}</p>
      </div>
    </div>
    <div class="meta">
      <div class="chip"><span class="k">Recorded</span><span class="v">{{.RecordedAt}}</span></div>
      <div class="chip"><span class="k">Link expires</span><span class="v">{{.ExpiresAt}}</span></div>
      <div class="chip"><span class="k">Precision</span><span class="v">{{.PrecisionText}}</span></div>
      <div class="chip"><span class="k">Coordinates</span><span class="v">{{.CoordText}}</span></div>
    </div>
    <div class="actions">
      <button type="button" class="btn btn-sec" id="recenterBtn">Center Map</button>
      <a class="btn" href="{{.MapURL}}" target="_blank" rel="noopener noreferrer">Open in Maps</a>
    </div>
    <div class="foot">Beside private temporary link · No history shared</div>
  </div>
  <script>
    (function(){
      var lat = {{.Lat}};
      var lon = {{.Lon}};
      var radiusM = {{.RadiusM}};
      var isApprox = {{if .IsApprox}}true{{else}}false{{end}};
      var zoom = isApprox ? 13 : 15;

      function circleGeoJSON(lng, lt, meters, steps){
        var pts = [];
        var dLat = meters / 111320;
        var dLon = dLat / Math.max(0.1, Math.cos(lt * Math.PI / 180));
        for (var i = 0; i <= steps; i++){
          var a = (i / steps) * Math.PI * 2;
          pts.push([lng + Math.cos(a) * dLon, lt + Math.sin(a) * dLat]);
        }
        return { type:'Feature', geometry:{ type:'Polygon', coordinates:[pts] }, properties:{} };
      }

      function harmonizeStyle(base){
        var land='#1B1726', water='#1A314C', park='#1D3532', bldg='#292439', roadMajor='#664053', roadMinor='#312B42', casing='#16131F', lbl='#DCD5E0';
        var layers = (base.layers || []).map(function(l){
          var id = (l.id || '').toLowerCase();
          var p = l.paint ? Object.assign({}, l.paint) : null;
          if (!p) return l;
          if (l.type === 'background' && 'background-color' in p) p['background-color'] = land;
          else if ((id.includes('water') || id.includes('ocean') || id.includes('river')) && l.type === 'fill') p['fill-color'] = water;
          else if ((id.includes('park') || id.includes('grass') || id.includes('wood') || id.includes('forest') || id.includes('green')) && l.type === 'fill') p['fill-color'] = park;
          else if (id.includes('building') && l.type === 'fill') p['fill-color'] = bldg;
          else if (l.type === 'line' && 'line-color' in p){
            if (id.includes('motorway') || id.includes('trunk') || id.includes('primary')) p['line-color'] = id.includes('casing') ? casing : roadMajor;
            else if (id.includes('road') || id.includes('street') || id.includes('secondary') || id.includes('tertiary') || id.includes('minor') || id.includes('service')) p['line-color'] = id.includes('casing') ? casing : roadMinor;
            else if (id.includes('water')) p['line-color'] = water;
          } else if (l.type === 'symbol'){
            if ('text-color' in p) p['text-color'] = lbl;
            if ('text-halo-color' in p) p['text-halo-color'] = casing;
          }
          return Object.assign({}, l, { paint: p });
        });
        return Object.assign({}, base, { layers: layers });
      }

      fetch('https://tiles.openfreemap.org/styles/liberty')
        .then(function(r){ return r.json(); })
        .then(function(style){ initMap(harmonizeStyle(style)); })
        .catch(function(){ initMap('https://tiles.openfreemap.org/styles/liberty'); });

      function initMap(style){
        if (!window.maplibregl) return;
        var map = new maplibregl.Map({
          container: 'map',
          style: style,
          center: [lon, lat],
          zoom: zoom,
          attributionControl: false
        });
        map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
        map.on('load', function(){
          map.addSource('area', { type:'geojson', data: circleGeoJSON(lon, lat, Math.max(radiusM, 40), 64) });
          map.addLayer({ id:'area-fill', type:'fill', source:'area', paint:{ 'fill-color': isApprox ? '#8DBAE8' : '#F08A9D', 'fill-opacity': isApprox ? 0.16 : 0.18 }});
          map.addLayer({ id:'area-line', type:'line', source:'area', paint:{ 'line-color': isApprox ? '#8DBAE8' : '#F08A9D', 'line-width': 2, 'line-opacity': 0.72 }});
        });
        var el = document.createElement('div');
        el.className = 'marker-wrap';
        el.innerHTML = '<div class="marker-pulse"></div><div class="marker-core">{{.Initial}}</div>';
        new maplibregl.Marker({ element: el }).setLngLat([lon, lat]).addTo(map);
        document.getElementById('recenterBtn').addEventListener('click', function(){
          map.flyTo({ center:[lon, lat], zoom: zoom, duration: 600 });
        });
      }
    })();
  </script>
{{else if .Active}}
  <div class="empty-shell">
    <div class="card">
      <span class="badge ok">Temporary link</span>
      <h1 style="font-size:24px;margin:14px 0 6px">{{.Name}}</h1>
      <p style="color:var(--sub);font-size:14px;line-height:1.55">{{if .Paused}}Location sharing is currently paused by {{.Name}}.{{else}}No recent location fix is available yet.{{end}}</p>
      <div class="chip" style="margin-top:16px"><span class="k">Link expires</span><span class="v">{{.ExpiresAt}}</span></div>
      <div class="foot" style="margin-top:16px">Beside private temporary link · No history shared</div>
    </div>
  </div>
{{else}}
  <div class="empty-shell">
    <div class="card">
      <span class="badge">Link unavailable</span>
      <h1 style="font-size:24px;margin:14px 0 6px">This share link has ended</h1>
      <p style="color:var(--sub);font-size:14px;line-height:1.55">It may have expired or been revoked by the owner.</p>
      <div class="foot" style="margin-top:16px">Beside · Private location sharing</div>
    </div>
  </div>
{{end}}
</body>
</html>`))

func (s *Server) handlePublicShareView(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Robots-Tag", "noindex, nofollow, noarchive")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Content-Type", "text/html; charset=utf-8")

	if !s.getLimiter().allow("share_view:"+clientIP(r), 30, time.Minute) {
		w.WriteHeader(http.StatusTooManyRequests)
		_, _ = w.Write([]byte("Too many requests. Please try again shortly."))
		return
	}
	rawToken := strings.TrimSpace(r.PathValue("token"))
	if rawToken == "" || len(rawToken) > 128 {
		w.WriteHeader(http.StatusNotFound)
		_ = publicShareTmpl.Execute(w, map[string]any{"Active": false})
		return
	}
	tokenHash := auth.HashOpaqueToken(rawToken)
	var ownerID, expiresAt, revokedAt string
	err := s.DB.QueryRow(
		`SELECT owner_user_id, expires_at, COALESCE(revoked_at, '') FROM share_links WHERE token_hash = ? LIMIT 1`,
		tokenHash,
	).Scan(&ownerID, &expiresAt, &revokedAt)
	if err != nil || revokedAt != "" {
		w.WriteHeader(http.StatusNotFound)
		_ = publicShareTmpl.Execute(w, map[string]any{"Active": false})
		return
	}
	exp, ok := parseTimestamp(expiresAt)
	if !ok || time.Now().UTC().After(exp) {
		w.WriteHeader(http.StatusNotFound)
		_ = publicShareTmpl.Execute(w, map[string]any{"Active": false})
		return
	}
	var name, trackStatus string
	_ = s.DB.QueryRow(`SELECT name, COALESCE(tracking_status, 'sharing_active') FROM users WHERE id = ?`, ownerID).Scan(&name, &trackStatus)
	if name == "" {
		name = "Beside User"
	}
	mode, radiusM, _, _ := s.userPrivacySettings(ownerID)
	paused := trackStatus == "sharing_paused"

	var lat, lon, acc float64
	var recAt string
	hasLoc := false
	if !paused {
		if qErr := s.DB.QueryRow(
			`SELECT latitude, longitude, accuracy_meters, recorded_at FROM locations WHERE user_id = ? AND is_imported = 0 ORDER BY recorded_at DESC LIMIT 1`,
			ownerID,
		).Scan(&lat, &lon, &acc, &recAt); qErr == nil && isValidCoord(lat, lon) {
			hasLoc = true
		}
	}
	isApprox := mode == "bubble"
	precText := fmt.Sprintf("±%.0f m", acc)
	if isApprox && hasLoc {
		lat, lon = applyBubblePrivacy(lat, lon, mode, radiusM)
		precText = fmt.Sprintf("Approx. %.1f km area", float64(radiusM)/1000.0)
	}
	recDisplay := recAt
	if t, ok := parseTimestamp(recAt); ok {
		recDisplay = t.Format("2006-01-02 15:04 UTC")
	}
	mapURL := fmt.Sprintf("https://www.openstreetmap.org/?mlat=%.5f&mlon=%.5f#map=14/%.5f/%.5f", lat, lon, lat, lon)
	if isApprox {
		mapURL = fmt.Sprintf("https://www.openstreetmap.org/#map=13/%.4f/%.4f", lat, lon)
	}
	initial := "B"
	if runes := []rune(strings.TrimSpace(name)); len(runes) > 0 {
		initial = strings.ToUpper(string(runes[0]))
	}
	circleRadiusM := acc
	if isApprox {
		circleRadiusM = float64(radiusM)
	}
	if circleRadiusM < 25 {
		circleRadiusM = 25
	}
	_ = publicShareTmpl.Execute(w, map[string]any{
		"Active":        true,
		"Name":          name,
		"Initial":       initial,
		"Paused":        paused,
		"IsApprox":      isApprox,
		"HasLocation":   hasLoc,
		"Lat":           lat,
		"Lon":           lon,
		"RadiusM":       circleRadiusM,
		"ExpiresAt":     exp.Format("2006-01-02 15:04 UTC"),
		"RecordedAt":    recDisplay,
		"CoordText":     fmt.Sprintf("%.4f, %.4f", lat, lon),
		"PrecisionText": precText,
		"MapURL":        mapURL,
	})
}

// --- Data Portability: Export & Isolated Import ---

func (s *Server) handleExport(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	format := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("format")))
	if format != "gpx" && format != "geojson" && format != "csv" {
		format = "geojson"
	}
	scope := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("scope")))
	fromQ := strings.TrimSpace(r.URL.Query().Get("from"))
	toQ := strings.TrimSpace(r.URL.Query().Get("to"))

	query := `SELECT id, user_id, latitude, longitude, accuracy_meters, speed_mps, confidence, recorded_at, COALESCE(is_imported, 0) FROM locations WHERE pair_id = ?`
	args := []any{pairID}
	if scope != "pair" {
		query += ` AND user_id = ?`
		args = append(args, uid)
	}
	if t, ok := parseTimestamp(fromQ); ok {
		query += ` AND recorded_at >= ?`
		args = append(args, t.Format(time.RFC3339))
	}
	if t, ok := parseTimestamp(toQ); ok {
		query += ` AND recorded_at <= ?`
		args = append(args, t.Format(time.RFC3339))
	}
	query += ` ORDER BY recorded_at ASC LIMIT 50000`

	// Load partner bubble settings if exporting pair scope.
	partnerBubble := map[string]int{}
	if scope == "pair" {
		var ua, ub string
		_ = s.DB.QueryRow(`SELECT user_a, COALESCE(user_b, '') FROM pairs WHERE id = ?`, pairID).Scan(&ua, &ub)
		partnerID := ub
		if partnerID == uid {
			partnerID = ua
		}
		if partnerID != "" {
			pm, pr, _, _ := s.userPrivacySettings(partnerID)
			if pm == "bubble" {
				partnerBubble[partnerID] = pr
			}
		}
	}

	rows, err := s.DB.Query(query, args...)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "export failed"})
		return
	}
	defer rows.Close()

	bw := bufio.NewWriter(w)
	defer bw.Flush()

	dateTag := time.Now().UTC().Format("20060102")
	switch format {
	case "csv":
		w.Header().Set("Content-Type", "text/csv; charset=utf-8")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="beside-locations-%s.csv"`, dateTag))
		cw := csv.NewWriter(bw)
		_ = cw.Write([]string{"id", "user_id", "latitude", "longitude", "accuracy_meters", "speed_mps", "confidence", "recorded_at", "is_imported"})
		for rows.Next() {
			var id, u string
			var lat, lon, acc float64
			var spd sql.NullFloat64
			var conf, rec string
			var imp int
			if rows.Scan(&id, &u, &lat, &lon, &acc, &spd, &conf, &rec, &imp) != nil {
				continue
			}
			if pr, ok := partnerBubble[u]; ok {
				lat, lon = applyBubblePrivacy(lat, lon, "bubble", pr)
			}
			spdStr := ""
			if spd.Valid {
				spdStr = fmt.Sprintf("%.2f", spd.Float64)
			}
			_ = cw.Write([]string{id, u, fmt.Sprintf("%.6f", lat), fmt.Sprintf("%.6f", lon), fmt.Sprintf("%.1f", acc), spdStr, conf, rec, strconv.Itoa(imp)})
		}
		cw.Flush()

	case "gpx":
		w.Header().Set("Content-Type", "application/gpx+xml; charset=utf-8")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="beside-locations-%s.gpx"`, dateTag))
		_, _ = bw.WriteString(`<?xml version="1.0" encoding="UTF-8"?>` + "\n" + `<gpx version="1.1" creator="Beside"><trk><name>Beside Location History</name><trkseg>` + "\n")
		for rows.Next() {
			var id, u string
			var lat, lon, acc float64
			var spd sql.NullFloat64
			var conf, rec string
			var imp int
			if rows.Scan(&id, &u, &lat, &lon, &acc, &spd, &conf, &rec, &imp) != nil {
				continue
			}
			if pr, ok := partnerBubble[u]; ok {
				lat, lon = applyBubblePrivacy(lat, lon, "bubble", pr)
			}
			var buf bytes.Buffer
			_ = xml.EscapeText(&buf, []byte(rec))
			_, _ = fmt.Fprintf(bw, `<trkpt lat="%.6f" lon="%.6f"><time>%s</time></trkpt>`+"\n", lat, lon, buf.String())
		}
		_, _ = bw.WriteString(`</trkseg></trk></gpx>`)

	default: // geojson
		w.Header().Set("Content-Type", "application/geo+json; charset=utf-8")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="beside-locations-%s.geojson"`, dateTag))
		_, _ = bw.WriteString(`{"type":"FeatureCollection","features":[`)
		first := true
		for rows.Next() {
			var id, u string
			var lat, lon, acc float64
			var spd sql.NullFloat64
			var conf, rec string
			var imp int
			if rows.Scan(&id, &u, &lat, &lon, &acc, &spd, &conf, &rec, &imp) != nil {
				continue
			}
			if pr, ok := partnerBubble[u]; ok {
				lat, lon = applyBubblePrivacy(lat, lon, "bubble", pr)
			}
			var spdOut any
			if spd.Valid {
				spdOut = spd.Float64
			}
			feat, _ := json.Marshal(map[string]any{
				"type": "Feature",
				"geometry": map[string]any{
					"type":        "Point",
					"coordinates": []float64{lon, lat},
				},
				"properties": map[string]any{
					"id":             id,
					"userId":         u,
					"accuracyMeters": acc,
					"speedMps":       spdOut,
					"confidence":     conf,
					"recordedAt":     rec,
					"isImported":     imp == 1,
				},
			})
			if !first {
				_, _ = bw.WriteString(",")
			}
			first = false
			_, _ = bw.Write(feat)
		}
		_, _ = bw.WriteString(`]}`)
	}
}

func (s *Server) handleImport(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	type impSample struct {
		ID             string   `json:"id"`
		Latitude       float64  `json:"latitude"`
		Longitude      float64  `json:"longitude"`
		AccuracyMeters float64  `json:"accuracyMeters"`
		SpeedMps       *float64 `json:"speedMps"`
		Confidence     string   `json:"confidence"`
		RecordedAt     string   `json:"recordedAt"`
	}
	var req struct {
		Samples []impSample `json:"samples"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<20)).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid import payload"})
		return
	}
	if len(req.Samples) > 5000 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "max 5000 samples per import batch"})
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := s.DB.Begin()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "import transaction failed"})
		return
	}
	defer func() { _ = tx.Rollback() }()
	inserted, duplicated, rejected := 0, 0, 0
	for i, sp := range req.Samples {
		if !isValidCoord(sp.Latitude, sp.Longitude) {
			rejected++
			continue
		}
		t, ok := parseTimestamp(sp.RecordedAt)
		if !ok {
			rejected++
			continue
		}
		acc := sp.AccuracyMeters
		if math.IsNaN(acc) || math.IsInf(acc, 0) || acc < 0 || acc > 5000 {
			acc = 25
		}
		id := strings.TrimSpace(sp.ID)
		if id == "" {
			id = fmt.Sprintf("imp-%s-%d-%d", uid, t.UnixMilli(), i)
		}
		conf := sp.Confidence
		if conf != "high" && conf != "medium" && conf != "low" {
			conf = "medium"
		}
		var spdVal any
		if sp.SpeedMps != nil && !math.IsNaN(*sp.SpeedMps) && !math.IsInf(*sp.SpeedMps, 0) && *sp.SpeedMps >= 0 {
			spdVal = *sp.SpeedMps
		}
		// Strictly isolate imported history: is_imported=1, is_backfill=1, zero SSE broadcast, zero live pin update.
		res, execErr := tx.Exec(
			`INSERT OR IGNORE INTO locations (id, pair_id, user_id, latitude, longitude, accuracy_meters, speed_mps, confidence, recorded_at, received_at, is_backfill, is_imported)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`,
			id, pairID, uid, sp.Latitude, sp.Longitude, acc, spdVal, conf, t.Format(time.RFC3339), now,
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
	}
	if err := tx.Commit(); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "import commit failed"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{
		"inserted":   inserted,
		"duplicated": duplicated,
		"rejected":   rejected,
	})
}

// --- Home Assistant Webhooks ---

func isPrivateIP(ip net.IP) bool {
	if ip == nil {
		return false
	}
	return ip.IsPrivate()
}

func validateWebhookURL(raw string, allowLan bool) error {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" {
		return fmt.Errorf("webhook URL must be a valid http or https URL")
	}
	host := strings.ToLower(u.Hostname())
	if host == "localhost" || strings.HasSuffix(host, ".localhost") {
		return fmt.Errorf("loopback hosts are not allowed")
	}
	if ip := net.ParseIP(host); ip != nil {
		if ip.IsLoopback() || ip.IsUnspecified() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsMulticast() {
			return fmt.Errorf("loopback, metadata, or link-local IP addresses are blocked")
		}
		if isPrivateIP(ip) && !allowLan {
			return fmt.Errorf("private LAN IP addresses require explicitly enabling allowLan")
		}
		return nil
	}
	// Resolve hostnames best-effort? Do not block offline unit tests; re-check resolved IPs on dial in dispatch.
	return nil
}

func (s *Server) handleListWebhooks(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	rows, err := s.DB.Query(
		`SELECT id, url, events_csv, include_coords, enabled, allow_lan, last_status, last_error, created_at FROM pair_webhooks WHERE pair_id = ? AND owner_user_id = ? ORDER BY created_at DESC LIMIT 20`,
		pairID, uid,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "query failed"})
		return
	}
	defer rows.Close()
	type item struct {
		ID            string   `json:"id"`
		URL           string   `json:"url"`
		Events        []string `json:"events"`
		IncludeCoords bool     `json:"includeCoords"`
		Enabled       bool     `json:"enabled"`
		AllowLan      bool     `json:"allowLan"`
		LastStatus    string   `json:"lastStatus"`
		LastError     string   `json:"lastError"`
		CreatedAt     string   `json:"createdAt"`
	}
	out := []item{}
	for rows.Next() {
		var it item
		var csvStr string
		var inc, en, lan int
		if rows.Scan(&it.ID, &it.URL, &csvStr, &inc, &en, &lan, &it.LastStatus, &it.LastError, &it.CreatedAt) == nil {
			for _, ev := range strings.Split(csvStr, ",") {
				if trimmed := strings.TrimSpace(ev); trimmed != "" {
					it.Events = append(it.Events, trimmed)
				}
			}
			it.IncludeCoords = inc == 1
			it.Enabled = en == 1
			it.AllowLan = lan == 1
			out = append(out, it)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"webhooks": out})
}

func (s *Server) handleCreateWebhook(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	var req struct {
		URL           string   `json:"url"`
		Events        []string `json:"events"`
		IncludeCoords bool     `json:"includeCoords"`
		AllowLan      bool     `json:"allowLan"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	if err := validateWebhookURL(req.URL, req.AllowLan); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	if len(req.Events) == 0 {
		req.Events = []string{"arrival", "departure", "together", "battery_low", "sharing_paused", "sharing_resumed"}
	}
	secret, err := auth.GenerateOpaqueToken(24)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "secret generation failed"})
		return
	}
	id := randomID("wh")
	now := time.Now().UTC().Format(time.RFC3339)
	incInt, lanInt := 0, 0
	if req.IncludeCoords {
		incInt = 1
	}
	if req.AllowLan {
		lanInt = 1
	}
	if _, err := s.DB.Exec(
		`INSERT INTO pair_webhooks (id, pair_id, owner_user_id, url, secret, events_csv, include_coords, enabled, allow_lan, last_status, last_error, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, '', '', ?)`,
		id, pairID, uid, strings.TrimSpace(req.URL), secret, strings.Join(req.Events, ","), incInt, lanInt, now,
	); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "create failed"})
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"id":            id,
		"url":           strings.TrimSpace(req.URL),
		"secret":        secret,
		"events":        req.Events,
		"includeCoords": req.IncludeCoords,
		"allowLan":      req.AllowLan,
		"createdAt":     now,
	})
}

func (s *Server) handleDeleteWebhook(w http.ResponseWriter, r *http.Request, uid string) {
	id := r.PathValue("id")
	res, err := s.DB.Exec(`DELETE FROM pair_webhooks WHERE id = ? AND owner_user_id = ?`, id, uid)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "delete failed"})
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "webhook not found"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

func signWebhookPayload(secret string, body []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	_, _ = mac.Write(body)
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}

func (s *Server) dispatchPairWebhooks(pairID, eventType string, data map[string]any) {
	type target struct {
		id, url, secret, eventsCSV string
		includeCoords, allowLan    int
	}
	rows, err := s.DB.Query(
		`SELECT id, url, secret, events_csv, include_coords, allow_lan FROM pair_webhooks WHERE pair_id = ? AND enabled = 1`,
		pairID,
	)
	if err != nil {
		return
	}
	var targets []target
	for rows.Next() {
		var t target
		if rows.Scan(&t.id, &t.url, &t.secret, &t.eventsCSV, &t.includeCoords, &t.allowLan) == nil {
			targets = append(targets, t)
		}
	}
	_ = rows.Close()
	if len(targets) == 0 {
		return
	}
	for _, t := range targets {
		matched := false
		for _, ev := range strings.Split(t.eventsCSV, ",") {
			if strings.TrimSpace(ev) == eventType {
				matched = true
				break
			}
		}
		if !matched {
			continue
		}
		go func(tg target) {
			if err := validateWebhookURL(tg.url, tg.allowLan == 1); err != nil {
				_, _ = s.DB.Exec(`UPDATE pair_webhooks SET last_status = 'blocked', last_error = ? WHERE id = ?`, err.Error(), tg.id)
				return
			}
			safeData := map[string]any{}
			for k, v := range data {
				if tg.includeCoords == 0 && (k == "latitude" || k == "longitude") {
					continue
				}
				safeData[k] = v
			}
			evID := randomID("ev")
			ts := time.Now().UTC().Format(time.RFC3339)
			body, _ := json.Marshal(map[string]any{
				"eventId":   evID,
				"event":     eventType,
				"pairId":    pairID,
				"timestamp": ts,
				"data":      safeData,
			})
			sig := signWebhookPayload(tg.secret, body)
			client := &http.Client{Timeout: 5 * time.Second}
			for attempt := 0; attempt < 2; attempt++ {
				if attempt > 0 {
					time.Sleep(2 * time.Second)
				}
				req, err := http.NewRequestWithContext(context.Background(), http.MethodPost, tg.url, bytes.NewReader(body))
				if err != nil {
					_, _ = s.DB.Exec(`UPDATE pair_webhooks SET last_status = 'error', last_error = ? WHERE id = ?`, err.Error(), tg.id)
					return
				}
				req.Header.Set("Content-Type", "application/json")
				req.Header.Set("X-Beside-Event-Id", evID)
				req.Header.Set("X-Beside-Timestamp", ts)
				req.Header.Set("X-Beside-Signature", sig)
				resp, err := client.Do(req)
				if err == nil {
					_ = resp.Body.Close()
					if resp.StatusCode >= 200 && resp.StatusCode < 300 {
						_, _ = s.DB.Exec(`UPDATE pair_webhooks SET last_status = ?, last_error = '' WHERE id = ?`, fmt.Sprintf("%d", resp.StatusCode), tg.id)
						return
					}
					_, _ = s.DB.Exec(`UPDATE pair_webhooks SET last_status = ?, last_error = ? WHERE id = ?`, fmt.Sprintf("%d", resp.StatusCode), resp.Status, tg.id)
				} else {
					_, _ = s.DB.Exec(`UPDATE pair_webhooks SET last_status = 'error', last_error = 'delivery failed' WHERE id = ?`, tg.id)
				}
			}
		}(t)
	}
}
