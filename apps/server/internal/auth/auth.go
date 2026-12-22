package auth

import (
	"crypto/hmac"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

const (
	pbkdf2Prefix = "pbkdf2-sha256$"
	pbkdf2Iter   = 100_000
	pbkdf2Salt   = 16
	pbkdf2KeyLen = 32
)

// HashPassword produces a salted PBKDF2-SHA256 password hash.
func HashPassword(password string) string {
	salt := make([]byte, pbkdf2Salt)
	if _, err := rand.Read(salt); err != nil {
		// Fall back only if OS entropy fails catastrophically.
		return legacyHashPassword(password)
	}
	dk, err := pbkdf2.Key(sha256.New, password, salt, pbkdf2Iter, pbkdf2KeyLen)
	if err != nil {
		return legacyHashPassword(password)
	}
	return fmt.Sprintf("%s%d$%s$%s", pbkdf2Prefix, pbkdf2Iter, hex.EncodeToString(salt), hex.EncodeToString(dk))
}

func legacyHashPassword(password string) string {
	sum := sha256.Sum256([]byte("beside-salt:" + password))
	return hex.EncodeToString(sum[:])
}

// VerifyPassword verifies both PBKDF2 hashes and legacy SHA-256 hashes.
// It returns (ok, needsRehash).
func VerifyPassword(password, storedHash string) (bool, bool) {
	if strings.HasPrefix(storedHash, pbkdf2Prefix) {
		rest := strings.TrimPrefix(storedHash, pbkdf2Prefix)
		parts := strings.Split(rest, "$")
		if len(parts) != 3 {
			return false, false
		}
		iter, err := strconv.Atoi(parts[0])
		if err != nil || iter <= 0 {
			return false, false
		}
		salt, err := hex.DecodeString(parts[1])
		if err != nil || len(salt) == 0 {
			return false, false
		}
		want, err := hex.DecodeString(parts[2])
		if err != nil || len(want) == 0 {
			return false, false
		}
		got, err := pbkdf2.Key(sha256.New, password, salt, iter, len(want))
		if err != nil {
			return false, false
		}
		ok := subtle.ConstantTimeCompare(got, want) == 1
		return ok, ok && iter < pbkdf2Iter
	}
	legacy := legacyHashPassword(password)
	ok := subtle.ConstantTimeCompare([]byte(storedHash), []byte(legacy)) == 1
	return ok, ok
}

func SignToken(userID, secret string, ttl time.Duration) string {
	return SignTokenWithSession(userID, "", secret, ttl)
}

// SignTokenWithSession signs a token embedding an optional session ID ("userID|exp|sid").
// When sessionID is empty, it emits the legacy 2-field "userID|exp" format.
func SignTokenWithSession(userID, sessionID, secret string, ttl time.Duration) string {
	exp := time.Now().Add(ttl).Unix()
	payload := fmt.Sprintf("%s|%d", userID, exp)
	if sessionID != "" {
		payload = fmt.Sprintf("%s|%d|%s", userID, exp, sessionID)
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(payload))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return base64.RawURLEncoding.EncodeToString([]byte(payload)) + "." + sig
}

// VerifyToken checks the token signature and expiration timestamp.
// It remains compatible with existing two-field "userID|exp" tokens.
func VerifyToken(token, secret string) (string, error) {
	uid, _, err := VerifyTokenSessionAt(token, secret, time.Now())
	return uid, err
}

// VerifyTokenSession checks signature and expiration and returns (userID, sessionID).
// Legacy 2-field tokens return an empty sessionID.
func VerifyTokenSession(token, secret string) (string, string, error) {
	return VerifyTokenSessionAt(token, secret, time.Now())
}

// VerifyTokenAt validates signature and expiration against an explicit clock.
func VerifyTokenAt(token, secret string, now time.Time) (string, error) {
	uid, _, err := VerifyTokenSessionAt(token, secret, now)
	return uid, err
}

// VerifyTokenSessionAt validates signature, expiration, and optional session ID.
func VerifyTokenSessionAt(token, secret string, now time.Time) (string, string, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 2 {
		return "", "", errors.New("invalid token format")
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return "", "", err
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(raw)
	expected := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if !hmac.Equal([]byte(parts[1]), []byte(expected)) {
		return "", "", errors.New("invalid signature")
	}
	fields := strings.Split(string(raw), "|")
	if (len(fields) != 2 && len(fields) != 3) || fields[0] == "" {
		return "", "", errors.New("invalid payload")
	}
	exp, err := strconv.ParseInt(fields[1], 10, 64)
	if err != nil || exp <= 0 {
		return "", "", errors.New("invalid token expiration")
	}
	if now.Unix() > exp {
		return "", "", errors.New("token expired")
	}
	sid := ""
	if len(fields) == 3 {
		sid = fields[2]
	}
	return fields[0], sid, nil
}

// GenerateOpaqueToken creates a cryptographically random URL-safe token.
func GenerateOpaqueToken(numBytes int) (string, error) {
	if numBytes < 16 {
		numBytes = 24
	}
	buf := make([]byte, numBytes)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

// HashOpaqueToken computes a SHA-256 hex digest for storing share/session tokens safely.
func HashOpaqueToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}
