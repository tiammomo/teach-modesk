package broker

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"
)

func query(t *testing.T, q request) result {
	t.Helper()
	kind := "queue"
	if q.Engine == "redis" {
		kind = "cache"
	}
	data, err := json.Marshal(q)
	if err != nil {
		t.Fatal(err)
	}
	response, status, err := Query(t.Context(), kind, data)
	if err != nil || status != 200 {
		t.Fatalf("status %v: %v", status, err)
	}
	return response.(result)
}

func TestBrokerValidation(t *testing.T) {
	for _, data := range []string{
		`{"engine":"redis","host":"127.0.0.1","port":6379,"action":"list","command":"FLUSHALL"}`,
		`{"engine":"redis","host":"127.0.0.1","port":6379,"action":"delete"}`,
		`{"engine":"redis","host":"127.0.0.1","port":6379,"action":"detail"}`,
		`{"engine":"kafka","host":"127.0.0.1","port":8082,"action":"list"}`,
		`{"engine":"redis","host":"127.0.0.1:123/path","port":6379,"action":"list"}`,
		`{"engine":"redis","host":"test.invalid","port":6379,"action":"list","password":"secret"}`,
		`{"engine":"redis","host":"127.0.0.1","port":6379,"action":"list","cursor":"-1"}`,
		`{"engine":"redis","host":"127.0.0.1","port":6379,"action":"list"}{}`,
	} {
		if _, status, err := Query(t.Context(), "cache", []byte(data)); status != 400 || err == nil || strings.Contains(err.Error(), "secret") {
			t.Errorf("invalid request returned %d: %v", status, err)
		}
	}
}

func redisFixture(t *testing.T, commands [][]string, replies []string) int {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		conn, err := listener.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		_ = conn.SetDeadline(time.Now().Add(4 * time.Second))
		for i, cmd := range commands {
			var want strings.Builder
			fmt.Fprintf(&want, "*%d\r\n", len(cmd))
			for _, part := range cmd {
				fmt.Fprintf(&want, "$%d\r\n%s\r\n", len(part), part)
			}
			actual := make([]byte, want.Len())
			if _, err = io.ReadFull(conn, actual); err != nil || want.String() != string(actual) {
				t.Errorf("unexpected command %d: %q", i, actual)
				return
			}
			if _, err = io.WriteString(conn, replies[i]); err != nil {
				t.Error(err)
				return
			}
		}
	}()
	t.Cleanup(func() { listener.Close(); <-done })
	return listener.Addr().(*net.TCPAddr).Port
}

func TestRedisAuthScanAndDetails(t *testing.T) {
	p := redisFixture(t, [][]string{{"AUTH", "reader", "secret"}, {"SELECT", "2"}, {"SCAN", "0", "COUNT", "60", "MATCH", "cart:*"}}, []string{
		"+OK\r\n", "+OK\r\n", "*2\r\n$2\r\n31\r\n*2\r\n$6\r\ncart:1\r\n$1\r\n\xff\r\n",
	})
	got := query(t, request{Engine: "redis", Action: "list", Host: "127.0.0.1", Port: p, User: "reader", Password: "secret", DB: 2, Match: "cart:*"})
	if len(got.Items) != 1 || got.Items[0].Name != "cart:1" || got.Cursor != "31" || got.Note == "" {
		t.Fatalf("unexpected keys: %+v", got)
	}
	key := "cart:\r\n1"
	p = redisFixture(t, [][]string{{"TYPE", key}, {"PTTL", key}, {"HLEN", key}, {"HSCAN", key, "0", "COUNT", "10"}}, []string{
		"+hash\r\n", ":2500\r\n", ":1\r\n", "*2\r\n$1\r\n0\r\n*2\r\n$5\r\ncount\r\n$1\r\n3\r\n",
	})
	got = query(t, request{Engine: "redis", Action: "detail", Host: "127.0.0.1", Port: p, Key: key})
	if got.Metrics[1].Value != "2500 ms" || !reflect.DeepEqual(got.Rows, [][]string{{"count", "3"}}) {
		t.Fatalf("unexpected detail: %+v", got)
	}
}

func TestRedisBoundsAndRedaction(t *testing.T) {
	for _, wire := range []string{"*1000000000\r\n", "$1234567890\r\n", "*1\r\n*1\r\n*1\r\n*1\r\n+OK\r\n", "-NOAUTH secret\r\n", "-ERR secret\r\n"} {
		budget := &io.LimitedReader{R: strings.NewReader(wire), N: maxReply}
		client := resp{input: bufio.NewReader(budget), budget: budget, nodes: 4096}
		if _, err := client.read(0); !errors.Is(err, tooLarge) && !errors.Is(err, denied) && !errors.Is(err, malformed) {
			t.Fatalf("invalid response: %v", err)
		}
	}
}

func TestRedisCancellationClosesConnection(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	q := request{Host: "127.0.0.1", Port: ln.Addr().(*net.TCPAddr).Port, Engine: "redis", Action: "list"}
	data, _ := json.Marshal(q)
	done := make(chan int, 1)
	go func() { _, code, _ := Query(ctx, "cache", data); done <- code }()
	_ = ln.(*net.TCPListener).SetDeadline(time.Now().Add(3 * time.Second))
	conn, err := ln.Accept()
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	_ = conn.SetReadDeadline(time.Now().Add(3 * time.Second))
	if _, err = conn.Read(make([]byte, 128)); err != nil {
		t.Fatal(err)
	}
	cancel()
	select {
	case code := <-done:
		if code != 499 {
			t.Fatal(code)
		}
	case <-time.After(time.Second):
		t.Fatal("query did not exit on cancel")
	}
	if _, err = io.Copy(io.Discard, conn); err != nil {
		t.Fatal(err)
	}
}

func TestQueueMetadata(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" {
			t.Error(r.Method)
		}
		u, p, _ := r.BasicAuth()
		if u != "reader" || p != "secret" {
			t.Error("missing authentication")
		}
		switch r.URL.EscapedPath() {
		case "/api/queues/%2F":
			if r.URL.Query().Get("page_size") != "60" || r.URL.Query().Get("name") != "jobs&live" {
				t.Error("missing paging/filter")
			}
			io.WriteString(w, `{"page_count":2,"filtered_count":70,"items":[{"name":"jobs","messages_ready":23,"messages_unacknowledged":4}]}`)
		case "/api/queues/%2F/jobs":
			io.WriteString(w, `{"name":"jobs","messages_ready":23,"consumers":3,"arguments":{"secret":"private"}}`)
		case "/topics":
			io.WriteString(w, `["orders","sales"]`)
		case "/topics/orders/partitions":
			io.WriteString(w, `[{"partition":4,"leader":1,"replicas":[{"broker":1,"in_sync":true},{"broker":2,"in_sync":false}]}]`)
		case "/topic/list.query":
			io.WriteString(w, `{"status":0,"data":{"topicList":["Orders"]}}`)
		case "/topic/route.query":
			if r.URL.Query().Get("topic") != "Orders" {
				t.Error("wrong topic")
			}
			io.WriteString(w, `{"data":{"queueDatas":[{"brokerName":"east","readQueueNums":2,"writeQueueNums":4}]}}`)
		default:
			t.Errorf("unexpected endpoint %s", r.URL.Path)
		}
	}))
	defer srv.Close()
	for _, c := range []struct{ engine, filter, key, value string }{
		{"rabbitmq", "jobs&live", "jobs", "23"}, {"kafka", "ORD", "orders", "1"}, {"rocketmq", "order", "Orders", "1"},
	} {
		q := request{Engine: c.engine, Host: "127.0.0.1", Port: srv.Listener.Addr().(*net.TCPAddr).Port, User: "reader", Password: "secret", Action: "list", Match: c.filter}
		list := query(t, q)
		if len(list.Items) != 1 || list.Items[0].Name != c.key {
			t.Fatal(list)
		}
		if c.engine == "rabbitmq" && list.Cursor != "2" {
			t.Fatal(list.Cursor)
		}
		q.Action, q.Key, q.Match = "detail", c.key, ""
		out := query(t, q)
		if len(out.Metrics) != 3 || out.Metrics[0].Value != c.value || len(out.Rows) == 0 || strings.Contains(fmt.Sprint(out), "private") {
			t.Fatal(out)
		}
		if c.engine == "kafka" && out.Metrics[1].Value != "1" {
			t.Fatal(out)
		}
	}
}
func TestNoRedirectsOrUpstreamErrors(t *testing.T) {
	for _, code := range []int{200, 302, 401, 500} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/topics" {
				t.Error("redirect followed")
			}
			w.Header().Set("Location", "/private")
			w.WriteHeader(code)
			if code == 200 {
				io.WriteString(w, strings.Repeat("x", maxReply+1))
			} else {
				io.WriteString(w, "secret")
			}
		}))
		data, _ := json.Marshal(request{Engine: "kafka", Host: "127.0.0.1", Port: srv.Listener.Addr().(*net.TCPAddr).Port, Action: "list"})
		_, status, err := Query(t.Context(), "queue", data)
		srv.Close()
		if status != 502 || err == nil || strings.Contains(err.Error(), "secret") {
			t.Fatalf("%v: %v", status, err)
		}
	}
}
