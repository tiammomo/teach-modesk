package main

import (
	"errors"
	"net"
	"net/netip"
	"sort"
	"strings"
)

const monitoredGateway = "192.168.31.1"

var errNoPhysicalLAN = errors.New("未连接到网关 192.168.31.1 的物理网络，已暂停本机采集")

type Network struct {
	Name       string `json:"name"`
	Adapter    string `json:"adapter"`
	IP         string `json:"ip"`
	Gateway    string `json:"gateway"`
	GatewayMAC string `json:"-"`
	LinkMbps   int64  `json:"linkMbps"`
	Tunnel     string `json:"tunnel"`
	RxBytes    uint64 `json:"rxBytes"`
	TxBytes    uint64 `json:"txBytes"`
	Errors     uint64 `json:"errors"`
	Discards   uint64 `json:"discards"`
	Prefix     int    `json:"prefix"`
	SelfMAC    string `json:"selfMac"`
}

type Seen struct {
	IP    string `json:"ip"`
	MAC   string `json:"mac"`
	State string `json:"state"`
}

func localPeerMAC(value string, self net.HardwareAddr) string {
	mac, err := net.ParseMAC(value)
	if err != nil || len(mac) != 6 || mac[0]&1 != 0 || mac.String() == "00:00:00:00:00:00" || mac.String() == self.String() {
		return ""
	}
	return strings.ToUpper(mac.String())
}

// No cache hit means no LAN identity. Do not solicit a new neighbor entry.
func cachedGatewayMAC(n Network, raw []Seen) string {
	if n.Gateway != monitoredGateway {
		return ""
	}
	self, _ := net.ParseMAC(n.SelfMAC)
	var found string
	for _, item := range raw {
		if item.IP != n.Gateway || (item.State != "stale" && item.State != "reachable" && item.State != "permanent") {
			continue
		}
		mac := localPeerMAC(item.MAC, self)
		if mac == "" {
			continue
		}
		if found != "" && found != mac {
			return ""
		}
		found = mac
	}
	return found
}

// Keep only evidence available from this interface's existing IPv4 neighbor cache.
// A stale mapping does not prove that a device is currently online.
func filterLocalCache(n Network, raw []Seen) []Seen {
	out := []Seen{}
	ip, err := netip.ParseAddr(n.IP)
	if err != nil || !ip.Is4() || n.Gateway != monitoredGateway || n.Prefix < 1 || n.Prefix > 30 {
		return out
	}
	lan := netip.PrefixFrom(ip, n.Prefix).Masked()
	if !lan.Contains(netip.MustParseAddr(monitoredGateway)) {
		return out
	}
	mask := net.CIDRMask(n.Prefix, 32)
	bcast := lan.Addr().As4()
	for i := range bcast {
		bcast[i] |= ^mask[i]
	}
	last := netip.AddrFrom4(bcast)
	self, _ := net.ParseMAC(n.SelfMAC)
	byMAC := make(map[string]int)
	for _, item := range raw {
		if item.State != "reachable" && item.State != "stale" {
			continue
		}
		addr, err := netip.ParseAddr(item.IP)
		if err != nil || !addr.IsGlobalUnicast() || !lan.Contains(addr) ||
			addr == ip || addr == lan.Addr() || addr == last || item.IP == n.Gateway {
			continue
		}
		item.MAC = localPeerMAC(item.MAC, self)
		if item.MAC == "" || item.MAC == n.GatewayMAC {
			continue
		}
		if at, ok := byMAC[item.MAC]; ok {
			// A renewal can leave a stale mapping for the old IP.
			if out[at].State == "stale" && item.State == "reachable" {
				out[at] = item
			}
			continue
		}
		byMAC[item.MAC] = len(out)
		out = append(out, item)
	}
	sort.Slice(out, func(i, j int) bool {
		return netip.MustParseAddr(out[i].IP).Less(netip.MustParseAddr(out[j].IP))
	})
	return out
}
