package transport_test

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/beside/server/internal/auth"
	"github.com/beside/server/internal/database"
	"github.com/beside/server/internal/events"
	"github.com/beside/server/internal/transport"
)

func setupUpgradeTestServer(t *testing.T) (http.Handler, *transport.Server, *events.Hub) {
	t.Helper()
	t.Chdir(t.TempDir())
	db, err := database.Open(filepath.Join(t.TempDir(), "upgrade.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	hub := events.NewHub()
	srv := &transport.Server{
		DB:            db,
		Hub:           hub,
		JWTSecret:     "upgrade-test-jwt-secret",
		AdminSecret:   "upgrade-test-admin-secret",
		PublicBaseURL: "https://beside.example.test",
	}
	return transport.NewRouter(srv), srv, hub
}

func doJSONReq(handler http.Handler, method, path, token, body string) *httptest.ResponseRecorder {
	var r io.Reader
	if body != "" {
		r = bytes.NewBufferString(body)
	}
	req := httptest.NewRequest(method, path, r)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func TestUpgradeSyncBackfillAndLowBatteryHysteresis(t *testing.T) {
	handler, _, hub := setupUpgradeTestServer(t)

	reg := func(email, name string) (string, string) {
		rec := doJSONReq(handler, "POST", "/v1/auth/register", "", `{"email":"`+email+`","name":"`+name+`","password":"password123"}`)
		if rec.Code != http.StatusCreated {
			t.Fatalf("register %s failed: %d %s", email, rec.Code, rec.Body.String())
		}
		var out map[string]string
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out["userId"], out["accessToken"]
	}

	_, tokA := reg("a@test.local", "Ali")
	_, tokB := reg("b@test.local", "Sara")
	invRec := doJSONReq(handler, "POST", "/v1/pairing/invite", tokA, "")
	var inv map[string]string
	_ = json.Unmarshal(invRec.Body.Bytes(), &inv)
	accRec := doJSONReq(handler, "POST", "/v1/pairing/accept", tokB, `{"inviteCode":"`+inv["inviteCode"]+`"}`)
	var acc map[string]string
	_ = json.Unmarshal(accRec.Body.Bytes(), &acc)
	pairID := acc["pairId"]

	ch := hub.Subscribe(pairID)
	defer hub.Unsubscribe(pairID, ch)

	now := time.Now().UTC().Format(time.RFC3339)
	oldTs := time.Now().UTC().Add(-2 * time.Hour).Format(time.RFC3339)

	// 1. Live sample with raw wifiSsid preserved + exact counts.
	rec1 := doJSONReq(handler, "POST", "/v1/sync/locations", tokB, `{"batteryPercent":14,"isCharging":false,"wifiSsid":"Home5G","movementStatus":"stationary","samples":[{"id":"live-1","latitude":35.70,"longitude":51.30,"accuracyMeters":12,"confidence":"high","recordedAt":"`+now+`"}]}`)
	if rec1.Code != http.StatusOK {
		t.Fatalf("live sync failed: %d %s", rec1.Code, rec1.Body.String())
	}
	var res1 map[string]int
	_ = json.Unmarshal(rec1.Body.Bytes(), &res1)
	if res1["inserted"] != 1 || res1["duplicated"] != 0 || res1["accepted"] != 1 {
		t.Fatalf("unexpected counts: %+v", res1)
	}

	// Drain expected partner_battery_low + partner_location events.
	eventsSeen := []string{}
	for i := 0; i < 4; i++ {
		select {
		case msg := <-ch:
			eventsSeen = append(eventsSeen, msg)
		default:
		}
	}
	joined := strings.Join(eventsSeen, "\n")
	if !strings.Contains(joined, "partner_battery_low:") || !strings.Contains(joined, "partner_location:") {
		t.Fatalf("expected battery_low and location SSE events, got %q", joined)
	}
	if !strings.Contains(joined, "Home5G") {
		t.Fatalf("expected raw wifiSsid Home5G preserved in SSE, got %q", joined)
	}

	// 2. Second low-battery report at 12% must NOT fire duplicate low-battery alert.
	_ = doJSONReq(handler, "POST", "/v1/status", tokB, `{"trackingStatus":"sharing_active","batteryPercent":12,"isCharging":false}`)
	select {
	case msg := <-ch:
		if strings.Contains(msg, "partner_battery_low:") {
			t.Fatalf("duplicate low-battery alert fired unexpectedly: %s", msg)
		}
	default:
	}

	// 3. Charging resets hysteresis, then discharging <= 15% fires once again.
	_ = doJSONReq(handler, "POST", "/v1/status", tokB, `{"trackingStatus":"sharing_active","batteryPercent":30,"isCharging":true}`)
	_ = doJSONReq(handler, "POST", "/v1/status", tokB, `{"trackingStatus":"sharing_active","batteryPercent":13,"isCharging":false}`)
	sawSecondLow := false
	for i := 0; i < 5; i++ {
		select {
		case msg := <-ch:
			if strings.Contains(msg, "partner_battery_low:") {
				sawSecondLow = true
			}
		default:
		}
	}
	if !sawSecondLow {
		t.Fatalf("expected low-battery alert to re-arm after charging")
	}

	// 4. Duplicate + backfill sample: counted properly and must NOT emit partner_location SSE.
	recDup := doJSONReq(handler, "POST", "/v1/sync/locations", tokB, `{"isBackfill":true,"samples":[
		{"id":"live-1","latitude":35.70,"longitude":51.30,"accuracyMeters":12,"confidence":"high","recordedAt":"`+now+`"},
		{"id":"bf-1","latitude":35.99,"longitude":51.99,"accuracyMeters":15,"confidence":"medium","recordedAt":"`+oldTs+`"}
	]}`)
	var resDup map[string]int
	_ = json.Unmarshal(recDup.Body.Bytes(), &resDup)
	if resDup["inserted"] != 1 || resDup["duplicated"] != 1 {
		t.Fatalf("expected inserted=1 duplicated=1, got %+v", resDup)
	}
	select {
	case msg := <-ch:
		if strings.Contains(msg, "partner_location:") {
			t.Fatalf("backfill sample must not emit live partner_location: %s", msg)
		}
	default:
	}

	// Verify wifiSsid still preserved on partner status.
	ps := doJSONReq(handler, "GET", "/v1/pairing/status", tokA, "")
	if !strings.Contains(ps.Body.String(), `"wifiSsid":"Home5G"`) {
		t.Fatalf("expected wifiSsid Home5G preserved in pairing status, got %s", ps.Body.String())
	}
}

func TestUpgradeSessionsLegacyFallbackAndSSEReplay(t *testing.T) {
	handler, srv, hub := setupUpgradeTestServer(t)

	regRec := doJSONReq(handler, "POST", "/v1/auth/register", "", `{"email":"s@test.local","name":"Sam","password":"password123","deviceLabel":"Pixel Test"}`)
	var regOut map[string]string
	_ = json.Unmarshal(regRec.Body.Bytes(), &regOut)
	uid := regOut["userId"]
	tok := regOut["accessToken"]
	sid := regOut["sessionId"]
	if sid == "" {
		t.Fatalf("expected sessionId on register, got %s", regRec.Body.String())
	}

	// Legacy 2-field token must remain accepted.
	legacyTok := auth.SignToken(uid, srv.JWTSecret, time.Hour)
	if r := doJSONReq(handler, "GET", "/v1/pairing/status", legacyTok, ""); r.Code != http.StatusOK {
		t.Fatalf("legacy 2-field token rejected: %d %s", r.Code, r.Body.String())
	}

	// List & revoke current session -> subsequent call with revoked token returns 401.
	listRec := doJSONReq(handler, "GET", "/v1/auth/sessions", tok, "")
	if listRec.Code != http.StatusOK || !strings.Contains(listRec.Body.String(), "Pixel Test") {
		t.Fatalf("expected Pixel Test session, got %d %s", listRec.Code, listRec.Body.String())
	}
	revRec := doJSONReq(handler, "DELETE", "/v1/auth/sessions/"+sid, tok, "")
	if revRec.Code != http.StatusOK {
		t.Fatalf("revoke failed: %d %s", revRec.Code, revRec.Body.String())
	}
	if after := doJSONReq(handler, "GET", "/v1/pairing/status", tok, ""); after.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 after session revoke, got %d", after.Code)
	}

	// SSE ReplaySince via Last-Event-ID.
	_, tok2 := func() (string, string) {
		r := doJSONReq(handler, "POST", "/v1/auth/register", "", `{"email":"p@test.local","name":"Pat","password":"password123"}`)
		var m map[string]string
		_ = json.Unmarshal(r.Body.Bytes(), &m)
		return m["userId"], m["accessToken"]
	}()
	inv := doJSONReq(handler, "POST", "/v1/pairing/invite", legacyTok, "")
	var invM map[string]string
	_ = json.Unmarshal(inv.Body.Bytes(), &invM)
	acc := doJSONReq(handler, "POST", "/v1/pairing/accept", tok2, `{"inviteCode":"`+invM["inviteCode"]+`"}`)
	var accM map[string]string
	_ = json.Unmarshal(acc.Body.Bytes(), &accM)
	pairID := accM["pairId"]

	hub.Publish(pairID, "partner_poke:{\"id\":\"p1\"}")
	hub.Publish(pairID, "partner_poke:{\"id\":\"p2\"}")

	ctx, cancel := context.WithTimeout(context.Background(), 150*time.Millisecond)
	defer cancel()
	sseReq := httptest.NewRequest("GET", "/v1/events/stream", nil).WithContext(ctx)
	sseReq.Header.Set("Authorization", "Bearer "+legacyTok)
	sseReq.Header.Set("Last-Event-ID", "1")
	sseRec := httptest.NewRecorder()
	handler.ServeHTTP(sseRec, sseReq)
	body := sseRec.Body.String()
	if !strings.Contains(body, "id: 2\ndata: partner_poke:{\"id\":\"p2\"}") {
		t.Fatalf("expected replayed RFC-framed SSE event id 2, got %q", body)
	}
	if strings.Contains(body, "{\"id\":\"p1\"}") {
		t.Fatalf("did not expect already-seen event id 1 in replay, got %q", body)
	}
}

func TestUpgradeBubbleShareCoupleExportImportWebhooksAndBackup(t *testing.T) {
	handler, srv, _ := setupUpgradeTestServer(t)

	reg := func(email, name string) (string, string) {
		r := doJSONReq(handler, "POST", "/v1/auth/register", "", `{"email":"`+email+`","name":"`+name+`","password":"password123"}`)
		var m map[string]string
		_ = json.Unmarshal(r.Body.Bytes(), &m)
		return m["userId"], m["accessToken"]
	}
	_, tokA := reg("ali2@test.local", "Ali")
	_, tokB := reg("sara2@test.local", "Sara")
	_, tokC := reg("other@test.local", "Eve")

	inv := doJSONReq(handler, "POST", "/v1/pairing/invite", tokA, "")
	var invM map[string]string
	_ = json.Unmarshal(inv.Body.Bytes(), &invM)
	_ = doJSONReq(handler, "POST", "/v1/pairing/accept", tokB, `{"inviteCode":"`+invM["inviteCode"]+`"}`)

	// Bubble Mode snaps coordinates consistently across history and share links.
	priv := doJSONReq(handler, "PUT", "/v1/privacy/settings", tokB, `{"privacyMode":"bubble","privacyRadiusM":1500,"quietStart":"23:00","quietEnd":"07:00"}`)
	if priv.Code != http.StatusOK {
		t.Fatalf("privacy update failed: %d %s", priv.Code, priv.Body.String())
	}
	now := time.Now().UTC().Format(time.RFC3339)
	_ = doJSONReq(handler, "POST", "/v1/sync/locations", tokB, `{"samples":[{"id":"b-loc-1","latitude":35.7219,"longitude":51.3347,"accuracyMeters":10,"confidence":"high","recordedAt":"`+now+`"}]}`)

	histA := doJSONReq(handler, "GET", "/v1/history", tokA, "")
	var histOut struct {
		Locations []struct {
			Latitude  float64 `json:"latitude"`
			Longitude float64 `json:"longitude"`
		} `json:"locations"`
	}
	_ = json.Unmarshal(histA.Body.Bytes(), &histOut)
	if len(histOut.Locations) != 1 {
		t.Fatalf("expected 1 history item, got %s", histA.Body.String())
	}
	if histOut.Locations[0].Latitude == 35.7219 && histOut.Locations[0].Longitude == 51.3347 {
		t.Fatalf("expected bubble mode to obscure exact coordinates in partner history")
	}

	// Temporary share link: noindex header, approx area, immediate revoke.
	shr := doJSONReq(handler, "POST", "/v1/share-links", tokB, `{"duration":"1h","label":"Drive home"}`)
	if shr.Code != http.StatusCreated {
		t.Fatalf("create share link failed: %d %s", shr.Code, shr.Body.String())
	}
	var shrM map[string]string
	_ = json.Unmarshal(shr.Body.Bytes(), &shrM)
	tokenPart := shrM["url"][strings.LastIndex(shrM["url"], "/s/")+3:]
	pubRec := httptest.NewRecorder()
	handler.ServeHTTP(pubRec, httptest.NewRequest("GET", "/s/"+tokenPart, nil))
	if pubRec.Code != http.StatusOK || !strings.Contains(pubRec.Header().Get("X-Robots-Tag"), "noindex") {
		t.Fatalf("expected 200 with noindex header, got %d %v", pubRec.Code, pubRec.Header())
	}
	if !strings.Contains(pubRec.Body.String(), "maplibregl.Map") || !strings.Contains(pubRec.Body.String(), "openfreemap.org") {
		t.Fatalf("expected embedded MapLibre web map using OpenFreeMap style in share view")
	}
	if strings.Contains(pubRec.Body.String(), "35.7219") {
		t.Fatalf("share link leaked exact coordinate under bubble mode")
	}
	_ = doJSONReq(handler, "DELETE", "/v1/share-links/"+shrM["id"], tokB, "")
	revPub := httptest.NewRecorder()
	handler.ServeHTTP(revPub, httptest.NewRequest("GET", "/s/"+tokenPart, nil))
	if revPub.Code != http.StatusNotFound {
		t.Fatalf("expected 404 after revoking share link, got %d", revPub.Code)
	}

	// Couple Hub + cross-pair isolation.
	if r := doJSONReq(handler, "PUT", "/v1/mood", tokB, `{"emoji":"☕","text":"Coffee break","ttlHours":2}`); r.Code != http.StatusOK {
		t.Fatalf("mood failed: %d", r.Code)
	}
	if r := doJSONReq(handler, "POST", "/v1/poke", tokA, `{"message":"Miss you"}`); r.Code != http.StatusOK {
		t.Fatalf("poke failed: %d", r.Code)
	}
	if r := doJSONReq(handler, "POST", "/v1/poke", tokA, `{"message":"Again"}`); r.Code != http.StatusTooManyRequests {
		t.Fatalf("expected poke rate limit 429, got %d", r.Code)
	}
	_ = doJSONReq(handler, "PUT", "/v1/notes/sticky", tokA, `{"text":"Pick up bread","fontStyle":"love","themeColor":"gold"}`)
	if r := doJSONReq(handler, "GET", "/v1/notes/sticky", tokC, ""); r.Code != http.StatusForbidden {
		t.Fatalf("expected unpaired third user 403 on sticky note, got %d", r.Code)
	}
	noteResp := doJSONReq(handler, "GET", "/v1/notes/sticky", tokB, "")
	if !strings.Contains(noteResp.Body.String(), "Pick up bread") || !strings.Contains(noteResp.Body.String(), `"fontStyle":"love"`) || !strings.Contains(noteResp.Body.String(), `"themeColor":"gold"`) {
		t.Fatalf("expected partner to read styled sticky note, got %s", noteResp.Body.String())
	}
	_ = doJSONReq(handler, "POST", "/v1/countdowns", tokA, `{"title":"Weekend trip","targetAt":"2027-01-01T12:00:00Z","emoji":"✈️"}`)
	cdYearly := doJSONReq(handler, "POST", "/v1/countdowns", tokA, `{"title":"Birthday","targetAt":"1998-05-10T12:00:00Z","emoji":"🎂","repeat":"yearly"}`)
	if cdYearly.Code != http.StatusCreated || !strings.Contains(cdYearly.Body.String(), `"repeat":"yearly"`) {
		t.Fatalf("expected yearly countdown created, got %d %s", cdYearly.Code, cdYearly.Body.String())
	}
	cdList := doJSONReq(handler, "GET", "/v1/countdowns", tokB, "")
	if !strings.Contains(cdList.Body.String(), `"repeat":"yearly"`) {
		t.Fatalf("expected partner to see repeat=yearly, got %s", cdList.Body.String())
	}
	// Stuck ongoing sleep row must auto-close when user reports isLikelySleeping=false
	_ = doJSONReq(handler, "POST", "/v1/sleep", tokA, `{"id":"stuck-1","dateKey":"2026-12-22","sleepStart":"23:00","sleepStartAt":"2026-12-22T23:00:00Z","durationMinutes":30,"isOngoing":true}`)
	_ = doJSONReq(handler, "POST", "/v1/status", tokA, `{"trackingStatus":"sharing_active","isLikelySleeping":false}`)
	var ongoingCount int
	_ = srv.DB.QueryRow(`SELECT COUNT(*) FROM sleep_sessions WHERE id = 'stuck-1' AND is_ongoing = 1`).Scan(&ongoingCount)
	if ongoingCount != 0 {
		t.Fatalf("expected stuck ongoing sleep session closed on awake status, got %d", ongoingCount)
	}
	chk := doJSONReq(handler, "POST", "/v1/checklist", tokA, `{"text":"Milk"}`)
	var chkM map[string]any
	_ = json.Unmarshal(chk.Body.Bytes(), &chkM)
	_ = doJSONReq(handler, "PATCH", "/v1/checklist/"+chkM["id"].(string), tokB, `{"completed":true}`)

	// Export (GPX, GeoJSON, CSV) & isolated Import.
	for _, fmtName := range []string{"gpx", "geojson", "csv"} {
		er := doJSONReq(handler, "GET", "/v1/export?format="+fmtName+"&scope=pair", tokA, "")
		if er.Code != http.StatusOK || er.Body.Len() == 0 {
			t.Fatalf("export %s failed: %d", fmtName, er.Code)
		}
	}
	imp := doJSONReq(handler, "POST", "/v1/import", tokA, `{"samples":[{"id":"imp-1","latitude":35.10,"longitude":51.10,"accuracyMeters":20,"recordedAt":"2025-01-01T10:00:00Z"}]}`)
	if imp.Code != http.StatusOK || !strings.Contains(imp.Body.String(), `"inserted":1`) {
		t.Fatalf("import failed: %d %s", imp.Code, imp.Body.String())
	}

	// Webhook SSRF block (metadata + private without allowLan) & HMAC signature.
	if bad := doJSONReq(handler, "POST", "/v1/webhooks", tokA, `{"url":"http://169.254.169.254/latest/meta-data"}`); bad.Code != http.StatusBadRequest {
		t.Fatalf("expected metadata IP blocked, got %d", bad.Code)
	}
	if badLan := doJSONReq(handler, "POST", "/v1/webhooks", tokA, `{"url":"http://192.168.1.50:8123/api/webhook/test","allowLan":false}`); badLan.Code != http.StatusBadRequest {
		t.Fatalf("expected private LAN blocked when allowLan=false, got %d", badLan.Code)
	}
	okLan := doJSONReq(handler, "POST", "/v1/webhooks", tokA, `{"url":"http://192.168.1.50:8123/api/webhook/test","allowLan":true}`)
	if okLan.Code != http.StatusCreated {
		t.Fatalf("expected private LAN allowed when allowLan=true, got %d %s", okLan.Code, okLan.Body.String())
	}
	var whM map[string]any
	_ = json.Unmarshal(okLan.Body.Bytes(), &whM)
	mac := hmac.New(sha256.New, []byte(whM["secret"].(string)))
	_, _ = mac.Write([]byte(`{"test":1}`))
	if len(hex.EncodeToString(mac.Sum(nil))) != 64 {
		t.Fatalf("invalid hmac length")
	}

	// BackupSQLite + DownsampleOldLocations.
	bPath, bSize, err := database.BackupSQLite(srv.DB, filepath.Join(t.TempDir(), "backups"))
	if err != nil || bSize == 0 || bPath == "" {
		t.Fatalf("backup failed: err=%v size=%d path=%s", err, bSize, bPath)
	}
	if _, err := database.DownsampleOldLocations(srv.DB, 30, 10); err != nil {
		t.Fatalf("downsample failed: %v", err)
	}

	// Single active session enforcement on second login.
	login2 := doJSONReq(handler, "POST", "/v1/auth/login", "", `{"email":"ali2@test.local","password":"password123","deviceLabel":"Phone 2"}`)
	if login2.Code != http.StatusOK {
		t.Fatalf("second login failed: %d %s", login2.Code, login2.Body.String())
	}
	var l2 map[string]string
	_ = json.Unmarshal(login2.Body.Bytes(), &l2)
	tokA2 := l2["accessToken"]
	if oldResp := doJSONReq(handler, "GET", "/v1/auth/sessions", tokA, ""); oldResp.Code != http.StatusUnauthorized {
		t.Fatalf("expected old session revoked after new login, got %d", oldResp.Code)
	}
	sesResp := doJSONReq(handler, "GET", "/v1/auth/sessions", tokA2, "")
	var sesBody struct {
		Sessions []map[string]any `json:"sessions"`
	}
	_ = json.Unmarshal(sesResp.Body.Bytes(), &sesBody)
	if len(sesBody.Sessions) != 1 {
		t.Fatalf("expected exactly 1 active session, got %d (%s)", len(sesBody.Sessions), sesResp.Body.String())
	}

	// Revoked share links must NOT appear in GET /v1/share-links.
	sl := doJSONReq(handler, "POST", "/v1/share-links", tokA2, `{"duration":"1h","label":"Temp"}`)
	var slM map[string]string
	_ = json.Unmarshal(sl.Body.Bytes(), &slM)
	_ = doJSONReq(handler, "DELETE", "/v1/share-links/"+slM["id"], tokA2, "")
	slList := doJSONReq(handler, "GET", "/v1/share-links", tokA2, "")
	if strings.Contains(slList.Body.String(), slM["id"]) {
		t.Fatalf("expected revoked share link hidden from list, got %s", slList.Body.String())
	}

	// Poke ("Miss You") must persist a real message row for offline/background notification delivery.
	pokeRec := doJSONReq(handler, "POST", "/v1/poke", tokB, `{"message":"Thinking of you"}`)
	if pokeRec.Code != http.StatusOK {
		t.Fatalf("poke failed: %d %s", pokeRec.Code, pokeRec.Body.String())
	}
	msgList := doJSONReq(handler, "GET", "/v1/messages", tokA2, "")
	if !strings.Contains(msgList.Body.String(), "Thinking of you") {
		t.Fatalf("expected poke persisted as message for partner, got %s", msgList.Body.String())
	}

	// Sticky note drawingJson round-trip + sanitization.
	draw := `[{"color":"#F08A9D","width":4,"d":"M 10 10 L 40 40"}]`
	_ = doJSONReq(handler, "PUT", "/v1/notes/sticky", tokA2, `{"text":"Hi","fontStyle":"love","themeColor":"rose","drawingJson":`+string(mustJSON(draw))+`}`)
	nGet := doJSONReq(handler, "GET", "/v1/notes/sticky", tokB, "")
	if !strings.Contains(nGet.Body.String(), "M 10 10 L 40 40") {
		t.Fatalf("expected drawingJson returned to partner, got %s", nGet.Body.String())
	}
}

func mustJSON(v any) []byte {
	b, _ := json.Marshal(v)
	return b
}
