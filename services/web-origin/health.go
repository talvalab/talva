package main

import (
	"net"
	"net/http"
	"net/netip"
	"sync"
)

const healthPath = "/_talva_health"

// net/http supplies both endpoints of the direct socket. No proxy metadata
// or request header may grant access to this diagnostic read.
func localRead(r *http.Request) bool {
	if r.Method != http.MethodGet || r.RequestURI != healthPath || r.ContentLength != 0 || len(r.TransferEncoding) != 0 {
		return false
	}
	local, ok := r.Context().Value(http.LocalAddrContextKey).(*net.TCPAddr)
	peer, err := netip.ParseAddrPort(r.RemoteAddr)
	loop := netip.AddrFrom4([4]byte{127, 0, 0, 1})
	return ok && local != nil && local.AddrPort().Addr().Unmap() == loop && err == nil && peer.Addr().Unmap() == loop
}

type totals struct {
	Since       int64  `json:"since"`
	Requests    uint64 `json:"requests"`
	Blocked     uint64 `json:"blocked"`
	Limited     uint64 `json:"limited"`
	Degraded    uint64 `json:"degraded"`
	Maintenance uint64 `json:"maintenance"`
}

// One counter group per known apex. Snapshot reads see the entire update.
type tally struct {
	mu     sync.Mutex
	counts totals
}

func (t *tally) record(status int, planned bool) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.counts.Requests++
	switch {
	case status == 400 || status == 405 || status == 429:
		t.counts.Blocked++
		if status == 429 {
			t.counts.Limited++
		}
	case status == 503 && planned:
		t.counts.Maintenance++
	case status >= 500 && status < 600:
		t.counts.Degraded++
	}
}

func (t *tally) snapshot() totals {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.counts
}
