// Package broker reads bounded snapshots from explicitly selected services.
// It neither persists credentials nor accepts user-supplied commands or URLs.
package broker

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const maxReply = 1 << 20
const pageSize = 60

type request struct {
	Engine   string `json:"engine"`
	Host     string `json:"host"`
	Port     int    `json:"port"`
	TLS      bool   `json:"tls"`
	User     string `json:"user"`
	Password string `json:"password"`
	DB       int    `json:"db"`
	Vhost    string `json:"vhost"`
	Action   string `json:"action"`
	Key      string `json:"key"`
	Cursor   string `json:"cursor"`
	Match    string `json:"match"`
}
type item struct {
	Name string `json:"name"`
	Hint string `json:"hint,omitempty"`
}
type metric struct {
	Label string `json:"label"`
	Value string `json:"value"`
}
type result struct {
	Items     []item     `json:"items,omitempty"`
	Total     *int       `json:"total,omitempty"`
	Cursor    string     `json:"cursor,omitempty"`
	Metrics   []metric   `json:"metrics,omitempty"`
	Columns   []string   `json:"columns,omitempty"`
	Rows      [][]string `json:"rows,omitempty"`
	Note      string     `json:"note,omitempty"`
	ElapsedMs int64      `json:"elapsedMs"`
}

var (
	hostName    = regexp.MustCompile(`^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*\.?$`)
	invalid     = errors.New("请检查服务类型、连接参数和查询条件。")
	denied      = errors.New("身份验证未通过或无读取权限，请检查只读账号和访问范围。")
	malformed   = errors.New("服务返回的内容不符合预期，请检查服务类型与接口版本。")
	tooLarge    = errors.New("返回数据过大，请缩小筛选范围或改查其他项目。")
	unavailable = errors.New("无法读取服务，请检查主机、端口、证书和网络连接。")
	// Shared across all sessions. Never queue open sockets behind slow upstreams.
	slots = make(chan struct{}, 8)
)

func (q request) address() string {
	return net.JoinHostPort(q.Host, strconv.Itoa(q.Port))
}

func (q request) validate(kind string) error {
	if len(q.Host) > 253 || (!hostName.MatchString(q.Host) && net.ParseIP(q.Host) == nil) ||
		q.Port < 1 || q.Port > 65535 || q.DB < 0 || q.DB > 65535 || len(q.User) > 256 || len(q.Password) > 4096 ||
		len(q.Key) > 2048 || len(q.Match) > 256 || len(q.Vhost) > 255 || q.Vhost == "." || q.Vhost == ".." ||
		(q.Action != "list" && q.Action != "detail") || (q.Action == "detail" && q.Key == "") ||
		(q.Action == "list" && q.Key != "") || (q.Action == "detail" && (q.Cursor != "" || q.Match != "")) {
		return invalid
	}
	if q.Cursor != "" {
		if _, err := strconv.ParseUint(q.Cursor, 10, 64); err != nil {
			return invalid
		}
	}
	switch kind {
	case "cache":
		if q.Engine != "redis" || q.Vhost != "" || (q.User != "" && q.Password == "") {
			return invalid
		}
	case "queue":
		if q.DB != 0 || (q.Engine != "rabbitmq" && q.Engine != "kafka" && q.Engine != "rocketmq") ||
			(q.Engine != "rabbitmq" && q.Vhost != "") || q.Key == "." || q.Key == ".." ||
			strings.Contains(q.User, ":") || (q.User == "" && q.Password != "") {
			return invalid
		}
	default:
		return invalid
	}
	if !q.TLS && (q.User != "" || q.Password != "") && !net.ParseIP(q.Host).IsLoopback() && !strings.EqualFold(q.Host, "localhost") {
		return errors.New("远端连接携带凭证时请启用 TLS，或使用回环地址的本机代理。")
	}
	return nil
}

// Always dial the exact address approved in the connection form. Resolve
// localhost to a literal loopback before sending plaintext credentials.
func (q request) dial(ctx context.Context, _, _ string) (net.Conn, error) {
	if strings.EqualFold(q.Host, "localhost") {
		q.Host = "127.0.0.1"
	}
	return (&net.Dialer{Timeout: 4 * time.Second}).DialContext(ctx, "tcp", q.address())
}

func Query(ctx context.Context, kind string, body json.RawMessage) (any, int, error) {
	var q request
	if len(body) > 16<<10 || !utf8.Valid(body) {
		return nil, 400, invalid
	}
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&q) != nil || decoder.Decode(new(any)) != io.EOF {
		return nil, 400, invalid
	}
	if err := q.validate(kind); err != nil {
		return nil, 400, err
	}
	select {
	case slots <- struct{}{}:
		defer func() { <-slots }()
	default:
		return nil, 429, errors.New("只读查询已满，请稍后再试。")
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	start := time.Now()
	var out result
	var err error
	if kind == "cache" {
		err = q.redis(ctx, &out)
	} else {
		err = q.queue(ctx, &out)
	}
	if ctx.Err() == context.Canceled {
		return nil, 499, errors.New("已取消查询。")
	}
	var timeout net.Error
	if ctx.Err() == context.DeadlineExceeded || (errors.As(err, &timeout) && timeout.Timeout()) {
		return nil, 504, errors.New("读取服务超时，请检查网络和服务负载。")
	}
	// Never relay an upstream error, its URL or any raw HTTP/RESP body.
	switch err {
	case nil:
		// Projected data can grow after JSON escaping. Bound the browser copy too.
		if len(out.Items) > 512 {
			return nil, 502, tooLarge
		}
		if encoded, e := json.Marshal(out); e != nil || len(encoded) > maxReply {
			return nil, 502, tooLarge
		}
		out.ElapsedMs = time.Since(start).Milliseconds()
		return out, 200, nil
	case invalid:
		return nil, 400, invalid
	case denied, malformed, tooLarge, notFound, missingRoute:
		return nil, 502, err
	default:
		return nil, 502, unavailable
	}
}
