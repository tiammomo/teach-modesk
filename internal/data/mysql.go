package data

import (
	"context"
	"database/sql"
	"errors"
	"io"
	"log"
	"net"
	"strconv"
	"strings"
	"time"

	"github.com/go-sql-driver/mysql"
)

func withMySQL(ctx context.Context, cfg config, op func(queryFunc) error) error {
	opts := mysql.NewConfig()
	opts.Net = "tcp"
	opts.Addr = net.JoinHostPort(cfg.host, strconv.Itoa(cfg.port))
	opts.User = cfg.user
	opts.Passwd = cfg.password
	opts.DBName = cfg.database
	opts.TLS = cfg.tls
	opts.AllowAllFiles = false
	opts.MultiStatements = false
	opts.MaxAllowedPacket = 4 * maxBytes
	opts.Timeout = 6 * time.Second
	opts.ReadTimeout = 10 * time.Second
	opts.WriteTimeout = 6 * time.Second
	opts.Logger = log.New(io.Discard, "", 0)
	connector, err := mysql.NewConnector(opts)
	if err != nil {
		return err
	}
	db := sql.OpenDB(connector)
	defer db.Close()
	db.SetMaxOpenConns(1)
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "SET SESSION max_execution_time=8000"); err != nil {
		var e *mysql.MySQLError
		if !errors.As(err, &e) || e.Number != 1193 {
			return err
		}
		// MariaDB uses seconds and a different variable name.
		if _, err = tx.ExecContext(ctx, "SET SESSION max_statement_time=8"); err != nil {
			return err
		}
	}
	return op(func(statement string, out *collector) error {
		q, cancel := context.WithCancel(ctx)
		defer cancel()
		rows, err := tx.QueryContext(q, statement)
		if err != nil {
			return err
		}
		defer rows.Close()
		names, err := rows.Columns()
		if err != nil {
			return err
		}
		if err = out.begin(names); err != nil {
			cancel()
			return err
		}
		types, err := rows.ColumnTypes()
		if err != nil {
			return err
		}
		dest := make([]any, len(names))
		for rows.Next() {
			row := make([]any, len(names))
			for i := range row {
				dest[i] = &row[i]
			}
			if err = rows.Scan(dest...); err != nil {
				return err
			}
			for i, value := range row {
				kind := types[i].DatabaseTypeName()
				switch v := value.(type) {
				case []byte:
					switch kind {
					case "BLOB", "LONGBLOB", "TINYBLOB", "MEDIUMBLOB", "VARBINARY", "BINARY", "BIT", "GEOMETRY", "VECTOR":
						row[i] = binaryLabel(len(v))
					default:
						// Preserve DECIMAL/JSON/date text and unsigned integers verbatim.
						row[i] = string(v)
					}
				case int64:
					if strings.HasSuffix(kind, "BIGINT") {
						row[i] = strconv.FormatInt(v, 10)
					}
				}
			}
			if next, err := out.push(row); err != nil || !next {
				cancel()
				return err
			}
		}
		return rows.Err()
	})
}
