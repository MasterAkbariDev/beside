package main

import (
	"fmt"
	"log"
	"net/http"
	"os"

	"github.com/beside/server/internal/database"
	"github.com/beside/server/internal/events"
	"github.com/beside/server/internal/transport"
)

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func main() {
	port := envOr("PORT", "8080")
	dbPath := envOr("DB_PATH", "./beside.db")
	jwtSecret := envOr("JWT_SECRET", "beside-dev-jwt-secret-change-in-prod")
	adminSecret := envOr("ADMIN_SECRET", "beside-admin")

	db, err := database.Open(dbPath)
	if err != nil {
		log.Fatalf("open sqlite db: %v", err)
	}
	defer db.Close()

	srv := &transport.Server{
		DB:          db,
		Hub:         events.NewHub(),
		JWTSecret:   jwtSecret,
		AdminSecret: adminSecret,
	}

	addr := fmt.Sprintf(":%s", port)
	log.Printf("Beside server listening on %s (SQLite WAL: %s)", addr, dbPath)
	if err := http.ListenAndServe(addr, transport.NewRouter(srv)); err != nil {
		log.Fatal(err)
	}
}
