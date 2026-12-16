package main

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

// Exercise both the first durable write and subsequent replacements. This is
// an application restart check, not a simulation of physical power failure.
func TestLedgerCommitAndReopen(t *testing.T) {
	s, sk := fixture()
	dir := t.TempDir()
	path := filepath.Join(dir, "ledger.json")
	app := &App{committed: s, path: path}
	for i := 0; i < 3; i++ {
		next := app.current().clone()
		next.Height++
		next.Time++
		if i == 0 {
			submit(t, next, sk, "register", "", "0", "")
		} else {
			submit(t, next, sk, "transfer", next.Validators[0].ID, "123", "")
		}
		want := next.root()
		app.pending = next
		if _, err := app.Commit(context.Background(), nil); err != nil {
			t.Fatal(err)
		}
		if app.pending != nil || !bytes.Equal(app.current().root(), want) {
			t.Fatal("unpublished commit")
		}
		data, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		var restored State
		dec := json.NewDecoder(bytes.NewReader(data))
		dec.UseNumber()
		if err := dec.Decode(&restored); err != nil {
			t.Fatal(err)
		}
		restored.check()
		if !bytes.Equal(data, encode(&restored)) || !bytes.Equal(restored.root(), want) {
			t.Fatal("reopened state differs")
		}
		entries, err := os.ReadDir(dir)
		if err != nil || len(entries) != 1 || entries[0].Name() != "ledger.json" {
			t.Fatalf("unexpected ledger directory contents: %v %v", entries, err)
		}
		app = &App{committed: &restored, path: path}
	}
}

func TestFailedSaveDoesNotPublishPending(t *testing.T) {
	s, _ := fixture()
	app := &App{committed: s, pending: s.clone(), path: filepath.Join(t.TempDir(), "absent", "ledger.json")}
	app.pending.Height++
	if _, err := app.Commit(context.Background(), nil); err == nil {
		t.Fatal("unexpected save success")
	}
	if app.current() != s || app.pending == nil {
		t.Fatal("failed commit was published")
	}
}
