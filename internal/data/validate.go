package data

import (
	"bytes"
	"crypto/tls"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"path/filepath"
	"regexp"
	"strings"
	"unicode/utf16"
)

// The editor accepts a deliberately narrow subset of SQL. Each engine must
// independently enforce read-only execution. Never concatenate user options
// with EXPLAIN as a fallback for an unsupported query.
var (
	quoted    = regexp.MustCompile("'(?:''|[^'])*'|\"(?:\"\"|[^\"])*\"|`(?:``|[^`])*`|--[^\\r\\n]*|/\\*(?s:.*?)\\*/")
	startSQL  = regexp.MustCompile(`(?i)^\s*(select|with)\b`)
	deniedSQL = regexp.MustCompile(`(?i)\b(insert|update|delete|merge|replace|create|alter|drop|truncate|grant|revoke|copy|into|exec|execute|call|set|lock|unlock|attach|detach|vacuum|pragma|load_extension|load_file|readfile|writefile|dblink\w*|pg_\w+|lo_\w+|set_config|nextval|setval|sleep|benchmark|get_lock|release_lock|sys_exec|sys_eval)\b|:=`)
	hostName  = regexp.MustCompile(`^[A-Za-z0-9._:-]{1,253}$`)
	readOnly  = errors.New("只允许一条只读 SELECT 或 WITH 查询，不能包含写入、锁或管理命令。")
)

func readStatement(input string) (string, error) {
	if len(input) > 128000 || len(utf16.Encode([]rune(input))) > 32000 || strings.TrimSpace(input) == "" || strings.ContainsRune(input, 0) {
		return "", errors.New("请输入一条查询语句，最长 32,000 个字符。")
	}
	masked := []byte(input)
	for _, pair := range quoted.FindAllStringIndex(input, -1) {
		part := input[pair[0]:pair[1]]
		if strings.HasPrefix(part, "--") && len(part) > 2 && !strings.ContainsRune(" \t\f\r\n", rune(part[2])) ||
			strings.Contains(part, "\\") || strings.HasPrefix(part, "/*!") || strings.HasPrefix(part, "/*+") ||
			strings.HasPrefix(part, "/*M!") || strings.HasPrefix(part, "/*m!") || strings.Contains(part[2:], "/*") {
			return "", errors.New("请在 -- 后留空格。暂不支持转义符、嵌套注释或可执行注释。")
		}
		for j := pair[0]; j < pair[1]; j++ {
			masked[j] = ' '
		}
	}
	check := string(masked)
	if !startSQL.MatchString(check) || strings.ContainsAny(check, "\"'`") || strings.Contains(check, "/*") {
		return "", readOnly
	}
	for _, pair := range deniedSQL.FindAllStringIndex(check, -1) {
		// REPLACE(text, from, to) is a function. Check the original gap so
		// a masked table name cannot be mistaken for whitespace.
		if !strings.EqualFold(check[pair[0]:pair[1]], "replace") || !strings.HasPrefix(strings.TrimLeft(input[pair[1]:], " \t\n\r\f"), "(") {
			return "", readOnly
		}
	}
	if end := strings.IndexByte(check, ';'); end >= 0 {
		if strings.TrimSpace(check[end+1:]) != "" {
			return "", readOnly
		}
		input = input[:end]
	}
	return strings.TrimSpace(input), nil
}

func planStatement(engine, sql string) string {
	switch engine {
	case "postgres":
		return "EXPLAIN (FORMAT JSON) " + sql
	case "mysql":
		return "EXPLAIN FORMAT=JSON " + sql
	default:
		return "EXPLAIN QUERY PLAN " + sql
	}
}

type config struct {
	engine, path, host, user, password, database string
	port                                         int
	tls                                          *tls.Config
}

func configFor(r request) (config, error) {
	switch r.Engine {
	case "demo":
		return config{engine: "demo"}, nil
	case "sqlite":
		if !filepath.IsAbs(r.Path) || strings.ContainsRune(r.Path, 0) {
			return config{}, errors.New("请填写本机数据库文件的绝对路径。")
		}
		return config{engine: "sqlite", path: r.Path}, nil
	case "postgres", "mysql":
	default:
		return config{}, errors.New("不支持的数据库类型。")
	}
	if !hostName.MatchString(r.Host) || r.Port < 1 || r.Port > 65535 {
		return config{}, errors.New("主机名或端口无效。")
	}
	valid := func(value string) bool {
		return strings.TrimSpace(value) != "" && len(utf16.Encode([]rune(value))) <= 128 && !strings.ContainsRune(value, 0)
	}
	if !valid(r.User) || !valid(r.Database) || r.Password == "" || len(utf16.Encode([]rune(r.Password))) > 4096 || strings.ContainsRune(r.Password, 0) {
		return config{}, errors.New("请填写数据库名、只读账户和密码。")
	}
	cfg := config{engine: r.Engine, host: r.Host, user: r.User, database: r.Database, password: r.Password, port: r.Port}
	if r.TLS == nil || *r.TLS {
		cfg.tls = &tls.Config{ServerName: r.Host, MinVersion: tls.VersionTLS12}
		if r.CA != "" {
			pool, err := readCA(r.CA)
			if err != nil {
				return config{}, err
			}
			cfg.tls.RootCAs = pool
		}
	}
	return cfg, nil
}

func readCA(value string) (*x509.CertPool, error) {
	if len(value) > 65536 {
		return nil, errors.New("CA 证书不能超过 64 KiB。")
	}
	invalid := errors.New("请仅填写 PEM 格式的 CA 证书，不能包含私钥。")
	left := bytes.TrimSpace([]byte(value))
	begin := []byte("-----BEGIN CERTIFICATE-----")
	if len(left) == 0 {
		return nil, invalid
	}
	roots := x509.NewCertPool()
	for len(left) > 0 {
		if !bytes.HasPrefix(left, begin) {
			return nil, invalid
		}
		block, rest := pem.Decode(left)
		// pem.Decode may skip malformed input. Reject any skipped prefix.
		if block == nil || block.Type != "CERTIFICATE" || len(block.Headers) != 0 || bytes.Contains(left[len(begin):len(left)-len(rest)], []byte("-----BEGIN")) {
			return nil, invalid
		}
		cert, err := x509.ParseCertificate(block.Bytes)
		if err != nil || !cert.IsCA {
			return nil, invalid
		}
		roots.AddCert(cert)
		left = bytes.TrimSpace(rest)
	}
	return roots, nil
}
