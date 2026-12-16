// Forced SSH command for website continuity. No HTTP listener or chain access.
package main

import (
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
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

type site struct {
	Host   string `json:"host"`
	Until  int64  `json:"until"`
	Status int    `json:"status"`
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

func probe(d string) int {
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
	return result.StatusCode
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
			out.Sites[i] = site{d, paused(directory, d, now), probe(d)}
			done <- i
		}()
	}
	for range names {
		<-done
	}
	if json.NewEncoder(os.Stdout).Encode(out) != nil {
		os.Exit(6)
	}
}
