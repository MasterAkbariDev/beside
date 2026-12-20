package events

import "sync"

type Hub struct {
	mu    sync.RWMutex
	rooms map[string]map[chan string]struct{}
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
	h.mu.RLock()
	defer h.mu.RUnlock()
	for ch := range h.rooms[pairID] {
		select {
		case ch <- payload:
		default:
		}
	}
}
