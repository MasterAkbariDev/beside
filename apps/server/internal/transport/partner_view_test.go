package transport

import (
	"testing"
	"time"
)

func TestExpiredViewClearsActivity(t *testing.T) {
	now := time.Now()
	r := &viewRecord{
		sessions:   map[string]time.Time{"viewer": now.Add(-time.Second)},
		changed:    make(chan struct{}),
		appName:    "Telegram",
		appUpdated: now,
	}
	changed := r.changed
	pruneView(r, now)
	if len(r.sessions) != 0 || r.appName != "" || !r.appUpdated.IsZero() {
		t.Fatal("expired view retained activity")
	}
	select {
	case <-changed:
	default:
		t.Fatal("waiting reporter was not notified")
	}
}
