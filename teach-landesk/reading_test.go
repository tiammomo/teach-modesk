package main

import (
	"testing"
	"time"
)

func TestInventoryTransitions(t *testing.T) {
	a := localApp(t)
	n := Network{Gateway: monitoredGateway, GatewayMAC: "02:00:00:00:00:01", SelfMAC: "02:00:00:00:11:02", IP: "192.168.31.42"}
	peer := Seen{IP: "192.168.31.2", MAC: testMAC, State: "stale"}
	a.applyReading(n, []Seen{peer}, nil)
	if len(a.Devices) != 2 || a.Devices[testMAC].Known || !a.Devices[n.SelfMAC].Known || len(a.Events) != 1 {
		t.Fatal("an unseen peer needs one review, excluding this computer")
	}
	a.lastRead = time.Now().Add(-5 * time.Second)
	n.RxBytes = 625000
	n.TxBytes = 125000
	peer.State = "reachable"
	peer.IP = "192.168.31.3"
	a.applyReading(n, []Seen{peer}, nil)
	if len(a.points) != 1 || a.points[0].Down < 0.95 || a.points[0].Down > 1.05 || a.Events[0].Kind != "change" || a.status[testMAC] != "reachable" {
		t.Fatal("rate conversion or status transition")
	}
	peer.IP = "192.168.31.2"
	peer.State = "stale"
	a.applyReading(n, []Seen{peer}, nil)
	if a.Devices[testMAC].IP != "192.168.31.3" {
		t.Fatal("an old address replaced fresher evidence")
	}
	a.applyReading(n, nil, nil)
	if a.status[testMAC] != "" || len(a.Devices) != 2 {
		t.Fatal("cache expiry should preserve inventory")
	}
	// An unrelated network can use the same default gateway IP.
	other, err := openApp(a.path)
	if err != nil {
		t.Fatal(err)
	}
	n.GatewayMAC = "02:00:00:00:00:04"
	other.applyReading(n, []Seen{{IP: "192.168.31.50", MAC: otherMAC, State: "reachable"}}, nil)
	if other.problem == "" || other.network.Gateway != "" || len(other.Devices) != 2 || other.diagnose() == nil {
		t.Fatal("different LAN was accepted")
	}
	n.GatewayMAC = ""
	other.applyReading(n, nil, nil)
	if other.problem == "" || len(other.status) != 0 {
		t.Fatal("missing network identity must pause collection")
	}
}
