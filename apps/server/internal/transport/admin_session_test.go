package transport

import (
	"testing"
	"time"
)

func TestAdminSessionExpiryAndValidation(t *testing.T) {
	s := &Server{AdminSecret: "super-secret-admin-test"}
	now := time.Now().UTC()
	tok := s.signAdminSessionAt(now)
	if !s.verifyAdminSessionAt(tok, now.Add(time.Hour)) {
		t.Fatalf("expected fresh admin session token to verify")
	}
	if s.verifyAdminSessionAt(tok, now.Add(adminSessionTTL+time.Minute)) {
		t.Fatalf("expected expired admin session token to be rejected")
	}
	if s.verifyAdminSessionAt("admin_authenticated_v1", now) {
		t.Fatalf("expected legacy static token to be rejected")
	}
	other := &Server{AdminSecret: "different-secret"}
	if other.verifyAdminSessionAt(tok, now) {
		t.Fatalf("expected wrong-secret admin session token to be rejected")
	}
	empty := &Server{AdminSecret: ""}
	if empty.verifyAdminSessionAt(tok, now) {
		t.Fatalf("expected empty secret to reject session token")
	}
}
