package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

func invoke(c *control, method, path, body string, edit func(*http.Request)) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Host = c.host
	req.RemoteAddr = "127.0.0.1:9999"
	req.Header.Set("Authorization", "Bearer "+c.secret)
	req.Header.Set("Content-Type", "application/json")
	if edit != nil {
		edit(req)
	}
	rec := httptest.NewRecorder()
	c.ServeHTTP(rec, req)
	return rec
}

func TestOnlyTheLocalHubCanManageTools(t *testing.T) {
	c := newControl(t.Context(), address(31781))
	c.configure(t.TempDir(), toolPorts(4310, 31781, func(int) bool { return true }))
	for _, edit := range []func(*http.Request){
		func(r *http.Request) { r.Host = "localhost:31781" },
		func(r *http.Request) { r.RemoteAddr = "192.0.2.2:31781" },
		func(r *http.Request) { r.Header.Set("Origin", "http://127.0.0.1:4310") },
		func(r *http.Request) { r.Header.Del("Authorization") },
		func(r *http.Request) { r.Header.Add("Authorization", "Bearer "+c.secret) },
		func(r *http.Request) { r.Header.Set("Authorization", "Bearer "+strings.Repeat("0", 64)) },
	} {
		w := invoke(c, "GET", "/status", "", edit)
		if w.Code != 403 || strings.Contains(w.Body.String(), c.secret) {
			t.Fatal("control authentication")
		}
	}
	for _, tc := range []struct {
		method, path, body string
		code               int
	}{
		{"GET", "/open", "", 405}, {"GET", "/stop", "", 405}, {"POST", "/status", "", 405},
		{"GET", "/status?session=x", "", 404}, {"POST", "/open", `{"id":"api","args":["--write"]}`, 400},
		{"POST", "/open", `{"id":"../api"}`, 404}, {"POST", "/open", `{"id":"api"}{}`, 400},
		{"POST", "/open", `{"id":"api"}` + strings.Repeat(" ", 512), 400},
		{"POST", "/open", `{"id":"api"}`, 409}, {"POST", "/stop", `{"id":"api"}`, 200},
	} {
		w := invoke(c, tc.method, tc.path, tc.body, nil)
		if w.Code != tc.code {
			t.Fatalf("%s %s got %d want %d", tc.method, tc.path, w.Code, tc.code)
		}
	}
	w := invoke(c, "POST", "/open", `{"id":"api"}`, func(r *http.Request) { r.Header.Set("Content-Type", "text/plain") })
	if w.Code != 415 {
		t.Fatal(w.Code)
	}
	w = invoke(c, "GET", "/status", "", nil)
	var status struct {
		Services []struct {
			ID, State string
			Port      int
		}
	}
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &status) != nil || len(status.Services) != 7 || w.Header().Get("Cache-Control") != "no-store" || strings.Contains(w.Body.String(), c.secret) {
		t.Fatal("status")
	}
	for i, s := range status.Services {
		if s.ID != tools[i].ID || s.Port != 4311+i || s.State != "unavailable" {
			t.Fatalf("status %+v", s)
		}
	}
}

func TestToolPolicy(t *testing.T) {
	t.Setenv("MODESK_GIT_STAGE", "")
	t.Setenv("MODESK_DOCKER_CONTROL", "")
	t.Setenv("GITDESK_ALLOW_STAGE", "1")
	t.Setenv("DOCKDESK_ALLOW_CONTROL", "1")
	t.Setenv("NODE_OPTIONS", "--debug")
	t.Setenv("MODESK_SECRET", "sensitive")
	t.Setenv("DESK_LLM_GATEWAY_KEY", "sensitive")
	t.Setenv("OTHER_SECRET", "sensitive")
	root := t.TempDir()
	for _, s := range tools {
		ctx, cancel := context.WithCancel(t.Context())
		cmd := s.command(ctx, root)
		args := []string{"-port", strconv.Itoa(s.Port)}
		if s.ID == "lan" {
			args = []string{"--modesk", "--no-open", "--port", "4314"}
		}
		if cmd.Path != s.binary(root) || cmd.Dir != root || !slices.Equal(args, cmd.Args[1:]) {
			t.Fatal("tool options", s.ID)
		}
		for _, required := range []string{"GITDESK_ALLOW_STAGE=0", "DOCKDESK_ALLOW_CONTROL=0", "DESK_SUITE=0", "MODESK_MANAGED=1"} {
			if !slices.Contains(cmd.Env, required) {
				t.Fatal(required)
			}
		}
		for _, v := range cmd.Env {
			if strings.Contains(v, "sensitive") || strings.HasPrefix(v, "NODE_OPTIONS=") || strings.HasSuffix(v, "ALLOW_STAGE=1") || strings.HasSuffix(v, "ALLOW_CONTROL=1") {
				t.Fatal("unexpected inherited variable")
			}
		}
		cancel()
	}
}

func TestReadinessMustMatchTheExpectedEndpoint(t *testing.T) {
	r := &readiness{expected: tools[0], ready: make(chan struct{})}
	for _, line := range []string{
		"ApiDesk http://127.0.0.1:4312", "ApiDesk http://localhost:4311", "MoDesk http://127.0.0.1:4311",
		"ApiDesk http://127.0.0.1:4311/?x", "ApiDesk https://127.0.0.1:4311", "ApiDesk http://127.0.0.1:4311 extra",
	} {
		fmt.Fprintln(r, line)
	}
	fmt.Fprint(r, "ApiDesk  http://127.0.0.1:431")
	if r.url != "" {
		t.Fatal("accepted wrong address")
	}
	fmt.Fprint(r, "1\r\n")
	if r.url != "http://127.0.0.1:4311/" {
		t.Fatal("missing address")
	}
}

// The child is a copy of this test executable. It holds a temporary loopback
// port and records stdin EOF. No tool, browser or system service is required.
func TestMain(m *testing.M) {
	if filepath.Base(os.Args[0]) == executable("teach-apidesk") && os.Getenv("MODESK_MANAGED") == "1" {
		ln, err := net.Listen("tcp4", "127.0.0.1:"+os.Args[2])
		if err != nil {
			os.Exit(1)
		}
		time.Sleep(80 * time.Millisecond)
		fmt.Printf("ApiDesk  http://%s\n", ln.Addr())
		io.Copy(io.Discard, os.Stdin)
		ln.Close()
		if os.WriteFile("stopped", []byte("ok"), 0600) != nil {
			os.Exit(2)
		}
		os.Exit(0)
	}
	os.Exit(m.Run())
}

func testService(t *testing.T) (*control, *service, net.Listener) {
	t.Helper()
	ctx, cancel := context.WithCancel(t.Context())
	root := t.TempDir()
	c := newControl(ctx, address(31781))
	c.configure(root, toolPorts(4310, 31781, func(int) bool { return true }))
	s := c.services[0]
	t.Cleanup(func() { cancel(); c.stopAll() })
	ln, err := net.Listen("tcp4", address(0))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	s.Port = ln.Addr().(*net.TCPAddr).Port
	source, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	binary, err := os.ReadFile(source)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.MkdirAll(filepath.Join(root, "bin"), 0700); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(s.binary(root), binary, 0700); err != nil {
		t.Fatal(err)
	}
	return c, s, ln
}

func TestConcurrentLaunchAndCleanup(t *testing.T) {
	c, s, ln := testService(t)
	const request = `{"id":"api"}`
	response := invoke(c, "POST", "/open", request, nil)
	if response.Code != 409 || strings.Contains(response.Body.String(), "http:") {
		t.Fatal("occupied port reused")
	}
	ln.Close()
	if s.state() != "stopped" {
		t.Fatal("not stopped")
	}
	var wg sync.WaitGroup
	for range 12 {
		wg.Go(func() {
			res := invoke(c, "POST", "/open", request, nil)
			var body struct{ URL string }
			if res.Code != 200 || json.Unmarshal(res.Body.Bytes(), &body) != nil || body.URL != "http://"+address(s.Port)+"/" {
				t.Errorf("start failed %s", res.Body)
			}
		})
	}
	wg.Wait()
	if s.state() != "ready" || available(s.Port) {
		t.Fatal("service unavailable")
	}
	response = invoke(c, "POST", "/stop", request, nil)
	if response.Code != 200 || !available(s.Port) || s.state() != "stopped" {
		t.Fatal("stop failed")
	}
	if _, err := os.Stat(filepath.Join(s.root, "stopped")); err != nil {
		t.Fatal("child did not clean up")
	}
	if _, err := s.open(c.ctx, t.Context()); err != nil {
		t.Fatal(err)
	}
	c.stopAll()
	if !available(s.Port) {
		t.Fatal("orphan after shutdown")
	}
}

func TestStopWhileStarting(t *testing.T) {
	c, s, ln := testService(t)
	ln.Close()
	p, err := s.acquire(c.ctx, t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if s.state() != "starting" {
		t.Fatal("missing starting state")
	}
	s.stop()
	if _, err := s.awaitOpen(t.Context(), p); err == nil || s.state() != "stopped" || !available(s.Port) {
		t.Fatal("returned a cancelled service")
	}
}

func TestCanceledControlRequestsLeaveToolsAlone(t *testing.T) {
	c, s, ln := testService(t)
	ln.Close()
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	doCanceled := func(path string) {
		w := invoke(c, "POST", path, `{"id":"api"}`, func(r *http.Request) { *r = *r.WithContext(ctx) })
		if w.Code < 400 {
			t.Fatalf("canceled %s succeeded: %d", path, w.Code)
		}
	}
	doCanceled("/open")
	if s.state() != "stopped" || !available(s.Port) {
		t.Fatal("canceled open started a child")
	}
	if _, err := s.open(c.ctx, t.Context()); err != nil {
		t.Fatal(err)
	}
	doCanceled("/stop")
	if s.state() != "ready" || available(s.Port) {
		t.Fatal("canceled stop interrupted existing session")
	}
}

func TestCanceledStartupReapsUnclaimedChild(t *testing.T) {
	c, s, ln := testService(t)
	ln.Close()
	request, cancel := context.WithCancel(t.Context())
	defer cancel()
	p, err := s.acquire(c.ctx, request)
	if err != nil {
		t.Fatal(err)
	}
	cancel()
	if u, err := s.awaitOpen(request, p); err == nil || u != "" {
		t.Fatal("aborted request received a URL")
	}
	select {
	case <-p.done:
	case <-time.After(5 * time.Second):
		t.Fatal("unclaimed process was not reaped")
	}
	if !available(s.Port) || s.state() != "stopped" {
		t.Fatal("unclaimed service retained port")
	}
}

func TestCancelOneWaiterPreservesSharedLaunch(t *testing.T) {
	c, s, ln := testService(t)
	ln.Close()
	request, cancel := context.WithCancel(t.Context())
	defer cancel()
	first, err := s.acquire(c.ctx, request)
	if err != nil {
		t.Fatal(err)
	}
	second, err := s.acquire(c.ctx, t.Context())
	if err != nil || first != second {
		t.Fatal("failed to coalesce startup")
	}
	cancel()
	if _, err := s.awaitOpen(request, first); err == nil {
		t.Fatal("canceled opener succeeded")
	}
	if u, err := s.awaitOpen(t.Context(), second); err != nil || u != "http://"+address(s.Port)+"/" {
		t.Fatal("cancel interrupted sibling", u, err)
	}
	// A request can disconnect just as an already running service is acquired.
	p, err := s.acquire(c.ctx, t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.awaitOpen(request, p); err == nil || s.state() != "ready" || p.waiters != 0 {
		t.Fatal("existing service lost after waiter cancellation")
	}
}

func TestPendingWaitersShareStartupDeadline(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	p := &process{
		ctx: ctx, cancel: cancel, done: make(chan struct{}), output: readiness{ready: make(chan struct{})},
		readyBy: time.Now().Add(-time.Second),
		waiters: 1,
	}
	context.AfterFunc(ctx, func() { close(p.done) })
	s := service{child: p}
	// Another caller arrives after a stalled child has exhausted its budget.
	// No real program is run and no replacement deadline should be granted.
	if _, err := s.open(t.Context(), t.Context()); err == nil || ctx.Err() == nil {
		t.Fatal("late opener extended startup deadline")
	}
	if _, err := s.awaitOpen(t.Context(), p); err == nil || p.waiters != 0 {
		t.Fatal("original waiter did not release its claim")
	}
}
