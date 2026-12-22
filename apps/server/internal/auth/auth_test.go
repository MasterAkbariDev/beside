package auth_test

import (
	"crypto/sha256"
	"encoding/hex"
	"testing"
	"time"

	"github.com/beside/server/internal/auth"
)

func TestVerifyTokenEnforcesExpiration(t *testing.T) {
	now := time.Now()
	tok := auth.SignToken("u-1", "secret", 5*time.Minute)

	uid, err := auth.VerifyTokenAt(tok, "secret", now)
	if err != nil || uid != "u-1" {
		t.Fatalf("expected valid token for u-1, got uid=%q err=%v", uid, err)
	}

	if _, err := auth.VerifyTokenAt(tok, "secret", now.Add(10*time.Minute)); err == nil {
		t.Fatal("expected expired token to be rejected")
	}

	if _, err := auth.VerifyTokenAt(tok, "wrong-secret", now); err == nil {
		t.Fatal("expected token with wrong secret to be rejected")
	}
}

func TestPasswordHashingAndLegacyUpgrade(t *testing.T) {
	hash := auth.HashPassword("correct-horse")
	if ok, needsRehash := auth.VerifyPassword("correct-horse", hash); !ok || needsRehash {
		t.Fatalf("expected PBKDF2 password to verify without rehash, got ok=%v needsRehash=%v", ok, needsRehash)
	}
	if ok, _ := auth.VerifyPassword("wrong-password", hash); ok {
		t.Fatal("expected wrong password to fail verification")
	}

	// Legacy SHA-256 hash format ("beside-salt:" + password)
	sum := sha256.Sum256([]byte("beside-salt:legacy-secret"))
	legacyHash := hex.EncodeToString(sum[:])
	if ok, needsRehash := auth.VerifyPassword("legacy-secret", legacyHash); !ok || !needsRehash {
		t.Fatalf("expected legacy SHA-256 password to verify and request rehash, got ok=%v needsRehash=%v", ok, needsRehash)
	}
	if ok, _ := auth.VerifyPassword("definitely-wrong", legacyHash); ok {
		t.Fatal("expected mismatched legacy password to fail")
	}
}
