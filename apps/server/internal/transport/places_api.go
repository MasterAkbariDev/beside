package transport

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"
)

type savedPlaceDTO struct {
	ID              string  `json:"id"`
	Name            string  `json:"name"`
	Category        string  `json:"category"`
	Latitude        float64 `json:"latitude"`
	Longitude       float64 `json:"longitude"`
	RadiusMeters    int     `json:"radiusMeters"`
	Color           string  `json:"color"`
	NotifyArrival   bool    `json:"notifyArrival"`
	NotifyDeparture bool    `json:"notifyDeparture"`
	OwnerUserID     string  `json:"ownerUserId"`
	CreatedAt       string  `json:"createdAt"`
}

func (s *Server) registerPlacesRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /v1/places", s.withAuth(s.handleListPlaces))
	mux.HandleFunc("POST /v1/places", s.withAuth(s.handleUpsertPlace))
	mux.HandleFunc("PUT /v1/places", s.withAuth(s.handleUpsertPlace))
	mux.HandleFunc("DELETE /v1/places/{id}", s.withAuth(s.handleDeletePlace))
}

func (s *Server) handleListPlaces(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	rows, err := s.DB.Query(
		`SELECT id, owner_user_id, name, category, latitude, longitude, radius_meters,
		        COALESCE(NULLIF(color, ''), '#F08A9D'),
		        COALESCE(notify_arrival, 1),
		        COALESCE(notify_departure, 1),
		        created_at
		 FROM places WHERE pair_id = ? ORDER BY created_at ASC LIMIT 200`,
		pairID,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "query failed"})
		return
	}
	defer rows.Close()
	out := []savedPlaceDTO{}
	for rows.Next() {
		var p savedPlaceDTO
		var na, nd int
		if rows.Scan(&p.ID, &p.OwnerUserID, &p.Name, &p.Category, &p.Latitude, &p.Longitude, &p.RadiusMeters, &p.Color, &na, &nd, &p.CreatedAt) == nil {
			p.NotifyArrival = na == 1
			p.NotifyDeparture = nd == 1
			out = append(out, p)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"places": out})
}

func (s *Server) handleUpsertPlace(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	var req struct {
		ID              string  `json:"id"`
		Name            string  `json:"name"`
		Category        string  `json:"category"`
		Latitude        float64 `json:"latitude"`
		Longitude       float64 `json:"longitude"`
		RadiusMeters    int     `json:"radiusMeters"`
		Color           string  `json:"color"`
		NotifyArrival   *bool   `json:"notifyArrival"`
		NotifyDeparture *bool   `json:"notifyDeparture"`
		CreatedAt       string  `json:"createdAt"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" || !isValidCoord(req.Latitude, req.Longitude) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "name and valid coordinates are required"})
		return
	}
	if len(name) > 80 {
		name = string([]rune(name)[:min(80, len([]rune(name)))])
	}
	id := strings.TrimSpace(req.ID)
	if id == "" {
		id = randomID("place")
	}
	cat := strings.ToLower(strings.TrimSpace(req.Category))
	switch cat {
	case "home", "work", "university", "gym", "cafe", "park", "heart", "custom":
	default:
		cat = "custom"
	}
	radius := req.RadiusMeters
	if radius < 50 {
		radius = 150
	} else if radius > 5000 {
		radius = 5000
	}
	color := strings.TrimSpace(req.Color)
	if len(color) != 7 || !strings.HasPrefix(color, "#") {
		color = "#F08A9D"
	}
	na := 1
	if req.NotifyArrival != nil && !*req.NotifyArrival {
		na = 0
	}
	nd := 1
	if req.NotifyDeparture != nil && !*req.NotifyDeparture {
		nd = 0
	}
	createdAt := time.Now().UTC().Format(time.RFC3339)
	if t, ok := parseTimestamp(req.CreatedAt); ok {
		createdAt = t.Format(time.RFC3339)
	}
	_, err = s.DB.Exec(
		`INSERT INTO places (id, pair_id, owner_user_id, name, category, latitude, longitude, radius_meters, color, notify_arrival, notify_departure, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET
		   name = excluded.name,
		   category = excluded.category,
		   latitude = excluded.latitude,
		   longitude = excluded.longitude,
		   radius_meters = excluded.radius_meters,
		   color = excluded.color,
		   notify_arrival = excluded.notify_arrival,
		   notify_departure = excluded.notify_departure
		 WHERE places.pair_id = excluded.pair_id`,
		id, pairID, uid, name, cat, req.Latitude, req.Longitude, radius, color, na, nd, createdAt,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to save place"})
		return
	}
	dto := savedPlaceDTO{
		ID:              id,
		OwnerUserID:     uid,
		Name:            name,
		Category:        cat,
		Latitude:        req.Latitude,
		Longitude:       req.Longitude,
		RadiusMeters:    radius,
		Color:           color,
		NotifyArrival:   na == 1,
		NotifyDeparture: nd == 1,
		CreatedAt:       createdAt,
	}
	s.Hub.Publish(pairID, "places_updated:{\"pairId\":\""+pairID+"\"}")
	writeJSON(w, http.StatusOK, dto)
}

func (s *Server) handleDeletePlace(w http.ResponseWriter, r *http.Request, uid string) {
	pairID, err := s.getUserPairID(uid)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not paired"})
		return
	}
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid id"})
		return
	}
	_, err = s.DB.Exec(`DELETE FROM places WHERE id = ? AND pair_id = ?`, id, pairID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "delete failed"})
		return
	}
	s.Hub.Publish(pairID, "places_updated:{\"pairId\":\""+pairID+"\"}")
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}
