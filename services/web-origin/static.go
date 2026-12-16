package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

var domains = []string{"talvachain.com", "talvascan.com", "talvawallet.com", "talvapay.com", "talvafinance.com", "talva.net"}

// Explicit names avoid publishing stray uploads, indices and backup files.
// Never convert an HTTP path into a filesystem path.
var files = map[string]string{
	"index.html": "text/html; charset=utf-8", "guide/index.html": "text/html; charset=utf-8",
	"site.css": "text/css; charset=utf-8", "site.js": "text/javascript; charset=utf-8",
	"preview.png": "image/png",
	"robots.txt": "text/plain; charset=utf-8", "sitemap.xml": "application/xml; charset=utf-8",
	"geist.woff2": "font/woff2", "Geist-OFL.txt": "text/plain; charset=utf-8",
	"tlv-512.png": "image/png", "talva.svg": "image/svg+xml", "scan.svg": "image/svg+xml",
	"wallet.svg": "image/svg+xml", "pay.svg": "image/svg+xml", "coin.svg": "image/svg+xml", "layers.svg": "image/svg+xml",
}

type asset struct {
	body                []byte
	contentType, policy string
}
type origin struct {
	pages   map[string]map[string]asset
	pauses  *os.Root
	traffic *budget
	stats   map[string]*tally
}

func newOrigin(pages map[string]map[string]asset, pauses *os.Root) *origin {
	o := &origin{pages: pages, pauses: pauses, traffic: new(budget), stats: make(map[string]*tally, len(pages))}
	since := time.Now().Unix()
	for host := range pages {
		o.stats[host] = &tally{counts: totals{Since: since}}
	}
	return o
}

const basePolicy = "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'"

func pagePolicy(body []byte) (string, error) {
	const start = "<script type=\"application/ld+json\">"
	_, tail, ok := bytes.Cut(body, []byte(start))
	data, _, end := bytes.Cut(tail, []byte("</script>"))
	if !ok || !end || !json.Valid(data) {
		return "", errors.New("missing valid JSON-LD")
	}
	hash := sha256.Sum256(data)
	return basePolicy + "; img-src 'self'; font-src 'self'; style-src 'self'; script-src 'self' 'sha256-" + base64.StdEncoding.EncodeToString(hash[:]) + "'", nil
}

func readFile(root *os.Root, name string, max int64) ([]byte, error) {
	info, err := root.Lstat(name)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() < 1 || info.Size() > max {
		return nil, errors.New("invalid file")
	}
	fd, err := root.Open(name)
	if err != nil {
		return nil, err
	}
	defer fd.Close()
	live, err := fd.Stat()
	if err != nil || !os.SameFile(info, live) {
		return nil, errors.New("file changed")
	}
	data, err := io.ReadAll(io.LimitReader(fd, max+1))
	if err != nil || int64(len(data)) != info.Size() {
		return nil, errors.New("invalid size")
	}
	return data, nil
}

func loadPages(path string) (map[string]map[string]asset, error) {
	root, err := os.OpenRoot(path)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	pages := make(map[string]map[string]asset)
	for _, host := range domains {
		for _, dir := range []string{host, host + "/guide"} {
			st, err := root.Lstat(dir)
			if err != nil || !st.IsDir() {
				return nil, errors.New("invalid site directory")
			}
		}
		site := make(map[string]asset)
		for file, mime := range files {
			body, err := readFile(root, host+"/"+file, 2<<20)
			if err != nil {
				return nil, err
			}
			route, csp := "/"+file, basePolicy
			if strings.HasSuffix(file, "index.html") {
				route = strings.TrimSuffix(route, "index.html")
				csp, err = pagePolicy(body)
				if err != nil {
					return nil, err
				}
			}
			site[route] = asset{body, mime, csp}
		}
		pages[host] = site
	}
	return pages, nil
}

func remaining(root *os.Root, host string, now int64) int64 {
	body, err := readFile(root, host+".until", 32)
	if err != nil {
		return 0
	}
	s := strings.TrimSuffix(string(body), "\n")
	until, err := strconv.ParseInt(s, 10, 64)
	if err != nil || strconv.FormatInt(until, 10) != s || until <= now || until > now+300 {
		return 0
	}
	return until - now
}

func (o *origin) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("Cache-Control", "no-store")
	h.Set("Content-Security-Policy", basePolicy)
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("X-Frame-Options", "DENY")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("Cross-Origin-Opener-Policy", "same-origin")
	h.Set("Cross-Origin-Resource-Policy", "same-origin")
	h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()")
	status, planned := 200, false
	fail := func(code int) {
		status = code
		h.Set("Connection", "close")
		http.Error(w, http.StatusText(code), code)
	}
	host := strings.TrimSuffix(strings.ToLower(r.Host), ":443")
	apex := strings.TrimPrefix(host, "www.")
	site, ok := o.pages[apex]
	if !ok || r.TLS == nil || strings.ToLower(r.TLS.ServerName) != host {
		if r.URL.Path == healthPath {
			fail(404)
			return
		}
		fail(421)
		return
	}
	stats := o.stats[apex]
	if r.URL.Path == healthPath {
		if host != apex || !localRead(r) {
			stats.record(404, false)
			fail(404)
			return
		}
		h.Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(stats.snapshot())
		return
	}
	defer func() { stats.record(status, planned) }()
	if !o.traffic.take(time.Now()) {
		h.Set("Retry-After", "1")
		fail(429)
		return
	}
	if r.Method != "GET" && r.Method != "HEAD" {
		h.Set("Allow", "GET, HEAD")
		fail(405)
		return
	}
	if r.ContentLength != 0 || len(r.TransferEncoding) > 0 || r.URL.IsAbs() || r.URL.Host != "" || r.URL.EscapedPath() != r.URL.Path {
		fail(400)
		return
	}
	path := r.URL.Path
	switch path {
	case "/index.html":
		path = "/"
	case "/guide", "/guide/index.html":
		path = "/guide/"
	}
	a, ok := site[path]
	if !ok {
		fail(404)
		return
	}
	if delay := remaining(o.pauses, apex, time.Now().Unix()); delay > 0 {
		planned = true
		h.Set("Retry-After", strconv.FormatInt(delay, 10))
		fail(503)
		return
	}
	if apex != host || path != r.URL.Path {
		status = 308
		h.Set("Location", "https://"+apex+path)
		w.WriteHeader(308)
		return
	}
	h.Set("Content-Security-Policy", a.policy)
	h.Set("Content-Type", a.contentType)
	h.Set("Content-Length", strconv.Itoa(len(a.body)))
	h.Set("Cache-Control", "public, max-age=0, must-revalidate")
	w.WriteHeader(200)
	if r.Method == "GET" {
		_, _ = w.Write(a.body)
	}
}
