package main

import (
	"bytes"
	"encoding/json"
	"reflect"
	"testing"
)

func TestCachedGatewayMAC(t *testing.T) {
	n := Network{IP: "192.168.31.20", Gateway: monitoredGateway, Prefix: 24, SelfMAC: "02:00:00:00:00:01"}
	for _, state := range []string{"reachable", "stale", "permanent"} {
		raw := []Seen{
			{"192.168.31.2", "02:00:00:00:00:02", "reachable"},
			{monitoredGateway, "02-ab-11-22-33-44", state},
			{"192.168.31.3", "02-ab-11-22-33-44", "reachable"},
		}
		n.GatewayMAC = cachedGatewayMAC(n, raw)
		if n.GatewayMAC != "02:AB:11:22:33:44" {
			t.Fatal("missing normalized LAN identity")
		}
		body, err := json.Marshal(n)
		if err != nil || bytes.Contains(body, []byte(n.GatewayMAC)) {
			t.Fatal("gateway MAC must not appear in JSON")
		}
		if got := filterLocalCache(n, raw); len(got) != 1 || got[0] != raw[0] {
			t.Fatal("gateway included as a client")
		}
	}
	for _, rows := range [][]Seen{
		nil,
		{{"192.168.31.2", "02:00:00:00:00:02", "reachable"}},
		{{monitoredGateway, n.SelfMAC, "reachable"}},
		{{monitoredGateway, "02:00:00:00:00:02", "incomplete"}},
		{{monitoredGateway, "ff:ff:ff:ff:ff:ff", "reachable"}},
		{{monitoredGateway, "00:00:00:00:00:00", "stale"}},
		{{monitoredGateway, "02:00:00:00:00:02", "stale"}, {monitoredGateway, "02:00:00:00:00:03", "reachable"}},
	} {
		if cachedGatewayMAC(n, rows) != "" {
			t.Fatal("unexpected gateway identity for invalid or absent cache entry")
		}
	}
}

func TestFilterLocalCache(t *testing.T) {
	n := Network{IP: "192.168.31.20", Gateway: monitoredGateway, Prefix: 24, SelfMAC: "02:00:00:00:00:01"}
	raw := []Seen{
		{"192.168.31.10", "02-FF-00-00-00-02", "stale"},
		{"192.168.31.30", "02:ff:00:00:00:02", "reachable"},
		{"192.168.31.9", "02:ff:00:00:00:03", "stale"},
		{"192.168.31.45", "02:ff:00:00:00:02", "stale"},
		{"192.168.31.35", "02:00:00:00:00:01", "reachable"},
		{"192.168.31.36", "ff:ff:ff:ff:ff:ff", "reachable"},
		{"192.168.31.37", "00:00:00:00:00:00", "reachable"},
		{"192.168.31.38", "01:00:5e:00:00:01", "stale"},
		{"192.168.31.39", "invalid", "stale"},
		{"192.168.31.40", "02:ff:00:00:00:04", "incomplete"},
	}
	for _, addr := range []string{"192.168.31.0", monitoredGateway, n.IP, "192.168.31.255", "192.168.30.9", "198.18.0.2", "224.0.0.251", "::1", "invalid"} {
		raw = append(raw, Seen{addr, "02:00:00:00:00:05", "reachable"})
	}
	want := []Seen{
		{"192.168.31.9", "02:FF:00:00:00:03", "stale"},
		{"192.168.31.30", "02:FF:00:00:00:02", "reachable"},
	}
	if got := filterLocalCache(n, raw); !reflect.DeepEqual(want, got) {
		t.Errorf("got %#v, want %#v", got, want)
	}
	n.Gateway = "192.168.31.254"
	if got := filterLocalCache(n, raw); len(got) != 0 {
		t.Error("unexpected results on a different gateway")
	}
}

func TestFilterLocalCacheCIDR(t *testing.T) {
	n := Network{IP: "192.168.31.26", Gateway: monitoredGateway, Prefix: 27}
	items := []Seen{
		{"192.168.31.30", "02:00:00:00:00:02", "reachable"},
		{"192.168.31.31", "02:00:00:00:00:03", "reachable"},
		{"192.168.31.32", "02:00:00:00:00:04", "stale"},
	}
	if got := filterLocalCache(n, items); len(got) != 1 || got[0] != items[0] {
		t.Errorf("unexpected CIDR filter result: %#v", got)
	}
}
