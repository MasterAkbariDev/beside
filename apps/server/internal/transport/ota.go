package transport

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

type OtaManifest struct {
	Version        string `json:"version"`
	RuntimeVersion string `json:"runtimeVersion"`
	Sha256         string `json:"sha256"`
	SizeBytes      int64  `json:"sizeBytes"`
	BundlePath     string `json:"bundlePath"`
	ReleaseNotes   string `json:"releaseNotes"`
	IsMandatory    bool   `json:"isMandatory"`
	CreatedAt      string `json:"createdAt"`
}

const (
	otaRootDir      = "ota"
	otaBundlesDir   = "ota/bundles"
	otaManifestPath = "ota/manifest.json"
)

var safeVersionRe = regexp.MustCompile(`[^a-zA-Z0-9._-]+`)

func (s *Server) handleGetOtaLatest(w http.ResponseWriter, r *http.Request) {
	reqRuntime := strings.TrimSpace(r.URL.Query().Get("runtimeVersion"))
	if reqRuntime == "" {
		reqRuntime = "1.0.0"
	}

	raw, err := os.ReadFile(otaManifestPath)
	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{
			"hasUpdate":      false,
			"runtimeVersion": reqRuntime,
		})
		return
	}

	var m OtaManifest
	if err := json.Unmarshal(raw, &m); err != nil || m.Version == "" || m.BundlePath == "" {
		writeJSON(w, http.StatusOK, map[string]any{
			"hasUpdate":      false,
			"runtimeVersion": reqRuntime,
		})
		return
	}

	// Only offer OTA bundles built for the exact native runtime version
	if m.RuntimeVersion != reqRuntime {
		writeJSON(w, http.StatusOK, map[string]any{
			"hasUpdate":      false,
			"runtimeVersion": reqRuntime,
			"latestRuntime":  m.RuntimeVersion,
		})
		return
	}

	scheme := "http"
	if r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
		scheme = "https"
	}
	bundleUrl := fmt.Sprintf("%s://%s%s", scheme, r.Host, m.BundlePath)
	if base := strings.TrimRight(strings.TrimSpace(s.PublicBaseURL), "/"); base != "" {
		bundleUrl = base + m.BundlePath
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"hasUpdate":      true,
		"version":        m.Version,
		"runtimeVersion": m.RuntimeVersion,
		"sha256":         m.Sha256,
		"sizeBytes":      m.SizeBytes,
		"bundleUrl":      bundleUrl,
		"releaseNotes":   m.ReleaseNotes,
		"isMandatory":    m.IsMandatory,
		"createdAt":      m.CreatedAt,
	})
}

func (s *Server) handlePublishOta(w http.ResponseWriter, r *http.Request) {
	secret := strings.TrimSpace(r.Header.Get("X-Admin-Secret"))
	if secret == "" {
		secret = strings.TrimSpace(r.FormValue("adminSecret"))
	}
	if s.AdminSecret == "" || secret == "" || subtle.ConstantTimeCompare([]byte(secret), []byte(s.AdminSecret)) != 1 {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid admin secret"})
		return
	}

	// Cap upload at 32 MB (JS bundles are typically 1.5-5 MB)
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid multipart form"})
		return
	}

	version := strings.TrimSpace(r.FormValue("version"))
	if version == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "version is required"})
		return
	}
	runtimeVersion := strings.TrimSpace(r.FormValue("runtimeVersion"))
	if runtimeVersion == "" {
		runtimeVersion = "1.0.0"
	}
	releaseNotes := strings.TrimSpace(r.FormValue("releaseNotes"))
	if releaseNotes == "" {
		releaseNotes = "Instant OTA update for Beside."
	}
	isMandatory := strings.EqualFold(strings.TrimSpace(r.FormValue("isMandatory")), "true")

	file, _, err := r.FormFile("bundle")
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bundle file is required"})
		return
	}
	defer file.Close()

	if err := os.MkdirAll(otaBundlesDir, 0o755); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to create ota directory"})
		return
	}

	safeVer := safeVersionRe.ReplaceAllString(version, "_")
	fileName := fmt.Sprintf("beside-ota-%s.bundle", safeVer)
	destPath := filepath.Join(otaBundlesDir, fileName)
	tmpPath := destPath + ".tmp"

	out, err := os.Create(tmpPath)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to create bundle file"})
		return
	}

	hasher := sha256.New()
	written, copyErr := io.Copy(io.MultiWriter(out, hasher), file)
	closeErr := out.Close()
	if copyErr != nil || closeErr != nil || written == 0 {
		_ = os.Remove(tmpPath)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to write bundle file"})
		return
	}

	if err := os.Rename(tmpPath, destPath); err != nil {
		_ = os.Remove(tmpPath)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to finalize bundle file"})
		return
	}

	manifest := OtaManifest{
		Version:        version,
		RuntimeVersion: runtimeVersion,
		Sha256:         hex.EncodeToString(hasher.Sum(nil)),
		SizeBytes:      written,
		BundlePath:     "/ota/bundles/" + fileName,
		ReleaseNotes:   releaseNotes,
		IsMandatory:    isMandatory,
		CreatedAt:      time.Now().UTC().Format(time.RFC3339),
	}

	manifestBytes, _ := json.MarshalIndent(manifest, "", "  ")
	manifestTmp := otaManifestPath + ".tmp"
	if err := os.WriteFile(manifestTmp, manifestBytes, 0o644); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to save manifest"})
		return
	}
	if err := os.Rename(manifestTmp, otaManifestPath); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to finalize manifest"})
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"status":   "published",
		"manifest": manifest,
	})
}
