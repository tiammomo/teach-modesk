package data

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/go-sql-driver/mysql"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/ncruces/go-sqlite3"
)

func service(t *testing.T) *Service {
	t.Helper()
	s := New()
	t.Cleanup(s.Close)
	return s
}

func call(t *testing.T, s *Service, path string, r request, status int) any {
	t.Helper()
	data, err := json.Marshal(r)
	if err != nil {
		t.Fatal(err)
	}
	out, got, err := s.Handle(t.Context(), "/api/"+path, "browser", data)
	if got != status || ((got >= 400) != (err != nil)) {
		t.Fatalf("POST %s got %d, want %d (%v)", path, got, status, err)
	}
	if err != nil {
		return err.Error()
	}
	return out
}
func connect(t *testing.T, s *Service, r request) (string, []*table) {
	t.Helper()
	out := call(t, s, "connect", r, 200).(map[string]any)
	return out["id"].(string), out["schema"].([]*table)
}
func getTable(t *testing.T, schema []*table, name string) *table {
	t.Helper()
	for _, table := range schema {
		if table.Name == name {
			return table
		}
	}
	t.Fatalf("missing table %s", name)
	return nil
}

func TestReadOnly(t *testing.T) {
	for _, valid := range []string{
		"SELECT 1", "SELECT 'drop; delete' AS \"set\"", "/* note */ WITH t AS (SELECT 1) SELECT * FROM t",
		"SELECT 'd''Artagnan'", "SELECT REPLACE ('abc','a','d'),replace('abc','x','0')",
		"-- 订单\nSELECT * FROM `orders`", "SELECT a as \"a\"\"b\" FROM \"items\"",
	} {
		got, err := readStatement(" " + valid + "; -- done")
		if err != nil || got != valid {
			t.Errorf("valid query %q => %q %v", valid, got, err)
		}
	}
	for _, invalid := range []string{
		"", "SELECT 1; DROP TABLE t", "UPDATE x SET n=1", "DELETE FROM x",
		"WITH c AS (DELETE FROM t RETURNING *) SELECT * FROM c", "SELECT 1; SELECT 2",
		"WITH t AS (SELECT 1) REPLACE \"t\"(id) SELECT * FROM t", "SELECT * INTO t FROM x",
		"SELECT * FROM y FOR UPDATE", "PRAGMA query_only=OFF", "SELECT load_extension('x')",
		"SELECT nextval(1)", "SELECT 1 /*! comment */", "SELECT '", "SELECT 1 --comment",
		"/*outer /*nested*/ */SELECT 1", "SELECT 'a\\n'", "SELECT a:=1", "EXPLAIN ANALYZE SELECT 1",
		"SELECT pg_sleep(1)", "SELECT 1\x00", "SELECT " + strings.Repeat("1", 32001),
	} {
		if _, err := readStatement(invalid); err == nil {
			t.Errorf("accepted %.80q", invalid)
		}
	}
}

func TestDemo(t *testing.T) {
	s := service(t)
	id, schema := connect(t, s, request{Engine: "demo"})
	orders := getTable(t, schema, "orders")
	if len(schema) != 8 || len(orders.ForeignKeys) != 2 || !orders.Columns[0].PK || len(orders.Indexes) != 1 || !orders.Indexes[0].Unique {
		t.Fatalf("orders=%+v", orders)
	}
	count := 0
	for _, table := range schema {
		count += len(table.ForeignKeys)
	}
	if count != 5 {
		t.Fatalf("found %d foreign keys", count)
	}
	if next := call(t, s, "schema", request{ID: id}, 200).(map[string]any)["schema"]; !reflect.DeepEqual(next, schema) {
		t.Error("refresh lost metadata")
	}
	q := request{ID: id, SQL: `SELECT order_no,c.name,c.city,o.amount FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.amount>=100 ORDER BY created_at DESC`}
	out := call(t, s, "query", q, 200).(*Result)
	if out.Truncated || len(out.Rows) != 90 || !reflect.DeepEqual(out.Rows[0], []any{"MO20261208108", "林知夏", "杭州", float64(599)}) {
		t.Fatalf("order row: %v, total=%d", out.Rows[0], len(out.Rows))
	}
	plan := call(t, s, "plan", q, 200).(*Result)
	if len(plan.Rows) != 3 || !strings.Contains(fmt.Sprint(plan.Rows), "INTEGER PRIMARY KEY") {
		t.Errorf("plan: %v", plan.Rows)
	}
	q.SQL = "SELECT product,units,revenue FROM product_sales ORDER BY units DESC"
	if products := call(t, s, "query", q, 200).(*Result); len(products.Rows) != 9 {
		t.Fatal("expected 9 products")
	}
	q.SQL = "SELECT abs(-9223372036854775808)"
	if row := call(t, s, "plan", q, 200).(*Result).Rows[0]; !strings.Contains(fmt.Sprint(row), "CONSTANT ROW") {
		t.Fatal(row)
	}
	if msg := call(t, s, "query", q, 400).(string); !strings.Contains(msg, "overflow") {
		t.Fatal(msg)
	}
	q.SQL = "DELETE FROM orders"
	call(t, s, "query", q, 400)
	call(t, s, "plan", q, 400)
}

func TestReadOnlySQLiteFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "本地 data#.db")
	db, err := sqlite3.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	err = db.Exec(`
 CREATE TABLE "Store""Room" (site TEXT,region TEXT,PRIMARY KEY(region,site));
 CREATE TABLE items (a TEXT, b TEXT,FOREIGN KEY(a,b) REFERENCES "store""room");
 CREATE TABLE tree (id INTEGER PRIMARY KEY,parent INTEGER REFERENCES TREE(ID));
 CREATE TABLE unresolved (id INTEGER REFERENCES missing(id));
 CREATE INDEX item_idx ON items(lower(b),a) WHERE a IS NOT NULL;
 CREATE TABLE sample(i INTEGER PRIMARY KEY,v BLOB);
 INSERT INTO sample VALUES(9223372036854775807,X'ff');`)
	if closeErr := db.Close(); closeErr != nil || err != nil {
		t.Fatal(err, closeErr)
	}
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	s := service(t)
	id, schema := connect(t, s, request{Engine: "sqlite", Path: path})
	items := getTable(t, schema, "items")
	if len(items.ForeignKeys) != 1 || !reflect.DeepEqual(items.ForeignKeys[0].TargetColumns, []string{"region", "site"}) || items.ForeignKeys[0].Target.Name != "Store\"Room" {
		t.Fatalf("%+v", items)
	}
	if len(items.Indexes) != 1 || !items.Indexes[0].Partial || items.Indexes[0].Columns[0] != nil {
		t.Fatalf("%+v", items.Indexes)
	}
	if !getTable(t, schema, "unresolved").MetadataIncomplete || getTable(t, schema, "tree").ForeignKeys[0].Target.Name != "tree" {
		t.Fatal("missing or guessed relation")
	}
	q := request{ID: id, SQL: "SELECT i,v,NULL AS i FROM sample"}
	out := call(t, s, "query", q, 200).(*Result)
	if !reflect.DeepEqual(out.Columns, []string{"i", "v", "i"}) || !reflect.DeepEqual(out.Rows[0], []any{"9223372036854775807", "[二进制 · 1 字节]", nil}) {
		t.Fatalf("%+v", out)
	}
	q.SQL = "UPDATE sample SET i=2"
	call(t, s, "query", q, 400)
	if _, _, err = execute(t.Context(), config{engine: "sqlite", path: path}, "DELETE FROM sample"); err == nil {
		t.Fatal("database should reject writes even without parser")
	}
	after, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(before, after) {
		t.Fatal("database was modified", err)
	}
}

func TestConnectionOwnership(t *testing.T) {
	s := service(t)
	id, _ := connect(t, s, request{Engine: "demo"})
	body, _ := json.Marshal(request{ID: id, SQL: "SELECT 1"})
	for _, name := range []string{"query", "schema", "plan", "disconnect"} {
		if _, status, _ := s.Handle(t.Context(), "/api/"+name, "other", body); status != 410 {
			t.Errorf("session leak: %s", name)
		}
	}
	call(t, s, "disconnect", request{ID: id}, 200)
	call(t, s, "schema", request{ID: id}, 410)
	id, _ = connect(t, s, request{Engine: "demo"})
	s.mu.Lock()
	s.profiles[id].seen = time.Now().Add(-idleLimit)
	s.mu.Unlock()
	call(t, s, "query", request{ID: id, SQL: "SELECT 1"}, 410)
	if _, status, _ := s.Handle(t.Context(), "/api/unknown", "browser", body); status != 0 {
		t.Fatalf("unknown route %d", status)
	}
	s.Close()
	call(t, s, "connect", request{Engine: "demo"}, 499)
}

func TestBoundedQueries(t *testing.T) {
	s := service(t)
	id, _ := connect(t, s, request{Engine: "demo"})
	q := request{ID: id, SQL: "SELECT a.id FROM orders a JOIN orders b"}
	out := call(t, s, "query", q, 200).(*Result)
	if !out.Truncated || len(out.Rows) != 500 {
		t.Fatal(len(out.Rows), out.Truncated)
	}
	q.SQL = "SELECT printf('%10000s','') FROM orders a JOIN orders b"
	out = call(t, s, "query", q, 200).(*Result)
	if !out.Truncated || len(out.Rows) >= 500 {
		t.Fatal("response size cap")
	}
	q.SQL = "SELECT printf('%2200000s','')"
	call(t, s, "query", q, 400)
	q.SQL = "SELECT " + strings.Repeat("1,", 128) + "1"
	if msg := call(t, s, "query", q, 400).(string); !strings.Contains(msg, "128") {
		t.Fatal(msg)
	}
	for range maxJobs {
		s.slots <- struct{}{}
	}
	call(t, s, "schema", q, 429)
	for range maxJobs {
		<-s.slots
	}
}

func TestAbortStopsActiveSQLite(t *testing.T) {
	for _, stop := range []string{"request", "disconnect", "shutdown", "timeout"} {
		t.Run(stop, func(t *testing.T) {
			s := service(t)
			id, _ := connect(t, s, request{Engine: "demo"})
			body, _ := json.Marshal(request{ID: id, SQL: `WITH RECURSIVE counter(n) AS (SELECT 0 UNION ALL SELECT n+1 FROM counter) SELECT MAX(n) FROM counter`})
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			if stop == "timeout" {
				timed, done := context.WithTimeout(ctx, 120*time.Millisecond)
				defer done()
				ctx = timed
			}
			completed := make(chan int, 1)
			go func() { _, status, _ := s.Handle(ctx, "/api/query", "browser", body); completed <- status }()
			until := time.Now().Add(time.Second)
			for len(s.slots) == 0 && time.Now().Before(until) {
				time.Sleep(time.Millisecond)
			}
			if len(s.slots) == 0 {
				t.Fatal("not running")
			}
			time.Sleep(8 * time.Millisecond)
			want := 499
			switch stop {
			case "request":
				cancel()
			case "shutdown":
				s.Close()
			case "disconnect":
				call(t, s, "disconnect", request{ID: id}, 200)
			case "timeout":
				want = 504
			}
			select {
			case status := <-completed:
				if status != want || len(s.slots) != 0 {
					t.Fatalf("status=%d jobs=%d", status, len(s.slots))
				}
			case <-time.After(2 * time.Second):
				t.Fatal("running worker did not stop")
			}
			if stop == "request" {
				call(t, s, "query", request{ID: id, SQL: "SELECT 1"}, 200)
			}
		})
	}
}

func TestCredentials(t *testing.T) {
	s := service(t)
	for _, r := range []request{{Engine: "other"}, {Engine: "sqlite", Path: "relative.db"}, {Engine: "mysql", Host: "invalid host", Port: 3306}, {Engine: "postgres", Host: "localhost", Port: 70000}, {Engine: "postgres", Host: "localhost", Port: 5432, User: "reader", Database: "test"}} {
		call(t, s, "connect", r, 400)
	}
	c := request{Engine: "mysql", Host: "localhost", Port: 3306, User: "reader", Database: "test", Password: "not-logged"}
	for _, ca := range []string{"malformed-cert", "-----BEGIN PRIVATE KEY-----\nxxxx\n-----END PRIVATE KEY-----", strings.Repeat("x", 65537)} {
		c.CA = ca
		msg := call(t, s, "connect", c, 400).(string)
		if strings.Contains(msg, ca) || !strings.Contains(msg, "CA") {
			t.Fatal("unsafe CA error")
		}
	}
	c.CA = ""
	cfg, err := configFor(c)
	if err != nil || cfg.tls == nil || cfg.tls.ServerName != c.Host || cfg.tls.InsecureSkipVerify {
		t.Fatal("TLS is required by default")
	}
	for _, e := range []error{errors.New(c.Password), &pgconn.PgError{Message: c.Password}, &mysql.MySQLError{Message: c.Password}} {
		if strings.Contains(safeError(cfg, e).Error(), c.Password) {
			t.Fatal("exposed credential")
		}
	}
}

func TestCatalogVisibility(t *testing.T) {
	tables, err := readSchema(t.Context(), "postgres", func(stmt string, out *collector) error {
		var rows [][]any
		switch stmt {
		case postgresCatalog.columns:
			rows = [][]any{
				{"a", "parent", "table", "id", "integer", true},
				{"b", "parent", "table", "id", "integer", true},
				{"a", "child", "table", "reference", "integer", false},
			}
		case postgresCatalog.foreignKeys:
			rows = [][]any{
				{"a", "child", "good", 1, "reference", "b", "parent", "id"},
				{"a", "child", "hidden", 1, "reference", "c", "parent", "id"},
				{"a", "child", "partial", 1, "reference", "a", "parent", "id"},
				{"a", "child", "partial", 2, "private", "a", "parent", "private"},
			}
		case postgresCatalog.indexes:
			return out.begin([]string{"unexpected"})
		default:
			t.Fatal("unsupported metadata query")
		}
		if err := out.begin(make([]string, len(rows[0]))); err != nil {
			return err
		}
		for _, row := range rows {
			if _, err := out.push(row); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil || len(tables) != 3 {
		t.Fatal("missing visible tables", err)
	}
	child := getTable(t, tables, "child")
	if !child.MetadataIncomplete || len(child.ForeignKeys) != 1 || child.ForeignKeys[0].Target.Namespace != "b" {
		t.Fatalf("invisible or partial relation used: %+v", child)
	}
	if !tables[0].MetadataIncomplete || len(tables[0].Indexes) != 0 {
		t.Fatal("invalid index response should be omitted")
	}
}

func TestProfileAdmission(t *testing.T) {
	s := service(t)
	s.mu.Lock()
	for i := range maxProfiles {
		life, cancel := context.WithCancel(s.lifetime)
		s.profiles[fmt.Sprint(i)] = &profile{owner: "browser", seen: time.Now(), lifetime: life, cancel: cancel}
	}
	expired := s.profiles["0"]
	s.mu.Unlock()
	call(t, s, "connect", request{Engine: "demo"}, 429)
	s.mu.Lock()
	expired.seen = time.Now().Add(-idleLimit)
	s.mu.Unlock()
	connect(t, s, request{Engine: "demo"})
	if expired.lifetime.Err() == nil {
		t.Error("expired profile still live")
	}
}

const connectTicket = "4198c29d-c921-438a-b4ea-07bc77715460"

func TestConnectionTicketOwnershipAndCleanup(t *testing.T) {
	s := service(t)
	r := request{Engine: "demo", Ticket: connectTicket}
	id, _ := connect(t, s, r)
	if len(id) != 32 || id == connectTicket {
		t.Fatal("ticket substituted for server handle")
	}
	call(t, s, "connect", r, 409)
	call(t, s, "query", request{Ticket: connectTicket, SQL: "SELECT 1"}, 400)
	call(t, s, "disconnect", request{ID: id, Ticket: connectTicket}, 400)
	closeTicket := request{Ticket: connectTicket}
	release, _ := json.Marshal(closeTicket)
	if _, status, _ := s.Handle(t.Context(), "/api/disconnect", "other", release); status != 410 {
		t.Fatal("ticket crossed sessions", status)
	}
	// The same client-generated value is independent across browser sessions.
	body, _ := json.Marshal(r)
	other, status, err := s.Handle(t.Context(), "/api/connect", "other", body)
	if status != 200 || err != nil || other.(map[string]any)["id"] == id {
		t.Fatal(status, err)
	}
	call(t, s, "disconnect", closeTicket, 200)
	call(t, s, "disconnect", closeTicket, 410)
	call(t, s, "query", request{ID: id, SQL: "SELECT 1"}, 410)
	if _, status, _ := s.Handle(t.Context(), "/api/disconnect", "other", release); status != 200 {
		t.Fatal("other connection lost", status)
	}
	// A failed connect, normal disconnect and expiry all release their ticket.
	call(t, s, "connect", request{Engine: "unknown", Ticket: connectTicket}, 400)
	id, _ = connect(t, s, r)
	call(t, s, "query", request{ID: id, SQL: "SELECT 1"}, 200)
	call(t, s, "disconnect", request{ID: id}, 200)
	id, _ = connect(t, s, r)
	s.mu.Lock()
	s.profiles[id].seen = time.Now().Add(-idleLimit)
	s.mu.Unlock()
	call(t, s, "disconnect", closeTicket, 410)
	connect(t, s, r)
	call(t, s, "disconnect", closeTicket, 200)
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.profiles) != 0 {
		t.Fatal("stale profiles after disconnect")
	}
}

func TestMalformedConnectionTickets(t *testing.T) {
	s := service(t)
	for _, ticket := range []string{" ", connectTicket + "x", strings.ToUpper(connectTicket), strings.ReplaceAll(connectTicket, "-", ""), strings.Replace(connectTicket, "-438a-", "-338a-", 1), strings.Replace(connectTicket, "-b4ea-", "-04ea-", 1)} {
		call(t, s, "connect", request{Engine: "demo", Ticket: ticket}, 400)
		call(t, s, "disconnect", request{Ticket: ticket}, 400)
	}
	for _, body := range []string{`{"engine":"demo","ticket":17}`, `{"engine":"demo","ticket":[]}`} {
		if _, code, _ := s.Handle(t.Context(), "/api/connect", "browser", []byte(body)); code != 400 {
			t.Fatal("accepted malformed ticket", code)
		}
	}
}

func TestDisconnectTicketWhileConnecting(t *testing.T) {
	// Hold a fresh loopback socket before its startup response. No real server,
	// credentials or schema are involved.
	ln, err := net.ListenTCP("tcp4", &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	s := service(t)
	off := false
	r := request{Engine: "postgres", Host: "127.0.0.1", Port: ln.Addr().(*net.TCPAddr).Port, User: "reader", Password: "unused", Database: "test", TLS: &off, Ticket: connectTicket}
	body, _ := json.Marshal(r)
	completed := make(chan int, 1)
	go func() { _, status, _ := s.Handle(t.Context(), "/api/connect", "browser", body); completed <- status }()
	if err := ln.SetDeadline(time.Now().Add(3 * time.Second)); err != nil {
		t.Fatal(err)
	}
	conn, err := ln.Accept()
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	call(t, s, "connect", r, 409)
	release := request{Ticket: connectTicket}
	foreign, _ := json.Marshal(release)
	if _, status, _ := s.Handle(t.Context(), "/api/disconnect", "other", foreign); status != 410 {
		t.Fatal("canceled another session", status)
	}
	call(t, s, "disconnect", release, 200)
	select {
	case status := <-completed:
		if status != 499 || len(s.slots) != 0 {
			t.Fatalf("connect status=%d slots=%d", status, len(s.slots))
		}
	case <-time.After(2 * time.Second):
		t.Fatal("cancellation did not stop active connect")
	}
	call(t, s, "disconnect", release, 410)
	connect(t, s, request{Engine: "demo", Ticket: connectTicket})
	call(t, s, "disconnect", release, 200)
}
