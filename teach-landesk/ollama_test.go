package main

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
)

type fakeOllama func(*http.Request) (*http.Response, error)

func (f fakeOllama) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestPrivateModel(t *testing.T) {
	a := localApp(t)
	a.Devices[testMAC] = Device{ImportRow: ImportRow{IP: "192.168.31.122", Name: "SECRETNAME", Note: "SECRETNOTES", Owner: "SECRETOWNER"}}
	a.network = Network{Tunnel: "SECRETTUNNEL", LinkMbps: 2500}
	calls := 0
	c := &http.Client{Transport: fakeOllama(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host != "127.0.0.1:11434" {
			t.Fatal("unexpected destination")
		}
		body := `{"models":[{"name":"tiny:1","size":42},{"name":"cloud:123","size":40},{"name":"remotetag","size":20,"remote_host":"example.invalid"}]}`
		if r.URL.Path == "/api/generate" {
			calls++
			raw, _ := io.ReadAll(r.Body)
			if strings.Contains(string(raw), "SECRET") || strings.Contains(string(raw), testMAC) || strings.Contains(string(raw), "192.168.") || !strings.Contains(string(raw), "2500") {
				t.Fatal("private or missing data")
			}
			body = `{"response":"已完成","done":true}`
		} else if r.URL.Path != "/api/tags" {
			t.Fatal("unrecognized API path")
		}
		return &http.Response{Body: io.NopCloser(strings.NewReader(body)), StatusCode: 200}, nil
	})}
	for _, s := range []string{"cloud:123", "remotetag", "notinstalled", ""} {
		if _, e := inferLocal(context.Background(), c, s, a.facts()); e == nil {
			t.Fatal("unexpected model")
		}
	}
	if v, e := inferLocal(context.Background(), c, "tiny:1", a.facts()); e != nil || v != "已完成" || calls != 1 {
		t.Fatal(v, e, calls)
	}
}
