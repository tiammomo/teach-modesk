package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"syscall"
	"time"
)

//go:embed dist/workspace.js web/index.html web/demo.js web/advisor.js web/workspace.js web/mark.svg web/style.css web/desk.css web/MoDeskHan.woff2
var files embed.FS

var address = "127.0.0.1:4314"
var home = "http://" + address

func respond(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}
func failure(w http.ResponseWriter, s string) { respond(w, 400, map[string]string{"error": s}) }
func (a *App) handler(key string, touched *atomic.Int64) http.Handler {
	return singleDesk(a).handler(key, touched)
}

func (d *Desk) handler(key string, touched *atomic.Int64) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Cache-Control", "no-store")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Content-Security-Policy", "default-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'")
		h.Set("Referrer-Policy", "no-referrer")
		if r.Host != address || (r.Header.Get("Origin") != "" && r.Header.Get("Origin") != home) || (r.Header.Get("Sec-Fetch-Site") == "cross-site" && !(r.Method == "GET" && r.Header.Get("Sec-Fetch-Mode") == "navigate" && r.URL.Path == "/")) {
			http.Error(w, "仅支持本机访问", 403)
			return
		}
		route := r.URL.Path
		if r.Method == "GET" {
			if route == "/health" {
				w.Header().Set("Content-Type", "text/plain")
				fmt.Fprint(w, buildStamp(d.readOnly))
				return
			}
			mime := map[string]string{"/": "text/html; charset=utf-8", "/workspace.js": "text/javascript; charset=utf-8", "/advisor.js": "text/javascript; charset=utf-8", "/desk.css": "text/css; charset=utf-8", "/style.css": "text/css; charset=utf-8", "/mark.svg": "image/svg+xml", "/MoDeskHan.woff2": "font/woff2"}[route]
			if mime == "" {
				http.NotFound(w, r)
				return
			}
			h.Set("Content-Type", mime)
			if route == "/" {
				route = "/index.html"
			}
			file := "web" + route
			if route == "/workspace.js" {
				file = "dist/workspace.js"
			}
			b, err := files.ReadFile(file)
			if err != nil {
				http.NotFound(w, r)
				return
			}
			if route == "/index.html" {
				before, rest, ok := bytes.Cut(b, []byte("<!-- teaching:start -->"))
				_, after, end := bytes.Cut(rest, []byte("<!-- teaching:end -->"))
				if !ok || !end {
					http.Error(w, "页面入口不完整", 500)
					return
				}
				touched.Store(time.Now().Unix())
				b = bytes.Join([][]byte{before, []byte(`<meta name="landesk-local" content="` + key + `">`), after}, nil)
			}
			_, _ = w.Write(b)
			return
		}
		if r.Method != "POST" || !strings.HasPrefix(route, "/api/") || r.Header.Get("X-LanDesk") != key || r.Header.Get("Origin") != home || !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") {
			http.Error(w, "请从本机重新打开 LanDesk", 403)
			return
		}
		touched.Store(time.Now().Unix())
		r.Body = http.MaxBytesReader(w, r.Body, 600*1024)
		dec := json.NewDecoder(r.Body)
		if route == "/api/site" {
			var input SiteCommand
			if !decodeOne(dec, &input) {
				failure(w, "网络名称不正确")
				return
			}
			if err := d.choose(input, r.Header.Get("X-LanDesk-Site")); err != nil {
				failure(w, err.Error())
				return
			}
			respond(w, 200, map[string]bool{"ok": true})
			return
		}
		d.RLock()
		defer d.RUnlock()
		a := d.active
		if route != "/api/state" && route != "/api/quit" {
			if d.readOnly {
				respond(w, 403, map[string]string{"error": "观察模式禁止更改数据"})
				return
			}
			if r.Header.Get("X-LanDesk-Site") != url.PathEscape(d.selection) {
				failure(w, "当前网络已切换，请刷新页面")
				return
			}
		}
		var err error
		switch route {
		case "/api/state", "/api/refresh":
			if route == "/api/refresh" {
				a.refresh()
			}
			out := a.state()
			out["access"] = d.summary()
			out["platform"] = runtime.GOOS
			out["version"] = version
			respond(w, 200, out)
			return
		case "/api/router/preview", "/api/router/sync":
			var in SnapshotInput
			if !decodeOne(dec, &in) {
				failure(w, "快照无效，请核对表头、数值和设备地址")
				return
			}
			if d.readPhysical != nil && route == "/api/router/sync" {
				n, _, readErr := d.readPhysical()
				a.Lock()
				matches := readErr == nil && n.Gateway == monitoredGateway && a.BoundGateway != "" && n.GatewayMAC == a.BoundGateway
				a.Unlock()
				if !matches {
					failure(w, "网关已切换，已拒绝本次同步，请重新选择工作区")
					return
				}
			}
			result, e := a.routerSnapshot(in, route == "/api/router/preview")
			if e != nil {
				failure(w, e.Error())
				return
			}
			respond(w, 200, result)
			return
		case "/api/ollama/models", "/api/ollama/interpret":
			d.infer(w, r, dec)
			return
		case "/api/bulk":
			var change BulkEdit
			if !decodeOne(dec, &change) {
				failure(w, "请选择要修改的设备与字段")
				return
			}
			count, e := a.bulkEdit(change)
			if e != nil {
				failure(w, e.Error())
				return
			}
			respond(w, 200, map[string]int{"changed": count})
			return
		case "/api/edit", "/api/remove":
			var d Device
			if dec.Decode(&d) != nil {
				failure(w, "设备资料格式不正确")
				return
			}
			err = a.update(d, route == "/api/remove")
		case "/api/preview", "/api/import":
			var input struct {
				Raw string `json:"raw"`
			}
			if dec.Decode(&input) != nil {
				failure(w, "清单过大或格式不正确")
				return
			}
			rows, e := parseImport(input.Raw)
			if e != nil {
				failure(w, e.Error())
				return
			}
			if route == "/api/preview" {
				respond(w, 200, rows)
				return
			}
			count, e := a.merge(rows)
			if e != nil {
				failure(w, e.Error())
				return
			}
			respond(w, 200, map[string]int{"added": count, "total": len(rows)})
			return
		case "/api/test":
			err = a.diagnose()
		case "/api/quit":
			d.once.Do(func() { close(d.exit) })
		default:
			http.NotFound(w, r)
			return
		}
		if err != nil {
			failure(w, err.Error())
			return
		}
		respond(w, 200, map[string]bool{"ok": true})
	})
}
func decodeOne(dec *json.Decoder, value any) bool {
	dec.DisallowUnknownFields()
	return dec.Decode(value) == nil && dec.Decode(new(any)) == io.EOF
}
func buildStamp(readOnly bool) string {
	return fmt.Sprintf("LanDesk/%s-%s-%t", version, runtime.GOOS, readOnly)
}
func reuseWindowsInstance(cfg options) bool {
	c := http.Client{Timeout: 2 * time.Second, Transport: &http.Transport{}, CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }}
	if res, e := c.Get(home + "/health"); e == nil {
		defer res.Body.Close()
		b, _ := io.ReadAll(io.LimitReader(res.Body, 80))
		if string(b) == buildStamp(cfg.Readonly) {
			launch(cfg)
			return true
		}
	}
	return false
}
func start(cfg options) error {
	readOnly := cfg.Readonly
	address = fmt.Sprintf("127.0.0.1:%d", cfg.Port)
	home = "http://" + address
	ln, err := net.Listen("tcp4", address)
	if err != nil {
		return listenFailure(runtime.GOOS, cfg, err, reuseWindowsInstance)
	}
	defer ln.Close()
	if cfg.Demo {
		return serveDemo(cfg, ln)
	}
	dir, err := appDir()
	if err != nil {
		return err
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	unlock, err := lockDir(dir)
	if err != nil {
		return err
	}
	defer unlock()
	d, err := loadDesk(dir, readOnly)
	if err != nil {
		return err
	}
	var seed [24]byte
	if _, err = rand.Read(seed[:]); err != nil {
		return err
	}
	var touched atomic.Int64
	touched.Store(time.Now().Unix())
	srv := &http.Server{Handler: d.handler(hex.EncodeToString(seed[:]), &touched), ReadHeaderTimeout: 3 * time.Second, ReadTimeout: 8 * time.Second, WriteTimeout: 70 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 16384}
	d.poll()
	signals, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	// A private pipe is held open by the launcher for this process only.
	if cfg.MoDesk && os.Getenv("MODESK_MANAGED") == "1" {
		go func() {
			_, _ = io.Copy(io.Discard, os.Stdin)
			stop()
		}()
	}
	shutdown := make(chan struct{})
	go func() {
		defer close(shutdown)
		tick := time.NewTicker(5 * time.Second)
		defer tick.Stop()
	loop:
		for {
			select {
			case <-tick.C:
				if cfg.Idle > 0 && time.Now().Unix()-touched.Load() > int64(cfg.Idle)*60 {
					break loop
				}
				d.poll()
			case <-signals.Done():
				break loop
			case <-d.exit:
				break loop
			}
		}
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx)
	}()
	go launch(cfg)
	err = srv.Serve(ln)
	if err == http.ErrServerClosed {
		<-shutdown
		return nil
	}
	return err
}
func main() {
	cfg, err := parseOptions(os.Args[1:])
	if cfg.Info {
		return
	}
	if err == nil {
		err = start(cfg)
	}
	if err != nil {
		log.Print(err)
		if runtime.GOOS == "windows" && !cfg.MoDesk && os.Getenv("LOCALAPPDATA") != "" {
			p := filepath.Join(os.Getenv("LOCALAPPDATA"), "LanDesk")
			_ = os.MkdirAll(p, 0700)
			name := filepath.Join(p, "startup-error.txt")
			if os.WriteFile(name, []byte("LanDesk 启动失败\r\n"+err.Error()), 0600) == nil {
				_ = exec.Command(filepath.Join(os.Getenv("SystemRoot"), "System32", "notepad.exe"), name).Start()
			}
		}
		os.Exit(1)
	}
}
