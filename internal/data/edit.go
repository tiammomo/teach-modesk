package data

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/ncruces/go-sqlite3"
)

const (
	editPage         = 40
	editBatch        = 100
	editCellBytes    = 16 << 10
	editRequestBytes = 512 << 10
)

type editAccess struct {
	file   *sqliteWriteGrant
	intent *editIntent // guarded by Service.mu. No row contents are retained.
}
type editIntent struct {
	token           string
	request, result [sha256.Size]byte
	expires         time.Time
}
type editRequest struct {
	ID      string       `json:"id"`
	Table   string       `json:"table"`
	Offset  int          `json:"offset,omitempty"`
	Find    *string      `json:"find,omitempty"`
	Schema  int          `json:"schema,omitempty"`
	Changes []editChange `json:"changes,omitempty"`
	Confirm string       `json:"confirm,omitempty"`
	Token   string       `json:"token,omitempty"`
}
type editChange struct {
	Op       string             `json:"op"`
	Key      *string            `json:"key,omitempty"`
	Revision string             `json:"revision,omitempty"`
	Values   map[string]*string `json:"values,omitempty"`
}
type editColumn struct {
	Name       string `json:"name"`
	Type       string `json:"type"`
	Required   bool   `json:"required"`
	HasDefault bool   `json:"hasDefault"`
}
type editTable struct {
	Name    string       `json:"name"`
	Schema  int          `json:"schema"`
	Columns []editColumn `json:"columns"`
	PK      int          `json:"pk"`
}
type editRow struct {
	Values   []*string `json:"values"`
	Revision string    `json:"revision"`
}
type editDiff struct {
	Before *editRow `json:"before"`
	After  *editRow `json:"after"`
}
type editPageResult struct {
	editTable
	Rows []editRow `json:"rows"`
	More bool      `json:"more"`
}
type editReview struct {
	Token string     `json:"token"`
	Diffs []editDiff `json:"diffs"`
}

func decodeEdit(body []byte, req *editRequest) bool {
	if len(body) > editRequestBytes || !utf8.Valid(body) || !json.Valid(body) {
		return false
	}
	d := json.NewDecoder(bytes.NewReader(body))
	d.DisallowUnknownFields()
	return d.Decode(req) == nil && req.ID != "" && validEditIdentifier(req.Table) && len(req.Changes) <= editBatch
}

func validEditIdentifier(s string) bool {
	return s != "" && len(s) <= 256 && utf8.ValidString(s) && !strings.ContainsAny(s, "\x00\n\r")
}
func quoteEdit(s string) string { return `"` + strings.ReplaceAll(s, `"`, `""`) + `"` }

func editHash(value any) [sha256.Size]byte {
	encoded, _ := json.Marshal(value) // Only finite integers, strings, and bools.
	return sha256.Sum256(encoded)
}

func (s *Service) editSQLite(ctx context.Context, p *profile, req *editRequest, route string) (any, int, error) {
	access := p.editDB
	if access == nil {
		return nil, 403, errors.New("请新建 SQLite 连接并单独授权编辑表数据。")
	}
	if !access.file.sameFile(p.cfg.path) {
		return nil, 409, errors.New("数据库文件已更换，请重新连接。")
	}
	list, commit := route == "/api/edit/rows", route == "/api/edit/commit"
	if !commit && (req.Token != "" || req.Confirm != "") {
		return nil, 400, errors.New("读取和预览不可提交确认信息。")
	}
	if list {
		if req.Offset < 0 || req.Offset > 100_000 || len(req.Changes) != 0 || req.Schema != 0 || (req.Find != nil && (req.Offset != 0 || len(*req.Find) > editCellBytes)) {
			return nil, 400, errors.New("分页或主键筛选条件无效。")
		}
	} else if len(req.Changes) == 0 || req.Find != nil || req.Offset != 0 {
		return nil, 400, errors.New("请先添加变更。")
	}
	var intent *editIntent
	if commit {
		s.mu.Lock()
		if access.intent != nil && req.Token == access.intent.token {
			intent, access.intent = access.intent, nil
		}
		s.mu.Unlock()
		confirmed := req.Confirm == req.Table
		req.Token, req.Confirm = "", ""
		if intent == nil || !confirmed || !time.Now().Before(intent.expires) || intent.request != editHash(req) {
			return nil, 409, errors.New("变更集或确认信息不匹配，或预览已失效，请重新预览。")
		}
	}
	result, err := runEdits(ctx, p.cfg.path, access.file, req, list, intent)
	if err != nil {
		if ctx.Err() != nil {
			return nil, 499, canceled
		}
		var message displayError
		if errors.As(err, &message) {
			return nil, 409, message
		}
		return nil, 409, errors.New("操作未完成，请核对数据库权限、占用情况和表约束，再刷新数据。")
	}
	if page, ok := result.(*editPageResult); ok {
		return page, 200, nil
	}
	if commit {
		return map[string]any{"count": len(req.Changes), "table": req.Table}, 200, nil
	}
	review := result.(*editReview)
	var token [24]byte
	rand.Read(token[:])
	review.Token = hex.EncodeToString(token[:])
	pending := &editIntent{token: review.Token, request: editHash(req), result: editHash(review.Diffs), expires: time.Now().Add(importTTL)}
	s.mu.Lock()
	access.intent = pending
	s.mu.Unlock()
	return review, 200, nil
}

// Every request uses a fresh transaction. A preview executes the whole batch
// and always rolls back before returning, so no writer lock spans a dialog.
func runEdits(ctx context.Context, path string, file *sqliteWriteGrant, req *editRequest, list bool, intent *editIntent) (any, error) {
	flags := sqlite3.OPEN_READWRITE
	if list {
		flags = sqlite3.OPEN_READONLY
	}
	db, err := sqlite3.OpenFlags(path, flags|sqlite3.OPEN_NOFOLLOW)
	if err != nil {
		return nil, err
	}
	defer db.Close()
	db.SetInterrupt(ctx)
	if err = db.BusyTimeout(2 * time.Second); err != nil {
		return nil, err
	}
	if _, err = db.Config(sqlite3.DBCONFIG_DEFENSIVE, true); err != nil {
		return nil, err
	}
	db.Limit(sqlite3.LIMIT_ATTACHED, 0)
	db.Limit(sqlite3.LIMIT_LENGTH, maxBytes)
	if err = db.Exec("PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA hard_heap_limit=100663296; PRAGMA foreign_keys=ON;"); err != nil {
		return nil, err
	}
	var tx sqlite3.Txn
	if list {
		tx = db.Begin()
	} else if tx, err = db.BeginImmediate(); err != nil {
		return nil, err
	}
	defer func() {
		if !db.GetAutocommit() {
			_ = tx.Rollback()
		}
	}()
	if !file.sameFile(path) {
		return nil, displayError("目标文件已变化，请重新连接。")
	}
	table, err := loadEditTable(db, req.Table)
	if err != nil {
		return nil, err
	}
	if list {
		return table.readPage(db, req)
	}
	if req.Schema != table.Schema {
		return nil, displayError("数据库结构已变化，请刷新数据后重新编辑。")
	}
	review := &editReview{}
	budget := maxBytes
	for i, change := range req.Changes {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		diff, err := table.apply(db, change)
		if err != nil {
			var reason displayError
			if !errors.As(err, &reason) {
				reason = "未通过表约束或写入检查，请核对主键、必填字段、唯一值和外键。"
			}
			return nil, displayError(fmt.Sprintf("第 %d 项%s 整批未提交。", i+1, reason))
		}
		data, _ := json.Marshal(diff)
		budget -= len(data)
		if budget < 0 {
			return nil, displayError("预览超过 2 MiB，请分批提交。")
		}
		review.Diffs = append(review.Diffs, diff)
	}
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if !file.sameFile(path) {
		return nil, displayError("目标文件已变化，请重新连接。")
	}
	// A rollback-only preview would otherwise miss constraints that SQLite
	// normally checks at COMMIT. Status avoids scanning unrelated tables.
	if pending, _, err := db.Status(sqlite3.DBSTATUS_DEFERRED_FKS, false); err != nil {
		return nil, err
	} else if pending != 0 {
		return nil, displayError("存在未满足的延迟外键约束，整批未提交。")
	}
	if intent == nil {
		if err = tx.Rollback(); err != nil {
			return nil, err
		}
		return review, nil
	}
	if !time.Now().Before(intent.expires) {
		return nil, displayError("预览已过期，请重新预览。")
	}
	if editHash(review.Diffs) != intent.result {
		return nil, displayError("实际结果与预览不一致，整批已回滚。请核对自动生成的值并刷新。")
	}
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if err = tx.Commit(); err != nil {
		return nil, err
	}
	return review, nil
}

// Only names recovered from the SQLite catalog are quoted into SQL. Reject
// views, virtual/shadow tables, generated columns and tables with triggers.
func loadEditTable(db *sqlite3.Conn, name string) (*editTable, error) {
	const details = `SELECT t.name,c.name,c.type,c."notnull",c.dflt_value IS NOT NULL,c.pk,c.hidden,v.schema_version
 FROM pragma_table_list(?1) t JOIN pragma_table_xinfo(t.name,'main') c CROSS JOIN pragma_schema_version() v
 WHERE t.schema='main' AND t.type='table' AND t.name=?1 AND t.name NOT LIKE 'sqlite_%'
 AND NOT EXISTS(SELECT 1 FROM main.sqlite_schema WHERE type='trigger' AND tbl_name=t.name COLLATE NOCASE)
 ORDER BY c.cid`
	stmt, _, err := db.Prepare(details)
	if err != nil {
		return nil, err
	}
	defer stmt.Close()
	if err = stmt.BindText(1, name); err != nil {
		return nil, err
	}
	t := &editTable{PK: -1}
	for stmt.Step() {
		t.Name = stmt.ColumnText(0)
		t.Schema = stmt.ColumnInt(7)
		col := editColumn{stmt.ColumnText(1), stmt.ColumnText(2), stmt.ColumnBool(3), stmt.ColumnBool(4)}
		if t.Name != name || !validEditIdentifier(col.Name) || len(col.Type) > 256 || len(t.Columns) >= maxFields || stmt.ColumnBool(6) {
			return nil, displayError("只支持最多 128 列、不含隐藏列或生成列的普通表。")
		}
		if stmt.ColumnInt(5) > 0 {
			if t.PK != -1 {
				return nil, displayError("暂不支持复合主键。")
			}
			t.PK = len(t.Columns)
		}
		t.Columns = append(t.Columns, col)
	}
	if err := stmt.Err(); err != nil {
		return nil, err
	}
	if t.PK < 0 {
		return nil, displayError("请选择带单列主键且无触发器的普通表。")
	}
	return t, nil
}

func (t *editTable) row(stmt *sqlite3.Stmt) (*editRow, error) {
	if stmt.ColumnCount() != len(t.Columns) {
		return nil, displayError("表结构有变化，请刷新。")
	}
	row := &editRow{Values: make([]*string, len(t.Columns))}
	types := make([]int, len(t.Columns))
	for i := range t.Columns {
		kind := stmt.ColumnType(i)
		types[i] = int(kind)
		if i == t.PK && (kind != sqlite3.TEXT && kind != sqlite3.INTEGER || kind == sqlite3.TEXT && len(stmt.ColumnRawText(i)) == 0) {
			return nil, displayError("主键值必须是非空的文本或整数。")
		}
		if kind == sqlite3.NULL {
			continue
		}
		if kind == sqlite3.BLOB {
			return nil, displayError("含二进制数据的行仅可在查询结果中查看。")
		}
		var value string
		if kind == sqlite3.FLOAT {
			value = strconv.FormatFloat(stmt.ColumnFloat(i), 'g', -1, 64)
		} else {
			value = stmt.ColumnText(i)
		}
		if len(value) > editCellBytes || strings.ContainsRune(value, 0) || !utf8.ValidString(value) {
			return nil, displayError("仅支持不含空字符且每格不超过 16 KiB 的 UTF-8 数据。")
		}
		row.Values[i] = &value
	}
	fingerprint := editHash([]any{types, row.Values})
	row.Revision = hex.EncodeToString(fingerprint[:])
	return row, nil
}

func (t *editTable) readPage(db *sqlite3.Conn, req *editRequest) (*editPageResult, error) {
	key := quoteEdit(t.Columns[t.PK].Name)
	q := "SELECT * FROM main." + quoteEdit(t.Name)
	if req.Find != nil {
		q += " WHERE " + key + "=?"
	}
	stmt, _, err := db.Prepare(q + " ORDER BY " + key + " LIMIT ? OFFSET ?")
	if err != nil {
		return nil, err
	}
	defer stmt.Close()
	if req.Find != nil {
		if err = stmt.BindText(1, *req.Find); err != nil {
			return nil, err
		}
	}
	if err = stmt.BindInt(stmt.BindCount()-1, editPage+1); err != nil {
		return nil, err
	}
	if err = stmt.BindInt(stmt.BindCount(), req.Offset); err != nil {
		return nil, err
	}
	page := &editPageResult{editTable: *t, Rows: []editRow{}}
	budget := maxBytes
	for stmt.Step() {
		if len(page.Rows) == editPage {
			page.More = req.Offset+editPage <= 100_000
			break
		}
		row, err := t.row(stmt)
		if err != nil {
			return nil, err
		}
		encoded, _ := json.Marshal(row)
		budget -= len(encoded)
		if budget < 0 {
			return nil, displayError("结果超过 2 MiB，请输入主键只查看指定行。")
		}
		page.Rows = append(page.Rows, *row)
	}
	return page, stmt.Err()
}

func (t *editTable) one(db *sqlite3.Conn, q string, params []*string) (*editRow, error) {
	stmt, _, err := db.Prepare(q)
	if err != nil {
		return nil, err
	}
	defer stmt.Close()
	for i, v := range params {
		if v == nil {
			err = stmt.BindNull(i + 1)
		} else {
			err = stmt.BindText(i+1, *v)
		}
		if err != nil {
			return nil, err
		}
	}
	if !stmt.Step() {
		if err = stmt.Err(); err != nil {
			return nil, err
		}
		return nil, displayError("未找到目标行，请刷新数据。")
	}
	row, err := t.row(stmt)
	if err != nil {
		return nil, err
	}
	if stmt.Step() {
		return nil, displayError("匹配多行，无法安全编辑。")
	}
	return row, stmt.Err()
}

func (t *editTable) apply(db *sqlite3.Conn, change editChange) (editDiff, error) {
	var diff editDiff
	const invalid = displayError("字段、主键或操作无效。")
	table := "main." + quoteEdit(t.Name)
	where := " WHERE " + quoteEdit(t.Columns[t.PK].Name) + "=?"
	var query string
	var fields []string
	var params []*string
	for i, col := range t.Columns {
		if value, ok := change.Values[col.Name]; ok {
			if value != nil && (len(*value) > editCellBytes || strings.ContainsRune(*value, 0)) {
				return diff, invalid
			}
			field := quoteEdit(col.Name)
			if change.Op == "update" {
				if i == t.PK {
					return diff, displayError("已有行不能修改主键。")
				}
				field += "=?"
			}
			fields = append(fields, field)
			params = append(params, value)
		}
	}
	if len(fields) != len(change.Values) {
		return diff, invalid
	}
	switch change.Op {
	case "insert":
		if change.Key != nil || change.Revision != "" {
			return diff, invalid
		}
		query = "INSERT OR ABORT INTO " + table
		if len(fields) == 0 {
			query += " DEFAULT VALUES"
		} else {
			query += " (" + strings.Join(fields, ",") + ") VALUES (?" + strings.Repeat(",?", len(fields)-1) + ")"
		}
	case "update", "delete":
		if change.Key == nil || len(*change.Key) > editCellBytes || len(change.Revision) != 64 {
			return diff, invalid
		}
		before, err := t.one(db, "SELECT * FROM "+table+where, []*string{change.Key})
		if err != nil {
			return diff, err
		}
		if before.Revision != change.Revision || *before.Values[t.PK] != *change.Key {
			return diff, displayError("目标行已被其他操作修改，请刷新数据。")
		}
		diff.Before = before
		if change.Op == "update" {
			if len(fields) == 0 {
				return diff, invalid
			}
			query = "UPDATE OR ABORT " + table + " SET " + strings.Join(fields, ",") + where
		} else {
			if len(fields) != 0 {
				return diff, invalid
			}
			query = "DELETE FROM " + table + where
		}
		params = append(params, change.Key)
	default:
		return diff, invalid
	}
	previous := db.TotalChanges()
	row, err := t.one(db, query+" RETURNING *", params)
	if err != nil {
		return diff, err
	}
	if db.Changes() != 1 || db.TotalChanges() != previous+1 {
		return diff, displayError("存在级联或额外写入，已拒绝。")
	}
	if change.Op != "delete" {
		diff.After = row
	}
	return diff, nil
}
