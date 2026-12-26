package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"io"
	"mime"
	"net"
	"net/http"
	"sync"
	"time"
)

// The browser cannot call this API. Only the local Node hub receives the
// process-scoped Bearer credential. The hub handles the browser session.
type control struct {
	ctx      context.Context
	host     string
	secret   string
	services []*service
	hubPort  int
	queries  chan struct{}
}

func newControl(ctx context.Context, host string) *control {
	key := make([]byte, 32)
	rand.Read(key)
	return &control{ctx: ctx, host: host, secret: hex.EncodeToString(key), queries: make(chan struct{}, 8)}
}

// Configure before accepting requests, once Node reports its bound port.
func (c *control) configure(root string, choices []selection) {
	for _, choice := range choices {
		c.services = append(c.services, &service{selection: choice, root: root, hubPort: c.hubPort})
	}
}

func (c *control) stopAll() {
	var wg sync.WaitGroup
	for _, s := range c.services {
		wg.Go(s.stop)
	}
	wg.Wait()
}

func reply(w http.ResponseWriter, status int, result any) {
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(result)
}

func failure(w http.ResponseWriter, status int, message string) {
	reply(w, status, map[string]string{"error": message})
}

func (c *control) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
	peer, _, _ := net.SplitHostPort(r.RemoteAddr)
	if r.Host != c.host || peer != "127.0.0.1" || len(r.Header.Values("Origin")) != 0 || len(r.Header.Values("Authorization")) != 1 ||
		subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+c.secret)) != 1 {
		failure(w, 403, "拒绝访问本机启动器。")
		return
	}
	if c.ctx.Err() != nil {
		failure(w, 503, "启动器即将退出。")
		return
	}
	switch r.RequestURI {
	case "/status":
		if r.Method != "GET" {
			failure(w, 405, "不支持该操作。")
			return
		}
		type status struct {
			spec
			State string `json:"state"`
		}
		services := make([]status, 0, len(c.services))
		for _, s := range c.services {
			services = append(services, status{s.spec, s.state()})
		}
		reply(w, 200, map[string][]status{"services": services})
		return
	case "/open", "/stop", "/query/cache", "/query/queue", "/query/kube", "/query/loki", "/query/team", "/query/access":
		if r.Method != "POST" {
			failure(w, 405, "不支持该操作。")
			return
		}
	default:
		failure(w, 404, "未知操作。")
		return
	}
	kind, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || kind != "application/json" || len(r.Header.Values("Content-Type")) != 1 {
		failure(w, 415, "需要 JSON 请求。")
		return
	}
	if r.RequestURI != "/open" && r.RequestURI != "/stop" {
		c.query(w, r)
		return
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 512))
	decoder.DisallowUnknownFields()
	var body struct {
		ID string `json:"id"`
	}
	if decoder.Decode(&body) != nil || decoder.Decode(new(any)) != io.EOF {
		failure(w, 400, "请检查工具名称。")
		return
	}
	// Cancellation may race with the hub uploading the action body.
	if r.Context().Err() != nil || c.ctx.Err() != nil {
		failure(w, 503, "操作已取消。")
		return
	}
	for _, s := range c.services {
		if s.ID != body.ID {
			continue
		}
		if r.RequestURI == "/stop" {
			s.stop()
			reply(w, 200, map[string]bool{"stopped": true})
			return
		}
		url, err := s.open(c.ctx, r.Context())
		if err != nil {
			failure(w, 409, err.Error())
			return
		}
		reply(w, 200, map[string]string{"url": url})
		return
	}
	failure(w, 404, "工具不存在。")
}

func (c *control) server() *http.Server {
	return &http.Server{
		Handler:        c,
		ReadTimeout:    3 * time.Second,
		WriteTimeout:   12 * time.Second,
		IdleTimeout:    15 * time.Second,
		MaxHeaderBytes: 8 << 10,
	}
}
