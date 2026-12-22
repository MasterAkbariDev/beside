package events

import (
	"sync"
	"sync/atomic"
)

type HubStats struct {
	ActiveRooms       int   `json:"activeRooms"`
	ActiveSubscribers int   `json:"activeSubscribers"`
	PublishedCount    int64 `json:"publishedCount"`
	DroppedCount      int64 `json:"droppedCount"`
}

type Hub struct {
	mu        sync.RWMutex
	rooms     map[string]map[chan string]struct{}
	published atomic.Int64
	dropped   atomic.Int64
}

func NewHub() *Hub {
	return &Hub{
		rooms: make(map[string]map[chan string]struct{}),
	}
}

func (h *Hub) Subscribe(pairID string) chan string {
	ch := make(chan string, 16)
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

func (h *Hub) Publish(pairID, payload string) {
	h.published.Add(1)
	h.mu.RLock()
	defer h.mu.RUnlock()
	for ch := range h.rooms[pairID] {
		select {
		case ch <- payload:
		default:
			h.dropped.Add(1)
		}
	}
}

// PublishAll broadcasts a global event (such as app_update) to every active subscriber across all rooms.
func (h *Hub) PublishAll(payload string) {
	h.published.Add(1)
	h.mu.RLock()
	defer h.mu.RUnlock()
	for _, subs := range h.rooms {
		for ch := range subs {
			select {
			case ch <- payload:
			default:
				h.dropped.Add(1)
			}
		}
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
