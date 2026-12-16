// Linux systemd socket-activated HTTPS server for public static files.
package main

import (
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/netip"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

const base = "/srv/talva/"

func parseRanges(body []byte) ([]netip.Prefix, error) {
	var list []netip.Prefix
	for _, line := range strings.Split(strings.TrimSpace(string(body)), "\n") {
		line = strings.TrimSpace(line)
		p, err := netip.ParsePrefix(line)
		if err != nil || p.Bits() < 8 || p.Masked() != p || p.Addr().Is4In6() || !p.Addr().IsGlobalUnicast() || p.Addr().IsPrivate() {
			return nil, errors.New("invalid edge CIDR")
		}
		list = append(list, p)
	}
	return list, nil
}

func allowed(addr netip.Addr, ranges []netip.Prefix) bool {
	addr = addr.Unmap()
	if addr == netip.AddrFrom4([4]byte{127, 0, 0, 1}) {
		return true
	}
	for _, p := range ranges {
		if p.Contains(addr) {
			return true
		}
	}
	return false
}

// Shared request budget. Never trust or key state by client-supplied addresses.
type budget struct {
	mu     sync.Mutex
	tokens float64
	last   time.Time
}

func (b *budget) take(now time.Time) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	if now.After(b.last) {
		b.tokens = min(500, b.tokens+now.Sub(b.last).Seconds()*250)
		b.last = now
	}
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}

type limitedConn struct {
	net.Conn
	closeOnce sync.Once
	slots     chan struct{}
}

func (c *limitedConn) Close() error {
	err := c.Conn.Close()
	c.closeOnce.Do(func() { <-c.slots })
	return err
}

type edgeListener struct {
	net.Listener
	ranges []netip.Prefix
	slots  chan struct{}
}

func (l *edgeListener) Accept() (net.Conn, error) {
	for {
		c, err := l.Listener.Accept()
		if err != nil {
			return nil, err
		}
		if a, ok := c.RemoteAddr().(*net.TCPAddr); ok && allowed(a.AddrPort().Addr(), l.ranges) {
			select {
			case l.slots <- struct{}{}:
				return &limitedConn{Conn: c, slots: l.slots}, nil
			default:
			}
		}
		c.Close()
	}
}

func loadTLS(dir string) (*tls.Config, error) {
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	pairs := map[string]*tls.Certificate{}
	for _, host := range domains {
		crt, err := readFile(root, host+".crt", 256<<10)
		if err != nil {
			return nil, err
		}
		key, err := readFile(root, host+".key", 32<<10)
		if err != nil {
			return nil, err
		}
		pair, err := tls.X509KeyPair(crt, key)
		if err != nil {
			return nil, err
		}
		leaf := pair.Leaf
		now := time.Now()
		if leaf == nil || now.Before(leaf.NotBefore) || !now.Before(leaf.NotAfter) {
			return nil, errors.New("certificate is outside its validity window")
		}
		for _, name := range []string{host, "www." + host} {
			if err := leaf.VerifyHostname(name); err != nil {
				return nil, err
			}
			pairs[name] = &pair
		}
	}
	return &tls.Config{
		MinVersion: tls.VersionTLS12,
		GetCertificate: func(hello *tls.ClientHelloInfo) (*tls.Certificate, error) {
			pair := pairs[strings.ToLower(hello.ServerName)]
			if pair == nil {
				return nil, errors.New("unknown site")
			}
			return pair, nil
		},
	}, nil
}

func socket() (net.Listener, error) {
	if os.Getenv("LISTEN_PID") != strconv.Itoa(os.Getpid()) || os.Getenv("LISTEN_FDS") != "1" {
		return nil, errors.New("expected one systemd socket")
	}
	fd := os.NewFile(3, "https")
	if fd == nil {
		return nil, errors.New("missing fd 3")
	}
	defer fd.Close()
	ln, err := net.FileListener(fd)
	if err != nil {
		return nil, err
	}
	if a, ok := ln.Addr().(*net.TCPAddr); !ok || a.Port != 443 {
		ln.Close()
		return nil, errors.New("expected TCP port 443")
	}
	return ln, nil
}

func serve() error {
	ln, err := socket()
	if err != nil {
		return err
	}
	defer ln.Close()
	root, err := os.OpenRoot(base)
	if err != nil {
		return err
	}
	defer root.Close()
	raw, err := readFile(root, "edge-cidrs.txt", 65536)
	if err != nil {
		return err
	}
	ranges, err := parseRanges(raw)
	if err != nil {
		return err
	}
	cfg, err := loadTLS(base + "tls")
	if err != nil {
		return err
	}
	pages, err := loadPages(base + "current/public")
	if err != nil {
		return err
	}
	pauses, err := os.OpenRoot(base + "pauses")
	if err != nil {
		return err
	}
	defer pauses.Close()
	return launch(ln, ranges, cfg, &origin{pages, pauses, new(budget)})
}

func launch(ln net.Listener, ranges []netip.Prefix, cfg *tls.Config, handler http.Handler) error {
	proto := new(http.Protocols)
	proto.SetHTTP1(true)
	srv := http.Server{
		Handler: handler, TLSConfig: cfg, Protocols: proto,
		DisableGeneralOptionsHandler: true, MaxHeaderBytes: 16384,
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 8 * time.Second,
		WriteTimeout: 12 * time.Second, IdleTimeout: 20 * time.Second,
		ErrorLog: log.New(io.Discard, "", 0),
	}
	return srv.ServeTLS(&edgeListener{ln, ranges, make(chan struct{}, 128)}, "", "")
}
func main() {
	if err := serve(); err != nil {
		fmt.Fprintln(os.Stderr, "web-origin startup or listener failure:", err)
		os.Exit(1)
	}
}
