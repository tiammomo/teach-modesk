// Package api runs the HTTP client and the stateless local order demo.
// Incoming browser credentials and headers never become proxy defaults.
package api

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/moyuan-teach/teach-modesk/internal/gateway"
)

type Service struct {
	transport *http.Transport
	lifetime  context.Context
	stop      context.CancelFunc
}

func New() *Service {
	lifetime, stop := context.WithCancel(context.Background())
	// No proxy from the server's environment, cookie jar, or redirect handling.
	// Compression is decoded explicitly so the original headers remain visible.
	transport := &http.Transport{
		ForceAttemptHTTP2: true, DisableCompression: true,
		MaxIdleConns: 16, IdleConnTimeout: 30 * time.Second,
		TLSHandshakeTimeout: 10 * time.Second, MaxResponseHeaderBytes: 128 << 10,
	}
	return &Service{transport: transport, lifetime: lifetime, stop: stop}
}

func (s *Service) Close() {
	s.stop()
	s.transport.CloseIdleConnections()
}

func (s *Service) Handle(ctx context.Context, route, _ string, body json.RawMessage) (any, int, error) {
	if route != "/api/send" {
		return nil, 0, nil
	}
	input, timeout, err := prepare(body, gateway.Origin(ctx))
	if err != nil {
		return nil, 400, err
	}
	if s.lifetime.Err() != nil || ctx.Err() != nil {
		return nil, 400, errCanceled
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	unregister := context.AfterFunc(s.lifetime, cancel)
	defer unregister()
	result, err := s.send(input.WithContext(ctx))
	if errors.Is(ctx.Err(), context.DeadlineExceeded) {
		return nil, 400, errors.New("请求超时，请检查目标服务或调整超时设置")
	}
	if ctx.Err() != nil {
		return nil, 400, errCanceled
	}
	if err != nil {
		return nil, 400, err
	}
	return result, 200, nil
}

var (
	errCanceled   = errors.New("请求已取消")
	errTarget     = errors.New("请输入完整的 http:// 或 https:// 地址")
	errDesk       = errors.New("为保护本地会话，请仅访问工作台的 /demo/ 示例路径")
	errHeader     = errors.New("请求头名称或值无效，请检查是否包含中文、换行或非法字符")
	headerName    = regexp.MustCompile("^[!#$%&'*+.^_\\x60|~0-9a-zA-Z-]+$")
	privateHeader = regexp.MustCompile("(?i)authorization|cookie|token|secret|api[-_]?key")
)

func target(raw, origin string) (*url.URL, bool, error) {
	if raw == "" || utf8.RuneCountInString(raw) > 8192 || strings.ContainsAny(raw, "\\\r\n\t") {
		return nil, false, errTarget
	}
	u, err := url.Parse(raw)
	if err != nil || u.Hostname() == "" || u.Opaque != "" || (u.Scheme != "http" && u.Scheme != "https") {
		return nil, false, errTarget
	}
	if u.User != nil {
		return nil, false, errors.New("请在认证面板配置凭证，勿在 URL 中填写")
	}
	port := u.Port()
	if port != "" {
		n, err := strconv.ParseUint(port, 10, 16)
		if err != nil || n == 0 {
			return nil, false, errTarget
		}
		port = strconv.FormatUint(n, 10)
		u.Host = net.JoinHostPort(u.Hostname(), port)
	}
	// URL.Path is decoded. Resolve dot segments before deciding whether
	// this is a demo route, including requests with escaped separators.
	gatewayURL, _ := url.Parse(origin)
	same := strings.EqualFold(u.Scheme+"://"+u.Host, origin)
	host := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
	loopback := net.ParseIP(host).IsLoopback() || host == "localhost"
	isDesk := same || loopback && (port == "4311" || port == "4312" || port == "4313" ||
		gatewayURL != nil && gatewayURL.Port() != "" && gatewayURL.Port() == port)
	if isDesk && (!same || !strings.HasPrefix(u.Path, "/demo/") ||
		!strings.HasPrefix(path.Clean(u.Path), "/demo/") || strings.Contains(u.Path, "\\")) {
		return nil, false, errDesk
	}
	u.Fragment = ""
	u.RawFragment = ""
	u.RawQuery = encodeQuery(u.RawQuery)
	return u, same, nil
}

// net/url leaves RawQuery untouched, including pasted Unicode. Encode the
// special-URL query bytes without parsing/reordering pairs, normalizing escapes
// or changing the meaning of literal '+' and repeated keys.
func encodeQuery(raw string) string {
	const hex = "0123456789ABCDEF"
	var out strings.Builder
	for i := 0; i < len(raw); i++ {
		b := raw[i]
		if b <= 0x20 || b >= 0x7f || b == '"' || b == '#' || b == '\'' || b == '<' || b == '>' {
			out.WriteByte('%')
			out.WriteByte(hex[b>>4])
			out.WriteByte(hex[b&15])
		} else {
			out.WriteByte(b)
		}
	}
	return out.String()
}

func setHeaders(h http.Header, fields []any, demo bool) error {
	if len(fields) > 80 {
		return errors.New("最多支持 80 个请求头")
	}
	for _, v := range fields {
		field, _ := v.(map[string]any)
		key, kok := field["key"].(string)
		value, vok := field["value"].(string)
		if !kok || !vok {
			return errors.New("请求头格式不正确")
		}
		if !headerName.MatchString(key) {
			return errHeader
		}
		var b strings.Builder
		for _, c := range value {
			if c > 255 || c == 127 || c < 32 && c != '\t' {
				return errHeader
			}
			b.WriteByte(byte(c))
		}
		switch strings.ToLower(key) {
		case "host", "connection", "content-length", "transfer-encoding", "expect", "te", "trailer",
			"keep-alive", "upgrade", "proxy-authorization", "proxy-connection":
			return errors.New("请求头 " + key + " 由客户端管理")
		}
		if demo && privateHeader.MatchString(key) {
			continue
		}
		h.Add(key, strings.Trim(b.String(), " \t"))
	}
	// Preserve Fetch Headers.append semantics for repeated rows. In particular,
	// HTTP/1.1 servers commonly read only the first Cookie header.
	for key, values := range h {
		if len(values) <= 1 || key == "Set-Cookie" {
			continue
		}
		separator := ", "
		if key == "Cookie" {
			separator = "; "
		}
		h.Set(key, strings.Join(values, separator))
	}
	return nil
}

func prepare(data json.RawMessage, origin string) (*http.Request, time.Duration, error) {
	var req map[string]any
	if err := json.Unmarshal(data, &req); err != nil || req == nil {
		return nil, 0, errors.New("请求需要有效的 JSON 对象。")
	}
	method, _ := req["method"].(string)
	switch method {
	case "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS":
	default:
		return nil, 0, errors.New("请选择支持的 HTTP 方法")
	}
	address, _ := req["url"].(string)
	u, demo, err := target(address, origin)
	if err != nil {
		return nil, 0, err
	}
	timeout := 15 * time.Second
	if value, exists := req["timeoutMs"]; exists {
		ms, ok := value.(float64)
		if !ok || ms < 1000 || ms > 60000 || float64(int(ms)) != ms {
			return nil, 0, errors.New("超时需在 1 至 60 秒之间")
		}
		timeout = time.Duration(ms) * time.Millisecond
	}
	headers := make(http.Header)
	if raw, exists := req["headers"]; exists {
		fields, ok := raw.([]any)
		if !ok {
			return nil, 0, errors.New("最多支持 80 个请求头")
		}
		if err = setHeaders(headers, fields, demo); err != nil {
			return nil, 0, err
		}
	}
	var body string
	if payload, exists := req["body"]; exists {
		if method == "GET" || method == "HEAD" {
			return nil, 0, errors.New(method + " 不支持请求体")
		}
		var ok bool
		if body, ok = payload.(string); !ok || len(body) > 512<<10 {
			return nil, 0, errors.New("请求体需为 512 KiB 以内的文本")
		}
		if _, ok := headers["Content-Type"]; !ok {
			headers.Set("Content-Type", "text/plain;charset=UTF-8")
		}
	}
	if _, ok := headers["Accept"]; !ok {
		headers.Set("Accept", "*/*")
	}
	if _, ok := headers["Accept-Encoding"]; !ok {
		if _, ok := headers["Range"]; ok {
			headers.Set("Accept-Encoding", "identity")
		} else {
			headers.Set("Accept-Encoding", "gzip, deflate, br")
		}
	}
	request, err := http.NewRequest(method, u.String(), strings.NewReader(body))
	if err != nil {
		return nil, 0, errTarget
	}
	request.Header = headers
	return request, timeout, nil
}

type result struct {
	Status     int         `json:"status"`
	StatusText string      `json:"statusText"`
	Headers    [][2]string `json:"headers"`
	TTFB       int64       `json:"ttfb"`
	MS         int64       `json:"ms"`
	Bytes      int         `json:"bytes"`
	content
}

// HTTP field values can contain raw high bytes. Keep valid UTF-8 as-is
// and convert legacy byte strings to Latin-1 before JSON encoding can
// substitute replacement characters.
func headerText(value string) string {
	if utf8.ValidString(value) {
		return value
	}
	var out strings.Builder
	for i := 0; i < len(value); i++ {
		out.WriteRune(rune(value[i]))
	}
	return out.String()
}

// Set-Cookie is not a comma-joinable header. Preserve each value independently.
func responseHeaders(headers http.Header) [][2]string {
	names := make([]string, 0, len(headers))
	for key := range headers {
		if !strings.EqualFold(key, "Set-Cookie") {
			names = append(names, key)
		}
	}
	sort.Strings(names)
	pairs := make([][2]string, 0, len(names))
	for _, key := range names {
		values := make([]string, len(headers[key]))
		for i, value := range headers[key] {
			values[i] = headerText(value)
		}
		pairs = append(pairs, [2]string{strings.ToLower(key), strings.Join(values, ", ")})
	}
	for _, value := range headers.Values("Set-Cookie") {
		pairs = append(pairs, [2]string{"set-cookie", headerText(value)})
	}
	return pairs
}

func (s *Service) send(req *http.Request) (result, error) {
	start := time.Now()
	res, err := s.transport.RoundTrip(req)
	if err != nil {
		return result{}, errors.New("请求失败，请检查地址、网络和 TLS 证书")
	}
	defer res.Body.Close()
	ttfb := time.Since(start).Milliseconds()
	entity, err := readEntity(req.Context(), res)
	if err != nil {
		return result{}, err
	}
	_, statusText, _ := strings.Cut(res.Status, " ")
	decoded := decodeBody(entity, res.Header.Get("Content-Type"))
	return result{
		Status: res.StatusCode, StatusText: headerText(statusText), Headers: responseHeaders(res.Header), TTFB: ttfb,
		MS: time.Since(start).Milliseconds(), Bytes: len(entity), content: decoded,
	}, nil
}
