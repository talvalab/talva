package main

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync"
	"testing"
	"time"
)

func verifySnapshot(t *testing.T, body io.Reader, want totals) {
	t.Helper()
	b, err := io.ReadAll(body)
	expected, _ := json.Marshal(want)
	if err != nil || string(b) != string(expected)+"\n" || want.Since <= 0 {
		t.Fatalf("unexpected snapshot %s, want %s", b, expected)
	}
}

func probe(s *origin, method, path, host, sni, remote, local string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, nil)
	r.Host = host
	r.TLS = &tls.ConnectionState{ServerName: sni}
	r.RemoteAddr = remote
	r = r.WithContext(context.WithValue(r.Context(), http.LocalAddrContextKey, &net.TCPAddr{IP: net.ParseIP(local), Port: 443}))
	for _, key := range []string{"X-Real-IP", "X-Forwarded-For", "CF-Connecting-IP"} {
		r.Header.Set(key, "127.0.0.1")
	}
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	return w
}

func TestLocalHealthOnly(t *testing.T) {
	s, _ := testServer(t)
	host := domains[0]
	const loop = "127.0.0.1"
	const peer = loop + ":1234"
	for _, test := range []struct{ method, path, name, sni, remote, local string }{
		{"GET", healthPath, host, host, "192.0.2.1:8181", loop},
		{"GET", healthPath, host, host, "[2001:db8::1]:8181", loop},
		{"GET", healthPath, host, host, peer, "192.0.2.1"},
		{"GET", healthPath, host, host, "127.0.0.2:1234", loop},
		{"GET", healthPath, host, domains[2], peer, loop},
		{"GET", healthPath, "www." + host, "www." + host, peer, loop},
		{"GET", healthPath + "?x", host, host, peer, loop},
		{"GET", "/%5ftalva_health", host, host, peer, loop},
		{"HEAD", healthPath, host, host, peer, loop},
		{"POST", healthPath, host, host, peer, loop},
	} {
		w := probe(s, test.method, test.path, test.name, test.sni, test.remote, test.local)
		if w.Code != 404 || w.Header().Get("Cache-Control") != "no-store" || w.Body.String() != "Not Found\n" {
			t.Fatalf("health disclosed %v", test)
		}
	}
}

func TestHostCounters(t *testing.T) {
	s, dir := testServer(t)
	host := domains[0]
	read := func(name string, counts totals) {
		w := probe(s, "GET", healthPath, name, name, "127.0.0.1:2222", "127.0.0.1")
		if w.Code != 200 || w.Header().Get("Content-Type") != "application/json" {
			t.Fatal(w.Code)
		}
		counts.Since = s.stats[host].snapshot().Since
		verifySnapshot(t, w.Body, counts)
	}
	read(host, totals{})
	request(t, s, "GET", host, domains[1], "/", 421)
	request(t, s, "GET", host, host, "/", 200)
	request(t, s, "HEAD", host, host, "/", 200)
	request(t, s, "GET", "www."+host, "www."+host, "/", 308)
	request(t, s, "GET", host, host, "/unknown", 404)
	request(t, s, "GET", host, host, "/%2f", 400)
	request(t, s, "POST", host, host, "/", 405)
	write(t, dir, host+".until", []byte(strconv.FormatInt(time.Now().Unix()+120, 10)))
	request(t, s, "HEAD", host, host, "/", 503)
	s.traffic = &budget{last: time.Now().Add(time.Hour)}
	request(t, s, "GET", host, host, "/", 429)
	read(host, totals{Requests: 8, Blocked: 3, Limited: 1, Maintenance: 1})
	read(domains[1], totals{})
}

func TestConcurrentTotals(t *testing.T) {
	var m tally
	var wg sync.WaitGroup
	for range 16 {
		wg.Go(func() {
			for range 50 {
				m.record(503, false)
				m.record(503, true)
				m.record(502, false)
				m.record(429, false)
				m.snapshot()
			}
		})
	}
	wg.Wait()
	if m.snapshot() != (totals{Requests: 3200, Degraded: 1600, Blocked: 800, Limited: 800, Maintenance: 800}) {
		t.Fatal(m.snapshot())
	}
}
