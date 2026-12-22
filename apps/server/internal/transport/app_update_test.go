package transport_test

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/beside/server/internal/database"
	"github.com/beside/server/internal/events"
	"github.com/beside/server/internal/transport"
)

func TestAppUpdateBroadcastAndRangeDownload(t *testing.T) {
	t.Chdir(t.TempDir())
	if err := os.MkdirAll("downloads", 0o755); err != nil {
		t.Fatal(err)
	}
	apkBytes := []byte("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ")
	if err := os.WriteFile(filepath.Join("downloads", "beside-latest.apk"), apkBytes, 0o644); err != nil {
		t.Fatal(err)
	}

	db, err := database.Open(filepath.Join(t.TempDir(), "upd.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	hub := events.NewHub()
	srv := &transport.Server{
		DB:            db,
		Hub:           hub,
		JWTSecret:     "test-jwt-secret-strong",
		AdminSecret:   "test-admin-secret-strong",
		PublicBaseURL: "https://beside.example.test",
	}
	handler := transport.NewRouter(srv)

	// Login as admin.
	loginRec := httptest.NewRecorder()
	handler.ServeHTTP(loginRec, httptest.NewRequest("POST", "/admin/api/login", bytes.NewBufferString(`{"secret":"test-admin-secret-strong"}`)))
	if loginRec.Code != http.StatusOK {
		t.Fatalf("admin login failed: %d", loginRec.Code)
	}
	cookie := loginRec.Result().Cookies()[0]

	// Subscribe to global updates SSE channel directly via hub to assert instant broadcast.
	ch := hub.Subscribe("__updates__")
	defer hub.Unsubscribe("__updates__", ch)

	// Publish silent version (notifyUsers=false) -> must NOT broadcast.
	silentReq := httptest.NewRequest("POST", "/admin/api/versions", bytes.NewBufferString(`{"version":"1.0.3","releaseNotes":"Silent","isForced":false,"notifyUsers":false}`))
	silentReq.AddCookie(cookie)
	silentRec := httptest.NewRecorder()
	handler.ServeHTTP(silentRec, silentReq)
	if silentRec.Code != http.StatusCreated {
		t.Fatalf("silent publish failed: %d %s", silentRec.Code, silentRec.Body.String())
	}
	select {
	case msg := <-ch:
		t.Fatalf("unexpected broadcast for notifyUsers=false: %s", msg)
	case <-time.After(50 * time.Millisecond):
	}

	// Publish notified version (notifyUsers=true) -> must broadcast instantly.
	pubReq := httptest.NewRequest("POST", "/admin/api/versions", bytes.NewBufferString(`{"version":"1.0.4","releaseNotes":"Instant update","isForced":true,"notifyUsers":true}`))
	pubReq.AddCookie(cookie)
	pubRec := httptest.NewRecorder()
	handler.ServeHTTP(pubRec, pubReq)
	if pubRec.Code != http.StatusCreated {
		t.Fatalf("notify publish failed: %d %s", pubRec.Code, pubRec.Body.String())
	}
	select {
	case msg := <-ch:
		if !strings.HasPrefix(msg, "app_update:") || !strings.Contains(msg, `"latestVersion":"1.0.4"`) {
			t.Fatalf("unexpected app_update payload: %s", msg)
		}
	case <-time.After(500 * time.Millisecond):
		t.Fatalf("expected instant app_update broadcast")
	}

	// GET /v1/app/version includes sha256 + sizeBytes + notifyUsers.
	verRec := httptest.NewRecorder()
	handler.ServeHTTP(verRec, httptest.NewRequest("GET", "/v1/app/version", nil))
	var verOut struct {
		LatestVersion string `json:"latestVersion"`
		IsForced      bool   `json:"isForced"`
		Sha256        string `json:"sha256"`
		SizeBytes     int64  `json:"sizeBytes"`
		NotifyUsers   bool   `json:"notifyUsers"`
	}
	if err := json.Unmarshal(verRec.Body.Bytes(), &verOut); err != nil {
		t.Fatalf("decode version: %v", err)
	}
	if verOut.LatestVersion != "1.0.4" || !verOut.IsForced || !verOut.NotifyUsers || verOut.SizeBytes != int64(len(apkBytes)) || len(verOut.Sha256) != 64 {
		t.Fatalf("unexpected version payload: %+v", verOut)
	}

	// Range request for resumable in-app APK download returns 206 Partial Content.
	rangeReq := httptest.NewRequest("GET", "/downloads/beside-latest.apk", nil)
	rangeReq.Header.Set("Range", "bytes=10-15")
	rangeRec := httptest.NewRecorder()
	handler.ServeHTTP(rangeRec, rangeReq)
	if rangeRec.Code != http.StatusPartialContent {
		t.Fatalf("expected 206 Partial Content, got %d", rangeRec.Code)
	}
	body, _ := io.ReadAll(rangeRec.Body)
	if string(body) != "ABCDEF" {
		t.Fatalf("expected ABCDEF, got %q", string(body))
	}
}
