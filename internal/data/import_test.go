package data

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/ncruces/go-sqlite3"
)

func sampleDB(t *testing.T) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "小型数据库 #1.db")
	db, err := sqlite3.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	err = db.Exec("CREATE TABLE keep(i INTEGER); INSERT INTO keep VALUES(17)")
	if closeErr := db.Close(); err != nil || closeErr != nil {
		t.Fatal(err, closeErr)
	}
	return path
}

func importStep(t *testing.T, s *Service, action string, body any, want int) map[string]any {
	t.Helper()
	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	result, status, err := s.Handle(t.Context(), "/api/import/"+action, "browser", raw)
	if status != want || (err != nil) != (status >= 400) {
		t.Fatalf("%s expected %d, got %d: %v", action, want, status, err)
	}
	if err != nil {
		return nil
	}
	return result.(map[string]any)
}

func TestImportUsesPreviewAndRetainsReadOnlyEditor(t *testing.T) {
	path := sampleDB(t)
	before, _ := os.ReadFile(path)
	s := service(t)
	read, _ := connect(t, s, request{Engine: "sqlite", Path: path})
	imp := importRequest{ID: read, Table: "新订单_2026", CSV: "\ufeff订单,备注\r\n0001,\"x, y\"\r\n0002,\"多行\n文本\"\r\n0003,'; DROP TABLE keep;--\r\n0004,"}
	importStep(t, s, "preview", imp, 403)
	importStep(t, s, "commit", imp, 403)
	call(t, s, "connect", request{Engine: "demo", AllowImport: true}, 400)
	call(t, s, "connect", request{Engine: "mysql", AllowImport: true, Host: "localhost", Port: 3306, Database: "none", User: "user", Password: "once"}, 400)
	demo, _ := connect(t, s, request{Engine: "demo"})
	imp.ID = demo
	importStep(t, s, "preview", imp, 403)

	id, _ := connect(t, s, request{Engine: "sqlite", Path: path, AllowImport: true})
	imp.ID = id
	importStep(t, s, "commit", imp, 409)
	importStep(t, s, "preview", map[string]any{"id": id, "table": "new", "csv": "id\n1", "sql": "DROP TABLE keep"}, 400)
	preview := importStep(t, s, "preview", imp, 200)
	if preview["count"] != 4 || preview["table"] != imp.Table || !reflect.DeepEqual(preview["columns"], []string{"订单", "备注"}) {
		t.Fatalf("preview: %#v", preview)
	}
	if now, _ := os.ReadFile(path); !bytes.Equal(before, now) {
		t.Fatal("preview modified database")
	}
	imp.Token, imp.Confirm = preview["token"].(string), imp.Table
	raw, _ := json.Marshal(imp)
	if _, code, _ := s.Handle(t.Context(), "/api/import/commit", "other", raw); code != 410 {
		t.Fatal("different session accessed pending preview")
	}
	out := importStep(t, s, "commit", imp, 200)
	if out["count"] != 4 || out["table"] != imp.Table {
		t.Fatal(out)
	}
	importStep(t, s, "commit", imp, 409)
	call(t, s, "query", request{ID: id, SQL: "DROP TABLE keep"}, 400)
	call(t, s, "query", request{ID: id, SQL: "UPDATE keep SET i=0"}, 400)
	rows := call(t, s, "query", request{ID: read, SQL: `SELECT * FROM "新订单_2026" ORDER BY 订单`}, 200).(*Result).Rows
	if !reflect.DeepEqual(rows, [][]any{{"0001", "x, y"}, {"0002", "多行\n文本"}, {"0003", "'; DROP TABLE keep;--"}, {"0004", ""}}) {
		t.Fatal(rows)
	}
	imp.Token, imp.Confirm, imp.Table = "", "", "KEEP"
	importStep(t, s, "preview", imp, 409)
	if got := call(t, s, "query", request{ID: id, SQL: "SELECT i FROM keep"}, 200).(*Result); got.Rows[0][0] != int64(17) {
		t.Fatal(got)
	}
}

func TestImportRejectsDriftAndInvalidCSV(t *testing.T) {
	path := sampleDB(t)
	s := service(t)
	id, _ := connect(t, s, request{Engine: "sqlite", Path: path, AllowImport: true})
	req := importRequest{ID: id, Table: "backup", CSV: "Item\n1"}
	for _, content := range []string{"", "\x00", "i,I\n1,2", "id,,n\n1,2,3", "id\n", "id\n1,2", "c\n\"", "x); SELECT *\n1", strings.Repeat("x", importBytes+1), strings.Repeat("i\n", 10002), strings.Repeat("a,", 128) + "z\n1", strings.Repeat(",", importCells+1)} {
		bad := req
		bad.CSV = content
		importStep(t, s, "preview", bad, 400)
	}
	for _, name := range []string{"SQLITE_secret", "sqlite_master", "bad\"", "foo.bar", "SELECT 1", "foo; DROP TABLE keep;--", "1name"} {
		bad := req
		bad.Table = name
		importStep(t, s, "preview", bad, 400)
	}
	preview := func() importRequest {
		r := req
		r.Token = importStep(t, s, "preview", r, 200)["token"].(string)
		r.Confirm = r.Table
		return r
	}
	stale := preview()
	ok := preview()
	importStep(t, s, "commit", stale, 409)
	wrong := ok
	wrong.CSV += "\nnew"
	importStep(t, s, "commit", wrong, 409)
	importStep(t, s, "commit", ok, 409)
	wrong = preview()
	wrong.Table, wrong.Confirm = "bad", "bad"
	importStep(t, s, "commit", wrong, 409)
	wrong = preview()
	wrong.Confirm = ""
	importStep(t, s, "commit", wrong, 409)
	wrong = preview()
	s.mu.Lock()
	s.profiles[id].importDB.intent.expires = time.Now().Add(-time.Hour)
	s.mu.Unlock()
	importStep(t, s, "commit", wrong, 409)
	ok = preview()
	if err := os.Rename(path, path+".bak"); err != nil {
		t.Fatal(err)
	}
	data, _ := os.ReadFile(path + ".bak")
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
	importStep(t, s, "commit", ok, 409)
	if now, _ := os.ReadFile(path); !bytes.Equal(data, now) {
		t.Fatal("imported into replacement file")
	}
}

func TestImportRollbackAndConcurrentCommit(t *testing.T) {
	path := sampleDB(t)
	s := service(t)
	id, _ := connect(t, s, request{Engine: "sqlite", Path: path, AllowImport: true})
	access, err := allowSQLiteWrite(config{engine: "sqlite", path: path})
	if err != nil {
		t.Fatal(err)
	}
	// Force a bind failure on the second row, after the first INSERT succeeded.
	if err = writeNewTable(t.Context(), path, access, "backup", []string{"a"}, [][]string{{"a"}, {"a", "b"}}); err == nil {
		t.Fatal("expected invalid bind")
	}
	req := importRequest{ID: id, Table: "backup", CSV: "n\n1"}
	start := make(chan struct{})
	done := make(chan int, 2)
	req.Token = importStep(t, s, "preview", req, 200)["token"].(string)
	req.Confirm = req.Table
	raw, _ := json.Marshal(req)
	for range 2 {
		go func() {
			<-start
			_, code, _ := s.Handle(t.Context(), "/api/import/commit", "browser", raw)
			done <- code
		}()
	}
	close(start)
	first, second := <-done, <-done
	if !((first == 200 && second == 409) || (first == 409 && second == 200)) {
		t.Fatalf("unexpected status %d %d", first, second)
	}
	if got := call(t, s, "query", request{ID: id, SQL: "SELECT n FROM backup"}, 200).(*Result); !reflect.DeepEqual(got.Rows, [][]any{{"1"}}) {
		t.Fatal(got)
	}
}
