package git

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"testing"
	"time"
)

func (f *fixture) stagePlan(path, group string) object {
	f.t.Helper()
	plan := f.call("prepare", object{"path": path, "group": group}, 200)
	plan["confirm"] = true
	return plan
}
func (f *fixture) stage(path, group string) {
	f.t.Helper()
	result := f.call("stage", f.stagePlan(path, group), 200)
	equal(f.t, result, object{"updated": true})
}

func TestStageRequiresSessionAndOneUse(t *testing.T) {
	f := newFixture(t, false)
	f.write("a", "new")
	for _, setting := range []string{"", "true", "0"} {
		t.Setenv("GITDESK_ALLOW_STAGE", setting)
		f.s = New()
		equal(t, f.overview()["allowStage"], false)
		f.call("prepare", object{"path": "a", "group": "untracked"}, 405)
		f.call("stage", nil, 405)
		f.s.Close()
	}
	t.Setenv("GITDESK_ALLOW_STAGE", "1")
	f.s = New()
	t.Cleanup(f.s.Close)
	f.request("prepare", "", object{"path": "a", "group": "untracked"}, 405)
	plan := f.stagePlan("a", "untracked")
	equal(t, plan["sample"], "new")
	equal(t, plan["bytes"], float64(3))
	for key, v := range (object{"path": "b", "group": "staged", "confirm": false, "token": "x"}) {
		old := plan[key]
		plan[key] = v
		f.call("stage", plan, 409)
		plan[key] = old
	}
	f.request("stage", "another", plan, 409)
	equal(t, f.git("ls-files"), "")
	f.call("stage", plan, 200)
	f.call("stage", plan, 409)
	equal(t, f.git("show", ":a"), f.read("a"))
	f.stage("a", "staged")
	equal(t, f.git("ls-files"), "")
	equal(t, f.read("a"), "new")
}

func TestStageLiteralPathAndPreserveOtherIndexEntries(t *testing.T) {
	f := newFixture(t, true)
	f.write("x[1].txt", "before")
	f.write("x1.txt", "preserved")
	f.write("-test 空格", "test")
	f.commit("init")
	f.write("x1.txt", "another staged file")
	f.git("add", "x1.txt")
	f.write("x1.txt", "another worktree edit")
	f.write("x[1].txt", "after")
	f.stage("x[1].txt", "work")
	equal(t, f.git("show", ":x[1].txt"), "after")
	f.stage("x[1].txt", "staged")
	equal(t, f.git("show", ":x[1].txt"), "before")
	equal(t, f.read("x[1].txt"), "after")
	equal(t, f.git("show", ":x1.txt"), "another staged file")
	equal(t, f.read("x1.txt"), "another worktree edit")
	if err := os.Remove(filepath.Join(f.dir, "-test 空格")); err != nil {
		t.Fatal(err)
	}
	f.stage("-test 空格", "work")
	equal(t, f.git("ls-files", "--", "-test 空格"), "")
	f.stage("-test 空格", "staged")
	equal(t, f.git("show", ":-test 空格"), "test")
	if _, err := os.Stat(filepath.Join(f.dir, "-test 空格")); !errors.Is(err, os.ErrNotExist) {
		t.Fatal(err)
	}
}

func TestStageRejectsLinksNestedRootsFilters(t *testing.T) {
	f := newFixture(t, true)
	if err := os.Mkdir(filepath.Join(f.dir, "folder"), 0700); err != nil {
		t.Fatal(err)
	}
	f.write("folder/item", "safe")
	f.write("a", "aa")
	prepare := func(path string, status int) {
		t.Helper()
		f.call("prepare", object{"path": path, "group": "untracked"}, status)
	}
	for _, path := range []string{".", "..", "folder/", "a/..", "../a", f.dir, ".git/config", "a\x00", "./a", "f\\a", "a:"} {
		prepare(path, 400)
	}
	prepare("folder", 409)
	if runtime.GOOS != "windows" {
		if err := os.Symlink(filepath.Join(f.dir, "folder"), filepath.Join(f.dir, "jump")); err != nil {
			t.Fatal(err)
		}
		prepare("jump/item", 409)
	}
	if err := os.Link(filepath.Join(f.dir, "a"), filepath.Join(f.dir, "copy")); err != nil {
		t.Fatal(err)
	}
	prepare("a", 409)
	if err := os.Remove(filepath.Join(f.dir, "copy")); err != nil {
		t.Fatal(err)
	}
	f.git("init", "-q", "folder")
	prepare("folder/item", 409)
	f.write(".gitattributes", "a filter=demo\n")
	f.git("config", "filter.demo.clean", "echo bad > executed")
	prepare("a", 409)
	if err := os.WriteFile(filepath.Join(f.dir, ".git/hooks/post-index-change"), []byte("#!/bin/sh\necho bad > executed\n"), 0700); err != nil {
		t.Fatal(err)
	}
	f.write("b", "bb")
	f.stage("b", "untracked")
	equal(t, f.git("ls-files"), "b")
	if _, err := os.Stat(filepath.Join(f.dir, "executed")); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("external process executed")
	}
}

func TestStageRejectsStalePlansAndForeignLock(t *testing.T) {
	f := newFixture(t, true)
	f.write("a", "one")
	f.commit("initial")
	f.write("a", "two")
	f.call("prepare", object{"path": "a", "group": "work", "expectedDiff": "old diff"}, 409)
	f.call("prepare", object{"path": "a", "group": "work", "branch": "different-head"}, 409)
	expired := f.stagePlan("a", "work")
	key := expired["token"].(string)
	old := f.s.tickets[key]
	old.expires = time.Now().Add(-time.Minute)
	f.s.tickets[key] = old
	f.call("stage", expired, 409)
	for _, update := range []func(){
		func() { f.write("a", "three") },
		func() { f.write("b", "b"); f.git("add", "b") },
		func() { f.git("branch", "-m", "renamed") },
		func() { f.write(".git/index.lock", "other process") },
	} {
		plan := f.stagePlan("a", "work")
		update()
		f.call("stage", plan, 409)
		equal(t, f.git("show", ":a"), "one")
	}
	equal(t, f.read(".git/index.lock"), "other process")
}

func TestStageConcurrentConfirmation(t *testing.T) {
	f := newFixture(t, true)
	f.write("x", "same")
	request := f.raw(f.stagePlan("x", "untracked"))
	done := make(chan int, 2)
	for i := 0; i < 2; i++ {
		go func() {
			_, status, _ := f.s.Handle(t.Context(), "/api/git/stage", "browser", request)
			done <- status
		}()
	}
	status := []int{<-done, <-done}
	sort.Ints(status)
	equal(t, status, []int{200, 409})
	equal(t, f.git("show", ":x"), "same")
}
