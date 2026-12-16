// Forced SSH command for website continuity. No HTTP listener or chain access.
package main

import (
	"bytes"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"time"
)

var names = []string{"talvachain.com", "talvascan.com", "talvawallet.com", "talvapay.com", "talvafinance.com", "talva.net"}

const directory = "/srv/talva/pauses"

type counters struct {
	Since       int64  `json:"since"`
	Requests    uint64 `json:"requests"`
	Blocked     uint64 `json:"blocked"`
	Limited     uint64 `json:"limited"`
	Degraded    uint64 `json:"degraded"`
	Maintenance uint64 `json:"maintenance"`
}

func decodeStats(body io.Reader, now int64) *counters {
	buf, err := io.ReadAll(io.LimitReader(body, 1025))
	if err != nil || len(buf) > 1024 {
		return nil
	}
	// Canonical schema is restricted to six integer counters. No reflected text.
	raw := map[string]*uint64{}
	if json.Unmarshal(buf, &raw) != nil || len(raw) != 6 {
		return nil
	}
	for _, k := range []string{"since", "requests", "blocked", "limited", "degraded", "maintenance"} {
		if raw[k] == nil {
			return nil
		}
	}
	var result counters
	decoder := json.NewDecoder(bytes.NewReader(buf))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&result) != nil || result.Since <= 0 || result.Since > now || result.Blocked > result.Requests ||
		result.Limited > result.Blocked || result.Maintenance > result.Requests-result.Blocked ||
		result.Degraded > result.Requests-result.Blocked-result.Maintenance {
		return nil
	}
	return &result
}

func stats(client *http.Client, domain string) *counters {
	req, err := http.NewRequest(http.MethodGet, "https://127.0.0.1:443/_talva_health", nil)
	if err != nil {
		return nil
	}
	req.Host = domain
	r, err := client.Do(req)
	if err != nil {
		return nil
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		return nil
	}
	return decodeStats(r.Body, time.Now().Unix())
}

type site struct {
	Stats  *counters `json:"stats,omitempty"`
	Host   string    `json:"host"`
	Until  int64     `json:"until"`
	Status int       `json:"status"`
}
type response struct {
	Time  int64  `json:"time"`
	Sites []site `json:"sites"`
}

func parse(cmd string) (string, string, error) {
	if cmd == "status" {
		return cmd, "", nil
	}
	action, d, ok := strings.Cut(cmd, " ")
	if !ok || (action != "pause" && action != "resume") || !slices.Contains(names, d) {
		return "", "", errors.New("unsupported request")
	}
	return action, d, nil
}

func change(dir, cmd string, now int64) error {
	action, d, err := parse(cmd)
	if err != nil || action == "status" {
		return err
	}
	file := filepath.Join(dir, d+".until")
	if action == "resume" {
		err = os.Remove(file)
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	tmp, err := os.CreateTemp(dir, ".pause-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err = fmt.Fprintln(tmp, now+300); err == nil {
		err = tmp.Chmod(0640)
	}
	if e := tmp.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	return os.Rename(tmp.Name(), file)
}

func paused(dir, d string, now int64) int64 {
	b, err := os.ReadFile(filepath.Join(dir, d+".until"))
	if err != nil {
		return 0
	}
	ts, err := strconv.ParseInt(strings.TrimSuffix(string(b), "\n"), 10, 64)
	if err != nil || ts <= now || ts > now+300 {
		return 0
	}
	return ts
}

func probe(d string, row *site) int {
	// The exact leaf certificate copied by the administrator is our private trust anchor.
	b, err := os.ReadFile("/etc/talva/public/" + d + ".crt")
	if err != nil {
		return 0
	}
	p, _ := pem.Decode(b)
	if p == nil {
		return 0
	}
	leaf, err := x509.ParseCertificate(p.Bytes)
	if err != nil {
		return 0
	}
	roots := x509.NewCertPool()
	roots.AddCert(leaf)
	transport := &http.Transport{TLSClientConfig: &tls.Config{MinVersion: tls.VersionTLS12, RootCAs: roots, ServerName: d}, DisableKeepAlives: true}
	defer transport.CloseIdleConnections()
	client := &http.Client{Transport: transport, Timeout: 2 * time.Second, CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }}
	req, err := http.NewRequest(http.MethodHead, "https://"+net.JoinHostPort("127.0.0.1", "443")+"/", nil)
	if err != nil {
		return 0
	}
	req.Host = d
	result, err := client.Do(req)
	if err != nil {
		return 0
	}
	result.Body.Close()
	row.Stats = stats(client, d)
	return result.StatusCode
}

// A socket-activated origin can start a second after the first request.
// Record completion time after all probes so its start never appears in the future.
func (out *response) complete(now int64) {
	out.Time = now
	for i := range out.Sites {
		if out.Sites[i].Until <= now {
			out.Sites[i].Until = 0
		}
	}
}

func main() {
	if os.Geteuid() == 0 || len(os.Args) != 1 {
		os.Exit(1)
	}
	cmd := os.Getenv("SSH_ORIGINAL_COMMAND")
	if _, _, err := parse(cmd); err != nil {
		os.Exit(2)
	}
	lock, err := os.Open(directory)
	if err != nil {
		os.Exit(3)
	}
	defer lock.Close()
	if syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB) != nil {
		os.Exit(4)
	}
	now := time.Now().Unix()
	if change(directory, cmd, now) != nil {
		os.Exit(5)
	}
	out := response{Time: now, Sites: make([]site, len(names))}
	done := make(chan int, len(names))
	for i, d := range names {
		go func() {
			row := site{Host: d, Until: paused(directory, d, now)}
			row.Status = probe(d, &row)
			out.Sites[i] = row
			done <- i
		}()
	}
	for range names {
		<-done
	}
	out.complete(time.Now().Unix())
	if json.NewEncoder(os.Stdout).Encode(out) != nil {
		os.Exit(6)
	}
}
