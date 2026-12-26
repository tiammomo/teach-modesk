package main

import (
	"encoding/binary"
	"net"
	"os"
	"path/filepath"
	"testing"
)

func TestLinuxDefaultAndTunnel(t *testing.T) {
	data := `Iface Destination Gateway Flags RefCnt Use Metric Mask
eth1 00000000 011FA8C0 0003 0 0 20 00000000
eth0 00000000 020012C6 0003 0 0 1 00000000
bad0 00000000 011FA8C0 0203 0 0 0 00000000
bad1 00000000 011FA8C0 0000 0 0 0 00000000
eth2 001FA8C0 00000000 0001 0 0 0 00FFFFFF
bad2 00000000 0000GGG0 0003 0 0 0 00000000`
	routes := linuxDefaults(data)
	if len(routes) != 2 || routes[1].name != "eth1" || routes[1].gateway.String() != monitoredGateway || linuxTunnel(routes, "eth1") != "eth0" {
		t.Fatal("incorrect gateway or virtual route")
	}
	if linuxTunnel(routes[1:], "eth1") != "" || linuxTunnel(nil, "eth1") != "" {
		t.Fatal("unexpected tunnel")
	}
	routes[0].gateway = routes[1].gateway
	routes[0].name = "wlan0"
	if linuxTunnel(routes, "eth1") != "" {
		t.Fatal("second physical interface reported as a tunnel")
	}
	routes[0].name = "tun0"
	if linuxTunnel(routes, "eth1") != "tun0" {
		t.Fatal("missing tunnel")
	}
}

func TestLinuxInterfaceAndCounters(t *testing.T) {
	dir := t.TempDir()
	write := func(file, value string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, file), []byte(value+"\n"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	iface := net.Interface{Name: "eth1", Flags: net.FlagUp | net.FlagRunning | net.FlagBroadcast, HardwareAddr: net.HardwareAddr{2, 0, 0, 1, 0, 1}}
	addresses := []net.Addr{
		&net.IPNet{IP: net.IPv4(198, 18, 0, 1), Mask: net.CIDRMask(30, 32)},
		&net.IPNet{IP: net.IPv4(192, 168, 31, 20), Mask: net.CIDRMask(24, 32)},
	}
	write("speed", "10000")
	write("type", "1")
	if _, ok := linuxLAN(iface, addresses, dir); ok {
		t.Fatal("virtual device without backing hardware accepted")
	}
	if err := os.Mkdir(filepath.Join(dir, "device"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("../../../drivers/hv_netvsc", filepath.Join(dir, "device", "driver")); err != nil {
		t.Fatal(err)
	}
	if _, ok := linuxLAN(iface, addresses[:1], dir); ok {
		t.Fatal("mirror of proxy route accepted")
	}
	n, ok := linuxLAN(iface, addresses, dir)
	if !ok || n.LinkMbps != 0 || n.Name != "eth1" || n.Prefix != 24 || n.Gateway != monitoredGateway || n.IP != "192.168.31.20" {
		t.Fatal("wrong WSL LAN")
	}
	for _, v := range []string{"-1", "", "4294967295", "N/A"} {
		if linuxLinkMbps("r8169", v) != 0 {
			t.Fatal("invalid speed accepted")
		}
	}
	if linuxLinkMbps("r8169", "2500\n") != 2500 {
		t.Fatal("missing negotiated speed")
	}
	iface.Flags |= net.FlagPointToPoint
	if _, ok := linuxLAN(iface, addresses, dir); ok {
		t.Fatal("point-to-point accepted")
	}
	if err := os.Mkdir(filepath.Join(dir, "statistics"), 0700); err != nil {
		t.Fatal(err)
	}
	for f, v := range map[string]string{"rx_bytes": "9000000000", "tx_bytes": "123", "rx_errors": "4", "tx_errors": "1", "rx_dropped": "3", "tx_dropped": "2"} {
		write("statistics/"+f, v)
	}
	if err := linuxCounters(&n, dir); err != nil || n.Errors != 5 || n.Discards != 5 || n.RxBytes != 9_000_000_000 || n.TxBytes != 123 {
		t.Fatal("invalid statistics")
	}
	write("statistics/rx_bytes", "-1")
	if linuxCounters(&Network{}, dir) == nil {
		t.Fatal("invalid counter accepted")
	}
}

func TestLinuxNeighborData(t *testing.T) {
	// ndmsg and two aligned route attributes, IPv4 address and Ethernet MAC.
	msg := make([]byte, 32)
	msg[0] = 2
	binary.NativeEndian.PutUint32(msg[4:], 3)
	binary.NativeEndian.PutUint16(msg[12:], 8)
	binary.NativeEndian.PutUint16(msg[14:], 1)
	copy(msg[16:], []byte{192, 168, 31, 1})
	binary.NativeEndian.PutUint16(msg[20:], 10)
	binary.NativeEndian.PutUint16(msg[22:], 2)
	copy(msg[24:], []byte{2, 16, 0, 0, 0, 170})
	for flag, want := range map[uint16]string{0: "", 1: "", 2: "reachable", 4: "stale", 8: "stale", 16: "stale", 32: "", 64: "", 128: "permanent"} {
		binary.NativeEndian.PutUint16(msg[8:], flag)
		r, ok := linuxNeighbor(msg, 3)
		if ok != (want != "") || r.State != want {
			t.Fatalf("unexpected neighbor state for %d", flag)
		}
		if ok && cachedGatewayMAC(Network{Gateway: monitoredGateway}, []Seen{r}) != "02:10:00:00:00:AA" {
			t.Fatal("bad gateway mapping")
		}
	}
	binary.NativeEndian.PutUint16(msg[8:], 2)
	for i := 0; i < len(msg); i++ {
		if _, ok := linuxNeighbor(msg[:i], 3); ok {
			t.Fatal("accepted truncated attribute")
		}
	}
	if _, ok := linuxNeighbor(msg, 2); ok {
		t.Fatal("wrong interface")
	}
	msg[10] = 8
	if _, ok := linuxNeighbor(msg, 3); ok {
		t.Fatal("proxy entry accepted")
	}
	msg[10] = 0
	binary.NativeEndian.PutUint16(msg[12:], 0)
	if _, ok := linuxNeighbor(msg, 3); ok {
		t.Fatal("accepted zero-length attribute")
	}
}

func TestLinuxARPFallback(t *testing.T) {
	rows := linuxARP(`IP address HW type Flags HW address Mask Device
192.168.31.1 0x1 0x6 02:00:11:00:11:01 * eth1
192.168.31.3 0x1 0x2 02:00:11:00:11:03 * eth1
192.168.31.4 0x1 0x0 00:00:00:00:00:00 * eth1
192.168.31.5 0x1 0x2 02:00:11:00:11:05 * eth0
192.168.31.6 0x1 0xa 02:00:11:00:11:06 * eth1`, "eth1")
	if len(rows) != 2 || rows[0].State != "permanent" || rows[1].State != "stale" {
		t.Fatal("wrong fallback state")
	}
}

// Optional local check. It only reads existing kernel state and never logs addresses.
func TestLinuxLocalCache(t *testing.T) {
	if os.Getenv("LANDESK_TEST_LOCAL") != "1" {
		t.Skip("optional local check")
	}
	n, rows, err := collectNetwork()
	if err != nil {
		t.Fatal(err)
	}
	if n.Gateway != monitoredGateway || n.Name == "" || n.IP == "" || n.SelfMAC == "" {
		t.Fatal("missing LAN identity")
	}
	recent := 0
	for _, r := range rows {
		if r.MAC == n.GatewayMAC || r.MAC == n.SelfMAC || r.IP == n.IP || r.IP == n.Gateway {
			t.Fatal("unexpected own address")
		}
		if r.State == "reachable" {
			recent++
		}
	}
	t.Logf("gatewayCached=%t speedKnown=%t virtualDefault=%t countersAvailable=%t reachable=%d stale=%d", n.GatewayMAC != "", n.LinkMbps > 0, n.Tunnel != "", n.RxBytes+n.TxBytes > 0, recent, len(rows)-recent)
}
