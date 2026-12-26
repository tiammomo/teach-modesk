package main

import (
	"encoding/binary"
	"errors"
	"net"
	"net/netip"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"syscall"
)

// Only the main IPv4 route table is used. In WSL mirrored mode a virtual
// default can have a lower cost than the route to the monitored LAN.
type linuxDefault struct {
	name    string
	gateway netip.Addr
	metric  uint64
}

func linuxDefaults(data string) []linuxDefault {
	var rows []linuxDefault
	for _, line := range strings.Split(data, "\n") {
		f := strings.Fields(line)
		if len(f) < 8 || f[1] != "00000000" || f[7] != "00000000" {
			continue
		}
		flags, e1 := strconv.ParseUint(f[3], 16, 32)
		gw, e2 := strconv.ParseUint(f[2], 16, 32)
		metric, e3 := strconv.ParseUint(f[6], 10, 32)
		if e1 != nil || e2 != nil || e3 != nil || flags&1 == 0 || flags&0x200 != 0 {
			continue
		} // !RTF_UP or RTF_REJECT
		var ip [4]byte
		binary.NativeEndian.PutUint32(ip[:], uint32(gw))
		rows = append(rows, linuxDefault{f[0], netip.AddrFrom4(ip), metric})
	}
	sort.SliceStable(rows, func(i, j int) bool { return rows[i].metric < rows[j].metric })
	return rows
}

func linuxTunnel(routes []linuxDefault, lan string) string {
	if len(routes) == 0 || routes[0].name == lan {
		return ""
	}
	route := routes[0]
	// WSL may mirror a Meta default as an ordinary ethN, without its alias.
	if netip.MustParsePrefix("198.18.0.0/15").Contains(route.gateway) {
		return route.name
	}
	name := strings.ToLower(route.name)
	for _, prefix := range []string{"meta", "tun", "tap", "wg", "tailscale", "wireguard", "utun"} {
		if strings.HasPrefix(name, prefix) {
			return route.name
		}
	}
	return ""
}

func linuxLinkMbps(driver, speed string) int64 {
	// Synthetic guest NICs report a host-independent nominal speed.
	switch driver {
	case "hv_netvsc", "virtio_net", "vmxnet3", "xen-netfront", "veth", "tun", "wireguard":
		return 0
	}
	n, err := strconv.ParseInt(strings.TrimSpace(speed), 10, 64)
	if err != nil || n <= 0 || n > 1_000_000 {
		return 0
	}
	return n
}

func linuxCounters(n *Network, dir string) error {
	// Read 64-bit counts from the same interface for both throughput and errors.
	for _, field := range []struct {
		name string
		dest *uint64
	}{
		{"rx_bytes", &n.RxBytes}, {"tx_bytes", &n.TxBytes},
		{"rx_errors", &n.Errors}, {"tx_errors", &n.Errors},
		{"rx_dropped", &n.Discards}, {"tx_dropped", &n.Discards},
	} {
		data, err := os.ReadFile(filepath.Join(dir, "statistics", field.name))
		if err != nil {
			return err
		}
		val, err := strconv.ParseUint(strings.TrimSpace(string(data)), 10, 64)
		if err != nil {
			return err
		}
		*field.dest += val
	}
	return nil
}

func linuxLAN(iface net.Interface, addrs []net.Addr, dir string) (Network, bool) {
	const active = net.FlagUp | net.FlagRunning | net.FlagBroadcast
	if iface.Flags&active != active || iface.Flags&(net.FlagLoopback|net.FlagPointToPoint) != 0 {
		return Network{}, false
	}
	mac := localPeerMAC(iface.HardwareAddr.String(), nil)
	if mac == "" {
		return Network{}, false
	}
	// tun, tap, veth and software bridges do not have a backing device.
	if _, err := os.Stat(filepath.Join(dir, "device")); err != nil {
		return Network{}, false
	}
	kind, err := os.ReadFile(filepath.Join(dir, "type"))
	if err != nil || strings.TrimSpace(string(kind)) != "1" {
		return Network{}, false
	}
	gw := net.ParseIP(monitoredGateway)
	for _, addr := range addrs {
		ip, ok := addr.(*net.IPNet)
		if !ok || ip.IP.To4() == nil || !ip.IP.IsGlobalUnicast() || ip.IP.Equal(gw) || !ip.Contains(gw) {
			continue
		}
		prefix, bits := ip.Mask.Size()
		if bits != 32 || prefix < 1 || prefix > 30 {
			continue
		}
		driver := ""
		if target, err := os.Readlink(filepath.Join(dir, "device", "driver")); err == nil {
			driver = filepath.Base(target)
		}
		speed, _ := os.ReadFile(filepath.Join(dir, "speed"))
		adapter := iface.Name
		if driver != "" {
			adapter += " · " + driver
		}
		return Network{Name: iface.Name, Adapter: adapter, SelfMAC: mac, IP: ip.IP.String(), Prefix: prefix, Gateway: monitoredGateway, LinkMbps: linuxLinkMbps(driver, string(speed))}, true
	}
	return Network{}, false
}

// RTM_NEWNEIGH payload: Linux UAPI struct ndmsg (12 bytes), followed by
// 4-byte-aligned netlink attributes. Parse explicitly; syscall's generic
// ParseNetlinkRouteAttr has no support for neighbor messages.
func linuxNeighbor(data []byte, index int) (Seen, bool) {
	if len(data) < 12 || data[0] != syscall.AF_INET || int(binary.NativeEndian.Uint32(data[4:8])) != index || data[10]&0x08 != 0 {
		return Seen{}, false // Includes proxy entries (NTF_PROXY).
	}
	var row Seen
	switch binary.NativeEndian.Uint16(data[8:10]) {
	case 0x02:
		row.State = "reachable" // NUD_REACHABLE
	case 0x04, 0x08, 0x10:
		row.State = "stale" // STALE, DELAY, PROBE
	case 0x80:
		row.State = "permanent" // only used for a static gateway mapping
	default:
		return Seen{}, false
	}
	for attrs := data[12:]; len(attrs) > 0; {
		if len(attrs) < 4 {
			return Seen{}, false
		}
		length := int(binary.NativeEndian.Uint16(attrs[:2]))
		step := (length + 3) &^ 3
		if length < 4 || step > len(attrs) {
			return Seen{}, false
		}
		switch binary.NativeEndian.Uint16(attrs[2:4]) {
		case 1: // NDA_DST
			if length != 8 || row.IP != "" {
				return Seen{}, false
			}
			row.IP = net.IP(attrs[4:length]).String()
		case 2: // NDA_LLADDR
			if length != 10 || row.MAC != "" {
				return Seen{}, false
			}
			row.MAC = net.HardwareAddr(attrs[4:length]).String()
		}
		attrs = attrs[step:]
	}
	return row, row.IP != "" && row.MAC != ""
}

// procfs lacks reachability timestamps. If netlink is unavailable, every
// complete dynamic ARP entry is treated as a stale mapping, never as online.
func linuxARP(data, name string) []Seen {
	var rows []Seen
	for _, line := range strings.Split(data, "\n") {
		f := strings.Fields(line)
		if len(f) != 6 || f[5] != name {
			continue
		}
		flags, err := strconv.ParseUint(f[2], 0, 32)
		if err != nil || flags&2 == 0 || flags&8 != 0 {
			continue
		} // require ATF_COM, reject ATF_PUBL
		state := "stale"
		if flags&4 != 0 {
			state = "permanent"
		}
		rows = append(rows, Seen{IP: f[0], MAC: f[3], State: state})
	}
	return rows
}

func linuxNeighbors(iface net.Interface) ([]Seen, error) {
	// AF_NETLINK asks the local kernel for a copy of its cache. No host is
	// contacted, even when the gateway has not yet been learned.
	data, err := syscall.NetlinkRIB(syscall.RTM_GETNEIGH, syscall.AF_INET)
	if err == nil {
		if msgs, e := syscall.ParseNetlinkMessage(data); e == nil {
			var rows []Seen
			for _, m := range msgs {
				if m.Header.Type == syscall.RTM_NEWNEIGH {
					if r, ok := linuxNeighbor(m.Data, iface.Index); ok {
						rows = append(rows, r)
					}
				}
			}
			return rows, nil
		}
	}
	arp, err := os.ReadFile("/proc/net/arp")
	if err != nil {
		return nil, errors.New("无法读取 Linux 邻居缓存")
	}
	return linuxARP(string(arp), iface.Name), nil
}

func collectNetwork() (Network, []Seen, error) {
	data, err := os.ReadFile("/proc/net/route")
	if err != nil {
		return Network{}, nil, errors.New("无法读取 Linux 路由表")
	}
	routes := linuxDefaults(string(data))
	for _, route := range routes {
		if route.gateway.String() != monitoredGateway {
			continue
		}
		iface, err := net.InterfaceByName(route.name)
		if err != nil {
			continue
		}
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		dir := filepath.Join("/sys/class/net", iface.Name)
		n, ok := linuxLAN(*iface, addrs, dir)
		if !ok {
			continue
		}
		n.Tunnel = linuxTunnel(routes, n.Name)
		if linuxCounters(&n, dir) != nil {
			return Network{}, nil, errors.New("无法读取 Linux 网卡计数器")
		}
		raw, err := linuxNeighbors(*iface)
		if err != nil {
			return Network{}, nil, err
		}
		n.GatewayMAC = cachedGatewayMAC(n, raw)
		return n, filterLocalCache(n, raw), nil
	}
	return Network{}, nil, errNoPhysicalLAN
}
