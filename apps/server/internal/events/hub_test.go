package events

import "testing"

func TestHubStatsAndDrops(t *testing.T) {
	h := NewHub()
	ch := h.Subscribe("pair-1")
	stats := h.Stats()
	if stats.ActiveRooms != 1 || stats.ActiveSubscribers != 1 {
		t.Fatalf("unexpected initial stats: %+v", stats)
	}
	for i := 0; i < 20; i++ {
		h.Publish("pair-1", "msg")
	}
	stats = h.Stats()
	if stats.PublishedCount != 20 || stats.DroppedCount != 4 {
		t.Fatalf("expected 20 published and 4 dropped (buffer 16), got %+v", stats)
	}
	h.Unsubscribe("pair-1", ch)
	stats = h.Stats()
	if stats.ActiveRooms != 0 || stats.ActiveSubscribers != 0 {
		t.Fatalf("expected empty hub after unsubscribe, got %+v", stats)
	}
}
