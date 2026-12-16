package main

import (
	"sync"
	"time"
)

// Local, per-node HTTP admission only. Consensus never reads this clock or counter.
type admission struct {
	mu                    sync.Mutex
	tokens, burst, perSec float64
	at                    time.Time
	maxOpen, open         int
}

func newAdmission(burst, perSec float64, maxOpen int, now time.Time) *admission {
	return &admission{tokens: burst, burst: burst, perSec: perSec, maxOpen: maxOpen, at: now}
}
func (a *admission) take(now time.Time) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	if now.After(a.at) {
		a.tokens = min(a.burst, a.tokens+now.Sub(a.at).Seconds()*a.perSec)
		a.at = now
	}
	if a.open >= a.maxOpen || a.tokens < 1 {
		return false
	}
	a.tokens--
	a.open++
	return true
}
func (a *admission) done() {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.open--
}
