package broker

import (
	"bufio"
	"bytes"
	"context"
	"crypto/tls"
	"encoding/base64"
	"fmt"
	"io"
	"net"
	"strconv"
	"strings"
	"unicode/utf8"
)

// Bounded RESP2 reader. SCAN COUNT is only a hint, and an aggregate may
// return all elements, so limit both the wire bytes and decoded node count.
type resp struct {
	conn   net.Conn
	input  *bufio.Reader
	budget *io.LimitedReader
	nodes  int
}

func (r *resp) command(parts ...string) (any, error) {
	var wire bytes.Buffer
	fmt.Fprintf(&wire, "*%d\r\n", len(parts))
	for _, part := range parts {
		fmt.Fprintf(&wire, "$%d\r\n%s\r\n", len(part), part)
	}
	if _, err := wire.WriteTo(r.conn); err != nil {
		return nil, err
	}
	value, err := r.read(0)
	if err != nil && r.budget.N <= 0 {
		return nil, tooLarge
	}
	return value, err
}

func (r *resp) read(depth int) (any, error) {
	r.nodes--
	if depth > 3 || r.nodes < 0 {
		return nil, tooLarge
	}
	line, err := r.input.ReadSlice('\n')
	if err != nil {
		return nil, err
	}
	if len(line) < 3 || line[len(line)-2] != '\r' {
		return nil, malformed
	}
	raw := string(line[1 : len(line)-2])
	switch line[0] {
	case '+':
		return raw, nil
	case '-':
		for _, code := range []string{"NOAUTH", "WRONGPASS", "NOPERM", "ERR AUTH"} {
			if strings.HasPrefix(raw, code) {
				return nil, denied
			}
		}
		return nil, malformed
	case ':':
		n, e := strconv.ParseInt(raw, 10, 64)
		if e != nil {
			return nil, malformed
		}
		return n, nil
	case '$', '*':
		n, e := strconv.Atoi(raw)
		if e != nil || n < -1 {
			return nil, malformed
		}
		if n == -1 {
			return nil, nil
		}
		if line[0] == '$' {
			if n > maxReply || int64(n+2) > r.budget.N+int64(r.input.Buffered()) {
				return nil, tooLarge
			}
			p := make([]byte, n+2)
			if _, e := io.ReadFull(r.input, p); e != nil {
				return nil, e
			}
			if p[n] != '\r' || p[n+1] != '\n' {
				return nil, malformed
			}
			return string(p[:n]), nil
		}
		if n > r.nodes {
			return nil, tooLarge
		}
		items := make([]any, n)
		for i := range items {
			value, e := r.read(depth + 1)
			if e != nil {
				return nil, e
			}
			items[i] = value
		}
		return items, nil
	}
	return nil, malformed
}

func (q request) redis(ctx context.Context, out *result) error {
	conn, err := q.dial(ctx, "", "")
	if err != nil {
		return err
	}
	defer conn.Close()
	stop := context.AfterFunc(ctx, func() { _ = conn.Close() })
	defer stop()
	deadline, _ := ctx.Deadline()
	if err = conn.SetDeadline(deadline); err != nil {
		return err
	}
	var link net.Conn = conn
	if q.TLS {
		secure := tls.Client(conn, &tls.Config{ServerName: q.Host, MinVersion: tls.VersionTLS12})
		if err = secure.HandshakeContext(ctx); err != nil {
			return err
		}
		link = secure
	}
	budget := &io.LimitedReader{R: link, N: maxReply}
	r := resp{conn: link, input: bufio.NewReader(budget), budget: budget, nodes: 4096}
	if q.Password != "" {
		auth := []string{"AUTH"}
		if q.User != "" {
			auth = append(auth, q.User)
		}
		ok, e := r.command(append(auth, q.Password)...)
		if e != nil {
			return e
		}
		if ok != "OK" {
			return denied
		}
	}
	if q.DB != 0 {
		ok, e := r.command("SELECT", strconv.Itoa(q.DB))
		if e != nil {
			return e
		}
		if ok != "OK" {
			return malformed
		}
	}
	if q.Action == "detail" {
		return r.detail(q.Key, out)
	}
	if q.Cursor == "" {
		q.Cursor = "0"
	}
	args := []string{"SCAN", q.Cursor, "COUNT", strconv.Itoa(pageSize)}
	if q.Match != "" {
		args = append(args, "MATCH", q.Match)
	}
	reply, e := r.command(args...)
	if e != nil {
		return e
	}
	cursor, keys, e := scan(reply)
	if e != nil {
		return e
	}
	if cursor != "0" {
		out.Cursor = cursor
	}
	for _, key := range keys {
		if !utf8.ValidString(key) || len(key) > 2048 || key == "" {
			out.Note = "本批已跳过空键、二进制键或超过 2 KiB 的键名。"
			continue
		}
		out.Items = append(out.Items, item{Name: key})
	}
	return nil
}

func stringsOf(value any) ([]string, error) {
	items, ok := value.([]any)
	if !ok {
		return nil, malformed
	}
	list := make([]string, len(items))
	for i, v := range items {
		if list[i], ok = v.(string); !ok {
			return nil, malformed
		}
	}
	return list, nil
}

func scan(value any) (string, []string, error) {
	pair, ok := value.([]any)
	if !ok || len(pair) != 2 {
		return "", nil, malformed
	}
	cursor, ok := pair[0].(string)
	if !ok {
		return "", nil, malformed
	}
	if _, err := strconv.ParseUint(cursor, 10, 64); err != nil {
		return "", nil, malformed
	}
	list, err := stringsOf(pair[1])
	return cursor, list, err
}

func preview(value string) string {
	if len(value) > 4096 {
		value = value[:4096]
	}
	if !utf8.ValidString(value) || strings.ContainsRune(value, 0) {
		return "Base64 · " + base64.StdEncoding.EncodeToString([]byte(value))
	}
	return value
}

func (r *resp) detail(key string, out *result) error {
	value, err := r.command("TYPE", key)
	if err != nil {
		return err
	}
	kind, ok := value.(string)
	if !ok || len(kind) > 100 {
		return malformed
	}
	if kind == "none" {
		return notFound
	}
	value, err = r.command("PTTL", key)
	if err != nil {
		return err
	}
	ttl, ok := value.(int64)
	if !ok || ttl < -2 {
		return malformed
	}
	if ttl == -2 {
		return notFound
	}
	ttlLabel := strconv.FormatInt(ttl, 10) + " ms"
	if ttl == -1 {
		ttlLabel = "永久"
	}
	out.Metrics = []metric{{"类型", kind}, {"剩余有效期", ttlLabel}}
	size := map[string]string{"string": "STRLEN", "list": "LLEN", "hash": "HLEN", "zset": "ZCARD", "set": "SCARD", "stream": "XLEN"}[kind]
	if size == "" {
		out.Note = "当前类型仅显示元数据。"
		return nil
	}
	value, err = r.command(size, key)
	if err != nil {
		return err
	}
	n, ok := value.(int64)
	if !ok || n < 0 {
		return malformed
	}
	unit := "成员数"
	if kind == "string" {
		unit = "字节数"
	}
	out.Metrics = append(out.Metrics, metric{unit, strconv.FormatInt(n, 10)})
	commands := map[string][]string{
		"string": {"GETRANGE", key, "0", "4095"}, "list": {"LRANGE", key, "0", "9"},
		"hash": {"HSCAN", key, "0", "COUNT", "10"}, "set": {"SSCAN", key, "0", "COUNT", "10"},
		"zset": {"ZRANGE", key, "0", "9", "WITHSCORES"},
	}
	if kind == "stream" {
		out.Note = "仅查看流长度，不消费消息。"
		return nil
	}
	value, err = r.command(commands[kind]...)
	if err != nil {
		return err
	}
	if kind == "string" {
		s, ok := value.(string)
		if !ok {
			return malformed
		}
		out.Columns = []string{"值预览"}
		out.Rows = [][]string{{preview(s)}}
		if n > 4096 {
			out.Note = "仅预览前 4 KiB。"
		}
		return nil
	}
	var values []string
	if kind == "hash" || kind == "set" {
		_, values, err = scan(value)
	} else {
		values, err = stringsOf(value)
	}
	if err != nil {
		return err
	}
	out.Columns = map[string][]string{"list": {"下标", "值"}, "hash": {"字段", "值"}, "zset": {"成员", "得分"}, "set": {"成员"}}[kind]
	out.Note = "预览最多 10 项，每个字段最多 4 KiB。"
	for i := 0; i < len(values) && len(out.Rows) < 10; i++ {
		cell := preview(values[i])
		switch kind {
		case "list":
			out.Rows = append(out.Rows, []string{strconv.Itoa(i), cell})
		case "set":
			out.Rows = append(out.Rows, []string{cell})
		default:
			i++
			if i >= len(values) {
				return malformed
			}
			out.Rows = append(out.Rows, []string{cell, preview(values[i])})
		}
	}
	return nil
}
