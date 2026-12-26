package data

import (
	"context"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
)

func pgConfig(cfg config) (*pgconn.Config, error) {
	// Use a fixed parser input with no service/passfile or client certificate
	// lookup. Browser-provided values are assigned as fields, never parsed as
	// libpq connection parameters. Explicitly remove ambient fallback hosts.
	opts, err := pgconn.ParseConfig("host=127.0.0.1 port=5432 user=desk dbname=desk password=unused sslmode=disable sslcertmode=disable connect_timeout=6 target_session_attrs=any servicefile='' passfile=''")
	if err != nil {
		return nil, err
	}
	opts.Host = cfg.host
	opts.Port = uint16(cfg.port)
	opts.User = cfg.user
	opts.Database = cfg.database
	opts.Password = cfg.password
	opts.TLSConfig = cfg.tls
	opts.Fallbacks = nil
	opts.RuntimeParams = map[string]string{"client_encoding": "UTF8", "application_name": "DataDesk"}
	opts.MaxProtocolMessageBodyLen = 4 * maxBytes
	return opts, nil
}

func withPostgres(ctx context.Context, cfg config, op func(queryFunc) error) error {
	opts, err := pgConfig(cfg)
	if err != nil {
		return err
	}
	connect, cancel := context.WithTimeout(ctx, 6*time.Second)
	defer cancel()
	conn, err := pgconn.ConnectConfig(connect, opts)
	if err != nil {
		return err
	}
	defer conn.Close(ctx)
	// No operation commits. Closing the connection rolls back the transaction.
	exec := func(sql string) error {
		_, err := conn.ExecParams(ctx, sql, nil, nil, nil, nil).Close()
		return err
	}
	for _, statement := range []string{"BEGIN READ ONLY", "SET LOCAL statement_timeout = '8s'", "SET LOCAL lock_timeout = '2s'"} {
		if err := exec(statement); err != nil {
			return err
		}
	}
	return op(func(sql string, out *collector) error {
		if out.metadataFields == 0 && !strings.HasPrefix(sql, "EXPLAIN (FORMAT JSON) ") {
			if err := exec("DECLARE desk NO SCROLL CURSOR FOR " + sql); err != nil {
				return err
			}
			sql = "FETCH FORWARD " + strconv.Itoa(maxRows+1) + " FROM desk"
		}
		// ExecParams uses the extended protocol (one statement only) and
		// delivers text without converting DECIMAL, int8 or JSON into floats.
		rows := conn.ExecParams(ctx, sql, nil, nil, nil, nil)
		fields := rows.FieldDescriptions()
		if len(fields) == 0 {
			if _, err := rows.Close(); err != nil {
				return err
			}
		}
		names := make([]string, len(fields))
		for i, f := range fields {
			names[i] = f.Name
		}
		if err = out.begin(names); err != nil {
			return err
		}
		var codecs *pgtype.Map
		for rows.NextRow() {
			if len(rows.Values()) != len(fields) {
				return displayError("数据库返回的字段数量不匹配。")
			}
			row := make([]any, len(fields))
			for i, bytes := range rows.Values() {
				if bytes == nil {
					continue
				}

				switch fields[i].DataTypeOID {
				case pgtype.BoolOID:
					row[i] = string(bytes) == "t"
				case pgtype.Int2OID, pgtype.Int4OID:
					n, err := strconv.ParseInt(string(bytes), 10, 64)
					if err != nil {
						return err
					}
					row[i] = n
				case pgtype.Float4OID, pgtype.Float8OID:
					n, err := strconv.ParseFloat(string(bytes), 64)
					if err != nil {
						return err
					}
					row[i] = n
				case pgtype.ByteaOID:
					var blob []byte
					if codecs == nil {
						codecs = pgtype.NewMap()
					}
					if err := codecs.Scan(pgtype.ByteaOID, pgtype.TextFormatCode, bytes, &blob); err != nil {
						return err
					}
					row[i] = binaryLabel(len(blob))
				default:
					row[i] = string(bytes)
				}
			}
			// When enough rows have been delivered the caller closes the connection
			// immediately, instead of draining a potentially expensive result.
			if next, err := out.push(row); err != nil || !next {
				return err
			}
		}
		_, err := rows.Close()
		return err
	})
}
