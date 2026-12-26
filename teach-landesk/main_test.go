package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
)

// No listeners, system collectors or ping calls are used in these tests.
const (
	testKey  = "0123456789abcdef0123456789abcdef0123456789abcdef"
	testMAC  = "02:50:00:00:00:A1"
	otherMAC = "02:50:00:00:00:B2"
	testList = "名称,MAC,IP,归属人,分组,备注\n打印机," + testMAC + ",192.168.31.22,陈,办公,东侧"
)

func localApp(t *testing.T) *App {
	t.Helper()
	a, err := openApp(filepath.Join(t.TempDir(), "inventory.json"))
	if err != nil {
		t.Fatal(err)
	}
	return a
}

func localRequest(method, path, body string) *http.Request {
	r := httptest.NewRequest(method, home+path, strings.NewReader(body))
	if method == http.MethodPost {
		r.Header.Set("Content-Type", "application/json; charset=utf-8")
		r.Header.Set("Origin", home)
		r.Header.Set("X-LanDesk", testKey)
	}
	return r
}

func checkRequest(t *testing.T, handler http.Handler, req *http.Request, code int) *httptest.ResponseRecorder {
	t.Helper()
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)
	if w.Code != code {
		t.Fatalf("%s %s: got %d, want %d (%.180s)", req.Method, req.URL.Path, w.Code, code, w.Body.String())
	}
	return w
}

func postLocal(t *testing.T, handler http.Handler, path string, body any, code int, dest any) {
	t.Helper()
	b, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	w := checkRequest(t, handler, localRequest("POST", "/api/"+path, string(b)), code)
	if !strings.HasPrefix(w.Header().Get("Content-Type"), "application/json") {
		t.Fatal("expected JSON")
	}
	if dest != nil {
		if err := json.Unmarshal(w.Body.Bytes(), dest); err != nil {
			t.Fatal(err)
		}
	}
	if code == 400 {
		var reply struct{ Error string }
		if json.Unmarshal(w.Body.Bytes(), &reply) != nil || reply.Error == "" {
			t.Fatal("missing validation message")
		}
	}
}

func TestLanDeskEmbeddedApp(t *testing.T) {
	var touched atomic.Int64
	h := localApp(t).handler(testKey, &touched)
	w := checkRequest(t, h, localRequest("GET", "/", ""), 200)
	if !strings.Contains(w.Body.String(), `<meta name="landesk-local" content="`+testKey+`">`) || strings.Contains(w.Body.String(), "demo.js") {
		t.Fatal("embedded HTML must substitute the demo script with a session key")
	}
	if touched.Load() == 0 || w.Header().Get("Cache-Control") != "no-store" || !strings.Contains(w.Header().Get("Content-Security-Policy"), "frame-ancestors 'none'") {
		t.Fatal("missing session activity or document policy")
	}
	for _, p := range []string{"/style.css", "/workspace.js", "/mark.svg", "/health"} {
		asset := checkRequest(t, h, localRequest("GET", p, ""), 200)
		if asset.Body.Len() == 0 || strings.Contains(asset.Body.String(), testKey) {
			t.Fatalf("%s missing or exposes session", p)
		}
	}
	for _, p := range []string{"/demo.js", "/app.js", "/desk.js", "/inventory.json", "/api/state", "/../main.go"} {
		checkRequest(t, h, localRequest("GET", p, ""), 404)
	}
}

func TestLanDeskAccess(t *testing.T) {
	var touched atomic.Int64
	a := localApp(t)
	h := a.handler(testKey, &touched)
	b, _ := json.Marshal(map[string]string{"raw": testList})
	for name, change := range map[string]func(*http.Request){
		"different host":   func(r *http.Request) { r.Host = "untrusted.invalid" },
		"different origin": func(r *http.Request) { r.Header.Set("Origin", "http://untrusted.invalid") },
		"no origin":        func(r *http.Request) { r.Header.Del("Origin") },
		"cross site":       func(r *http.Request) { r.Header.Set("Sec-Fetch-Site", "cross-site") },
		"missing key":      func(r *http.Request) { r.Header.Del("X-LanDesk") },
		"wrong key":        func(r *http.Request) { r.Header.Set("X-LanDesk", "old-key") },
		"wrong type":       func(r *http.Request) { r.Header.Set("Content-Type", "text/plain") },
		"wrong method":     func(r *http.Request) { r.Method = "PUT" },
	} {
		t.Run(name, func(t *testing.T) {
			req := localRequest("POST", "/api/import", string(b))
			change(req)
			w := checkRequest(t, h, req, 403)
			if strings.Contains(w.Body.String(), testKey) {
				t.Fatal("key leaked on denial")
			}
		})
	}
	get := localRequest("GET", "/", "")
	get.Host = "untrusted.invalid"
	checkRequest(t, h, get, 403)
	if len(a.Devices) != 0 || touched.Load() != 0 {
		t.Fatal("rejected request changed the application")
	}
	checkRequest(t, h, localRequest("POST", "/api/unknown", "{}"), 404)
	for i := 0; i < 2; i++ {
		postLocal(t, h, "quit", nil, 200, nil)
	}
	select {
	case <-a.quit:
	default:
		t.Fatal("quit was not signaled")
	}
}

func TestLanDeskPreviewAndImport(t *testing.T) {
	a := localApp(t)
	h := a.handler(testKey, &atomic.Int64{})
	input := map[string]string{"raw": testList + "\n打印机," + testMAC + ",192.168.31.22,陈,办公,东侧"}
	var preview []ImportRow
	postLocal(t, h, "preview", input, 200, &preview)
	if len(preview) != 1 || preview[0].MAC != testMAC || preview[0].Name != "打印机" || len(a.Devices) != 0 || len(a.Events) != 0 {
		t.Fatalf("bad preview: %+v", preview)
	}
	if _, err := os.Stat(a.path); !os.IsNotExist(err) {
		t.Fatal("preview wrote a file")
	}
	for _, wantAdded := range []int{1, 0} {
		var result struct{ Added, Total int }
		postLocal(t, h, "import", input, 200, &result)
		if result.Added != wantAdded || result.Total != 1 || len(a.Devices) != 1 {
			t.Fatalf("bad import: %+v", result)
		}
	}
	var state struct {
		Devices []Device
		Events  []Event
	}
	postLocal(t, h, "state", nil, 200, &state)
	if len(state.Devices) != 1 || len(state.Events) != 2 || state.Events[0].Kind != "import" {
		t.Fatalf("unexpected state %+v", state)
	}
	d := state.Devices[0]
	if d.Imported == 0 || d.First == 0 || d.Known || d.Status != "record" || d.ImportRow != preview[0] {
		t.Fatalf("unexpected record %+v", d)
	}
	a.status[testMAC] = "reachable"
	postLocal(t, h, "state", nil, 200, &state)
	if state.Devices[0].Status != "reachable" || a.Devices[testMAC].Status != "" {
		t.Fatal("live state leaked into persistent record")
	}
}

func TestLanDeskRejectedImports(t *testing.T) {
	a := localApp(t)
	h := a.handler(testKey, &atomic.Int64{})
	for _, path := range []string{"preview", "import"} {
		for _, bad := range []string{"", "not a list", testList + "\n笔记本," + otherMAC + ",192.168.31.1", strings.Repeat("x", 610*1024)} {
			postLocal(t, h, path, map[string]string{"raw": bad}, 400, nil)
		}
	}
	for _, path := range []string{"preview", "import", "edit", "remove"} {
		checkRequest(t, h, localRequest("POST", "/api/"+path, `{"a":`), 400)
	}
	if len(a.Devices) != 0 || len(a.Events) != 0 {
		t.Fatal("bad data partially applied")
	}
	if _, err := os.Stat(a.path); !os.IsNotExist(err) {
		t.Fatal("bad data persisted")
	}
}

func TestLanDeskMergeEditRemove(t *testing.T) {
	a := localApp(t)
	h := a.handler(testKey, &atomic.Int64{})
	base := Device{ImportRow: ImportRow{MAC: testMAC, IP: "192.168.31.7", Name: "自定名称", Owner: "张", Note: "留存备注"}, Known: true, First: 42}
	a.Devices[testMAC] = base
	a.status[testMAC] = "reachable"
	postLocal(t, h, "import", map[string]string{"raw": testList}, 200, nil)
	d := a.Devices[testMAC]
	if d.IP != base.IP || d.Name != base.Name || d.Owner != base.Owner || d.Note != base.Note || d.Group != "办公" || d.First != 42 || !d.Known {
		t.Fatalf("merge overwrote local fields: %+v", d)
	}
	a.status[testMAC] = "stale"
	postLocal(t, h, "import", map[string]string{"raw": testList}, 200, nil)
	d = a.Devices[testMAC]
	if d.IP != "192.168.31.22" {
		t.Fatal("stale address was not updated")
	}
	edit := Device{ImportRow: ImportRow{MAC: "02-50-00-00-00-a1", Name: " 会议室 ", Owner: "李", Group: "公共", Note: "2F", IP: "192.168.31.30"}, First: 88, Status: "self"}
	postLocal(t, h, "edit", edit, 200, nil)
	got := a.Devices[testMAC]
	if got.Name != "会议室" || got.Known || got.Owner != "李" || got.Group != "公共" || got.Note != "2F" || got.MAC != testMAC || got.First != d.First || got.Imported != d.Imported || got.IP != d.IP || got.Status != "" {
		t.Fatalf("bad edit: %+v", got)
	}
	restored, err := openApp(a.path)
	if err != nil || !reflect.DeepEqual(restored.Ledger, a.Ledger) {
		t.Fatalf("failed to restore edits: %v", err)
	}
	for _, bad := range []ImportRow{{MAC: otherMAC}, {MAC: testMAC, Name: strings.Repeat("字", 81)}, {MAC: testMAC, Owner: "bad\x00owner"}, {MAC: testMAC, Note: strings.Repeat("字", 301)}} {
		postLocal(t, h, "edit", bad, 400, nil)
	}
	postLocal(t, h, "remove", ImportRow{MAC: otherMAC}, 400, nil)
	if a.Devices[testMAC] != got {
		t.Fatal("invalid edits changed device")
	}
	a.status[testMAC] = "self"
	postLocal(t, h, "edit", edit, 200, nil)
	postLocal(t, h, "remove", edit, 400, nil)
	if !a.Devices[testMAC].Known {
		t.Fatal("local device should be retained as known")
	}
	delete(a.status, testMAC)
	postLocal(t, h, "remove", edit, 200, nil)
	restored, err = openApp(a.path)
	if err != nil || len(restored.Devices) != 0 || len(a.Devices) != 0 {
		t.Fatalf("remove not persisted: %v", err)
	}
}

func TestLanDeskRollback(t *testing.T) {
	a := localApp(t)
	before := Device{ImportRow: ImportRow{MAC: testMAC, Name: "保留设备"}}
	a.Devices[testMAC] = before
	a.event("new", "保留事件")
	originalEvent := a.Events[0]
	// A directory as destination forces a rename failure even for a root user.
	if err := os.Mkdir(a.path, 0700); err != nil {
		t.Fatal(err)
	}
	h := a.handler(testKey, &atomic.Int64{})
	postLocal(t, h, "edit", ImportRow{MAC: testMAC, Name: "替换"}, 400, nil)
	postLocal(t, h, "remove", before, 400, nil)
	postLocal(t, h, "import", map[string]string{"raw": "耳机," + otherMAC}, 400, nil)
	if len(a.Devices) != 1 || a.Devices[testMAC] != before || len(a.Events) != 1 || a.Events[0] != originalEvent {
		t.Fatal("failed writes modified ledger")
	}
	entries, err := os.ReadDir(filepath.Dir(a.path))
	if err != nil || len(entries) != 1 {
		t.Fatalf("temp file left behind: %v %v", entries, err)
	}
}

func TestLanDeskCorruptFile(t *testing.T) {
	for _, bad := range []string{"", `{"devices":`, `{"devices":null}`, `{"devices":[]}`, `{}`, `null`} {
		path := filepath.Join(t.TempDir(), "inventory.json")
		if err := os.WriteFile(path, []byte(bad), 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := openApp(path); err == nil {
			t.Errorf("accepted invalid file %q", bad)
		}
		if got, err := os.ReadFile(path); err != nil || string(got) != bad {
			t.Errorf("damaged source was changed: %v", err)
		}
	}
}

func TestOfflineWorkspaceBundle(t *testing.T) {
	h := demoHandler(make(chan struct{}, 1))
	page := checkRequest(t, h, localRequest("GET", "/", ""), http.StatusOK)
	if strings.Contains(page.Body.String(), "landesk-local") || !strings.Contains(page.Header().Get("Content-Security-Policy"), "connect-src 'none'") {
		t.Fatal("expected isolated demo without a native session")
	}
	for _, script := range []string{"workspace.js", "advisor.js", "demo.js"} {
		if !strings.Contains(page.Body.String(), `src="`+script+`"`) {
			t.Fatalf("entry page omitted %s", script)
		}
		asset := checkRequest(t, h, localRequest("GET", "/"+script, ""), http.StatusOK)
		if asset.Body.Len() == 0 || !strings.HasPrefix(asset.Header().Get("Content-Type"), "text/javascript") {
			t.Fatalf("bad demo script %s", script)
		}
		if script == "workspace.js" && !strings.Contains(asset.Body.String(), "react-dom@") {
			t.Fatal("missing React dependency notice")
		}
	}
	checkRequest(t, h, localRequest("POST", "/api/state", "{}"), http.StatusNotFound)
}

func TestModeSpecificBundles(t *testing.T) {
	local := localApp(t).handler(testKey, &atomic.Int64{})
	lesson := demoHandler(make(chan struct{}, 1))
	for _, s := range []struct {
		name    string
		handler http.Handler
		real    bool
	}{{"classroom", lesson, false}, {"local", local, true}} {
		t.Run(s.name, func(t *testing.T) {
			script := checkRequest(t, s.handler, localRequest("GET", "/workspace.js", ""), 200)
			for _, marker := range []string{"X-LanDesk", "landesk-local"} {
				if strings.Contains(script.Body.String(), marker) != s.real {
					t.Errorf("unexpected local client marker %q", marker)
				}
			}
			checkRequest(t, s.handler, localRequest("GET", "/dist/workspace.js", ""), 404)
		})
	}
}
