package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

const (
	bulkSelf  = "02:ED:00:00:00:AA"
	bulkPhone = "02:ED:00:00:00:BB"
	bulkTV    = "02:ED:00:00:00:CC"
)

func bulkFixture(t *testing.T) *App {
	t.Helper()
	a, err := openApp(filepath.Join(t.TempDir(), "inventory.json"))
	if err != nil {
		t.Fatal(err)
	}
	a.Devices[bulkSelf] = Device{ImportRow: ImportRow{MAC: bulkSelf, Owner: "小林", Group: "研发"}, Known: true}
	a.status[bulkSelf] = "self"
	a.Devices[bulkPhone] = Device{ImportRow: ImportRow{MAC: bulkPhone, Name: "工作手机", Owner: "小周", Group: "访客", Note: "样例"}, Known: true, First: 1, Last: 3, Imported: 2}
	a.Devices[bulkTV] = Device{ImportRow: ImportRow{MAC: bulkTV, Name: "电视", Owner: "小林", Group: "研发"}}
	a.Router.Clients[bulkPhone] = RouterClient{Node: "示例节点"}
	a.event("new", "初始记录")
	if err := a.save(); err != nil {
		t.Fatal(err)
	}
	return a
}

func TestBulkEditPartialAndIdempotent(t *testing.T) {
	a := bulkFixture(t)
	var cmd BulkEdit
	if err := json.Unmarshal([]byte(`{"macs":["02-ed-00-00-00-aa","02ed.0000.00bb","02ED000000CC"],"owner":"  小林  ","group":" 研发 ","known":false}`), &cmd); err != nil {
		t.Fatal(err)
	}
	before := a.Devices[bulkPhone]
	n, err := a.bulkEdit(cmd)
	if err != nil || n != 1 {
		t.Fatalf("changed=%d err=%v", n, err)
	}
	before.Owner, before.Group, before.Known = "小林", "研发", false
	if a.Devices[bulkPhone] != before || !a.Devices[bulkSelf].Known || a.Devices[bulkTV].Known {
		t.Fatalf("unexpected updated records: %+v", a.Devices)
	}
	if len(a.Events) != 2 || a.Events[0].Kind != "edit" || !strings.Contains(a.Events[0].Text, "1 台") || !strings.Contains(a.Events[0].Text, "待确认") {
		t.Fatalf("unexpected events: %+v", a.Events)
	}
	disk, err := openApp(a.path)
	if err != nil || !reflect.DeepEqual(disk.Ledger, a.Ledger) {
		t.Fatalf("saved state differs: %v", err)
	}
	if n, err := a.bulkEdit(cmd); err != nil || n != 0 || len(a.Events) != 2 {
		t.Fatalf("repeated patch changed data: %d %v", n, err)
	}

	var clear BulkEdit
	if err := json.Unmarshal([]byte(`{"macs":["02:ED:00:00:00:BB"],"owner":""}`), &clear); err != nil {
		t.Fatal(err)
	}
	if n, err := a.bulkEdit(clear); err != nil || n != 1 {
		t.Fatalf("clear owner: %d %v", n, err)
	}
	before.Owner = ""
	if a.Devices[bulkPhone] != before {
		t.Fatalf("other fields changed: %+v", a.Devices[bulkPhone])
	}
	blank, confirm := "", true
	if n, err := a.bulkEdit(BulkEdit{MACs: []string{bulkPhone, bulkTV}, Group: &blank, Known: &confirm}); err != nil || n != 2 {
		t.Fatalf("clear group and confirm: %d %v", n, err)
	}
	if a.Devices[bulkPhone].Group != "" || !a.Devices[bulkTV].Known || a.Devices[bulkTV].Owner != "小林" || a.Devices[bulkSelf].Group != "研发" {
		t.Fatalf("unexpected partial patch: %+v", a.Devices)
	}
}

func TestBulkEditRejectsInvalidBatch(t *testing.T) {
	a := bulkFixture(t)
	old, err := openApp(a.path)
	if err != nil {
		t.Fatal(err)
	}
	ids := []string{bulkPhone, bulkTV}
	unchanged := "小林"
	owner, long, control, badUTF8 := "工程部", strings.Repeat("字", 49), "x\x00y", string([]byte{0xff})
	for name, cmd := range map[string]BulkEdit{
		"empty selection":            {Owner: &owner},
		"no changes selected":        {MACs: ids},
		"invalid MAC":                {MACs: []string{bulkPhone, "broken"}, Owner: &owner},
		"missing device":             {MACs: []string{bulkPhone, "02:ED:00:00:00:DD"}, Owner: &owner},
		"duplicate MAC":              {MACs: []string{bulkPhone, "02-ed-00-00-00-bb"}, Owner: &owner},
		"duplicate unchanged device": {MACs: []string{bulkTV, bulkPhone, "02ed000000cc"}, Owner: &unchanged},
		"owner too long":             {MACs: ids, Owner: &long},
		"group too long":             {MACs: ids, Owner: &owner, Group: &long},
		"control character":          {MACs: ids, Group: &control},
		"invalid UTF-8":              {MACs: ids, Owner: &badUTF8},
	} {
		t.Run(name, func(t *testing.T) {
			if n, err := a.bulkEdit(cmd); err == nil || n != 0 {
				t.Fatalf("accepted invalid batch: %d %v", n, err)
			}
			if !reflect.DeepEqual(a.Ledger, old.Ledger) {
				t.Fatal("rejected patch changed in-memory records")
			}
		})
	}
	disk, err := openApp(a.path)
	if err != nil || !reflect.DeepEqual(disk.Ledger, old.Ledger) {
		t.Fatalf("rejected patch changed disk records: %v", err)
	}
}

func TestBulkEditJSONFields(t *testing.T) {
	for _, payload := range []string{
		`{"owner":"甲","owner":"乙"}`,
		`{"group":"一","Group":"二"}`,
		`{"owner":"甲","known":null}`,
		`{"known":true,"owner":null}`,
		`{"owner":"甲","group":null}`,
		`{"owner":false}`,
		`{"known":"false"}`,
		`{"owner":"甲","note":"extra"}`,
	} {
		var cmd BulkEdit
		if json.Unmarshal([]byte(payload), &cmd) == nil {
			t.Errorf("accepted ambiguous payload %s", payload)
		}
	}
}

func TestBulkEditLimit(t *testing.T) {
	a := bulkFixture(t)
	ids := make([]string, 513)
	for i := range ids {
		ids[i] = fmt.Sprintf("02:CD:00:00:%02X:%02X", i/256, i%256)
		a.Devices[ids[i]] = Device{ImportRow: ImportRow{MAC: ids[i]}}
	}
	group := strings.Repeat("测", 48)
	if n, err := a.bulkEdit(BulkEdit{MACs: ids, Group: &group}); err == nil || n != 0 || len(a.Events) != 1 {
		t.Fatalf("accepted 513: %d %v", n, err)
	}
	if n, err := a.bulkEdit(BulkEdit{MACs: ids[:512], Group: &group}); err != nil || n != 512 || len(a.Events) != 2 {
		t.Fatalf("failed at 512: %d %v", n, err)
	}
	if a.Devices[ids[512]].Group != "" || a.Devices[ids[511]].Group != group {
		t.Fatal("wrong boundary record")
	}
}

func TestBulkEditRollbackOnSaveError(t *testing.T) {
	a := bulkFixture(t)
	for i := 1; i < 500; i++ {
		a.event("edit", fmt.Sprint(i))
	}
	if err := a.save(); err != nil {
		t.Fatal(err)
	}
	original := a.path
	a.path = filepath.Join(filepath.Dir(original), "cannot-replace-directory")
	if err := os.Mkdir(a.path, 0700); err != nil {
		t.Fatal(err)
	}
	owner := "新的归属"
	if n, err := a.bulkEdit(BulkEdit{MACs: []string{bulkSelf, bulkPhone, bulkTV}, Owner: &owner}); err == nil || n != 0 {
		t.Fatalf("save unexpectedly succeeded: %d %v", n, err)
	}
	disk, err := openApp(original)
	if err != nil || !reflect.DeepEqual(disk.Ledger, a.Ledger) {
		t.Fatalf("devices or truncated event history not restored: %v", err)
	}
}
