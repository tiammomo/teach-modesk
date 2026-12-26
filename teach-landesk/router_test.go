package main

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"
)

const (
	routerGatewayFixture = "02:10:00:00:00:01"
	routerMACA           = "02:10:00:00:00:AA"
	routerMACB           = "02:10:00:00:00:BB"
)

func newRouterFixture(t *testing.T) *App {
	t.Helper()
	a, err := openApp(filepath.Join(t.TempDir(), "inventory.json"))
	if err != nil {
		t.Fatal(err)
	}
	a.applyReading(Network{Gateway: monitoredGateway, GatewayMAC: routerGatewayFixture}, nil, nil)
	return a
}

func syncFixture(t *testing.T, a *App, rows ...RouterRow) {
	t.Helper()
	if _, err := a.routerSnapshot(SnapshotInput{"manual", rows}, false); err != nil {
		t.Fatal(err)
	}
}
func countFixture(events []Event, kind string) int {
	n := 0
	for _, ev := range events {
		if ev.Kind == kind {
			n++
		}
	}
	return n
}

func TestRouterPreviewAndSnapshot(t *testing.T) {
	a := newRouterFixture(t)
	base := Device{ImportRow: ImportRow{MAC: routerMACA, IP: "192.168.31.5", Name: "手动别名", Owner: "李", Note: "北侧", Group: "办公"}, Known: true, First: 11}
	a.Devices[routerMACA] = base
	a.status[routerMACA] = "reachable"
	data := `{"source":"browser","rows":[{"mac":"02-10-00-00-00-aa","ip":"192.168.31.9","name":"原名","node":" 书房 ","link":"5G","online":true,"downMbps":0,"upMbps":null},{"mac":"0210000000bb","name":" 音箱 ","link":"wired","node":"客厅","online":false}]}`
	var in SnapshotInput
	if err := json.Unmarshal([]byte(data), &in); err != nil {
		t.Fatal(err)
	}
	prior, _ := os.ReadFile(a.path)
	for _, preview := range []bool{true, false} {
		result, err := a.routerSnapshot(in, preview)
		if err != nil {
			t.Fatal(err)
		}
		reply := result.(map[string]any)
		rows := reply["rows"].([]RouterRow)
		if reply["added"] != 1 || reply["total"] != 2 || rows[0].MAC != routerMACA || rows[1].MAC != routerMACB || rows[0].Node != "书房" || rows[1].Name != "音箱" {
			t.Fatal("not normalized")
		}
		if preview {
			file, _ := os.ReadFile(a.path)
			if string(file) != string(prior) || a.Devices[routerMACA] != base || len(a.Devices) != 1 || a.Router.Count != 0 || len(a.Events) > 0 {
				t.Fatal("preview wrote state")
			}
		}
	}
	*in.Rows[0].DownMbps = 200
	*in.Rows[0].Online = false
	c := a.Router.Clients[routerMACA]
	if a.Router.Source != "browser" || a.Router.Count != 2 || c.At == 0 || c.At != a.Router.Last || c.Node != "书房" || c.Link != "5G" || !*c.Online || *c.DownMbps != 0 || c.UpMbps != nil || len(c.Samples) != 1 {
		t.Fatal("incorrect client values")
	}
	if a.Devices[routerMACA].ImportRow != base.ImportRow || !a.Devices[routerMACA].Known || a.Devices[routerMACA].First != 11 || a.Devices[routerMACB].Known {
		t.Fatal("overwrote local edits")
	}
	if countFixture(a.Events, "online")+countFixture(a.Events, "offline") != 0 || countFixture(a.Events, "new") != 1 {
		t.Fatal("first observation is not a transition")
	}
	b, err := json.Marshal(a.state())
	if err != nil || strings.Contains(string(b), routerGatewayFixture) || strings.Contains(string(b), "routerHints") || !strings.Contains(string(b), `"clients":{"`+routerMACA) {
		t.Fatal("wrong public state")
	}
	restored, err := openApp(a.path)
	if err != nil || !reflect.DeepEqual(restored.Ledger, a.Ledger) {
		t.Fatal("wrong on-disk state", err)
	}
}

func TestRouterMissingRowsAndCooldown(t *testing.T) {
	a := newRouterFixture(t)
	yes, no := true, false
	high, low, threshold := 100.0, 19.99, 20.0
	row := RouterRow{MAC: routerMACA, Online: &yes, Link: "wired", Node: "主路由", DownMbps: &high}
	syncFixture(t, a, row, RouterRow{MAC: routerMACB, Online: &no, UpMbps: &threshold})
	initial := a.state()["router"].(RouterState)
	if countFixture(a.Events, "alert") != 1 || a.Events[0].Kind != "alert" {
		t.Fatal("alert boundary or offline suppression")
	}
	syncFixture(t, a, RouterRow{MAC: routerMACB, Online: &yes, UpMbps: &low})
	if !reflect.DeepEqual(a.Router.Clients[routerMACA], initial.Clients[routerMACA]) || a.Router.Count != 1 || len(a.Router.Clients) != 2 || countFixture(a.Events, "offline") > 0 || countFixture(a.Events, "alert") != 1 {
		t.Fatal("partial page changed absent client")
	}
	syncFixture(t, a, RouterRow{MAC: routerMACA})
	unknown := a.Router.Clients[routerMACA]
	if unknown.Online != nil || unknown.DownMbps != nil || len(unknown.Samples) != 1 {
		t.Fatal("unknown reported as fresh")
	}
	restored, err := openApp(a.path)
	if err != nil {
		t.Fatal(err)
	}
	restored.applyReading(Network{Gateway: monitoredGateway, GatewayMAC: routerGatewayFixture}, nil, nil)
	row.Online = &no
	row.Link = "2.4G"
	row.Node = "客厅节点"
	syncFixture(t, restored, row)
	syncFixture(t, restored, row)
	if countFixture(restored.Events, "node") != 2 || countFixture(restored.Events, "offline") != 1 || countFixture(restored.Events, "online") != 1 {
		t.Fatal("expected exactly the explicit transitions")
	}
	row.Online = &yes
	row.DownMbps = nil
	row.UpMbps = &threshold
	syncFixture(t, restored, row)
	if countFixture(restored.Events, "alert") != 1 || countFixture(restored.Events, "online") != 2 {
		t.Fatal("shared cooldown not retained across restart")
	}
	hint := restored.RouterHints[routerMACA]
	hint.AlertAt -= routerCooldown
	restored.RouterHints[routerMACA] = hint
	syncFixture(t, restored, row)
	if countFixture(restored.Events, "alert") != 2 {
		t.Fatal("upload threshold after cooldown")
	}
	if !*initial.Clients[routerMACA].Online || initial.Clients[routerMACA].Node != "主路由" {
		t.Fatal("prior state was mutated")
	}
}

func TestRouterRejectInvalid(t *testing.T) {
	a := newRouterFixture(t)
	for _, raw := range []string{
		`{"source":"manual","source":"browser","rows":[]}`,
		`{"source":"manual","rows":[{"mac":"0210000000aa","MAC":"0210000000bb"}]}`,
		`{"source":"browser","rows":[{"mac":"0210000000aa","mac":"0210000000aa"}]}`,
		`{"source":"browser","rows":[{"mac":"0210000000aa","online":"yes"}]}`,
		`{"source":"browser","rows":[{"mac":"0210000000aa","note":"not allowed"}]}`,
		`{"source":"browser","rows":[{"mac":"0210000000aa","upMbps":1e400}]}`,
		`{"source":"browser","rows":[{"mac":"0210000000aa"}],"url":"example"}`,
		`{"rows":{}`, `{"rows":[null]}`, `{"rows":null}`, `[]`, `null`,
	} {
		var in SnapshotInput
		if json.Unmarshal([]byte(raw), &in) == nil {
			t.Fatalf("accepted %s", raw)
		}
	}
	raw := `{"source":"manual","rows":[` + strings.Repeat(`{"mac":"0210000000aa"},`, 512) + `{}]}`
	var oversized SnapshotInput
	if json.Unmarshal([]byte(raw), &oversized) == nil {
		t.Fatal("accepted excessive rows")
	}
	good := RouterRow{MAC: routerMACA, IP: "192.168.31.5"}
	in := SnapshotInput{"browser", []RouterRow{good}}
	for _, v := range []float64{-0.0001, 10001, math.NaN(), math.Inf(1)} {
		r := good
		r.UpMbps = &v
		if _, err := normalizeSnapshot(SnapshotInput{"manual", []RouterRow{r}}); err == nil {
			t.Fatal("accepted invalid Mbps")
		}
	}
	for _, bad := range []RouterRow{
		{}, {MAC: routerMACA}, {MAC: "02-10-00-00-00-aa"}, {MAC: routerGatewayFixture}, {MAC: "01:00:00:00:00:01"},
		{MAC: routerMACB, IP: good.IP}, {MAC: routerMACB, IP: "192.168.31.255"}, {MAC: routerMACB, IP: "10.0.0.2"}, {MAC: routerMACB, IP: "-"},
		{MAC: routerMACB, IP: monitoredGateway}, {MAC: routerMACB, Name: "=A1"}, {MAC: routerMACB, Name: "a\tb"}, {MAC: routerMACB, Node: "a\u202eb"},
		{MAC: routerMACB, Node: "=1"}, {MAC: routerMACB, Link: "bluetooth"}, {MAC: routerMACB, Node: strings.Repeat("甲", 81)},
	} {
		if _, err := a.routerSnapshot(SnapshotInput{"manual", []RouterRow{good, bad}}, false); err == nil {
			t.Fatalf("accepted invalid row %#v", bad)
		}
	}
	for _, bad := range []SnapshotInput{{"user", in.Rows}, {"browser", nil}, {"manual", make([]RouterRow, 513)}} {
		if _, err := a.routerSnapshot(bad, false); err == nil {
			t.Fatal("accepted invalid source or row count")
		}
	}
	for _, n := range []Network{{}, {Gateway: monitoredGateway}, {Gateway: monitoredGateway, GatewayMAC: routerMACB}} {
		a.applyReading(n, nil, nil)
		for _, preview := range []bool{true, false} {
			if _, err := a.routerSnapshot(in, preview); err == nil {
				t.Fatal("wrong gateway")
			}
		}
	}
	if len(a.Devices) != 0 || len(a.Events) != 0 || len(a.Router.Clients) != 0 {
		t.Fatal("partial import on validation failure")
	}
}

func TestRouterHistoryAndRollback(t *testing.T) {
	a := newRouterFixture(t)
	for i := 0; i < 35; i++ {
		down := float64(i)
		syncFixture(t, a, RouterRow{MAC: routerMACA, DownMbps: &down})
	}
	c := a.Router.Clients[routerMACA]
	if len(c.Samples) != 30 || *c.Samples[0].DownMbps != 5 || *c.Samples[29].DownMbps != 34 || c.Samples[0].UpMbps != nil {
		t.Fatal("expected newest 30 measured samples, ordered oldest first")
	}
	before := a.state()["router"].(RouterState)
	goodPath := a.path
	a.path = filepath.Dir(goodPath)
	saved, _ := json.Marshal(a.Ledger)
	if _, err := a.routerSnapshot(SnapshotInput{"manual", []RouterRow{{MAC: routerMACA, Node: "改动"}, {MAC: routerMACB}}}, false); err == nil {
		t.Fatal("expected save failure")
	}
	if err := a.update(a.Devices[routerMACA], true); err == nil {
		t.Fatal("expected removal failure")
	}
	after, _ := json.Marshal(a.Ledger)
	if string(saved) != string(after) {
		t.Fatal("failed writes were not rolled back")
	}
	a.path = goodPath
	if err := a.update(a.Devices[routerMACA], true); err != nil {
		t.Fatal(err)
	}
	restored, err := openApp(a.path)
	if err != nil || len(restored.Router.Clients) != 0 || len(restored.RouterHints) != 0 || len(before.Clients) != 1 {
		t.Fatal("remove leaked client or changed prior state")
	}
}

func TestRouterLimitsAndLegacy(t *testing.T) {
	path := filepath.Join(t.TempDir(), "inventory.json")
	if err := os.WriteFile(path, []byte(`{"devices":{},"events":[]}`), 0600); err != nil {
		t.Fatal(err)
	}
	a, err := openApp(path)
	if err != nil || a.Router.Clients == nil {
		t.Fatal("legacy ledger not migrated")
	}
	a.applyReading(Network{Gateway: monitoredGateway, GatewayMAC: routerGatewayFixture}, nil, nil)
	rows := make([]RouterRow, 512)
	for i := 0; i < 5000; i++ {
		mac := fmt.Sprintf("02:ab:cd:ef:%02x:%02x", i/256, i%256)
		if i < len(rows) {
			rows[i] = RouterRow{MAC: mac}
		} else {
			a.Devices[mac] = Device{}
		}
	}
	syncFixture(t, a, rows...)
	if a.Router.Count != 512 || len(a.Events) > 500 || len(a.Devices) != 5000 {
		t.Fatal("incorrect batch or inventory limits")
	}
	if _, err := a.routerSnapshot(SnapshotInput{"manual", []RouterRow{{MAC: routerMACA}}}, true); err == nil {
		t.Fatal("expected inventory limit")
	}
}

func TestRouterConcurrentState(t *testing.T) {
	a := newRouterFixture(t)
	row := RouterRow{MAC: routerMACA, Link: "5G", Node: "主路由"}
	syncFixture(t, a, row)
	var wg sync.WaitGroup
	work := func(f func()) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := 0; i < 12; i++ {
				f()
			}
		}()
	}
	work(func() {
		if _, e := json.Marshal(a.state()); e != nil {
			t.Error(e)
		}
	})
	work(func() {
		if _, e := a.routerSnapshot(SnapshotInput{"browser", []RouterRow{row}}, false); e != nil {
			t.Error(e)
		}
	})
	work(func() {
		if _, e := a.merge([]ImportRow{{MAC: routerMACB}}); e != nil {
			t.Error(e)
		}
	})
	work(func() {
		d := Device{ImportRow: ImportRow{MAC: routerMACA, Name: "测试"}}
		// Other workers may already have removed or re-added the same client.
		_ = a.update(d, false)
		_ = a.update(d, true)
	})
	wg.Wait()
}
