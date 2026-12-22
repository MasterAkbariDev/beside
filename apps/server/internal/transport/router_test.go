package transport_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/beside/server/internal/database"
	"github.com/beside/server/internal/events"
	"github.com/beside/server/internal/transport"
)

func TestHealthAuthPairingAndVersion(t *testing.T) {
	db, err := database.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	handler := transport.NewRouter(&transport.Server{
		DB:          db,
		Hub:         events.NewHub(),
		JWTSecret:   "test-secret",
		AdminSecret: "admin-secret",
	})

	// 1. Health
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest("GET", "/health", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}

	// 2. Register two users & pair them
	reg := func(email, name string) string {
		body, _ := json.Marshal(map[string]string{"email": email, "name": name, "password": "secret"})
		r := httptest.NewRecorder()
		handler.ServeHTTP(r, httptest.NewRequest("POST", "/v1/auth/register", bytes.NewReader(body)))
		if r.Code != http.StatusCreated {
			t.Fatalf("register %s failed: %d", email, r.Code)
		}
		var out map[string]string
		_ = json.Unmarshal(r.Body.Bytes(), &out)
		return out["accessToken"]
	}

	tokA := reg("ali@example.com", "Ali")
	tokB := reg("sara@example.com", "Sara")

	invReq := httptest.NewRequest("POST", "/v1/pairing/invite", nil)
	invReq.Header.Set("Authorization", "Bearer "+tokA)
	invRec := httptest.NewRecorder()
	handler.ServeHTTP(invRec, invReq)
	var invOut map[string]string
	_ = json.Unmarshal(invRec.Body.Bytes(), &invOut)

	accBody, _ := json.Marshal(map[string]string{"inviteCode": invOut["inviteCode"]})
	accReq := httptest.NewRequest("POST", "/v1/pairing/accept", bytes.NewReader(accBody))
	accReq.Header.Set("Authorization", "Bearer "+tokB)
	accRec := httptest.NewRecorder()
	handler.ServeHTTP(accRec, accReq)
	if accRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on accept, got %d", accRec.Code)
	}

	// Legacy background sync must not expose an app name without a live viewer.
	syncBody := `{"batteryPercent":50,"isPhoneActive":true,"currentAppName":"Telegram","samples":[{"id":"test-location","latitude":35.7,"longitude":51.4,"accuracyMeters":20,"confidence":"high","recordedAt":"2026-01-01T12:00:00Z"}]}`
	syncReq := httptest.NewRequest("POST", "/v1/sync/locations", bytes.NewBufferString(syncBody))
	syncReq.Header.Set("Authorization", "Bearer "+tokB)
	syncRec := httptest.NewRecorder()
	handler.ServeHTTP(syncRec, syncReq)
	if syncRec.Code != http.StatusOK {
		t.Fatalf("sync failed: %d", syncRec.Code)
	}
	checkApp := func(want string) {
		t.Helper()
		req := httptest.NewRequest("GET", "/v1/pairing/status", nil)
		req.Header.Set("Authorization", "Bearer "+tokA)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		var result struct {
			Partner struct {
				CurrentAppName string `json:"currentAppName"`
			} `json:"partner"`
		}
		if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &result) != nil || result.Partner.CurrentAppName != want {
			t.Fatalf("expected active app %q, got %s", want, rec.Body.String())
		}
	}
	checkApp("")
	call := func(method, path, token, body string, want int) {
		t.Helper()
		req := httptest.NewRequest(method, path, bytes.NewBufferString(body))
		req.Header.Set("Authorization", "Bearer "+token)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != want {
			t.Fatalf("%s %s: expected %d, got %d: %s", method, path, want, rec.Code, rec.Body.String())
		}
	}
	call("POST", "/v1/active-app", tokB, `{"name":"Telegram"}`, http.StatusNoContent)
	checkApp("")
	call("POST", "/v1/partner-view", tokA, `{"sessionId":"view-1"}`, http.StatusOK)
	viewReq := httptest.NewRequest("GET", "/v1/partner-view", nil)
	viewReq.Header.Set("Authorization", "Bearer "+tokB)
	viewRec := httptest.NewRecorder()
	handler.ServeHTTP(viewRec, viewReq)
	var view struct {
		Active bool `json:"active"`
	}
	if viewRec.Code != http.StatusOK || json.Unmarshal(viewRec.Body.Bytes(), &view) != nil || !view.Active {
		t.Fatalf("expected active partner view, got %s", viewRec.Body.String())
	}
	call("POST", "/v1/active-app", tokB, `{"name":"Telegram"}`, http.StatusNoContent)
	checkApp("Telegram")
	call("DELETE", "/v1/partner-view", tokA, `{"sessionId":"view-1"}`, http.StatusOK)
	checkApp("")
	statusReq := httptest.NewRequest("POST", "/v1/status", bytes.NewBufferString(`{"trackingStatus":"sharing_active","currentAppName":""}`))
	statusReq.Header.Set("Authorization", "Bearer "+tokB)
	statusRec := httptest.NewRecorder()
	handler.ServeHTTP(statusRec, statusReq)
	if statusRec.Code != http.StatusOK {
		t.Fatalf("status update failed: %d", statusRec.Code)
	}
	checkApp("")

	// 3. App version endpoint
	verRec := httptest.NewRecorder()
	handler.ServeHTTP(verRec, httptest.NewRequest("GET", "/v1/app/version", nil))
	if verRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on version, got %d", verRec.Code)
	}
}

func TestLocationValidationOrderingMovementAndSleepIntegrity(t *testing.T) {
	db, err := database.Open(filepath.Join(t.TempDir(), "integrity.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	handler := transport.NewRouter(&transport.Server{
		DB:          db,
		Hub:         events.NewHub(),
		JWTSecret:   "test-secret",
		AdminSecret: "admin-secret",
	})

	reg := func(email, name string) (string, string) {
		body, _ := json.Marshal(map[string]string{"email": email, "name": name, "password": "password123"})
		r := httptest.NewRecorder()
		handler.ServeHTTP(r, httptest.NewRequest("POST", "/v1/auth/register", bytes.NewReader(body)))
		if r.Code != http.StatusCreated {
			t.Fatalf("register %s failed: %d %s", email, r.Code, r.Body.String())
		}
		var out map[string]string
		_ = json.Unmarshal(r.Body.Bytes(), &out)
		return out["userId"], out["accessToken"]
	}

	_, tokA := reg("a@example.com", "Ali")
	uidB, tokB := reg("b@example.com", "Sara")
	_, tokC := reg("c@example.com", "Third")

	invReq := httptest.NewRequest("POST", "/v1/pairing/invite", nil)
	invReq.Header.Set("Authorization", "Bearer "+tokA)
	invRec := httptest.NewRecorder()
	handler.ServeHTTP(invRec, invReq)
	var inv map[string]string
	_ = json.Unmarshal(invRec.Body.Bytes(), &inv)

	accBody, _ := json.Marshal(map[string]string{"inviteCode": inv["inviteCode"]})
	accReq := httptest.NewRequest("POST", "/v1/pairing/accept", bytes.NewReader(accBody))
	accReq.Header.Set("Authorization", "Bearer "+tokB)
	accRec := httptest.NewRecorder()
	handler.ServeHTTP(accRec, accReq)
	var accOut map[string]string
	_ = json.Unmarshal(accRec.Body.Bytes(), &accOut)
	if accRec.Code != http.StatusOK || accOut["pairId"] == "" {
		t.Fatalf("expected pairId on accept, got %d %s", accRec.Code, accRec.Body.String())
	}

	// Already paired user cannot accept another invite.
	invCReq := httptest.NewRequest("POST", "/v1/pairing/invite", nil)
	invCReq.Header.Set("Authorization", "Bearer "+tokC)
	invCRec := httptest.NewRecorder()
	handler.ServeHTTP(invCRec, invCReq)
	var invC map[string]string
	_ = json.Unmarshal(invCRec.Body.Bytes(), &invC)
	dupAccBody, _ := json.Marshal(map[string]string{"inviteCode": invC["inviteCode"]})
	dupAccReq := httptest.NewRequest("POST", "/v1/pairing/accept", bytes.NewReader(dupAccBody))
	dupAccReq.Header.Set("Authorization", "Bearer "+tokB)
	dupAccRec := httptest.NewRecorder()
	handler.ServeHTTP(dupAccRec, dupAccReq)
	if dupAccRec.Code != http.StatusConflict {
		t.Fatalf("expected 409 for already paired user, got %d", dupAccRec.Code)
	}

	// Reject invalid coordinates.
	badSync := `{"samples":[{"id":"bad","latitude":999,"longitude":51.4,"accuracyMeters":10,"confidence":"high","recordedAt":"2026-01-01T12:00:00Z"}]}`
	badReq := httptest.NewRequest("POST", "/v1/sync/locations", bytes.NewBufferString(badSync))
	badReq.Header.Set("Authorization", "Bearer "+tokB)
	badRec := httptest.NewRecorder()
	handler.ServeHTTP(badRec, badReq)
	if badRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid coord, got %d %s", badRec.Code, badRec.Body.String())
	}

	// Mixed ISO formats sort by parsed time DESC, not lexicographically.
	mixedSync := `{"batteryPercent":80,"movementStatus":"walking","wifiSsid":"HomeWiFi","samples":[
		{"id":"old-z","latitude":35.70,"longitude":51.30,"accuracyMeters":10,"confidence":"high","recordedAt":"2026-01-01T12:00:00Z"},
		{"id":"new-offset","latitude":35.71,"longitude":51.31,"accuracyMeters":10,"confidence":"high","recordedAt":"2026-01-01T15:35:00+03:30"}
	]}`
	mixReq := httptest.NewRequest("POST", "/v1/sync/locations", bytes.NewBufferString(mixedSync))
	mixReq.Header.Set("Authorization", "Bearer "+tokB)
	mixRec := httptest.NewRecorder()
	handler.ServeHTTP(mixRec, mixReq)
	if mixRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for mixed sync, got %d %s", mixRec.Code, mixRec.Body.String())
	}
	histReq := httptest.NewRequest("GET", "/v1/history", nil)
	histReq.Header.Set("Authorization", "Bearer "+tokA)
	histRec := httptest.NewRecorder()
	handler.ServeHTTP(histRec, histReq)
	var hist struct {
		Locations []struct {
			ID string `json:"id"`
		} `json:"locations"`
	}
	if err := json.Unmarshal(histRec.Body.Bytes(), &hist); err != nil || len(hist.Locations) != 2 || hist.Locations[0].ID != "new-offset" {
		t.Fatalf("expected new-offset first, got %s", histRec.Body.String())
	}

	// Omitting wifiSsid on status update must preserve it, and stale location expires movementStatus to unknown.
	stReq := httptest.NewRequest("POST", "/v1/status", bytes.NewBufferString(`{"trackingStatus":"sharing_active","batteryPercent":75}`))
	stReq.Header.Set("Authorization", "Bearer "+tokB)
	stRec := httptest.NewRecorder()
	handler.ServeHTTP(stRec, stReq)
	if stRec.Code != http.StatusOK {
		t.Fatalf("status update failed: %d", stRec.Code)
	}
	psReq := httptest.NewRequest("GET", "/v1/pairing/status", nil)
	psReq.Header.Set("Authorization", "Bearer "+tokA)
	psRec := httptest.NewRecorder()
	handler.ServeHTTP(psRec, psReq)
	var ps struct {
		IsPaired bool `json:"isPaired"`
		Partner  struct {
			WifiSsid       string `json:"wifiSsid"`
			MovementStatus string `json:"movementStatus"`
			LastLocationAt string `json:"lastLocationAt"`
		} `json:"partner"`
	}
	if err := json.Unmarshal(psRec.Body.Bytes(), &ps); err != nil || !ps.IsPaired {
		t.Fatalf("expected paired status, got %s", psRec.Body.String())
	}
	if ps.Partner.WifiSsid != "HomeWiFi" {
		t.Fatalf("expected HomeWiFi preserved, got %q", ps.Partner.WifiSsid)
	}
	if ps.Partner.MovementStatus != "unknown" {
		t.Fatalf("expected stale movementStatus expired to unknown, got %q", ps.Partner.MovementStatus)
	}
	if ps.Partner.LastLocationAt == "" {
		t.Fatalf("expected lastLocationAt populated, got empty")
	}

	// Sleep upsert must not overwrite users.sleep_started_at with "HH:mm" and preserves multiple sessions.
	sleep1 := `{"id":"sleep-` + uidB + `-1","dateKey":"2026-01-02","sleepStart":"00:30","wakeTime":"06:30","sleepStartAt":"2026-01-01T21:00:00Z","wakeAt":"2026-01-02T03:00:00Z","durationMinutes":360,"isOngoing":false,"confidenceNote":"est"}`
	sleep2 := `{"id":"sleep-` + uidB + `-2","dateKey":"2026-01-02","sleepStart":"14:00","wakeTime":"","durationMinutes":60,"isOngoing":true,"confidenceNote":"est"}`
	for _, body := range []string{sleep1, sleep2} {
		req := httptest.NewRequest("POST", "/v1/sleep", bytes.NewBufferString(body))
		req.Header.Set("Authorization", "Bearer "+tokB)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("sleep upsert failed: %d %s", rec.Code, rec.Body.String())
		}
	}
	var storedSleepStart string
	_ = db.QueryRow(`SELECT sleep_started_at FROM users WHERE id = ?`, uidB).Scan(&storedSleepStart)
	if storedSleepStart == "14:00" {
		t.Fatalf("users.sleep_started_at was corrupted with HH:mm value %q", storedSleepStart)
	}
	listSleepReq := httptest.NewRequest("GET", "/v1/sleep", nil)
	listSleepReq.Header.Set("Authorization", "Bearer "+tokA)
	listSleepRec := httptest.NewRecorder()
	handler.ServeHTTP(listSleepRec, listSleepReq)
	var listOut struct {
		Sessions []map[string]any `json:"sessions"`
	}
	if err := json.Unmarshal(listSleepRec.Body.Bytes(), &listOut); err != nil || len(listOut.Sessions) != 2 {
		t.Fatalf("expected 2 distinct sleep sessions, got %s", listSleepRec.Body.String())
	}

	// Unpair deletes sleep_sessions too.
	unpReq := httptest.NewRequest("DELETE", "/v1/pairing", nil)
	unpReq.Header.Set("Authorization", "Bearer "+tokA)
	unpRec := httptest.NewRecorder()
	handler.ServeHTTP(unpRec, unpReq)
	if unpRec.Code != http.StatusOK {
		t.Fatalf("unpair failed: %d", unpRec.Code)
	}
	var remain int
	_ = db.QueryRow(`SELECT COUNT(*) FROM sleep_sessions`).Scan(&remain)
	if remain != 0 {
		t.Fatalf("expected 0 sleep_sessions after unpair, got %d", remain)
	}
}

func TestLandingPageServed(t *testing.T) {
	db, err := database.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	webDir := t.TempDir()
	const marker = "<!doctype html><html><body>Beside Landing</body></html>"
	if err := os.WriteFile(filepath.Join(webDir, "index.html"), []byte(marker), 0o600); err != nil {
		t.Fatalf("write index.html: %v", err)
	}
	t.Setenv("WEB_DIST_DIR", webDir)

	handler := transport.NewRouter(&transport.Server{
		DB:          db,
		Hub:         events.NewHub(),
		JWTSecret:   "test-secret",
		AdminSecret: "admin-secret",
	})

	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for landing page, got %d", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), "Beside Landing") {
		t.Fatalf("expected landing page HTML, got %q", rec.Body.String())
	}

	// Non-root unknown path must not serve landing HTML.
	miss := httptest.NewRecorder()
	handler.ServeHTTP(miss, httptest.NewRequest("GET", "/does-not-exist", nil))
	if miss.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for unknown path, got %d", miss.Code)
	}
}
