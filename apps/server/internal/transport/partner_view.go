package transport

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

const partnerViewTTL = 30 * time.Second

type viewRecord struct {
	sessions   map[string]time.Time
	revision   uint64
	changed    chan struct{}
	appName    string
	appUpdated time.Time
}

type partnerViewStore struct {
	mu      sync.Mutex
	records map[string]*viewRecord
}

func (s *partnerViewStore) recordLocked(subject string) *viewRecord {
	if s.records == nil {
		s.records = make(map[string]*viewRecord)
	}
	if s.records[subject] == nil {
		s.records[subject] = &viewRecord{sessions: make(map[string]time.Time), changed: make(chan struct{})}
	}
	return s.records[subject]
}

func changeView(r *viewRecord) {
	r.revision++
	close(r.changed)
	r.changed = make(chan struct{})
}

func pruneView(r *viewRecord, now time.Time) {
	wasActive := len(r.sessions) > 0
	for id, expiry := range r.sessions {
		if !expiry.After(now) {
			delete(r.sessions, id)
		}
	}
	if wasActive && len(r.sessions) == 0 {
		r.appName = ""
		r.appUpdated = time.Time{}
		changeView(r)
	}
}

func (s *partnerViewStore) currentApp(pair, subject string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	r := s.recordLocked(pair + ":" + subject)
	now := time.Now()
	pruneView(r, now)
	if len(r.sessions) == 0 || now.Sub(r.appUpdated) > 15*time.Second {
		return ""
	}
	return r.appName
}

func (s *Server) pairedSubject(uid string) (string, string, error) {
	var pair, a, b string
	err := s.DB.QueryRow(`SELECT id, user_a, COALESCE(user_b, '') FROM pairs WHERE (user_a = ? OR user_b = ?) AND status = 'active' LIMIT 1`, uid, uid).Scan(&pair, &a, &b)
	if err != nil {
		return "", "", err
	}
	if a == uid {
		return pair, b, nil
	}
	return pair, a, nil
}

func (s *Server) handleSetPartnerView(w http.ResponseWriter, r *http.Request, uid string) {
	pair, subject, err := s.pairedSubject(uid)
	if err != nil || subject == "" {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	var req struct {
		SessionID string `json:"sessionId"`
	}
	if json.NewDecoder(r.Body).Decode(&req) != nil || strings.TrimSpace(req.SessionID) == "" || len(req.SessionID) > 100 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid view session"})
		return
	}
	s.partnerViews.mu.Lock()
	rec := s.partnerViews.recordLocked(pair + ":" + subject)
	now := time.Now()
	pruneView(rec, now)
	wasActive := len(rec.sessions) > 0
	if r.Method == http.MethodDelete {
		delete(rec.sessions, uid+":"+req.SessionID)
	} else {
		rec.sessions[uid+":"+req.SessionID] = now.Add(partnerViewTTL)
	}
	active := len(rec.sessions) > 0
	if wasActive != active {
		if !active {
			rec.appName = ""
			rec.appUpdated = time.Time{}
		}
		changeView(rec)
	}
	if wasActive && !active {
		s.publishActiveApp(pair, subject, "")
	}
	s.partnerViews.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]bool{"active": active})
}

func (s *Server) handleGetPartnerView(w http.ResponseWriter, r *http.Request, uid string) {
	pair, _, err := s.pairedSubject(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	since, _ := strconv.ParseUint(r.URL.Query().Get("since"), 10, 64)
	s.partnerViews.mu.Lock()
	rec := s.partnerViews.recordLocked(pair + ":" + uid)
	pruneView(rec, time.Now())
	changed := rec.changed
	wait := r.URL.Query().Get("wait") == "1" && rec.revision == since
	waitFor := 120 * time.Second
	if len(rec.sessions) > 0 {
		waitFor = 10 * time.Second
	}
	s.partnerViews.mu.Unlock()
	if wait {
		timer := time.NewTimer(waitFor)
		defer timer.Stop()
		select {
		case <-changed:
		case <-timer.C:
		case <-r.Context().Done():
			return
		}
	}
	s.partnerViews.mu.Lock()
	rec = s.partnerViews.recordLocked(pair + ":" + uid)
	now := time.Now()
	pruneView(rec, now)
	remaining := int64(0)
	for _, expiry := range rec.sessions {
		if ms := expiry.Sub(now).Milliseconds(); ms > remaining {
			remaining = ms
		}
	}
	revision := rec.revision
	s.partnerViews.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{"active": remaining > 0, "fastLocation": remaining > 0, "expiresInMs": remaining, "revision": revision})
}

func (s *Server) publishActiveApp(pair, subject, name string) {
	data, _ := json.Marshal(map[string]string{"userId": subject, "currentAppName": name})
	s.Hub.Publish(pair, "partner_app_activity:"+string(data))
}

func (s *Server) handleActiveApp(w http.ResponseWriter, r *http.Request, uid string) {
	pair, _, err := s.pairedSubject(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	var req struct {
		Name string `json:"name"`
	}
	if json.NewDecoder(r.Body).Decode(&req) != nil || len(req.Name) > 100 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid app name"})
		return
	}
	name := strings.TrimSpace(req.Name)
	s.partnerViews.mu.Lock()
	rec := s.partnerViews.recordLocked(pair + ":" + uid)
	pruneView(rec, time.Now())
	if len(rec.sessions) == 0 {
		s.partnerViews.mu.Unlock()
		w.WriteHeader(http.StatusNoContent)
		return
	}
	rec.appName = name
	rec.appUpdated = time.Now()
	s.publishActiveApp(pair, uid, name)
	s.partnerViews.mu.Unlock()
	w.WriteHeader(http.StatusNoContent)
}
