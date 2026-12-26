package observe

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
)

func TestObservationScope(t *testing.T) {
	for _, v := range []query{
		{Host: "remote.example", Port: 443, Namespace: "default"},
		{Host: "127.0.0.1/a", Port: 9080, Namespace: "default"},
		{Host: "::1", Port: 9080, Namespace: "../kube-system"},
		{Host: "::1", Port: 9080, Namespace: "ops", Pod: "test/../p", Container: "app"},
		{Host: "::1", Port: 9080, Namespace: "ops", Pod: "one", Container: "../ssh"},
		{Host: "::1", Port: 9080, Namespace: "ops", Token: "secret\nx:y"},
	} {
		if _, err := endpoint("kube", v); err == nil {
			t.Fatalf("accepted %#v", v)
		}
	}
	q := query{Host: "example.invalid", Port: 443, TLS: true, Label: "app", Value: `abc"} |~ ".*`, Minutes: 5}
	addr, err := endpoint("loki", q)
	if err != nil {
		t.Fatal(err)
	}
	u, _ := url.Parse(addr)
	if u.Query().Get("query") != `{app="abc\"} |~ \".*"}` || u.Path != "/loki/api/v1/query_range" {
		t.Fatal("unexpected selector", addr)
	}
}
func TestReadOnlyNoRedirectNoCredentialEcho(t *testing.T) {
	var count atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		count.Add(1)
		if r.Method != "GET" || r.Header.Get("Authorization") != "Bearer example-test" {
			t.Error("bad request")
		}
		switch r.URL.Path {
		case "/api/v1/namespaces/allowed/pods":
			io.WriteString(w, `{"kind":"PodList","items":[{"metadata":{"name":"a","annotations":{"token":"private"}},"spec":{"containers":[{"name":"app","env":[{"value":"private"}]}]},"status":{"phase":"Running","containerStatuses":[{"ready":true,"restartCount":2}]}}]}`)
		case "/api/v1/namespaces/large/pods":
			io.WriteString(w, strings.Repeat("x", 4<<20+1))
		case "/api/v1/namespaces/redirect/pods":
			http.Redirect(w, r, "/api/v1/namespaces/allowed/pods", 302)
		default:
			http.Error(w, "private", 403)
		}
	}))
	defer srv.Close()
	addr, _ := url.Parse(srv.URL)
	for namespace, status := range map[string]int{"allowed": 200, "large": 502, "redirect": 502, "blocked": 403} {
		raw := json.RawMessage(fmt.Sprintf(`{"host":"127.0.0.1","port":%s,"namespace":"%s","token":"example-test"}`, addr.Port(), namespace))
		out, code, err := Query(t.Context(), "kube", raw)
		payload, _ := json.Marshal(out)
		if code != status || strings.Contains(fmt.Sprint(string(payload), err), "private") {
			t.Fatal(namespace, code, string(payload), err)
		}
		if code == 200 && (out.(result).Pods[0].Restarts != 2 || out.(result).Pods[0].Ready != "1/1") {
			t.Fatal(out)
		}
	}
	if count.Load() != 4 {
		t.Fatal("unexpected retry or redirect")
	}
}
