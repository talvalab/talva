package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestOnlyThreeOperations(t *testing.T) {
	for _, cmd := range []string{"", "status extra", "pause localhost", "pause  talva.net", "pause talva.net\n", "pause talva.net 500", "resume ../foo", "restart", "pause talva.net;", "pause seed.talva.net"} {
		if _, _, e := parse(cmd); e == nil {
			t.Fatal(cmd)
		}
	}
}
func TestOneShortPause(t *testing.T) {
	d := t.TempDir()
	if e := change(d, "status", 1); e != nil {
		t.Fatal(e)
	}
	if e := change(d, "pause talva.net", 10); e != nil {
		t.Fatal(e)
	}
	if paused(d, "talva.net", 11) != 310 || paused(d, "talva.net", 310) != 0 || paused(d, "talva.net", 9) != 0 || paused(d, "talvapay.com", 10) != 0 {
		t.Fatal("scope or duration")
	}
	if e := change(d, "resume talva.net", 15); e != nil {
		t.Fatal(e)
	}
	if _, e := os.Stat(filepath.Join(d, "talva.net.until")); !os.IsNotExist(e) {
		t.Fatal("resume")
	}
}
