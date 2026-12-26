package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"math"
	"sort"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

const (
	routerMaxRows  = 512
	routerSamples  = 30
	routerMaxMbps  = 10000
	routerHighDown = 100
	routerHighUp   = 20
	routerCooldown = 10 * 60 // seconds, per device, shared across directions
)

// SnapshotInput carries only the displayed rows of one user-approved page.
// Source is "manual" or "browser". Each row needs a unicast MAC; omitted
// online and Mbps values mean unknown, while false and 0 are measurements.
// Client timestamps are Unix seconds assigned locally, never supplied by a page.
type SnapshotInput struct {
	Source string      `json:"source"`
	Rows   []RouterRow `json:"rows"`
}

type RouterRow struct {
	MAC      string   `json:"mac"`
	IP       string   `json:"ip"`
	Name     string   `json:"name"`
	Link     string   `json:"link"`
	Online   *bool    `json:"online"`
	DownMbps *float64 `json:"downMbps"`
	UpMbps   *float64 `json:"upMbps"`
	Node     string   `json:"node"`
}

type RouterState struct {
	Last    int64                   `json:"last"`
	Source  string                  `json:"source"`
	Count   int                     `json:"count"`
	Clients map[string]RouterClient `json:"clients"`
}

type RouterSample struct {
	At       int64    `json:"at"`
	DownMbps *float64 `json:"downMbps"`
	UpMbps   *float64 `json:"upMbps"`
}

type RouterClient struct {
	At       int64          `json:"at"`
	Link     string         `json:"link"`
	Node     string         `json:"node"`
	Online   *bool          `json:"online"`
	DownMbps *float64       `json:"downMbps"`
	UpMbps   *float64       `json:"upMbps"`
	Samples  []RouterSample `json:"samples"`
}

// Stored separately from state(): a missing value in a partial page must not
// turn a past reading into a fresh one, or erase the last explicit transition.
type routerHint struct {
	Online  *bool  `json:"online,omitempty"`
	Link    string `json:"link,omitempty"`
	Node    string `json:"node,omitempty"`
	AlertAt int64  `json:"alertAt,omitempty"`
}

var invalidSnapshot = errors.New("请使用仅包含设备清单字段的有效 JSON，字段不能重复")

// Decode a bounded list of flat rows. The usual encoding/json struct decoder
// would silently accept repeated keys and case-insensitive aliases.
func (s *SnapshotInput) UnmarshalJSON(data []byte) error {
	if !utf8.Valid(data) {
		return invalidSnapshot
	}
	var out SnapshotInput
	d := json.NewDecoder(bytes.NewReader(data))
	if err := readSnapshotFields(d, map[string]any{"source": &out.Source, "rows": &out.Rows}); err != nil {
		return err
	}
	*s = out
	return nil
}

func readSnapshotFields(d *json.Decoder, fields map[string]any) error {
	if tok, err := d.Token(); err != nil || tok != json.Delim('{') {
		return invalidSnapshot
	}
	for d.More() {
		key, err := d.Token()
		name, _ := key.(string)
		field, ok := fields[name]
		if err != nil || !ok {
			return invalidSnapshot
		}
		delete(fields, name)
		rows, isList := field.(*[]RouterRow)
		if !isList {
			if d.Decode(field) != nil {
				return invalidSnapshot
			}
			continue
		}
		if tok, err := d.Token(); err != nil || tok != json.Delim('[') {
			return invalidSnapshot
		}
		for d.More() {
			if len(*rows) >= routerMaxRows {
				return errors.New("一次最多同步 512 台设备")
			}
			var r RouterRow
			err = readSnapshotFields(d, map[string]any{
				"mac": &r.MAC, "ip": &r.IP, "name": &r.Name, "node": &r.Node,
				"link": &r.Link, "online": &r.Online, "downMbps": &r.DownMbps, "upMbps": &r.UpMbps,
			})
			if err != nil {
				return err
			}
			*rows = append(*rows, r)
		}
		if tok, err := d.Token(); err != nil || tok != json.Delim(']') {
			return invalidSnapshot
		}
	}
	if tok, err := d.Token(); err != nil || tok != json.Delim('}') {
		return invalidSnapshot
	}
	return nil
}

func validRouterString(s string) bool {
	return utf8.ValidString(s) && strings.IndexFunc(s, func(r rune) bool {
		return r == utf8.RuneError || unicode.IsControl(r) || unicode.In(r, unicode.Cf, unicode.Zl, unicode.Zp)
	}) < 0
}

func normalizeRouterRow(r *RouterRow) error {
	for _, v := range []string{r.MAC, r.Name, r.IP, r.Link, r.Node} {
		if !validRouterString(v) {
			return errors.New("设备字段中不能包含控制字符或无效文本")
		}
	}
	// Reuse the same unicast MAC, LAN IP, display length and formula safeguards
	// as normal imports. Router tables must send an empty string for an absent IP.
	imp := ImportRow{MAC: r.MAC, IP: r.IP, Name: r.Name}
	if err := validateImportRow(&imp); err != nil {
		return err
	}
	if imp.IP == "" && strings.TrimSpace(r.IP) != "" {
		return errors.New("IP 未知时请留空")
	}
	r.MAC, r.IP, r.Name = imp.MAC, imp.IP, imp.Name
	r.Node = strings.TrimSpace(r.Node)
	if first, _ := utf8.DecodeRuneInString(r.Node); utf8.RuneCountInString(r.Node) > 80 || strings.ContainsRune("=+-@＝＋－＠", first) {
		return errors.New("节点名最多 80 个字，不能以公式字符开头")
	}
	switch r.Link {
	case "", "wired", "wifi", "2.4G", "5G", "6G":
	default:
		return errors.New("接入方式须为 wired、wifi、2.4G、5G、6G 或留空")
	}
	for _, v := range []*float64{r.DownMbps, r.UpMbps} {
		if v != nil && (math.IsNaN(*v) || math.IsInf(*v, 0) || *v < 0 || *v > routerMaxMbps) {
			return errors.New("速率须在 0 到 10000 Mbps 之间，缺测时请留空")
		}
	}
	return nil
}

func normalizeSnapshot(in SnapshotInput) ([]RouterRow, error) {
	if in.Source != "browser" && in.Source != "manual" {
		return nil, errors.New("同步来源须为 browser 或 manual")
	}
	if len(in.Rows) < 1 || len(in.Rows) > routerMaxRows {
		return nil, errors.New("一次请同步 1 到 512 台设备")
	}
	rows := make([]RouterRow, len(in.Rows))
	macs, ips := make(map[string]bool, len(rows)), make(map[string]bool)
	for i, r := range in.Rows {
		if err := normalizeRouterRow(&r); err != nil {
			return nil, fmt.Errorf("第 %d 行设备无效，%w", i+1, err)
		}
		if macs[r.MAC] {
			return nil, fmt.Errorf("第 %d 行 MAC 重复，请核对设备", i+1)
		}
		macs[r.MAC] = true
		// Offline entries may hold leases later reassigned to another client.
		if r.IP != "" && (r.Online == nil || *r.Online) {
			if ips[r.IP] {
				return nil, fmt.Errorf("第 %d 行 IP 重复，请核对设备", i+1)
			}
			ips[r.IP] = true
		}
		rows[i] = r
	}
	return rows, nil
}

func cloneRouterValue[T bool | float64](in *T) *T {
	if in == nil {
		return nil
	}
	value := *in
	return &value
}

// Never append in place: a handler may still be encoding a prior state.
func nextRouterClient(prev RouterClient, r RouterRow, at int64) RouterClient {
	c := RouterClient{At: at, Link: r.Link, Node: r.Node, Online: cloneRouterValue(r.Online),
		DownMbps: cloneRouterValue(r.DownMbps), UpMbps: cloneRouterValue(r.UpMbps), Samples: prev.Samples}
	if c.Samples == nil {
		c.Samples = []RouterSample{}
	}
	if c.DownMbps != nil || c.UpMbps != nil {
		recent := c.Samples[max(0, len(c.Samples)-routerSamples+1):]
		c.Samples = make([]RouterSample, len(recent)+1)
		copy(c.Samples, recent)
		c.Samples[len(recent)] = RouterSample{at, c.DownMbps, c.UpMbps}
	}
	return c
}

func routerTransitions(h routerHint, c RouterClient, name string, events *[]Event) routerHint {
	add := func(kind, text string) { *events = append(*events, Event{c.At, kind, name + text}) }
	if c.Online != nil {
		if h.Online != nil && *h.Online != *c.Online {
			if *c.Online {
				add("online", " 已上线")
			} else {
				add("offline", " 已离线")
			}
		}
		h.Online = c.Online
	}
	for _, f := range []struct {
		label  string
		before *string
		after  string
	}{
		{"接入节点", &h.Node, c.Node}, {"连接方式", &h.Link, c.Link},
	} {
		if f.after == "" {
			continue
		}
		if *f.before != "" && *f.before != f.after {
			add("node", fmt.Sprintf(" 的%s从 %s 变为 %s", f.label, *f.before, f.after))
		}
		*f.before = f.after
	}
	if (c.Online == nil || *c.Online) && (h.AlertAt == 0 || c.At-h.AlertAt >= routerCooldown) {
		var high []string
		if c.DownMbps != nil && *c.DownMbps >= routerHighDown {
			high = append(high, fmt.Sprintf("下行 %.1f Mbps", *c.DownMbps))
		}
		if c.UpMbps != nil && *c.UpMbps >= routerHighUp {
			high = append(high, fmt.Sprintf("上行 %.1f Mbps", *c.UpMbps))
		}
		if len(high) > 0 {
			add("alert", " 速率较高，"+strings.Join(high, "，"))
			h.AlertAt = c.At
		}
	}
	return h
}

// Clients and their sample lists are immutable after publication by state().
func (a *App) removeRouterClient(mac string) {
	if _, ok := a.Router.Clients[mac]; ok {
		a.Router.Clients = maps.Clone(a.Router.Clients)
		delete(a.Router.Clients, mac)
	}
	if _, ok := a.RouterHints[mac]; ok {
		a.RouterHints = maps.Clone(a.RouterHints)
		delete(a.RouterHints, mac)
		if len(a.RouterHints) == 0 {
			a.RouterHints = nil
		}
	}
}

func (a *App) routerSnapshot(in SnapshotInput, preview bool) (any, error) {
	rows, err := normalizeSnapshot(in)
	if err != nil {
		return nil, err
	}
	a.Lock()
	defer a.Unlock()
	gateway := normalizeMAC(a.BoundGateway)
	if a.problem != "" || a.network.Gateway != monitoredGateway || gateway == "" ||
		a.network.GatewayMAC != a.BoundGateway {
		return nil, errors.New("当前网络未通过网关校验，请连接首次绑定的网络并刷新")
	}
	added := 0
	for _, r := range rows {
		if r.MAC == gateway {
			return nil, errors.New("请从设备清单移除网关本身")
		}
		if _, ok := a.Devices[r.MAC]; !ok {
			added++
		}
	}
	if len(a.Devices)+added > 5000 {
		return nil, errors.New("设备记录超过 5000 条，请先清理历史记录")
	}
	result := map[string]any{"rows": rows, "added": added, "total": len(rows)}
	if preview {
		return result, nil
	}

	now := time.Now().Unix()
	old := a.Ledger
	a.Devices = maps.Clone(old.Devices)
	if a.Devices == nil {
		a.Devices = make(map[string]Device, len(rows))
	}
	clients := maps.Clone(old.Router.Clients)
	if clients == nil {
		clients = make(map[string]RouterClient, len(rows))
	}
	a.Router = RouterState{Last: now, Source: in.Source, Count: len(rows), Clients: clients}
	a.RouterHints = maps.Clone(old.RouterHints)
	if a.RouterHints == nil {
		a.RouterHints = make(map[string]routerHint, len(rows))
	}
	events := []Event{{now, "import", fmt.Sprintf("同步路由器快照 %d 条，新增 %d 台待确认设备", len(rows), added)}}
	for _, r := range rows {
		d, exists := a.Devices[r.MAC]
		if !exists {
			d = Device{ImportRow: ImportRow{MAC: r.MAC}, First: now}
		}
		if d.Name == "" {
			d.Name = r.Name
		}
		if r.IP != "" && a.status[r.MAC] != "self" && a.status[r.MAC] != "reachable" {
			d.IP = r.IP
		}
		d.Last, d.Imported = now, now
		a.Devices[r.MAC] = d
		if !exists {
			events = append(events, Event{now, "new", "路由器快照首次记录 " + display(d)})
		}
		c := nextRouterClient(clients[r.MAC], r, now)
		clients[r.MAC] = c
		a.RouterHints[r.MAC] = routerTransitions(a.RouterHints[r.MAC], c, display(d), &events)
	}
	// A partial page says nothing about absent rows. Leave their timestamps,
	// rates and assignments untouched and prepend this batch only once.
	// Prioritize the most actionable item for the notification banner.
	// This also keeps new-device batches from displacing same-batch alerts.
	rank := map[string]int{"alert": 0, "node": 1, "offline": 1, "online": 1, "import": 2, "new": 3}
	sort.SliceStable(events, func(i, j int) bool { return rank[events[i].Kind] < rank[events[j].Kind] })
	if len(events) > 500 {
		events = events[:500]
	}
	a.Events = append(events, old.Events[:min(len(old.Events), 500-len(events))]...)
	if err := a.save(); err != nil {
		a.Ledger = old
		return nil, errors.New("路由器快照未保存，操作已撤销")
	}
	return result, nil
}
