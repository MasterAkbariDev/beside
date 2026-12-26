package transport

import (
	"encoding/json"
	"testing"
)

func TestSanitizeNoteElementsJSON(t *testing.T) {
	raw := `[
		{"id":"e1","text":"  Hello  ","x":-0.5,"y":1.5,"fontStyle":"script","fontSize":90,"color":"#F08A9D","rotation":250,"align":"invalid"},
		{"id":"e2","text":"   ","x":0.5,"y":0.5,"fontStyle":"modern","fontSize":20,"color":"#FFFFFF","rotation":0,"align":"center"},
		{"id":"e3","text":"Love","x":0.4,"y":0.6,"fontStyle":"badfont","fontSize":18,"color":"nothex","rotation":-12,"align":"right"}
	]`
	out := sanitizeNoteElementsJSON(raw)
	if out == "" {
		t.Fatal("expected sanitized elements JSON")
	}
	var parsed []map[string]any
	if err := json.Unmarshal([]byte(out), &parsed); err != nil {
		t.Fatalf("invalid JSON returned: %v", err)
	}
	if len(parsed) != 2 {
		t.Fatalf("expected 2 non-empty elements, got %d", len(parsed))
	}
	if parsed[0]["x"].(float64) < 0.04 || parsed[0]["y"].(float64) > 0.96 {
		t.Fatalf("expected clamped coordinates, got (%v, %v)", parsed[0]["x"], parsed[0]["y"])
	}
	if parsed[0]["fontSize"].(float64) != 64 || parsed[0]["rotation"].(float64) != 180 {
		t.Fatalf("expected clamped fontSize/rotation, got %v / %v", parsed[0]["fontSize"], parsed[0]["rotation"])
	}
	if parsed[1]["fontStyle"].(string) != "modern" || parsed[1]["color"].(string) != "#FDECF0" {
		t.Fatalf("expected normalized font/color, got %v / %v", parsed[1]["fontStyle"], parsed[1]["color"])
	}
}
