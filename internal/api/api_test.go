package api

import (
	"bytes"
	"compress/flate"
	"compress/gzip"
	"compress/zlib"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/andybalholm/brotli"
	"github.com/moyuan-teach/teach-modesk/internal/gateway"
)

func payload(t *testing.T, value any) []byte {
	t.Helper()
	raw, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func handle(t *testing.T, s *Service, req object) result {
	t.Helper()
	out, status, err := s.Handle(t.Context(), "/api/send", "", payload(t, req))
	if status != 200 || err != nil {
		t.Fatalf("handle returned %d %v", status, err)
	}
	return out.(result)
}

// Use the real gateway to cover the authenticated web request, loopback demo,
// and response JSON contract as a single operation.
func TestGatewayDemo(t *testing.T) {
	s := New()
	defer s.Close()
	server := httptest.NewUnstartedServer(nil)
	handler, err := gateway.New(gateway.App{
		Name: "ApiDesk", Assets: fstest.MapFS{"index.html": {Data: []byte("__DESK_TOKEN__")}},
		Handle: s.Handle, Demo: s.Demo,
	}, server.Listener.Addr().String(), false)
	if err != nil {
		t.Fatal(err)
	}
	server.Config.Handler = handler
	server.Start()
	defer server.Close()
	initial, err := server.Client().Get(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	proof, err := io.ReadAll(initial.Body)
	initial.Body.Close()
	if err != nil {
		t.Fatal(err)
	}
	send := func(method, path string, extra object, want int) result {
		t.Helper()
		data := object{"method": method, "url": server.URL + path}
		for k, v := range extra {
			data[k] = v
		}
		request, err := http.NewRequestWithContext(t.Context(), "POST", server.URL+"/api/send", bytes.NewReader(payload(t, data)))
		if err != nil {
			t.Fatal(err)
		}
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("Origin", server.URL)
		request.Header.Set("X-Desk-Token", string(proof))
		request.AddCookie(initial.Cookies()[0])
		response, err := server.Client().Do(request)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		if want == 403 {
			if response.StatusCode != 400 {
				t.Fatal("private desk route must be rejected")
			}
			return result{}
		}
		var value result
		if err = json.NewDecoder(response.Body).Decode(&value); err != nil {
			t.Fatal(err)
		}
		if response.StatusCode != 200 || value.Status != want || value.Binary || len(value.Body) != value.Bytes || !json.Valid([]byte(value.Body)) {
			t.Fatalf("unexpected result: %+v", value)
		}
		return value
	}
	send("GET", "/api/desk/status", nil, 403)
	send("GET", "/demo/../api/desk/status", nil, 403)
	for _, path := range []string{"customers", "products", "health", "orders/MO20261208108"} {
		send("GET", "/demo/v1/"+path, nil, 200)
	}
	send("GET", "/demo/v1/orders?limit=101", nil, 400)
	send("GET", "/demo/v1/missing", nil, 404)
	path := "/demo/v1/orders"
	previous := send("GET", path+"?status=completed&limit=20", nil, 200)
	var list struct {
		Total int
		Data  []order
	}
	if err = json.Unmarshal([]byte(previous.Body), &list); err != nil || list.Total != 3 || len(list.Data) != 3 || list.Data[0].Amount != 599 {
		t.Fatal(previous)
	}
	form := object{
		"headers": []object{{"key": "Content-Type", "value": "application/x-www-form-urlencoded; charset=UTF-8"}},
		"body":    "city=%E5%B9%BF%E5%B7%9E&tag=a+%2B+b&tag=c&tag=&ref=",
	}
	var reply struct {
		Data      object
		Simulated bool
	}
	if err = json.Unmarshal([]byte(send("POST", path, form, 201).Body), &reply); err != nil {
		t.Fatal(err)
	}
	if !reply.Simulated || !reflect.DeepEqual(reply.Data, object{"city": "广州", "tag": []any{"a + b", "c", ""}, "ref": ""}) {
		t.Fatal(reply)
	}
	precision := "{\"id\":9007199254740993,\"amount\":1.23000}"
	for _, action := range []struct {
		verb, route string
		code        int
	}{
		{"POST", path, 201}, {"POST", "/demo/v1/products", 201}, {"PATCH", path + "/MO20261208108", 200},
	} {
		body := send(action.verb, action.route, object{"body": precision}, action.code).Body
		if !strings.Contains(body, "9007199254740993") || !strings.Contains(body, "1.23000") {
			t.Fatal(body)
		}
	}
	for _, bad := range []string{"null", "{}[]", "[]", strings.Repeat(" ", 65536) + "{}"} {
		send("POST", path, object{"body": bad}, 400)
	}
	send("DELETE", path+"/MO20261208108", nil, 200)
	if current := send("GET", path+"?status=completed&limit=20", nil, 200); current.Body != previous.Body {
		t.Fatal("mutations changed demo data")
	}
}

func TestValidationAndDemoHeaderIsolation(t *testing.T) {
	const origin = "http://127.0.0.1:4311"
	field := func(name, value string) object { return object{"key": name, "value": value} }
	for _, change := range []object{
		{"url": "file:///tmp/demo"}, {"url": "ftp://example.invalid"}, {"url": "http://u:p@example.invalid"},
		{"url": origin}, {"url": origin + "/demo/%2e%2e/api/send"}, {"url": "http://127.0.0.1:4312/"}, {"url": "http://localhost:4311/"},
		{"method": "TRACE"}, {"timeoutMs": 1}, {"timeoutMs": 1.2}, {"timeoutMs": 60001}, {"body": "unexpected"},
		{"method": "PUT", "body": strings.Repeat("x", 524289)}, {"method": "PATCH", "body": nil},
		{"headers": []object{field("Host", "example.invalid")}}, {"headers": []object{field("Connection", "close")}},
		{"headers": []object{field("X-Header", "one\ntwo")}}, {"headers": []object{field("X-Test", "中文")}},
		{"headers": make([]object, 81)}, {"headers": nil},
	} {
		data := object{"url": origin + "/demo/test", "method": "GET"}
		for key, value := range change {
			data[key] = value
		}
		if _, _, err := prepare(payload(t, data), origin); err == nil {
			t.Fatal("invalid payload accepted")
		}
	}
	sensitive := []object{field("Cookie", "private"), field("Authorization", "private"), field("x-token", "private"), field("X-api_KEY", "private"), field("X-Label", "keep")}
	req, timeout, err := prepare(payload(t, object{"url": origin + "/demo/test", "method": "GET", "headers": sensitive}), origin)
	if err != nil || timeout != 15*time.Second || req.Header.Get("X-Label") != "keep" || bytes.Contains(payload(t, req.Header), []byte("private")) {
		t.Fatal(req, err)
	}
}

func TestRawHeadersRedirectAndBinary(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/redirect":
			http.Redirect(w, r, "/binary", 302)
		case "/binary":
			w.Header().Set("Content-Type", "application/octet-stream")
			_, _ = w.Write([]byte{0, 255, 1})
		default:
			body, _ := io.ReadAll(r.Body)
			if r.Method != "POST" || r.URL.RawQuery != "x=1" || r.Header.Get("Authorization") != "Basic dXNlcjpw" || r.Header.Get("X-Test") != "hello" || string(body) != "{\"a\":\"中文\"}" {
				t.Error("unexpected echo request")
			}
			w.Header().Add("Set-Cookie", "a=1")
			w.Header().Add("Set-Cookie", "b=2")
			w.WriteHeader(201)
			_, _ = w.Write(body)
		}
	}))
	defer server.Close()
	s := New()
	defer s.Close()
	resp := handle(t, s, object{"url": server.URL + "/echo?x=1#fragment", "method": "POST", "body": "{\"a\":\"中文\"}", "headers": []object{
		{"key": "Authorization", "value": "Basic dXNlcjpw"}, {"key": "X-Test", "value": "hello"}, {"key": "Content-Type", "value": "application/json"},
	}})
	cookies := resp.Headers[len(resp.Headers)-2:]
	if !reflect.DeepEqual(cookies, [][2]string{{"set-cookie", "a=1"}, {"set-cookie", "b=2"}}) || resp.MS < resp.TTFB || resp.StatusText != "Created" {
		t.Fatal(resp)
	}
	if handle(t, s, object{"url": server.URL + "/redirect", "method": "GET"}).Status != 302 {
		t.Fatal("redirect followed")
	}
	if handle(t, s, object{"url": server.URL + "/binary", "method": "HEAD"}).Bytes != 0 {
		t.Fatal("HEAD had body")
	}
	binary := handle(t, s, object{"url": server.URL + "/binary", "method": "GET"})
	if !binary.Binary || binary.Body != "AP8B" {
		t.Fatal(binary)
	}
}

func TestCancellations(t *testing.T) {
	started := make(chan struct{}, 3)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte("pending"))
		w.(http.Flusher).Flush()
		started <- struct{}{}
		<-r.Context().Done()
	}))
	defer server.Close()
	s := New()
	defer s.Close()
	input := payload(t, object{"url": server.URL, "method": "GET", "timeoutMs": 1000})
	for _, reason := range []string{"cancel", "timeout", "service"} {
		ctx, cancel := context.WithCancel(t.Context())
		done := make(chan error, 1)
		go func() { _, _, err := s.Handle(ctx, "/api/send", "", input); done <- err }()
		select {
		case <-started:
		case <-time.After(3 * time.Second):
			cancel()
			t.Fatal("no request")
		}
		switch reason {
		case "cancel":
			cancel()
		case "service":
			s.Close()
		}
		err := <-done
		cancel()
		if reason == "timeout" {
			if err == nil || !strings.Contains(err.Error(), "超时") {
				t.Fatal(err)
			}
		} else if !errors.Is(err, errCanceled) {
			t.Fatal(err)
		}
	}
}

func TestCompressedLimitAndDecode(t *testing.T) {
	for _, coding := range []string{"gzip", "deflate", "raw", "br", "gzip, br"} {
		var encoded bytes.Buffer
		var compressor io.WriteCloser
		switch coding {
		case "gzip":
			compressor = gzip.NewWriter(&encoded)
		case "deflate":
			compressor = zlib.NewWriter(&encoded)
		case "raw":
			compressor, _ = flate.NewWriter(&encoded, flate.DefaultCompression)
		case "br", "gzip, br":
			compressor = brotli.NewWriter(&encoded)
		}
		if coding == "gzip, br" {
			gz := gzip.NewWriter(compressor)
			_, _ = gz.Write([]byte("订单"))
			if err := gz.Close(); err != nil {
				t.Fatal(err)
			}
		} else {
			_, _ = compressor.Write([]byte("订单"))
		}
		if err := compressor.Close(); err != nil {
			t.Fatal(err)
		}
		if coding == "raw" {
			coding = "deflate"
		}
		res := &http.Response{Body: io.NopCloser(&encoded), Header: http.Header{"Content-Encoding": {coding}}}
		out, err := readEntity(t.Context(), res)
		if err != nil || string(out) != "订单" {
			t.Fatal(coding, string(out), err)
		}
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Encoding", "gzip")
		gz := gzip.NewWriter(w)
		_, _ = gz.Write(make([]byte, entityLimit+1))
		_ = gz.Close()
	}))
	defer server.Close()
	s := New()
	defer s.Close()
	_, _, err := s.Handle(t.Context(), "/api/send", "", payload(t, object{"url": server.URL, "method": "GET"}))
	if !errors.Is(err, errTooLarge) {
		t.Fatal(err)
	}
}

func TestDecodePreservesOriginalBytes(t *testing.T) {
	for _, sample := range []struct {
		kind string
		data []byte
		text string
	}{
		{"application/json", []byte("{\"name\":\"世界\"}"), "{\"name\":\"世界\"}"},
		{"text/plain; charset = \"windows-1252\"", []byte{0xe9}, "é"},
		{"text/plain; charset=gbk", []byte{0xd6, 0xd0, 0xce, 0xc4}, "中文"},
		{"text/plain", []byte{0xef, 0xbb, 0xbf, 0x41}, "A"},
		{"application/json; charset=utf-16le", []byte{'{', 0, '}', 0}, "{}"},
		{"text/plain", []byte{0xfe, 0xff, 0, 0x42}, "B"},
		{"text/plain; charset=UTF-16BE", []byte{0xd8, 0x3d, 0xde, 0x04}, "😄"},
		{"text/plain; charset=UTF-16BE", []byte{0xd8, 0x3d}, ""},
		{"application/cbor", []byte{0xa1, 0x61, 0x78, 1}, ""},
		{"application/wasm", []byte{1, 2, 3}, ""},
		{"image/svg+xml", []byte("<svg/>"), "<svg/>"},
		{"text/plain; charset=unknown", []byte{0x41}, ""},
		{"text/plain", []byte{0xff, 0xc1}, ""},
	} {
		decoded := decodeBody(sample.data, sample.kind)
		if decoded.Binary != (sample.text == "") || !decoded.Binary && decoded.Body != sample.text {
			t.Fatal(sample.kind, decoded)
		}
		raw := []byte(decoded.Body)
		if decoded.Binary {
			raw, _ = base64.StdEncoding.DecodeString(decoded.Body)
		}
		if decoded.RawBase64 != "" {
			raw, _ = base64.StdEncoding.DecodeString(decoded.RawBase64)
		}
		if !bytes.Equal(raw, sample.data) {
			t.Fatal("raw bytes not preserved")
		}
	}
}

func TestURLQueryAndHeaderWireFormat(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.URL.RawQuery != "%E5%90%8D=%E5%80%BC%20&flag=%27A%27&sig=%2F+a&tag=x&tag=%2b" {
			t.Errorf("query not encoded like the web client: %q", req.URL.RawQuery)
		}
		if got := req.Header.Values("Cookie"); !reflect.DeepEqual(got, []string{"a=1; b=2"}) {
			t.Errorf("expected one cookie field, got %q", got)
		}
		if got := req.Header.Values("X-Repeat"); !reflect.DeepEqual(got, []string{"one, two"}) {
			t.Errorf("unexpected repeated field %q", got)
		}
		w.Header().Set("X-Title", "Caf\xe9")
		w.Header().Set("X-Description", "测试")
		w.Header().Add("Set-Cookie", "city=Montr\xe9al")
		w.Header().Add("Set-Cookie", "region=QC")
	}))
	defer server.Close()
	s := New()
	defer s.Close()
	response := handle(t, s, object{
		"method": "GET", "url": server.URL + "/订单?名=值 &flag='A'&sig=%2F+a&tag=x&tag=%2b#ignored",
		"headers": []object{
			{"key": "Cookie", "value": "a=1"}, {"key": "cookie", "value": "b=2"},
			{"key": "X-Repeat", "value": "one"}, {"key": "x-repeat", "value": "two"},
		},
	})
	var web struct{ Headers [][2]string }
	if err := json.Unmarshal(payload(t, response), &web); err != nil {
		t.Fatal(err)
	}
	fields := make(http.Header)
	for _, field := range web.Headers {
		fields.Add(field[0], field[1])
	}
	if fields.Get("X-Title") != "Café" || fields.Get("X-Description") != "测试" ||
		!reflect.DeepEqual(fields.Values("Set-Cookie"), []string{"city=Montréal", "region=QC"}) {
		t.Fatalf("response headers changed during JSON encoding: %q", fields)
	}
}
