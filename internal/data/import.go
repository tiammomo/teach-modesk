package data

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/ncruces/go-sqlite3"
)

const (
	importBytes = 1 << 20
	importRows  = 10_000
	importCells = 100_000
	importTTL   = 2 * time.Minute
)

// Only the explicit grant at connect time creates this capability. Never retain
// CSV data or an open writable connection between the two independent requests.
type sqliteWriteGrant struct {
	file   os.FileInfo
	intent *importIntent // protected by Service.mu
}

type importIntent struct {
	token   string
	table   string
	digest  [sha256.Size]byte
	expires time.Time
}

type importRequest struct {
	ID      string `json:"id"`
	Table   string `json:"table"`
	CSV     string `json:"csv"`
	Token   string `json:"token,omitempty"`
	Confirm string `json:"confirm,omitempty"`
}

func allowSQLiteWrite(cfg config) (*sqliteWriteGrant, error) {
	if cfg.engine != "sqlite" {
		return nil, errors.New("只有本机 SQLite 文件可以单独授权写入。")
	}
	info, err := os.Lstat(cfg.path)
	// Never turn a placeholder, link or arbitrary empty file into a database.
	// The regular connection also has to pass the read-only schema check.
	if err != nil || !info.Mode().IsRegular() || info.Size() < 100 {
		return nil, errors.New("请选择已经初始化的 SQLite 文件原件。")
	}
	return &sqliteWriteGrant{file: info}, nil
}

func (a *sqliteWriteGrant) sameFile(path string) bool {
	now, err := os.Lstat(path)
	return err == nil && now.Mode().IsRegular() && now.Size() >= 100 && os.SameFile(a.file, now)
}

var tableName = regexp.MustCompile(`^[\p{L}_][\p{L}\p{N}_]{0,63}$`)
var columnName = regexp.MustCompile(`^[\p{L}\p{N}_ .-]{1,64}$`)

func parseImport(ctx context.Context, req *importRequest) ([][]string, error) {
	if !tableName.MatchString(req.Table) || strings.HasPrefix(sqliteName(req.Table), "sqlite") {
		return nil, errors.New("表名限 1 至 64 个字母、汉字、数字或下划线，不能以数字或 sqlite 开头。")
	}
	if len(req.CSV) == 0 || len(req.CSV) > importBytes || strings.ContainsRune(req.CSV, 0) || !utf8.ValidString(req.CSV) {
		return nil, errors.New("请选择 1 MiB 以内的非空 UTF-8 CSV。")
	}
	// Cap separator expansion even for a single malformed row.
	if strings.Count(req.CSV, ",") > importCells {
		return nil, errors.New("文件内逗号超过 100,000 个，请拆分文件。")
	}
	reader := csv.NewReader(strings.NewReader(strings.TrimPrefix(req.CSV, "\uFEFF")))
	cols, err := reader.Read()
	if err != nil || len(cols) > maxFields {
		return nil, errors.New("请检查 CSV 首行，最多允许 128 列。")
	}
	seen := make(map[string]bool)
	for i, col := range cols {
		if !columnName.MatchString(col) || col != strings.TrimSpace(col) || seen[sqliteName(col)] {
			return nil, fmt.Errorf("第 %d 列标题不合法或重复。标题限 1 至 64 个字母、汉字、数字、下划线、点、短横线或中间空格。", i+1)
		}
		seen[sqliteName(col)] = true
	}
	records := [][]string{cols}
	for {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		row, err := reader.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("第 %d 条数据的引号或列数有误。", len(records))
		}
		if len(records) > importRows || len(records)*len(cols) > importCells {
			return nil, errors.New("超过 10,000 行或 100,000 个单元格，请拆分文件。")
		}
		records = append(records, row)
	}
	if len(records) == 1 {
		return nil, errors.New("除了首行标题，至少需要一条数据。")
	}
	return records, nil
}

func (s *Service) importCSV(ctx context.Context, p *profile, req *importRequest, commit bool) (any, int, error) {
	access := p.importDB
	if access == nil {
		return nil, 403, errors.New("当前连接仅支持查询，请新建 SQLite 连接并授权导入。")
	}
	if !access.sameFile(p.cfg.path) {
		return nil, 409, errors.New("目标数据库文件已变更，请重新连接。")
	}
	digest := sha256.Sum256([]byte(req.CSV))
	if commit {
		// Consume a matching token under the same lock as admission. A failure
		// or an interrupted response cannot replay the transaction.
		s.mu.Lock()
		intent := access.intent
		if intent != nil && intent.token == req.Token {
			access.intent = nil
		} else {
			intent = nil
		}
		s.mu.Unlock()
		if intent == nil || !time.Now().Before(intent.expires) || req.Confirm != req.Table ||
			intent.table != req.Table || intent.digest != digest {
			return nil, 409, errors.New("文件、表名或确认信息已变更，或预览已失效，请重新预览。")
		}
	} else if req.Token != "" || req.Confirm != "" {
		return nil, 400, errors.New("预览不接受确认信息。")
	}
	records, err := parseImport(ctx, req)
	if err != nil {
		return nil, 400, err
	}
	cols, rows := records[0], records[1:]
	if commit {
		if err := writeNewTable(ctx, p.cfg.path, access, req.Table, cols, rows); err != nil {
			return nil, 409, errors.New("导入未成功。请核对文件权限、锁和同名表，刷新结构后再预览。")
		}
		return map[string]any{"table": req.Table, "count": len(rows)}, 200, nil
	}
	// A preview uses exactly the ordinary read-only connection path.
	_, schema, err := execute(ctx, p.cfg, "")
	if err != nil {
		return nil, 409, errors.New("无法核对目标数据库，请检查连接后重试。")
	}
	total := len(cols)
	for _, t := range schema {
		if sqliteName(t.Name) == sqliteName(req.Table) {
			return nil, 409, errors.New("该表名已存在，请换一个新表名。")
		}
		total += len(t.Columns)
	}
	if total > maxMeta {
		return nil, 400, errors.New("导入后将超过数据库工作台的 5,000 个字段上限。")
	}
	var token [24]byte
	rand.Read(token[:])
	intent := &importIntent{
		token: hex.EncodeToString(token[:]), table: req.Table, digest: digest, expires: time.Now().Add(importTTL),
	}
	s.mu.Lock()
	access.intent = intent
	s.mu.Unlock()
	return map[string]any{"table": req.Table, "columns": cols, "count": len(rows),
		"sample": rows[:min(len(rows), 5)], "token": intent.token}, 200, nil
}

func decodeImport(body json.RawMessage, req *importRequest) error {
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.DisallowUnknownFields()
	if !utf8.Valid(body) || decoder.Decode(req) != nil || !json.Valid(body) || req.ID == "" || len(req.CSV) > importBytes {
		return errors.New("请使用完整的导入参数，CSV 最大 1 MiB。")
	}
	return nil
}

// The SQLite import path creates a fresh table and populates it in a
// single transaction. Never accept a filename, SQL, type or conflict policy
// from the import request. All cell values are bound, including empty strings.
func writeNewTable(ctx context.Context, path string, access *sqliteWriteGrant, name string, cols []string, rows [][]string) error {
	db, err := sqlite3.OpenFlags(path, sqlite3.OPEN_READWRITE|sqlite3.OPEN_NOFOLLOW)
	if err != nil {
		return err
	}
	defer db.Close()
	db.SetInterrupt(ctx)
	if err = db.BusyTimeout(2 * time.Second); err != nil {
		return err
	}
	if _, err = db.Config(sqlite3.DBCONFIG_DEFENSIVE, true); err != nil {
		return err
	}
	db.Limit(sqlite3.LIMIT_ATTACHED, 0)
	db.Limit(sqlite3.LIMIT_LENGTH, 4*maxBytes)
	if err = db.Exec("PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA hard_heap_limit=100663296;"); err != nil {
		return err
	}
	tx, err := db.BeginImmediate()
	if err != nil {
		return err
	}
	defer func() {
		if !db.GetAutocommit() {
			_ = tx.Rollback()
		}
	}()
	if !access.sameFile(path) {
		return errors.New("目标文件已变更。")
	}
	q := func(value string) string { return `"` + strings.ReplaceAll(value, `"`, `""`) + `"` }
	fields := make([]string, len(cols))
	for i, col := range cols {
		fields[i] = q(col) + " TEXT"
	}
	table := "main." + q(name)
	if err = db.Exec("CREATE TABLE " + table + " (" + strings.Join(fields, ",") + ")"); err != nil {
		return err
	}
	stmt, _, err := db.Prepare("INSERT INTO " + table + " VALUES (?" + strings.Repeat(",?", len(cols)-1) + ")")
	if err != nil {
		return err
	}
	defer stmt.Close()
	for _, row := range rows {
		if err = ctx.Err(); err != nil {
			return err
		}
		for index, value := range row {
			if err = stmt.BindText(index+1, value); err != nil {
				return err
			}
		}
		if err = stmt.Exec(); err != nil {
			return err
		}
	}
	if err = ctx.Err(); err != nil {
		return err
	}
	if !access.sameFile(path) {
		return errors.New("目标文件已变更。")
	}
	return tx.Commit()
}
