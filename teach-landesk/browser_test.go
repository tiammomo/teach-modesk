package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"sync/atomic"
	"testing"
)

// Browser exercise uses an isolated synthetic ledger. It never invokes the
// native collector or any network measurement. No access to real endpoints.
func TestBrowserImport(t *testing.T) {
	if os.Getenv("LANDESK_E2E") != "1" {
		t.Skip("optional Playwright test")
	}
	a := localApp(t)
	a.network = Network{Name: "实验网卡", Gateway: monitoredGateway, IP: "192.168.31.99", LinkMbps: 2500}
	var seen atomic.Int64
	a.BoundGateway = "02:FF:FF:FF:00:01"
	a.network.GatewayMAC = a.BoundGateway
	desk := singleDesk(a)
	desk.readPhysical = func() (Network, []Seen, error) { return a.network, nil, nil }
	real := desk.handler(testKey, &seen)
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/test" || r.URL.Path == "/api/refresh" {
			http.Error(w, "disabled in test", 403)
			return
		}
		if o := r.Header.Get("Origin"); o != "" {
			if o != "http://"+r.Host {
				http.Error(w, "invalid origin", 403)
				return
			}
			r.Header.Set("Origin", home)
		}
		r.Host = address
		real.ServeHTTP(w, r)
	}))
	defer mock.Close()
	c := exec.Command("node", "tests/import-ui.cjs", mock.URL)
	if out, err := c.CombinedOutput(); err != nil {
		t.Fatal(err, string(out))
	} else {
		fmt.Print(string(out))
	}
}
