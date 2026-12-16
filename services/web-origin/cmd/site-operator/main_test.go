package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCumulativeStats(t *testing.T) {
	ok := `{"since":100,"requests":5,"blocked":2,"limited":1,"degraded":1,"maintenance":2}`
	if s := decodeStats(strings.NewReader(ok), 101); s == nil || s.Blocked != 2 {
		t.Fatal("missing snapshot")
	}
	for _, s := range []string{"{}", ok + ok, ok + strings.Repeat(" ", 1024), strings.Replace(ok, "5", "4", 1), strings.Replace(ok, "100", "200", 1), strings.Replace(ok, "5", "null", 1), strings.Replace(ok, "requests", "other", 1)} {
		if decodeStats(strings.NewReader(s), 101) != nil {
			t.Fatal("accepted invalid count")
		}
	}
}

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
