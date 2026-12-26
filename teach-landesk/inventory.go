package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

type Device struct {
	ImportRow
	First    int64  `json:"first"`
	Last     int64  `json:"last"`
	Imported int64  `json:"imported"`
	Known    bool   `json:"known"`
	Status   string `json:"status,omitempty"`
}
type Event struct {
	At   int64  `json:"at"`
	Kind string `json:"kind"`
	Text string `json:"text"`
}
type Trial struct {
	At      int64           `json:"at"`
	Results []LatencyResult `json:"results"`
}
type Point struct {
	At   int64   `json:"at"`
	Down float64 `json:"down"`
	Up   float64 `json:"up"`
}
type Ledger struct {
	Router       RouterState           `json:"router"`
	RouterHints  map[string]routerHint `json:"routerHints,omitempty"`
	BoundGateway string                `json:"boundGateway,omitempty"`
	Devices      map[string]Device     `json:"devices"`
	Events       []Event               `json:"events"`
	Tests        []Trial               `json:"tests"`
}
type App struct {
	sync.Mutex
	Ledger
	path     string
	network  Network
	status   map[string]string
	reading  bool
	testing  bool
	lastTest int64
	checked  int64
	problem  string
	storage  string
	points   []Point
	lastRead time.Time
	quit     chan struct{}
}

func openApp(path string) (*App, error) {
	a := &App{path: path, Ledger: Ledger{Devices: map[string]Device{}}, status: map[string]string{}, quit: make(chan struct{})}
	b, e := os.ReadFile(path)
	if e != nil && !os.IsNotExist(e) {
		return nil, e
	}
	if e == nil {
		var disk Ledger
		if json.Unmarshal(b, &disk) != nil || disk.Devices == nil {
			return nil, errors.New("无法读取本地数据，请备份后检查 inventory.json")
		}
		a.Ledger = disk
	}
	if a.Router.Clients == nil {
		a.Router.Clients = make(map[string]RouterClient)
	}
	for k, d := range a.Devices {
		d.Status = ""
		a.Devices[k] = d
	}
	return a, nil
}
func (a *App) save() error {
	f, e := os.CreateTemp(filepath.Dir(a.path), ".inventory-*")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	// The per-device sample windows can be large. Avoid a second indented copy.
	e = json.NewEncoder(f).Encode(a.Ledger)
	if e == nil {
		e = f.Sync()
	}
	ce := f.Close()
	if e == nil {
		e = ce
	}
	if e == nil {
		e = os.Rename(f.Name(), a.path)
	}
	if e != nil {
		a.storage = "无法保存，请检查数据目录权限和磁盘空间"
		return errors.New(a.storage)
	}
	a.storage = ""
	return nil
}
func (a *App) event(kind, txt string) {
	a.Events = append([]Event{{time.Now().Unix(), kind, txt}}, a.Events...)
	if len(a.Events) > 500 {
		a.Events = a.Events[:500]
	}
}
func display(d Device) string {
	if d.Name != "" {
		return d.Name
	}
	if len(d.MAC) >= 5 {
		return "设备 " + d.MAC[len(d.MAC)-5:]
	}
	return "未命名设备"
}
func (a *App) refresh() {
	a.Lock()
	if a.reading {
		a.Unlock()
		return
	}
	a.reading = true
	a.Unlock()
	n, neighbors, err := collectNetwork()
	a.applyReading(n, neighbors, err)
}

// Keep the collector independent from the logic for identity, rate and status.
// Synthetic readings can exercise all transitions without a network.
func (a *App) applyReading(n Network, neighbors []Seen, err error) {
	a.Lock()
	defer a.Unlock()
	now := time.Now()
	t := now.Unix()
	a.reading = false
	old := a.network
	a.network = n
	a.checked = t
	a.status = map[string]string{}
	if err != nil || n.Gateway != "192.168.31.1" || n.GatewayMAC == "" || (a.BoundGateway != "" && a.BoundGateway != n.GatewayMAC) {
		a.problem = "未检测到以 192.168.31.1 为网关的物理连接，已暂停采集。"
		if err == nil && n.GatewayMAC == "" {
			a.problem = "网关记录暂不可用，等待 Windows 更新网络缓存。"
		}
		if n.GatewayMAC != "" && a.BoundGateway != "" && a.BoundGateway != n.GatewayMAC {
			a.problem = "当前网关与首次使用时不同，已暂停采集和诊断，避免合并两个网络。"
		}
		a.network = Network{}
		a.lastRead = time.Time{}
		a.points = nil
		return
	}
	a.problem = ""
	diff := now.Sub(a.lastRead).Seconds()
	if old.SelfMAC == n.SelfMAC && diff >= 0.5 && diff < 45 && n.RxBytes >= old.RxBytes && n.TxBytes >= old.TxBytes {
		pt := Point{t, float64(n.RxBytes-old.RxBytes) * 8 / diff / 1e6, float64(n.TxBytes-old.TxBytes) * 8 / diff / 1e6}
		a.points = append(a.points, pt)
		if len(a.points) > 60 {
			a.points = a.points[len(a.points)-60:]
		}
	} else {
		a.points = nil
	}
	a.lastRead = now
	dirty := a.BoundGateway == ""
	a.BoundGateway = n.GatewayMAC
	if n.SelfMAC != "" {
		neighbors = append(neighbors, Seen{IP: n.IP, MAC: n.SelfMAC, State: "self"})
	}
	for _, s := range neighbors {
		k := normalizeMAC(s.MAC)
		if k == "" {
			continue
		}
		if a.status[k] == "reachable" && s.State == "stale" {
			continue
		}
		a.status[k] = s.State
		d, exists := a.Devices[k]
		if !exists {
			d = Device{ImportRow: ImportRow{IP: s.IP, MAC: k}, First: t, Last: t}
			if s.State == "self" {
				d.Name = "本机"
				d.Known = true
				d.Group = "办公"
			} else {
				a.event("new", "在本机缓存中首次发现 "+display(d)+" · "+s.IP)
			}
			dirty = true
		}
		if s.State == "self" && !d.Known {
			d.Known = true
			dirty = true
		}
		if d.IP != s.IP && (s.State != "stale" || d.IP == "") {
			if d.IP != "" {
				a.event("change", display(d)+" 的 IP 从 "+d.IP+" 变为 "+s.IP)
			}
			d.IP = s.IP
			dirty = true
		}
		if s.State != "stale" && t-d.Last >= 60 {
			d.Last = t
			dirty = true
		}
		a.Devices[k] = d
	}
	if dirty || a.storage != "" {
		if a.save() != nil {
			a.storage = "暂时无法写入本地文件，请检查磁盘空间与权限。"
		}
	}
}
func (a *App) state() map[string]any {
	a.Lock()
	defer a.Unlock()
	list := make([]Device, 0, len(a.Devices))
	for k, d := range a.Devices {
		d.Status = a.status[k]
		if d.Status == "" {
			d.Status = "record"
		}
		list = append(list, d)
	}
	return map[string]any{"router": a.Router, "devices": list, "network": a.network, "events": a.Events, "tests": a.Tests, "testing": a.testing, "checked": a.checked, "problem": a.problem, "storage": a.storage, "points": a.points}
}
func validText(s string, max int) bool {
	return utf8.RuneCountInString(s) <= max && !strings.ContainsAny(s, "\x00") && strings.IndexFunc(s, func(r rune) bool { return unicode.IsControl(r) && r != '\n' && r != '\r' }) < 0
}
func (a *App) update(d Device, remove bool) error {
	a.Lock()
	defer a.Unlock()
	k := normalizeMAC(d.MAC)
	before, ok := a.Devices[k]
	if !ok {
		return errors.New("找不到这台设备，请刷新后再试")
	}
	oldEv := a.Events
	oldRouter, oldHints := a.Router, a.RouterHints
	if remove {
		if a.status[k] == "self" {
			return errors.New("不能移除本机")
		}
		delete(a.Devices, k)
		a.removeRouterClient(k)
		a.event("edit", "从清单中移除 "+display(before))
	} else {
		if !validText(d.Name, 80) || !validText(d.Owner, 48) || !validText(d.Group, 48) || !validText(d.Note, 300) {
			return errors.New("请检查名称、归属、分组和备注长度")
		}
		item := before
		item.Name = strings.TrimSpace(d.Name)
		item.Owner = strings.TrimSpace(d.Owner)
		item.Group = strings.TrimSpace(d.Group)
		item.Note = strings.TrimSpace(d.Note)
		item.Known = d.Known || a.status[k] == "self"
		a.Devices[k] = item
		label := "更新了 " + display(item) + " 的资料"
		if before.Known != item.Known {
			if item.Known {
				label = "已确认 " + display(item) + " 的归属"
			} else {
				label = display(item) + " 已改为待确认"
			}
		}
		a.event("edit", label)
	}
	if a.save() != nil {
		a.Devices[k] = before
		a.Router, a.RouterHints = oldRouter, oldHints
		a.Events = oldEv
		return errors.New("保存失败，操作已撤销")
	}
	return nil
}
func (a *App) merge(rows []ImportRow) (int, error) {
	a.Lock()
	defer a.Unlock()
	old := a.Devices
	oldEv := a.Events
	a.Devices = make(map[string]Device, len(old)+len(rows))
	for k, d := range old {
		a.Devices[k] = d
	}
	t := time.Now().Unix()
	count := 0
	for _, r := range rows {
		if r.IP == "192.168.31.1" {
			continue
		}
		d, ok := a.Devices[r.MAC]
		if !ok {
			d = Device{ImportRow: r, First: t}
			count++
		} else {
			if d.Name == "" {
				d.Name = r.Name
			}
			if d.Owner == "" {
				d.Owner = r.Owner
			}
			if d.Group == "" {
				d.Group = r.Group
			}
			if d.Note == "" {
				d.Note = r.Note
			}
			if r.IP != "" && a.status[r.MAC] != "self" && a.status[r.MAC] != "reachable" {
				d.IP = r.IP
			}
		}
		d.Imported = t
		d.Last = t
		a.Devices[r.MAC] = d
	}
	if len(a.Devices) > 5000 {
		a.Devices = old
		return 0, errors.New("设备记录超过 5000 条，请先清理历史记录")
	}
	a.event("import", fmt.Sprintf("导入 %d 条设备记录，新增 %d 台待确认设备", len(rows), count))
	if a.save() != nil {
		a.Devices = old
		a.Events = oldEv
		return 0, errors.New("导入未保存，操作已撤销")
	}
	return count, nil
}
func (a *App) diagnose() error {
	a.Lock()
	defer a.Unlock()
	if a.network.Gateway != "192.168.31.1" || a.problem != "" {
		return errors.New("请先接入目标网络")
	}
	if a.testing || time.Now().Unix()-a.lastTest < 15 {
		return errors.New("正在检测或刚刚结束，请稍候再试")
	}
	a.testing = true
	a.lastTest = time.Now().Unix()
	go func() {
		trial := Trial{At: time.Now().Unix(), Results: runLatency()}
		a.Lock()
		defer a.Unlock()
		a.testing = false
		a.Tests = append([]Trial{trial}, a.Tests...)
		if len(a.Tests) > 30 {
			a.Tests = a.Tests[:30]
		}
		a.event("test", "已完成网关与两个公网地址的延迟复测")
		if a.save() != nil {
			a.storage = "检测结果未能写入本机。"
		}
	}()
	return nil
}
