package transport_test

import (
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/beside/server/internal/database"
	"github.com/beside/server/internal/events"
	"github.com/beside/server/internal/transport"
)

func TestAdminAPIEndToEnd(t *testing.T) {
	t.Chdir(t.TempDir())
	db, err := database.Open(filepath.Join(t.TempDir(), "admin.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	srv := &transport.Server{
		DB:            db,
		Hub:           events.NewHub(),
		JWTSecret:     "test-jwt-secret-strong",
		AdminSecret:   "test-admin-secret-strong",
		PublicBaseURL: "https://beside.example.test",
	}
	handler := transport.NewRouter(srv)

	// Unauthenticated overview must return 401 JSON.
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest("GET", "/admin/api/overview", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 unauthenticated, got %d", rec.Code)
	}

	// Wrong secret rejected.
	badLogin := httptest.NewRecorder()
	handler.ServeHTTP(badLogin, httptest.NewRequest("POST", "/admin/api/login", bytes.NewBufferString(`{"secret":"wrong"}`)))
	if badLogin.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 wrong secret, got %d", badLogin.Code)
	}

	// Valid login issues expiring HttpOnly cookie.
	loginRec := httptest.NewRecorder()
	handler.ServeHTTP(loginRec, httptest.NewRequest("POST", "/admin/api/login", bytes.NewBufferString(`{"secret":"test-admin-secret-strong"}`)))
	if loginRec.Code != http.StatusOK {
		t.Fatalf("expected 200 login, got %d %s", loginRec.Code, loginRec.Body.String())
	}
	cookies := loginRec.Result().Cookies()
	if len(cookies) == 0 {
		t.Fatalf("expected session cookie")
	}
	sessCookie := cookies[0]
	if !sessCookie.HttpOnly {
		t.Fatalf("expected HttpOnly cookie")
	}

	doAuth := func(req *http.Request) *httptest.ResponseRecorder {
		req.AddCookie(sessCookie)
		r := httptest.NewRecorder()
		handler.ServeHTTP(r, req)
		return r
	}

	// Overview & analytics & settings.
	ovRec := doAuth(httptest.NewRequest("GET", "/admin/api/overview", nil))
	if ovRec.Code != http.StatusOK {
		t.Fatalf("overview failed: %d %s", ovRec.Code, ovRec.Body.String())
	}
	anRec := doAuth(httptest.NewRequest("GET", "/admin/api/analytics?range=24h", nil))
	if anRec.Code != http.StatusOK {
		t.Fatalf("analytics failed: %d %s", anRec.Code, anRec.Body.String())
	}
	setRec := doAuth(httptest.NewRequest("GET", "/admin/api/settings", nil))
	if setRec.Code != http.StatusOK {
		t.Fatalf("settings failed: %d %s", setRec.Code, setRec.Body.String())
	}

	// Create user -> list -> reset password -> delete.
	cuRec := doAuth(httptest.NewRequest("POST", "/admin/api/users", bytes.NewBufferString(`{"name":"Alice","email":"alice@test.local","password":"password123"}`)))
	if cuRec.Code != http.StatusCreated {
		t.Fatalf("create user failed: %d %s", cuRec.Code, cuRec.Body.String())
	}
	var cu struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(cuRec.Body.Bytes(), &cu)
	luRec := doAuth(httptest.NewRequest("GET", "/admin/api/users?q=alice", nil))
	if luRec.Code != http.StatusOK || !bytes.Contains(luRec.Body.Bytes(), []byte("alice@test.local")) {
		t.Fatalf("list users failed: %d %s", luRec.Code, luRec.Body.String())
	}
	rpRec := doAuth(httptest.NewRequest("POST", "/admin/api/users/"+cu.ID+"/reset-password", bytes.NewBufferString(`{"newPassword":"newpassword456"}`)))
	if rpRec.Code != http.StatusOK {
		t.Fatalf("reset password failed: %d %s", rpRec.Code, rpRec.Body.String())
	}
	duRec := doAuth(httptest.NewRequest("DELETE", "/admin/api/users/"+cu.ID, nil))
	if duRec.Code != http.StatusOK {
		t.Fatalf("delete user failed: %d %s", duRec.Code, duRec.Body.String())
	}

	// Publish version + upload APK + publish OTA + clear OTA.
	pvRec := doAuth(httptest.NewRequest("POST", "/admin/api/versions", bytes.NewBufferString(`{"version":"1.0.2","releaseNotes":"Test release","isForced":false}`)))
	if pvRec.Code != http.StatusCreated {
		t.Fatalf("publish version failed: %d %s", pvRec.Code, pvRec.Body.String())
	}
	var apkBuf bytes.Buffer
	mw := multipart.NewWriter(&apkBuf)
	fw, _ := mw.CreateFormFile("apk", "beside.apk")
	_, _ = fw.Write([]byte("fake-apk-bytes"))
	_ = mw.Close()
	apkReq := httptest.NewRequest("POST", "/admin/api/apk/upload", &apkBuf)
	apkReq.Header.Set("Content-Type", mw.FormDataContentType())
	apkRec := doAuth(apkReq)
	if apkRec.Code != http.StatusOK || !bytes.Contains(apkRec.Body.Bytes(), []byte("sha256")) {
		t.Fatalf("apk upload failed: %d %s", apkRec.Code, apkRec.Body.String())
	}

	var otaBuf bytes.Buffer
	omw := multipart.NewWriter(&otaBuf)
	_ = omw.WriteField("version", "1.0.3")
	_ = omw.WriteField("runtimeVersion", "1.0.2-native.4")
	_ = omw.WriteField("releaseNotes", "OTA test")
	ofw, _ := omw.CreateFormFile("bundle", "index.bundle")
	_, _ = ofw.Write([]byte("console.log('ota');"))
	_ = omw.Close()
	otaReq := httptest.NewRequest("POST", "/admin/api/ota/publish", &otaBuf)
	otaReq.Header.Set("Content-Type", omw.FormDataContentType())
	otaRec := doAuth(otaReq)
	if otaRec.Code != http.StatusOK || !bytes.Contains(otaRec.Body.Bytes(), []byte("1.0.2-native.4")) {
		t.Fatalf("ota publish failed: %d %s", otaRec.Code, otaRec.Body.String())
	}
	delOtaRec := doAuth(httptest.NewRequest("DELETE", "/admin/api/ota", nil))
	if delOtaRec.Code != http.StatusOK {
		t.Fatalf("clear ota failed: %d %s", delOtaRec.Code, delOtaRec.Body.String())
	}

	// Logs endpoint.
	logRec := doAuth(httptest.NewRequest("GET", "/admin/api/logs/audit?level=WARN", nil))
	if logRec.Code != http.StatusOK {
		t.Fatalf("audit logs failed: %d %s", logRec.Code, logRec.Body.String())
	}
}
