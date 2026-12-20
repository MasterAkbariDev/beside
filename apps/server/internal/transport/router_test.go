package transport_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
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
