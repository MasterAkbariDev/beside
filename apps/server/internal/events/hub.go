package events

import (
	"fmt"
	"sync"
	"sync/atomic"
)

const defaultRingSize = 64

type HubStats struct {
	ActiveRooms       int   `json:"activeRooms"`
	ActiveSubscribers int   `json:"activeSubscribers"`
	PublishedCount    int64 `json:"publishedCount"`
	DroppedCount      int64 `json:"droppedCount"`
}

type SeqEvent struct {
	Seq     int64
	Payload string
}

type pairRing struct {
	nextSeq int64
	events  []SeqEvent
}

type Hub struct {
	mu        sync.RWMutex
	rooms     map[string]map[chan string]struct{}
	rings     map[string]*pairRing
	published atomic.Int64
	dropped   atomic.Int64
}

func NewHub() *Hub {
	return &Hub{
		rooms: make(map[string]map[chan string]struct{}),
		rings: make(map[string]*pairRing),
	}
}

func (h *Hub) Subscribe(pairID string) chan string {
	ch := make(chan string, 32)
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.rooms[pairID] == nil {
		h.rooms[pairID] = make(map[chan string]struct{})
	}
	h.rooms[pairID][ch] = struct{}{}
	return ch
}

func (h *Hub) Unsubscribe(pairID string, ch chan string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if subs, ok := h.rooms[pairID]; ok {
		delete(subs, ch)
		close(ch)
		if len(subs) == 0 {
			delete(h.rooms, pairID)
		}
	}
}

// Publish records the event into the per-pair ring buffer with a monotonic sequence ID
// and fans it out to all active subscribers. Formats SSE id when used through stream handlers.
func (h *Hub) Publish(pairID, payload string) {
	h.published.Add(1)
	h.mu.Lock()
	ring := h.rings[pairID]
	if ring == nil {
		ring = &pairRing{events: make([]SeqEvent, 0, defaultRingSize)}
		h.rings[pairID] = ring
	}
	ring.nextSeq++
	seq := ring.nextSeq
	// Store framed SSE id + payload when not already prefixed.
	ring.events = append(ring.events, SeqEvent{Seq: seq, Payload: payload})
	if len(ring.events) > defaultRingSize {
		ring.events = append([]SeqEvent(nil), ring.events[len(ring.events)-defaultRingSize:]...)
	}
	subs := make([]chan string, 0, len(h.rooms[pairID]))
	for ch := range h.rooms[pairID] {
		subs = append(subs, ch)
	}
	h.mu.Unlock()

	framed := fmt.Sprintf("id: %d\n%s", seq, payload)
	for _, ch := range subs {
		h.trySend(ch, framed)
	}
}

// ReplaySince returns all buffered events for pairID strictly newer than lastSeq.
func (h *Hub) ReplaySince(pairID string, lastSeq int64) []SeqEvent {
	if lastSeq <= 0 {
		return nil
	}
	h.mu.RLock()
	defer h.mu.RUnlock()
	ring := h.rings[pairID]
	if ring == nil || len(ring.events) == 0 {
		return nil
	}
	out := make([]SeqEvent, 0, len(ring.events))
	for _, ev := range ring.events {
		if ev.Seq > lastSeq {
			out = append(out, ev)
		}
	}
	return out
}

func (h *Hub) trySend(ch chan string, msg string) {
	defer func() {
		// Guard against race if subscriber channel closes concurrently.
		_ = recover()
	}()
	select {
	case ch <- msg:
	default:
		h.dropped.Add(1)
	}
}

// PublishAll broadcasts a global event (such as app_update) to every active subscriber across all rooms.
func (h *Hub) PublishAll(payload string) {
	h.published.Add(1)
	h.mu.RLock()
	subs := make([]chan string, 0)
	for _, room := range h.rooms {
		for ch := range room {
			subs = append(subs, ch)
		}
	}
	h.mu.RUnlock()
	for _, ch := range subs {
		h.trySend(ch, payload)
	}
}

func (h *Hub) Stats() HubStats {
	h.mu.RLock()
	defer h.mu.RUnlock()
	subs := 0
	for _, m := range h.rooms {
		subs += len(m)
	}
	return HubStats{
		ActiveRooms:       len(h.rooms),
		ActiveSubscribers: subs,
		PublishedCount:    h.published.Load(),
		DroppedCount:      h.dropped.Load(),
	}
}
