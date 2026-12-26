package data

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/ncruces/go-sqlite3"
)

func editExec(t *testing.T, path, sql string) {
	t.Helper()
	db, err := sqlite3.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = db.Exec(sql); err != nil {
		t.Fatal(err)
	}
}
func editFixture(t *testing.T) (*Service, editRequest, string) {
	t.Helper()
	path := sampleDB(t)
	editExec(t, path, `CREATE TABLE orders(id INTEGER PRIMARY KEY, "prod""uct" TEXT UNIQUE NOT NULL ON CONFLICT REPLACE, qty INTEGER CHECK(qty>0), note TEXT DEFAULT 'test'); INSERT INTO orders VALUES (9007199254740993,'桃',12,NULL),(1,'梨',2,'old');`)
	s := service(t)
	id, _ := connect(t, s, request{Engine: "sqlite", Path: path, AllowEdit: true})
	return s, editRequest{ID: id, Table: "orders"}, path
}
func editStep(t *testing.T, s *Service, op string, body any, want int) any {
	t.Helper()
	raw, _ := json.Marshal(body)
	out, status, err := s.Handle(t.Context(), "/api/edit/"+op, "browser", raw)
	if status != want || (err != nil) != (want >= 400) {
		t.Fatalf("%s: want %d got %d (%v)", op, want, status, err)
	}
	return out
}
func editText(s string) *string { return &s }
func editPrepare(t *testing.T, s *Service, req editRequest) editRequest {
	t.Helper()
	page := editStep(t, s, "rows", req, 200).(*editPageResult)
	if page.PK != 0 || page.Schema == 0 || page.Columns[1].Name != `prod"uct` || !page.Columns[3].HasDefault || *page.Rows[1].Values[0] != "9007199254740993" || page.Rows[1].Values[3] != nil {
		t.Fatalf("unexpected page %#v", page)
	}
	req.Schema = page.Schema
	req.Changes = []editChange{
		{"update", page.Rows[1].Values[0], page.Rows[1].Revision, map[string]*string{"qty": editText("003"), "note": editText("'; DROP TABLE orders;--")}},
		{"delete", page.Rows[0].Values[0], page.Rows[0].Revision, nil},
		{"insert", nil, "", map[string]*string{`prod"uct`: editText("苹果"), "qty": nil}},
	}
	return req
}
func TestEditAtomicBatchAndOneShot(t *testing.T) {
	s, base, path := editFixture(t)
	req := editPrepare(t, s, base)
	editStep(t, s, "commit", req, 409)
	check := editStep(t, s, "preview", req, 200).(*editReview)
	if len(check.Diffs) != 3 || *check.Diffs[0].After.Values[2] != "3" || check.Diffs[1].After != nil || *check.Diffs[2].After.Values[3] != "test" {
		t.Fatal(check)
	}
	editPrepare(t, s, base) // verify the preview did not write
	req.Token, req.Confirm = check.Token, req.Table
	raw, _ := json.Marshal(req)
	if _, status, _ := s.Handle(t.Context(), "/api/edit/commit", "another", raw); status != 410 {
		t.Fatal(status)
	}
	var wg sync.WaitGroup
	results := make(chan int, 4)
	for range 4 {
		wg.Go(func() {
			_, status, _ := s.Handle(context.Background(), "/api/edit/commit", "browser", raw)
			results <- status
		})
	}
	wg.Wait()
	close(results)
	count := 0
	for status := range results {
		if status == 200 {
			count++
		} else if status != 409 {
			t.Fatal(status)
		}
	}
	if count != 1 {
		t.Fatal(count)
	}
	page := editStep(t, s, "rows", base, 200).(*editPageResult)
	if len(page.Rows) != 2 || *page.Rows[0].Values[3] != "'; DROP TABLE orders;--" || *page.Rows[1].Values[1] != "苹果" {
		t.Fatal(page)
	}
	call(t, s, "query", request{ID: req.ID, SQL: "DELETE FROM orders"}, 400)
	importStep(t, s, "preview", importRequest{ID: req.ID, Table: "newOrders", CSV: "n\n1"}, 403)
	read, _ := connect(t, s, request{Engine: "sqlite", Path: path, AllowImport: true})
	base.ID = read
	editStep(t, s, "rows", base, 403)
	call(t, s, "connect", request{Engine: "demo", AllowEdit: true}, 400)
}
func TestEditConflictAndRollback(t *testing.T) {
	s, base, path := editFixture(t)
	req := editPrepare(t, s, base)
	req.Token = editStep(t, s, "preview", req, 200).(*editReview).Token
	req.Confirm = req.Table
	editExec(t, path, "UPDATE orders SET note='outside' WHERE id=1")
	editStep(t, s, "commit", req, 409)
	page := editStep(t, s, "rows", base, 200).(*editPageResult)
	if *page.Rows[0].Values[3] != "outside" || *page.Rows[1].Values[2] != "12" {
		t.Fatal("conflicting batch was not rolled back")
	}
	conflict := editPrepare(t, s, base)
	conflict.Changes[2].Values["qty"] = editText("-1")
	editStep(t, s, "preview", conflict, 409)
	editPrepare(t, s, base)
	req = editPrepare(t, s, base)
	req.Token = editStep(t, s, "preview", req, 200).(*editReview).Token
	req.Confirm = req.Table
	editExec(t, path, "ALTER TABLE orders ADD COLUMN handle TEXT")
	editStep(t, s, "commit", req, 409)
}
func TestEditAuthorizationAndShape(t *testing.T) {
	s, base, path := editFixture(t)
	req := editPrepare(t, s, base)
	editStep(t, s, "preview", map[string]any{"id": req.ID, "table": "orders", "sql": "DROP TABLE orders"}, 400)
	req.Changes[0].Values["id"] = editText("88")
	editStep(t, s, "preview", req, 409)
	req = editPrepare(t, s, base)
	req.Token = editStep(t, s, "preview", req, 200).(*editReview).Token
	req.Confirm = req.Table
	req.Changes[0].Values["qty"] = editText("11")
	editStep(t, s, "commit", req, 409)
	req.Changes[0].Values["qty"] = editText("003")
	editStep(t, s, "commit", req, 409)
	req = editPrepare(t, s, base)
	req.Token = editStep(t, s, "preview", req, 200).(*editReview).Token
	req.Confirm = req.Table
	s.mu.Lock()
	s.profiles[base.ID].editDB.intent.expires = time.Now().Add(-time.Second)
	s.mu.Unlock()
	editStep(t, s, "commit", req, 409)
	if err := os.Rename(path, path+".old"); err != nil {
		t.Fatal(err)
	}
	editExec(t, path, "CREATE TABLE orders(id INTEGER PRIMARY KEY)")
	editStep(t, s, "rows", base, 409)
}
func TestEditBlocksSideEffectsAndChecksLimits(t *testing.T) {
	s, base, path := editFixture(t)
	editExec(t, path, `CREATE TABLE child(parent INTEGER REFERENCES orders(id) ON DELETE CASCADE);INSERT INTO child VALUES (1);
 CREATE TABLE "multi"(a,b,PRIMARY KEY(a,b));
 CREATE TABLE generated(a INTEGER PRIMARY KEY,b INTEGER GENERATED ALWAYS AS (a*2));
 CREATE VIEW ordered AS SELECT * FROM orders;
 CREATE TABLE blocked(id INTEGER PRIMARY KEY);
 CREATE TRIGGER sideEffect AFTER INSERT ON blocked BEGIN DELETE FROM orders;END;`)
	for _, name := range []string{"keep", "multi", "ordered", "generated", "blocked", "orders; DROP TABLE orders", "sqlite_schema"} {
		editStep(t, s, "rows", editRequest{ID: base.ID, Table: name}, 409)
	}
	req := editPrepare(t, s, base)
	editStep(t, s, "preview", req, 409)
	editPrepare(t, s, base)
	req.Changes = make([]editChange, 101)
	editStep(t, s, "preview", req, 400)
	req.Changes = []editChange{{Op: "insert", Values: map[string]*string{`prod"uct`: editText(strings.Repeat("x", editCellBytes+1))}}}
	editStep(t, s, "preview", req, 409)
}
func TestEditTextPrimaryKeysAndPaging(t *testing.T) {
	s, base, path := editFixture(t)
	editExec(t, path, `CREATE TABLE "notes ""#1"""(uid TEXT PRIMARY KEY NOT NULL, note TEXT) WITHOUT ROWID; WITH RECURSIVE seq(i) AS(SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i<45) INSERT INTO "notes ""#1""" SELECT printf('%03d',i),'test' FROM seq;`)
	base.Table = `notes "#1"`
	first := editStep(t, s, "rows", base, 200).(*editPageResult)
	if len(first.Rows) != 40 || !first.More {
		t.Fatal(first)
	}
	base.Offset = 40
	next := editStep(t, s, "rows", base, 200).(*editPageResult)
	if len(next.Rows) != 5 || next.More || *next.Rows[0].Values[0] != "041" {
		t.Fatal(next)
	}
	base.Offset = 0
	base.Find = editText("003")
	row := editStep(t, s, "rows", base, 200).(*editPageResult)
	if len(row.Rows) != 1 || *row.Rows[0].Values[0] != "003" {
		t.Fatal(row)
	}
	base.Find = nil
	base.Schema = row.Schema
	base.Changes = []editChange{{Op: "update", Key: editText("003"), Revision: row.Rows[0].Revision, Values: map[string]*string{"note": nil}}}
	base.Token = editStep(t, s, "preview", base, 200).(*editReview).Token
	base.Confirm = base.Table
	editStep(t, s, "commit", base, 200)
}

func TestEditDeferredConstraintsAndGeneratedResult(t *testing.T) {
	s, base, path := editFixture(t)
	editExec(t, path, `CREATE TABLE deferred(id INTEGER PRIMARY KEY,parent INTEGER REFERENCES orders(id) DEFERRABLE INITIALLY DEFERRED);`)
	base.Table = "deferred"
	page := editStep(t, s, "rows", base, 200).(*editPageResult)
	req := editRequest{ID: base.ID, Table: base.Table, Schema: page.Schema, Changes: []editChange{{Op: "insert", Values: map[string]*string{"parent": editText("123")}}}}
	editStep(t, s, "preview", req, 409)
	req.Changes[0].Values["parent"] = editText("1")
	req.Token = editStep(t, s, "preview", req, 200).(*editReview).Token
	req.Confirm = req.Table
	// The automatic key would now differ from the previously displayed result.
	editExec(t, path, "INSERT INTO deferred VALUES(3,1)")
	editStep(t, s, "commit", req, 409)
	if len(editStep(t, s, "rows", base, 200).(*editPageResult).Rows) != 1 {
		t.Fatal("auto-generated key drift was accepted")
	}
}

func TestEditUniqueReplaceAndUnprintableRows(t *testing.T) {
	s, base, path := editFixture(t)
	editExec(t, path, `CREATE TABLE replaceable(id INTEGER PRIMARY KEY,code TEXT UNIQUE ON CONFLICT REPLACE);INSERT INTO replaceable VALUES(1,'A');CREATE TABLE binary(id INTEGER PRIMARY KEY, value BLOB);INSERT INTO binary VALUES(1,X'00FF');`)
	base.Table = "replaceable"
	page := editStep(t, s, "rows", base, 200).(*editPageResult)
	req := editRequest{ID: base.ID, Table: base.Table, Schema: page.Schema, Changes: []editChange{{Op: "insert", Values: map[string]*string{"code": editText("A")}}}}
	editStep(t, s, "preview", req, 409)
	base.Table = "binary"
	editStep(t, s, "rows", base, 409)
}
