package main

import (
	"bytes"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"sync/atomic"
	"testing"

	cmtjson "github.com/cometbft/cometbft/libs/json"
)

// This mock serves the same two result shapes as the local CometBFT RPC.
// No remote host, operator directory, account or funding is required.
func (f *fixture) rpc(t *testing.T, fault string) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			t.Error("expected GET")
			w.WriteHeader(400)
			return
		}
		h, err := strconv.Atoi(r.URL.Query().Get("height"))
		if err != nil || h < 1 || h > 2 {
			w.WriteHeader(400)
			return
		}
		var reply any
		switch r.URL.Path {
		case "/block":
			if h != 2 {
				w.WriteHeader(400)
				return
			}
			head := f.proof.Headers[h-1]
			b := blockReply{ID: head.Commit.BlockID}
			b.Block.Header = head.Header
			b.Block.Data.Txs = f.txs
			if fault == "bad data" {
				b.Block.Data.Txs = f.txs[:2]
			}
			if fault == "wrong block" {
				b.ID.Hash = make([]byte, 32)
			}
			if fault == "wrong parts" {
				b.ID.PartSetHeader.Total++
			}
			reply = b
		case "/commit":
			reply = commitReply{Header: f.proof.Headers[h-1], Canonical: fault != "pending"}
		default:
			t.Error("unexpected RPC")
			w.WriteHeader(404)
			return
		}
		data, err := cmtjson.Marshal(reply)
		if err != nil {
			t.Error(err)
			w.WriteHeader(500)
			return
		}
		if err = json.NewEncoder(w).Encode(map[string]any{"result": json.RawMessage(data)}); err != nil {
			t.Error(err)
		}
	}))
}

func localPort(s *httptest.Server) string {
	return strconv.Itoa(s.Listener.Addr().(*net.TCPAddr).Port)
}

func (f *fixture) args(t *testing.T) []string {
	t.Helper()
	file := filepath.Join(t.TempDir(), "genesis.json")
	check(t, os.WriteFile(file, f.genesis, 0600))
	return []string{"--genesis", file, "--pin", f.pin, "--height", "2", "--tx", f.txID}
}

func TestCollectAndReplay(t *testing.T) {
	f := makeFixture(t)
	args := f.args(t)
	out := filepath.Join(t.TempDir(), "inclusion.json")
	s := f.rpc(t, "")
	got, err := run(append(args, "--port", localPort(s), "--out", out))
	s.Close()
	check(t, err)
	if got == nil || !got.Included || got.SignedPower != 4000 {
		t.Fatal("missing inclusion")
	}
	replayed, err := run(append(args, "--in", out))
	check(t, err)
	if *replayed != *got {
		t.Fatal("offline report diverged")
	}
	data, err := readFile(out, maxFile)
	check(t, err)
	if !bytes.Equal(data, append(encode(t, f.proof), '\n')) {
		t.Fatal("unexpected proof export")
	}
	if writeFile(out, f.proof) == nil {
		t.Fatal("overwrote existing output")
	}
	for _, extra := range [][]string{
		{"--in", out, "--out", out},
		{"--in", out, "--port", "26657"},
		{"--in", ""},
		{"--out", ""},
		{"--in", out, "--height", "257"},
		{"--in", out, "--height", "1"},
		{"--in", out, "--tx", digest(nil)},
		{"--in", out, "--pin", digest(nil)},
		{"--in", out, "--tx", "invalid"},
		{"--in", out, "--pin", "invalid"},
		{"--port", "0"},
		{"--port", "65536"},
	} {
		if r, err := run(append(args, extra...)); err == nil || r != nil {
			t.Fatalf("accepted %v", extra)
		}
	}
	for _, bad := range [][]byte{
		append([]byte("{\"extra\":true,"), data[1:]...),
		append([]byte("{\"format\":\"other\","), data[1:]...),
		append([]byte(" "), data...),
		data[:len(data)/2],
	} {
		if _, err = decodeProof(bad); err == nil {
			t.Fatal("accepted noncanonical input")
		}
	}
}

func TestRejectUnconfirmedAndInconsistentRPC(t *testing.T) {
	f := makeFixture(t)
	args := f.args(t)
	for _, fault := range []string{"pending", "wrong block", "wrong parts", "bad data", "missing transaction"} {
		t.Run(fault, func(t *testing.T) {
			s := f.rpc(t, fault)
			defer s.Close()
			out := filepath.Join(t.TempDir(), "proof.json")
			cli := append(args, "--port", localPort(s), "--out", out)
			if fault == "missing transaction" {
				cli = append(cli, "--tx", digest(nil))
			}
			if r, err := run(cli); err == nil || r != nil {
				t.Fatal("accepted inconsistent RPC")
			}
			if _, err := os.Stat(out); !os.IsNotExist(err) {
				t.Fatal("unexpected output file")
			}
		})
	}
}

func TestRedirectAndReadLimit(t *testing.T) {
	var count atomic.Int32
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		count.Add(1)
		http.Redirect(w, r, "/other", http.StatusFound)
	}))
	defer s.Close()
	port := s.Listener.Addr().(*net.TCPAddr).Port
	if _, err := collect(port, digest(nil), 1, digest(nil)); err == nil || count.Load() != 1 {
		t.Fatal("redirect followed")
	}
	_, err := bounded(bytes.NewReader([]byte("123")), 2)
	if err == nil {
		t.Fatal("unbounded read")
	}
	data, err := bounded(bytes.NewReader([]byte("123")), 3)
	check(t, err)
	if string(data) != "123" {
		t.Fatalf("unexpected data %q", data)
	}
}
