package data

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"

	"github.com/go-sql-driver/mysql"
	"github.com/jackc/pgx/v5/pgconn"
)

const (
	maxRows    = 500
	maxFields  = 128
	maxBytes   = 2 << 20
	maxMeta    = 5000
	maxSafeInt = 1<<53 - 1
)

type Result struct {
	Columns   []string `json:"columns"`
	Rows      [][]any  `json:"rows"`
	Truncated bool     `json:"truncated"`
	MS        float64  `json:"ms"`
}

// A query runs against the same read-only transaction for every metadata
// statement. No query parameters, DSNs or remote error details are logged.
type queryFunc func(sql string, out *collector) error

func execute(ctx context.Context, cfg config, sql string) (*Result, []*table, error) {
	var result *Result
	var schema []*table
	op := func(query queryFunc) error {
		if sql == "" {
			var err error
			schema, err = readSchema(ctx, cfg.engine, query)
			return err
		}
		out := &collector{}
		err := query(sql, out)
		result = &out.Result
		return err
	}
	var err error
	switch cfg.engine {
	case "postgres":
		err = withPostgres(ctx, cfg, op)
	case "mysql":
		err = withMySQL(ctx, cfg, op)
	case "demo", "sqlite":
		err = withSQLite(ctx, cfg, op)
	default:
		err = errors.New("不支持的数据库类型。")
	}
	return result, schema, err
}

type collector struct {
	Result
	metadataFields int
	size           int
}

type displayError string

func (e displayError) Error() string { return string(e) }

func (c *collector) begin(fields []string) error {
	if c.metadataFields != 0 && len(fields) != c.metadataFields {
		return displayError("数据库返回的元数据格式不正确。")
	}
	if len(fields) == 0 {
		return displayError("没有返回结果集。")
	}
	if len(fields) > maxFields {
		return displayError("结果列数超过 128，请减少查询字段。")
	}
	c.Columns = fields
	c.Rows = [][]any{}
	encoded, err := json.Marshal(fields)
	if err != nil {
		return err
	}
	c.size = len(encoded)
	if c.size > maxBytes {
		return displayError("列名超过 2 MiB，请减少查询字段。")
	}
	return nil
}

func (c *collector) push(row []any) (bool, error) {
	if c.metadataFields == 0 && len(c.Rows) >= maxRows {
		c.Truncated = true
		return false, nil
	}
	for i, x := range row {
		switch v := x.(type) {
		case int64:
			if v > maxSafeInt || v < -maxSafeInt {
				row[i] = strconv.FormatInt(v, 10)
			}
		case float64:
			if math.IsNaN(v) || math.IsInf(v, 0) {
				row[i] = fmt.Sprint(v)
			}
		case []byte:
			row[i] = binaryLabel(len(v))
		}
	}
	encoded, err := json.Marshal(row)
	if err != nil {
		return false, err
	}
	c.size += len(encoded) + 1
	if c.metadataFields > 0 {
		if len(c.Rows) >= maxMeta || c.size > maxBytes*4 {
			return false, displayError("此数据库的字段超过 5,000 个或元数据过大，请缩小只读账户的访问范围。")
		}
	} else if c.size > maxBytes {
		if len(c.Rows) == 0 {
			return false, displayError("单行结果超过 2 MiB，请减少查询字段。")
		}
		c.Truncated = true
		return false, nil
	}
	c.Rows = append(c.Rows, row)
	return true, nil
}
func binaryLabel(n int) string { return fmt.Sprintf("[二进制 · %d 字节]", n) }

// Connection errors may contain host names, credentials, or text supplied
// by the remote database. Only surface known classes and server error codes.
func safeError(cfg config, err error) error {
	var local displayError
	if errors.As(err, &local) {
		return local
	}
	if cfg.engine == "sqlite" || cfg.engine == "demo" {
		msg := err.Error()
		if cfg.path != "" {
			msg = strings.ReplaceAll(msg, cfg.path, "[本机数据库]")
		}
		chars := []rune(msg)
		return errors.New(string(chars[:min(len(chars), 500)]))
	}
	var cert *tls.CertificateVerificationError
	if errors.As(err, &cert) {
		return errors.New("TLS 证书校验失败，请检查主机名及 CA 证书。")
	}
	var pg *pgconn.PgError
	var my *mysql.MySQLError
	switch {
	case errors.As(err, &pg):
		switch pg.Code {
		case "28P01", "28000":
			return errors.New("PostgreSQL 身份验证失败，请检查只读账户和密码。")
		case "57014":
			return errors.New("PostgreSQL 已中断查询，请缩小查询范围。")
		case "42P01":
			return errors.New("PostgreSQL 数据表不存在或不可见。")
		case "42703":
			return errors.New("PostgreSQL 字段不存在。")
		case "42601":
			return errors.New("PostgreSQL 查询语法错误。")
		case "42501":
			return errors.New("PostgreSQL 当前账户没有访问权限。")
		}
		return errors.New("PostgreSQL 查询失败，请检查语句、表结构与只读权限。")
	case errors.As(err, &my):
		switch my.Number {
		case 1045:
			return errors.New("MySQL 身份验证失败，请检查只读账户和密码。")
		case 1146:
			return errors.New("MySQL 数据表不存在或不可见。")
		case 1054:
			return errors.New("MySQL 字段不存在。")
		case 1064:
			return errors.New("MySQL 查询语法错误。")
		case 3024, 1969:
			return errors.New("MySQL 已中断查询，请缩小查询范围。")
		}
		return fmt.Errorf("MySQL 查询失败（%d），请检查语句、表结构与只读权限。", my.Number)
	}
	return errors.New("数据库连接或查询失败，请检查网络、账户和 TLS 设置。")
}
