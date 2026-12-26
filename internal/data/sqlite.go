package data

import (
	"context"
	_ "embed"
	"os"
	"strings"
	"time"

	"github.com/ncruces/go-sqlite3"
)

//go:embed demo.sql
var seed string

func withSQLite(ctx context.Context, cfg config, op func(queryFunc) error) error {
	var db *sqlite3.Conn
	var err error
	if cfg.engine == "demo" {
		db, err = sqlite3.OpenContext(ctx, ":memory:")
	} else {
		info, e := os.Stat(cfg.path)
		if e != nil || !info.Mode().IsRegular() {
			return displayError("请选择一个可读取的 SQLite 数据库文件。")
		}
		// A literal local file name, never a URI carrying driver options.
		db, err = sqlite3.OpenFlags(cfg.path, sqlite3.OPEN_READONLY)
	}
	if err != nil {
		return err
	}
	defer db.Close()
	db.SetInterrupt(ctx)
	if err = db.BusyTimeout(2 * time.Second); err != nil {
		return err
	}
	if err = db.Exec("PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA hard_heap_limit=100663296;"); err != nil {
		return err
	}
	if cfg.engine == "demo" {
		if err = db.Exec(seed); err != nil {
			return err
		}
	}
	if err = db.Exec("PRAGMA query_only=ON; BEGIN;"); err != nil {
		return err
	}
	db.Limit(sqlite3.LIMIT_LENGTH, 4*maxBytes)
	db.Limit(sqlite3.LIMIT_ATTACHED, 0)
	if _, err = db.Config(sqlite3.DBCONFIG_DEFENSIVE, true); err != nil {
		return err
	}
	return op(func(sql string, out *collector) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		stmt, tail, err := db.Prepare(sql)
		if err != nil {
			return err
		}
		if stmt == nil {
			return readOnly
		}
		defer stmt.Close()
		if strings.TrimSpace(tail) != "" || !stmt.ReadOnly() {
			return readOnly
		}
		fields := make([]string, stmt.ColumnCount())
		for i := range fields {
			fields[i] = stmt.ColumnName(i)
		}
		if err = out.begin(fields); err != nil {
			return err
		}
		for stmt.Step() {
			row := make([]any, len(fields))
			for i := range row {
				switch stmt.ColumnType(i) {
				case sqlite3.INTEGER:
					row[i] = stmt.ColumnInt64(i)
				case sqlite3.FLOAT:
					row[i] = stmt.ColumnFloat(i)
				case sqlite3.TEXT:
					row[i] = stmt.ColumnText(i)
				case sqlite3.BLOB:
					row[i] = binaryLabel(len(stmt.ColumnRawBlob(i)))
				}
			}
			if next, err := out.push(row); err != nil || !next {
				return err
			}
		}
		return stmt.Err()
	})
}
