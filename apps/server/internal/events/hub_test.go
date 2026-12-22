package events

import (
	"strings"
	"testing"
)

func TestHubStatsAndDrops(t *testing.T) {
	h := NewHub()
	ch := h.Subscribe("pair-1")
	stats := h.Stats()
	if stats.ActiveRooms != 1 || stats.ActiveSubscribers != 1 {
		t.Fatalf("unexpected initial stats: %+v", stats)
	}
	for i := 0; i < 40; i++ {
		h.Publish("pair-1", "msg")
	}
	stats = h.Stats()
	if stats.PublishedCount != 40 || stats.DroppedCount != 8 {
		t.Fatalf("expected 40 published and 8 dropped (buffer 32), got %+v", stats)
	}
	msg := <-ch
	if !strings.HasPrefix(msg, "id: 1\nmsg") {
		t.Fatalf("expected framed seq id prefix, got %q", msg)
	}
	replayed := h.ReplaySince("pair-1", 38)
	if len(replayed) != 2 || replayed[0].Seq != 39 || replayed[1].Seq != 40 {
		t.Fatalf("unexpected replay result: %+v", replayed)
	}
	h.Unsubscribe("pair-1", ch)
	stats = h.Stats()
	if stats.ActiveRooms != 0 || stats.ActiveSubscribers != 0 {
		t.Fatalf("expected empty hub after unsubscribe, got %+v", stats)
	}
}
