package main

import (
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
)

// Desk is the process boundary. Each network has a self-contained ledger.
// No label provided by the browser is interpreted as an arbitrary path.
type Desk struct {
	sync.RWMutex
	active       *App
	profiles     map[string]*App
	selection    string
	root         string
	readOnly     bool
	exit         chan struct{}
	once         sync.Once
	modelBusy    chan struct{}
	readPhysical func() (Network, []Seen, error)
}

type SiteCommand struct {
	Name   string `json:"name"`
	Create bool   `json:"create"`
}

type siteInfo struct {
	Name    string `json:"name"`
	Count   int    `json:"count"`
	Pending int    `json:"pending"`
}

func singleDesk(a *App) *Desk {
	return &Desk{active: a, profiles: map[string]*App{"": a}, root: filepath.Dir(a.path), exit: a.quit, modelBusy: make(chan struct{}, 1), readPhysical: collectNetwork}
}

var siteName = regexp.MustCompile(`^[\p{Han}A-Za-z0-9_-]{1,24}$`)

func profileFile(root, label string) string {
	return filepath.Join(root, "sites", "site-"+label, "inventory.json")
}

func loadDesk(dir string, ro bool) (*Desk, error) {
	a, e := openApp(filepath.Join(dir, "inventory.json"))
	if e != nil {
		return nil, e
	}
	d := singleDesk(a)
	d.readOnly = ro
	entries, e := os.ReadDir(filepath.Join(dir, "sites"))
	if e != nil && !os.IsNotExist(e) {
		return nil, e
	}
	for _, entry := range entries {
		label, ok := strings.CutPrefix(entry.Name(), "site-")
		if !ok || !entry.IsDir() || !siteName.MatchString(label) {
			continue
		}
		p, e := openApp(profileFile(dir, label))
		if e != nil {
			return nil, e
		}
		if p.BoundGateway != "" {
			d.profiles[label] = p
		}
	}
	if !ro {
		if n, _, err := d.readPhysical(); err == nil && n.GatewayMAC != "" {
			for name, p := range d.profiles {
				if p.BoundGateway == n.GatewayMAC {
					d.active = p
					d.selection = name
					break
				}
			}
		}
	}
	return d, nil
}

// Callers hold a read lock while requesting data or applying an edit.
func (d *Desk) summary() map[string]any {
	sites := make([]siteInfo, 0, len(d.profiles))
	for id, p := range d.profiles {
		p.Lock()
		item := siteInfo{Name: id, Count: len(p.Devices)}
		for _, v := range p.Devices {
			if !v.Known {
				item.Pending++
			}
		}
		p.Unlock()
		sites = append(sites, item)
	}
	sort.Slice(sites, func(i, j int) bool { return sites[i].Name < sites[j].Name })
	return map[string]any{"readOnly": d.readOnly, "site": d.selection, "sites": sites}
}
func (d *Desk) poll() {
	d.RLock()
	defer d.RUnlock()
	if !d.readOnly {
		d.active.refresh()
	}
}
func (d *Desk) choose(cmd SiteCommand, expected string) error {
	d.Lock()
	defer d.Unlock()
	if url.PathEscape(d.selection) != expected {
		return errors.New("工作区已变化，请刷新后再操作")
	}
	id := strings.TrimSpace(cmd.Name)
	a, exists := d.profiles[id]
	if !cmd.Create {
		if !exists {
			return errors.New("找不到这个工作区")
		}
		d.active = a
		d.selection = id
		if !d.readOnly {
			a.applyReading(d.readPhysical())
		}
		return nil
	}
	if d.readOnly {
		return errors.New("观察模式不能创建工作区")
	}
	if !siteName.MatchString(id) || id == "默认网络" {
		return errors.New("请输入 1 到 24 个汉字、字母、数字、中划线或下划线")
	}
	if len(d.profiles) >= 20 {
		return errors.New("本地工作区已达 20 个")
	}
	n, _, err := d.readPhysical()
	if err != nil || n.Gateway != monitoredGateway || n.GatewayMAC == "" {
		return errors.New("当前没有可核对的物理网关，请先切换至目标路由器")
	}
	for name, p := range d.profiles {
		if strings.EqualFold(name, id) {
			return errors.New("工作区名称已存在")
		}
		if p.BoundGateway == n.GatewayMAC {
			return errors.New("当前路由器已经绑定工作区，无需重复创建")
		}
	}
	path := profileFile(d.root, id)
	if err = os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return errors.New("无法创建工作区目录")
	}
	if _, e := os.Lstat(path); !os.IsNotExist(e) {
		return errors.New("已有同名工作区文件，请核对数据目录")
	}
	a, err = openApp(path)
	if err != nil {
		return err
	}
	a.BoundGateway = n.GatewayMAC
	a.event("site", "已为当前物理网关建立独立台账")
	if err = a.save(); err != nil {
		return errors.New("创建工作区失败")
	}
	d.profiles[id] = a
	d.active = a
	d.selection = id
	a.applyReading(d.readPhysical())
	return nil
}
