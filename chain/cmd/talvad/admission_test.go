package main

import (
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestAdmissionClockBurstAndConcurrency(t *testing.T) {
	start := time.Unix(10, 0)
	a := newAdmission(2, 2, 1, start)
	if !a.take(start) || a.take(start) {
		t.Fatal("in-flight budget")
	}
	a.done()
	if !a.take(start) {
		t.Fatal("second burst token")
	}
	a.done()
	if a.take(start) || a.take(start.Add(-time.Second)) || a.take(start.Add(time.Millisecond*499)) {
		t.Fatal("tokens refilled early")
	}
	if !a.take(start.Add(time.Millisecond * 500)) {
		t.Fatal("token did not refill")
	}
	a.done()
	var hits atomic.Int64
	var wg sync.WaitGroup
	for range 32 {
		wg.Go(func() {
			if a.take(start.Add(time.Minute)) {
				hits.Add(1)
			}
		})
	}
	wg.Wait()
	if hits.Load() != 1 {
		t.Fatal("unbounded concurrency")
	}
}

func TestFeesAreRoundedPerCommittedReceipt(t *testing.T) {
	s := State{Fees: map[string]string{}, Pool: map[string]string{}}
	for _, f := range []string{"1", "9", "19"} {
		s.split(f)
	}
	for field, want := range map[string]string{"company": "1", "ecosystem": "1", "burn": "1", "rewards": "26"} {
		if got := s.Fees[field]; got != want {
			t.Errorf("%s: got %s, want %s", field, got, want)
		}
	}
	if s.Pool["companyFees"] != "1" || s.Pool["ecosystemFees"] != "1" || s.Pool["feePending"] != "26" {
		t.Fatal("pool mismatch")
	}
}
