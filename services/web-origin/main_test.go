package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func write(t *testing.T, root, name string, body []byte) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(root, name), body, 0600); err != nil {
		t.Fatal(err)
	}
}

func siteTree(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	for _, host := range domains {
		if err := os.MkdirAll(filepath.Join(dir, host, "guide"), 0700); err != nil {
			t.Fatal(err)
		}
		for name := range files {
			write(t, dir, host+"/"+name, []byte(host+name+"<script type=\"application/ld+json\">{}</script>"))
		}
	}
	return dir
}

func testServer(t *testing.T) (*origin, string) {
	t.Helper()
	pages, err := loadPages(siteTree(t))
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	root, err := os.OpenRoot(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { root.Close() })
	return newOrigin(pages, root), dir
}

func request(t *testing.T, s *origin, method, host, sni, path string, status int) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, path, nil)
	r.Host = host
	r.TLS = &tls.ConnectionState{ServerName: sni}
	r.Header.Set("X-Forwarded-Host", "bad.invalid")
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	if status != w.Code {
		t.Fatalf("%s %s %s received %d, want %d", method, host, path, w.Code, status)
	}
	if status >= 400 && w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("cacheable error")
	}
	return w
}

func TestRoutes(t *testing.T) {
	s, _ := testServer(t)
	hash := sha256.Sum256([]byte("{}"))
	for _, host := range domains {
		for path, asset := range s.pages[host] {
			w := request(t, s, "GET", host+":443", host, path, 200)
			if !strings.HasPrefix(w.Body.String(), host) || w.Header().Get("Content-Type") != asset.contentType {
				t.Fatal("site crossover")
			}
			if strings.HasSuffix(path, "/") && !strings.Contains(w.Header().Get("Content-Security-Policy"), base64.StdEncoding.EncodeToString(hash[:])) {
				t.Fatal("incorrect JSON-LD digest")
			}
			if request(t, s, "HEAD", host, host, path, 200).Body.Len() != 0 {
				t.Fatal("HEAD body")
			}
		}
		for from, to := range map[string]string{"/index.html": "/", "/guide": "/guide/", "/guide/index.html": "/guide/"} {
			for _, alias := range []string{host, "www." + host} {
				if request(t, s, "GET", alias, alias, from+"?ref=unused", 308).Header().Get("Location") != "https://"+host+to {
					t.Fatal("redirect")
				}
			}
		}
		alias := "www." + host
		request(t, s, "GET", alias, alias, "/", 308)
		request(t, s, "GET", host, alias, "/", 421)
		request(t, s, "GET", host, "", "/", 421)
	}
}

func TestRefusals(t *testing.T) {
	s, _ := testServer(t)
	host := domains[0]
	request(t, s, "GET", "other.invalid", "other.invalid", "/", 421)
	request(t, s, "GET", host, domains[1], "/", 421)
	request(t, s, "GET", host+":80", host, "/", 421)
	for _, path := range []string{"/private/overview", "/guide/../index.html", "/.git/config", "//", "/site.js.map", "/owner", "/rpc", "/guide/extra", "/data.json"} {
		request(t, s, "GET", host, host, path, 404)
	}
	for _, path := range []string{"/%2e%2e/", "/%2f", "https://other.invalid/"} {
		request(t, s, "GET", host, host, path, 400)
	}
	for _, verb := range []string{"OPTIONS", "POST", "PATCH", "TRACE", "PUT", "DELETE"} {
		request(t, s, verb, host, host, "/", 405)
	}
	s.traffic = &budget{last: time.Now().Add(time.Hour)}
	request(t, s, "GET", host, host, "/", 429)
}

func TestPause(t *testing.T) {
	s, dir := testServer(t)
	host := domains[0]
	for _, v := range []string{"", "0", "-1", "invalid", "9999999999"} {
		write(t, dir, host+".until", []byte(v))
		request(t, s, "GET", host, host, "/", 200)
	}
	now := time.Now().Unix()
	until := big.NewInt(now + 300).String()
	write(t, dir, host+".until", []byte(until+"\n"))
	if remaining(s.pauses, host, now) != 300 || remaining(s.pauses, host, now-1) != 0 || remaining(s.pauses, host, now+300) != 0 {
		t.Fatal("expiration")
	}
	if request(t, s, "GET", host, host, "/", 503).Header().Get("Retry-After") == "" {
		t.Fatal("no retry interval")
	}
	request(t, s, "GET", domains[1], domains[1], "/", 200)
}

func TestBoundaries(t *testing.T) {
	for _, s := range []string{"", "bad", "0.0.0.0/0", "::/0", "127.0.0.0/8", "192.0.2.3/24", "::ffff:192.0.2.1/128"} {
		if _, err := parseRanges([]byte(s)); err == nil {
			t.Fatal("bad range accepted")
		}
	}
	ranges, err := parseRanges([]byte("192.0.2.0/24\n2001:db8::/32\n"))
	if err != nil {
		t.Fatal(err)
	}
	for addr, want := range map[string]bool{"127.0.0.1": true, "127.0.0.2": false, "::1": false, "192.0.2.1": true, "::ffff:192.0.2.9": true, "192.0.3.1": false, "2001:db8::1": true, "2001:db9::1": false} {
		if allowed(netip.MustParseAddr(addr), ranges) != want {
			t.Fatal(addr)
		}
	}
	dir := siteTree(t)
	path := filepath.Join(dir, domains[0], "site.js")
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("site.css", path); err != nil {
		t.Fatal(err)
	}
	if _, err := loadPages(dir); err == nil {
		t.Fatal("asset symlink accepted")
	}
	if _, err := pagePolicy([]byte("missing")); err == nil {
		t.Fatal("invalid metadata accepted")
	}
}

func testTLS(t *testing.T) *tls.Config {
	dir := t.TempDir()
	for i, host := range domains {
		key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
		if err != nil {
			t.Fatal(err)
		}
		leaf := &x509.Certificate{SerialNumber: big.NewInt(int64(i + 1)), DNSNames: []string{host, "www." + host}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour)}
		der, err := x509.CreateCertificate(rand.Reader, leaf, leaf, &key.PublicKey, key)
		if err != nil {
			t.Fatal(err)
		}
		priv, err := x509.MarshalECPrivateKey(key)
		if err != nil {
			t.Fatal(err)
		}
		write(t, dir, host+".key", pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: priv}))
		write(t, dir, host+".crt", pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}))
	}
	cfg, err := loadTLS(dir)
	if err != nil || cfg.MinVersion < tls.VersionTLS12 {
		t.Fatal("TLS configuration", err)
	}
	return cfg
}

func TestTLSSelection(t *testing.T) {
	cfg := testTLS(t)
	for _, host := range domains {
		for _, name := range []string{host, "www." + host} {
			pair, err := cfg.GetCertificate(&tls.ClientHelloInfo{ServerName: name})
			if err != nil || pair.Leaf.VerifyHostname(name) != nil {
				t.Fatal(name)
			}
		}
	}
	for _, name := range []string{"", "unknown.example", "api." + domains[0]} {
		if _, err := cfg.GetCertificate(&tls.ClientHelloInfo{ServerName: name}); err == nil {
			t.Fatal("unknown SNI accepted")
		}
	}
}

func TestLoopbackHTTPS(t *testing.T) {
	cfg := testTLS(t)
	origin, _ := testServer(t)
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() { done <- launch(ln, nil, cfg, origin) }()
	defer func() { ln.Close(); <-done }()
	host := domains[0]
	pair, err := cfg.GetCertificate(&tls.ClientHelloInfo{ServerName: host})
	if err != nil {
		t.Fatal(err)
	}
	roots := x509.NewCertPool()
	roots.AddCert(pair.Leaf)
	tr := &http.Transport{TLSClientConfig: &tls.Config{RootCAs: roots, ServerName: host}}
	defer tr.CloseIdleConnections()
	client := &http.Client{Transport: tr, Timeout: 3 * time.Second}
	for _, test := range []struct {
		method, host string
		code         int
	}{
		{"GET", host, 200}, {"HEAD", host, 200}, {"GET", domains[1], 421}, {"OPTIONS", host, 405},
	} {
		req, err := http.NewRequest(test.method, "https://"+ln.Addr().String()+"/", nil)
		if err != nil {
			t.Fatal(err)
		}
		req.Host = test.host
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		data, err := io.ReadAll(res.Body)
		res.Body.Close()
		if err != nil || res.StatusCode != test.code || res.TLS.Version < tls.VersionTLS12 || test.method == "HEAD" && len(data) != 0 {
			t.Fatalf("%v: code %d, read %v", test, res.StatusCode, err)
		}
	}
	probe, err := http.NewRequest("GET", "https://"+ln.Addr().String()+healthPath, nil)
	if err != nil {
		t.Fatal(err)
	}
	probe.Host = host
	res, err := client.Do(probe)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != 200 || res.Header.Get("Cache-Control") != "no-store" {
		t.Fatal("no protected snapshot")
	}
	expected := totals{Since: origin.stats[host].snapshot().Since, Requests: 3, Blocked: 1}
	verifySnapshot(t, res.Body, expected)
}

func TestPublicBuild(t *testing.T) {
	path := os.Getenv("TALVA_TEST_PUBLIC")
	if path == "" {
		t.Skip("optional generated bundle")
	}
	pages, err := loadPages(path)
	if err != nil {
		t.Fatal(err)
	}
	for _, host := range domains {
		if !strings.Contains(string(pages[host]["/robots.txt"].body), "https://"+host+"/sitemap.xml") {
			t.Fatal(host)
		}
		for _, route := range []string{"/", "/guide/"} {
			if !strings.Contains(string(pages[host][route].body), "<link rel=\"canonical\" href=\"https://"+host+route+"\">") {
				t.Fatal(host, route)
			}
		}
	}
}
