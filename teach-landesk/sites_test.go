package main

import (
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
)

func TestSiteIsolationAndSwitchGuards(t *testing.T) {
	a := localApp(t)
	n := Network{Gateway: monitoredGateway, GatewayMAC: "02:AA:00:00:00:01", SelfMAC: "02:AA:00:00:00:66", IP: "192.168.31.20"}
	a.applyReading(n, nil, nil)
	d := singleDesk(a)
	d.readPhysical = func() (Network, []Seen, error) { return n, nil, nil }
	for _, label := range []string{"工作室", "../..", "C:\\test", "..", ""} {
		if d.choose(SiteCommand{label, true}, "") == nil {
			t.Fatal("accepted invalid or duplicate")
		}
	}
	n.GatewayMAC = "02:BB:00:00:00:02"
	for _, label := range []string{"..", "C:\\test", "/abs", "默认网络"} {
		if d.choose(SiteCommand{label, true}, "") == nil {
			t.Fatal("allowed unsafe label")
		}
	}
	if e := d.choose(SiteCommand{"工作室", true}, ""); e != nil {
		t.Fatal(e)
	}
	if d.active == a || d.selection != "工作室" || d.active.BoundGateway == a.BoundGateway {
		t.Fatal("site collision")
	}
	var touched atomic.Int64
	h := d.handler(testKey, &touched)
	raw := `{"source":"manual","rows":[{"mac":"02:AA:AA:AA:00:34","online":true,"upMbps":30,"node":"北区"}]}`
	checkRequest(t, h, localRequest("POST", "/api/router/sync", raw), 400)
	keyed := func(path, body string) *http.Request {
		r := localRequest("POST", path, body)
		r.Header.Set("X-LanDesk-Site", url.PathEscape("工作室"))
		return r
	}
	checkRequest(t, h, keyed("/api/router/preview", raw), 200)
	if len(d.active.Devices) != 1 {
		t.Fatal("preview should not write")
	}
	checkRequest(t, h, keyed("/api/router/sync", raw+"{}"), 400)
	checkRequest(t, h, keyed("/api/router/sync", raw), 200)
	if len(d.active.Devices) != 2 || len(a.Devices) != 1 {
		t.Fatal("wrong ledger")
	}
	n.GatewayMAC = "02:AA:00:00:00:01"
	checkRequest(t, h, keyed("/api/router/sync", raw), 400)
	checkRequest(t, h, keyed("/api/site", `{"name":"","create":false}`), 200)
	if d.active != a || len(a.Router.Clients) != 0 {
		t.Fatal("default site contaminated")
	}
	checkRequest(t, h, keyed("/api/remove", `{"mac":"02:AA:00:00:00:66"}`), 400)
	r, e := loadDesk(filepath.Dir(a.path), true)
	if e != nil {
		t.Fatal(e)
	}
	if len(r.profiles) != 2 || len(r.profiles["工作室"].Devices) != 2 {
		t.Fatal("lost saved profile")
	}
}
func TestReadOnlyDesk(t *testing.T) {
	a := localApp(t)
	if err := a.save(); err != nil {
		t.Fatal(err)
	}
	before, _ := os.ReadFile(a.path)
	d := singleDesk(a)
	d.readOnly = true
	d.readPhysical = func() (Network, []Seen, error) { t.Fatal("read-only triggered adapter"); return Network{}, nil, nil }
	var touched atomic.Int64
	h := d.handler(testKey, &touched)
	for _, path := range []string{"edit", "remove", "import", "refresh", "test", "router/sync", "router/preview", "ollama/models", "ollama/interpret"} {
		checkRequest(t, h, localRequest("POST", "/api/"+path, "{}"), 403)
	}
	d.poll()
	checkRequest(t, h, localRequest("POST", "/api/site", `{"name":"北区","create":true}`), 400)
	r := checkRequest(t, h, localRequest("POST", "/api/state", "{}"), 200)
	if !strings.Contains(r.Body.String(), `"readOnly":true`) {
		t.Fatal("not identified")
	}
	after, _ := os.ReadFile(a.path)
	if string(before) != string(after) {
		t.Fatal("read-only changed ledger")
	}
}
