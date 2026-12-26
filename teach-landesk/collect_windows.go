package main

import (
	"fmt"
	"net"
	"runtime"
	"strings"
	"syscall"
	"unsafe"
)

// The IP Helper APIs below read Windows tables locally. No socket is opened.
var (
	ipHelper          = syscall.NewLazyDLL("iphlpapi.dll")
	readIfEntry       = ipHelper.NewProc("GetIfEntry2")
	bestIf            = ipHelper.NewProc("GetBestInterface")
	readNeighborTable = ipHelper.NewProc("GetIpNetTable2")
	releaseTable      = ipHelper.NewProc("FreeMibTable")
)

// Layouts from netioapi.h. Opaque fields preserve the native ABI.
type lanIfRow struct {
	Luid                                                     uint64
	Index                                                    uint32
	Guid                                                     syscall.GUID
	Alias, Description                                       [257]uint16
	MACLen                                                   uint32
	MAC, PermanentMAC                                        [32]byte
	Mtu, Kind                                                uint32
	_                                                        [5]uint32
	Flags                                                    byte
	_                                                        [3]byte
	OperStatus, AdminStatus, MediaState                      uint32
	NetworkGuid                                              syscall.GUID
	ConnectionType                                           uint32
	TxSpeed, RxSpeed                                         uint64
	RxBytes, RxPackets, RxGroupPackets, RxDiscards, RxErrors uint64
	_                                                        [4]uint64
	TxBytes, TxPackets, TxGroupPackets, TxDiscards, TxErrors uint64
	_                                                        [4]uint64
}

type lanNeighborRow struct {
	Family, Port     uint16
	IPv4             [4]byte
	_                [20]byte // remainder of SOCKADDR_INET
	Index            uint32
	Luid             uint64
	MAC              [32]byte
	MACLen, State    uint32
	Flags            byte
	_                [3]byte
	ReachabilityTime uint32
}

type lanNeighborTable struct {
	Count uint32
	_     uint32 // padding before first MIB_IPNET_ROW2
	First lanNeighborRow
}

func getLANRow(index uint32) (lanIfRow, bool) {
	row := lanIfRow{Index: index}
	r, _, _ := readIfEntry.Call(uintptr(unsafe.Pointer(&row)))
	return row, r == 0
}

// This asks the local routing table which interface Windows would use. It
// does not send packets to the destination or inspect any VPN configuration.
func activeTunnelName(lanIndex uint32) string {
	var index uint32
	r, _, _ := bestIf.Call(0x01010101, uintptr(unsafe.Pointer(&index)))
	if r != 0 || index == lanIndex {
		return ""
	}
	row, ok := getLANRow(index)
	if !ok || row.OperStatus != 1 || row.Flags&1 != 0 {
		return ""
	}
	return syscall.UTF16ToString(row.Alias[:])
}

func ipv4Text(raw [16]byte) string {
	return strings.TrimRight(string(raw[:]), "\x00")
}

func localPhysicalInterface() (Network, uint32, error) {
	size := uint32(16 * 1024)
	var buf []byte
	var adapters *syscall.IpAdapterInfo
	for {
		buf = make([]byte, size)
		adapters = (*syscall.IpAdapterInfo)(unsafe.Pointer(&buf[0]))
		err := syscall.GetAdaptersInfo(adapters, &size)
		if err == nil {
			break
		}
		if err == syscall.ERROR_BUFFER_OVERFLOW && size > uint32(len(buf)) {
			continue
		}
		return Network{}, 0, fmt.Errorf("获取本机网卡信息失败: %w", err)
	}
	defer runtime.KeepAlive(buf)
	var result Network
	var index uint32
	for a := adapters; a != nil; a = a.Next {
		found := false
		for g := &a.GatewayList; g != nil; g = g.Next {
			if ipv4Text(g.IpAddress.String) == monitoredGateway {
				found = true
				break
			}
		}
		if !found {
			continue
		}
		row, ok := getLANRow(a.Index)
		// HardwareInterface, IfOperStatusUp, MediaConnectStateConnected.
		if !ok || row.Flags&1 == 0 || row.OperStatus != 1 || row.MediaState != 1 || row.MACLen != 6 {
			continue
		}
		for addr := &a.IpAddressList; addr != nil; addr = addr.Next {
			ip := net.ParseIP(ipv4Text(addr.IpAddress.String)).To4()
			mask := net.IPMask(net.ParseIP(ipv4Text(addr.IpMask.String)).To4())
			prefix, bits := mask.Size()
			if !ip.IsGlobalUnicast() || bits != 32 || prefix < 1 || prefix > 30 ||
				!ip.Mask(mask).Equal(net.ParseIP(monitoredGateway).Mask(mask)) {
				continue
			}
			speed := row.TxSpeed
			if speed == ^uint64(0) {
				speed = 0
			}
			index = a.Index
			result = Network{
				Name:    syscall.UTF16ToString(row.Alias[:]),
				Adapter: syscall.UTF16ToString(row.Description[:]),
				IP:      ip.String(), Prefix: prefix, Gateway: monitoredGateway,
				LinkMbps: int64(speed / 1_000_000),
				RxBytes:  row.RxBytes, TxBytes: row.TxBytes,
				Errors: row.RxErrors + row.TxErrors, Discards: row.RxDiscards + row.TxDiscards,
				SelfMAC: strings.ToUpper(net.HardwareAddr(row.MAC[:6]).String()),
			}
			break
		}
		if index == a.Index && row.Kind == 6 { // prefer active wired Ethernet
			break
		}
	}
	if index == 0 {
		return Network{}, 0, errNoPhysicalLAN
	}
	result.Tunnel = activeTunnelName(index)
	return result, index, nil
}

func collectNetwork() (Network, []Seen, error) {
	if unsafe.Sizeof(lanIfRow{}) != 1352 || unsafe.Sizeof(lanNeighborRow{}) != 88 {
		return Network{}, []Seen{}, fmt.Errorf("当前系统网络表结构不兼容")
	}
	n, index, err := localPhysicalInterface()
	if err != nil {
		return Network{}, []Seen{}, err
	}
	var table *lanNeighborTable
	r, _, _ := readNeighborTable.Call(syscall.AF_INET, uintptr(unsafe.Pointer(&table)))
	if r == 232 { // ERROR_NO_DATA
		return n, []Seen{}, nil
	}
	if r != 0 {
		return n, []Seen{}, fmt.Errorf("读取本机邻居缓存失败: %w", syscall.Errno(r))
	}
	if table == nil {
		return n, []Seen{}, nil
	}
	defer releaseTable.Call(uintptr(unsafe.Pointer(table)))
	var raw []Seen
	for _, row := range unsafe.Slice(&table.First, table.Count) {
		if row.Index != index || row.Family != syscall.AF_INET || row.MACLen != 6 || row.Flags&2 != 0 {
			continue
		}
		var state string
		switch row.State {
		case 5: // NlnsReachable
			state = "reachable"
		case 2, 3, 4: // NlnsProbe, NlnsDelay, NlnsStale
			state = "stale"
		case 6: // NlnsPermanent; only a gateway mapping may be relevant
			if net.IP(row.IPv4[:]).String() != n.Gateway {
				continue
			}
			state = "permanent"
		default:
			continue
		}
		raw = append(raw, Seen{
			IP:    net.IP(row.IPv4[:]).String(),
			MAC:   net.HardwareAddr(row.MAC[:6]).String(),
			State: state,
		})
	}
	n.GatewayMAC = cachedGatewayMAC(n, raw)
	return n, filterLocalCache(n, raw), nil
}
