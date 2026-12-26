package git

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"testing"
)

type fixture struct {
	t   *testing.T
	s   *Service
	dir string
}

func newFixture(t *testing.T, stage bool) *fixture {
	t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("Git CLI required")
	}
	t.Setenv("GITDESK_ALLOW_STAGE", map[bool]string{true: "1", false: "0"}[stage])
	repo := &fixture{t: t, s: New(), dir: filepath.Join(t.TempDir(), "demo 临时")}
	if err := os.Mkdir(repo.dir, 0700); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(repo.s.Close)
	repo.git("init", "-q", "--initial-branch=main")
	repo.git("config", "user.name", "Demo")
	repo.git("config", "user.email", "demo@example.invalid")
	repo.git("config", "commit.gpgsign", "false")
	repo.git("config", "core.autocrlf", "false")
	return repo
}
func (f *fixture) exec(args ...string) *exec.Cmd {
	cmd := exec.CommandContext(f.t.Context(), "git", args...)
	cmd.Dir = f.dir
	cmd.Env = []string{"PATH=" + os.Getenv("PATH"), "LC_ALL=C", "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL=" + os.DevNull, "GIT_ALLOW_PROTOCOL="}
	return cmd
}
func (f *fixture) git(args ...string) string {
	f.t.Helper()
	out, err := f.exec(args...).CombinedOutput()
	if err != nil {
		f.t.Fatalf("git %q: %v %s", args, err, out)
	}
	return strings.TrimSuffix(string(out), "\n")
}
func (f *fixture) write(name, text string) {
	f.t.Helper()
	if err := os.WriteFile(filepath.Join(f.dir, name), []byte(text), 0600); err != nil {
		f.t.Fatal(err)
	}
}
func (f *fixture) read(name string) string {
	f.t.Helper()
	content, err := os.ReadFile(filepath.Join(f.dir, name))
	if err != nil {
		f.t.Fatal(err)
	}
	return string(content)
}
func (f *fixture) commit(message string) string {
	f.t.Helper()
	f.git("add", ".")
	f.git("commit", "-qm", message)
	return f.git("rev-parse", "HEAD")
}
func (f *fixture) raw(input object) []byte {
	f.t.Helper()
	body := object{"repo": f.dir}
	for k, v := range input {
		body[k] = v
	}
	b, err := json.Marshal(body)
	if err != nil {
		f.t.Fatal(err)
	}
	return b
}
func (f *fixture) request(route, session string, input object, want int) object {
	f.t.Helper()
	result, code, err := f.s.Handle(f.t.Context(), "/api/git/"+route, session, f.raw(input))
	if code != want || (err == nil) != (code < 400) {
		f.t.Fatalf("%s %v expected %d, got %d %v", route, input, want, code, err)
	}
	if err != nil && strings.Contains(err.Error(), f.dir) {
		f.t.Fatal("path in error", err)
	}
	if code != 200 {
		if result != nil {
			f.t.Fatal("failure contains unexpected payload")
		}
		return nil
	}
	var output object
	raw, err := json.Marshal(result)
	if err != nil {
		f.t.Fatal(err)
	}
	if err = json.Unmarshal(raw, &output); err != nil {
		f.t.Fatal(err)
	}
	return output
}
func (f *fixture) call(route string, input object, want int) object {
	f.t.Helper()
	return f.request(route, "browser", input, want)
}
func (f *fixture) overview() object {
	f.t.Helper()
	return f.call("overview", nil, 200)
}
func equal(t *testing.T, got, want any) {
	t.Helper()
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %#v; want %#v", got, want)
	}
}

func TestEmptyAndRootCommit(t *testing.T) {
	f := newFixture(t, false)
	empty := f.overview()
	for _, key := range []string{"commits", "refs", "changes"} {
		equal(t, empty[key], []any{})
	}
	equal(t, empty["branch"], "main")
	equal(t, empty["tip"], "")
	path := "-支付 明细.txt"
	equal(t, f.call("file-log", object{"path": path}, 200)["items"], []any{})
	f.write(path, "首次写入\n")
	f.git("add", "--", path)
	equal(t, f.overview()["changes"], []any{object{"path": path, "group": "staged", "status": "A"}})
	oid := f.commit("first")
	equal(t, f.call("files", object{"oid": oid}, 200)["files"], []any{object{"path": path, "group": "commit", "status": "A"}})
	diff := f.call("patch", object{"oid": oid, "path": path, "group": "commit"}, 200)["diff"].(string)
	if !strings.Contains(diff, "+首次写入") {
		t.Fatal(diff)
	}
	equal(t, f.overview()["commits"].([]any)[0].(object)["parents"], []any{})
	f.git("checkout", "--detach", "-q")
	equal(t, f.overview()["branch"], "分离头指针")
}

func TestHistoryRefsAndFirstParent(t *testing.T) {
	f := newFixture(t, false)
	f.write("a", "one\n")
	f.commit("初始")
	f.git("tag", "-a", "v1", "-m", "version")
	f.git("checkout", "-qb", "topic")
	f.write("b", "two\n")
	f.commit("物流")
	f.git("checkout", "-q", "main")
	f.write("a", "three\n")
	f.commit("支付")
	f.git("merge", "--no-ff", "topic", "-m", "merge")
	f.write("a", "four\n")
	f.git("add", "--", "a")
	f.write("a", "five\n")
	before := f.read(".git/index")
	first := f.overview()
	commits := first["commits"].([]any)
	equal(t, len(commits), 4)
	equal(t, len(commits[0].(object)["parents"].([]any)), 2)
	equal(t, len(f.call("overview", object{"ref": "refs/tags/v1"}, 200)["commits"].([]any)), 1)
	items := f.call("overview", object{"ref": "refs/heads/topic"}, 200)["commits"].([]any)
	equal(t, items[0].(object)["subject"], "物流")
	equal(t, items[1].(object)["subject"], "初始")
	equal(t, f.call("files", object{"oid": first["tip"]}, 200)["files"], []any{object{"path": "b", "group": "commit", "status": "A"}})
	equal(t, first["changes"], []any{object{"group": "staged", "path": "a", "status": "M"}, object{"group": "work", "path": "a", "status": "M"}})
	for group, expected := range map[string]string{"staged": "-three\n+four", "work": "-four\n+five"} {
		diff := f.call("patch", object{"group": group, "path": "a"}, 200)["diff"].(string)
		if !strings.Contains(diff, expected) {
			t.Fatal(diff)
		}
	}
	equal(t, f.read(".git/index"), before)
	equal(t, f.git("branch", "--show-current"), "main")
}

func TestConflictStages(t *testing.T) {
	f := newFixture(t, false)
	f.write("file", "start\n")
	f.commit("init")
	f.git("checkout", "-qb", "topic")
	f.write("file", "theirs\n")
	f.commit("topic")
	f.git("checkout", "-q", "main")
	f.write("file", "ours\n")
	f.commit("main")
	if err := f.exec("merge", "topic").Run(); err == nil {
		t.Fatal("expected conflict")
	}
	change := object{"group": "conflict", "status": "U", "path": "file"}
	equal(t, f.overview()["changes"], []any{change})
	if !strings.Contains(f.call("patch", change, 200)["diff"].(string), "<<<<<<< HEAD") {
		t.Fatal("missing conflict markers")
	}
	equal(t, f.call("conflict", change, 200), object{"ours": "ours\n", "theirs": "theirs\n"})
	f.call("conflict", object{"path": "missing"}, 400)
	f.git("add", "file")
	f.call("conflict", change, 400)
}

func TestCompare(t *testing.T) {
	f := newFixture(t, false)
	path := "a\tb.ts"
	if runtime.GOOS == "windows" {
		path = "a b.ts"
	}
	f.write(path, "one\n")
	base := f.commit("before")
	f.write(path, "two\nthree\n")
	f.write("binary", string([]byte{0, 1, 2}))
	oid := f.commit("after")
	report := f.call("compare", object{"base": base, "oid": oid}, 200)
	for key, count := range map[string]float64{"total": 2, "added": 2, "removed": 1, "binary": 1} {
		equal(t, report[key], count)
	}
	equal(t, report["files"].([]any)[0], object{"path": path, "status": "M", "group": "compare", "added": float64(2), "removed": float64(1)})
	if !strings.Contains(f.call("patch", object{"base": base, "oid": oid, "path": path, "group": "compare"}, 200)["diff"].(string), "+three") {
		t.Fatal("patch")
	}
	if !strings.Contains(f.call("compare", object{"base": oid, "oid": base, "download": true}, 200)["diff"].(string), "-three") {
		t.Fatal("missing reverse diff")
	}
	equal(t, f.call("compare", object{"base": oid, "oid": oid}, 200)["files"], []any{})
	f.call("compare", object{"base": base, "oid": "--output=x"}, 400)
}

func TestFollowRenameAndBlame(t *testing.T) {
	f := newFixture(t, false)
	path := "-订单 [1].ts"
	f.write("old.ts", "first\nsecond\nthird")
	first := f.commit("init")
	f.git("mv", "--", "old.ts", path)
	f.commit("rename")
	f.git("config", "user.name", "Author Two")
	f.write(path, "first\ntwo\nthird")
	last := f.commit("edit")
	f.write("extra.txt", "x")
	f.commit("unrelated")
	f.write(path, "local\n")
	log := f.call("file-log", object{"path": path}, 200)["items"].([]any)
	equal(t, len(log), 4)
	for i, status := range []string{"=", "M", "R", "A"} {
		equal(t, log[i].(object)["status"], status)
	}
	equal(t, log[2].(object)["from"], "old.ts")
	equal(t, log[3].(object)["path"], "old.ts")
	revision := f.call("file-revision", object{"path": path, "oid": last}, 200)
	equal(t, revision["text"], "first\ntwo\nthird")
	origins := revision["origins"].([]any)
	equal(t, len(origins), 3)
	for i, hash := range []string{first, last, first} {
		equal(t, origins[i].(object), object{"hash": hash, "line": float64(i + 1)})
	}
	commits := revision["commits"].(object)
	equal(t, commits[last].(object)["author"], "Author Two")
	equal(t, commits[first].(object)["path"], "old.ts")
	equal(t, f.call("file-revision", object{"path": path, "oid": first}, 200), object{"missing": true})
	f.git("rm", "-qf", "--", path)
	f.commit("removed")
	equal(t, f.call("file-log", object{"path": path}, 200)["items"].([]any)[0].(object)["status"], "D")
}

func TestReadLimitsAndExternalDrivers(t *testing.T) {
	f := newFixture(t, false)
	f.write("normal", "ok\n")
	f.write("oversize", strings.Repeat("a", blobLimit+1))
	f.write("lines", strings.Repeat("a\n", 2501))
	f.write("binary", "a\x00b")
	f.write("empty", "")
	if err := os.Mkdir(filepath.Join(f.dir, "nested"), 0700); err != nil {
		t.Fatal(err)
	}
	f.write("nested/a", "a")
	invalid := []string{"", "../x", "x/../file", ".git/index", "/tmp/reading", "C:/test", "x\x00y", "nested"}
	if runtime.GOOS != "windows" {
		if err := os.Symlink("normal", filepath.Join(f.dir, "link")); err != nil {
			t.Fatal(err)
		}
		invalid = append(invalid, "link")
	}
	oid := f.commit("first")
	for _, key := range []string{"diff.external", "core.fsmonitor", "filter.demo.clean", "diff.demo.textconv"} {
		f.git("config", key, "echo bad > triggered")
	}
	f.write(".gitattributes", "normal filter=demo diff=demo\n")
	f.write("normal", "longer\n")
	t.Setenv("GIT_DIR", t.TempDir())
	t.Setenv("GIT_INDEX_FILE", filepath.Join(t.TempDir(), "index"))
	f.overview()
	if !strings.Contains(f.call("patch", object{"path": "normal", "group": "work"}, 200)["diff"].(string), "+longer") {
		t.Fatal("unexpected diff")
	}
	f.call("overview", object{"repo": "."}, 400)
	f.call("overview", object{"ref": "--all"}, 400)
	f.call("files", object{"oid": "--output=x"}, 400)
	f.call("patch", object{"group": "work", "path": "../a"}, 400)
	f.call("patch", object{"group": "untracked", "path": "normal"}, 400)
	f.call("unknown", nil, 0)
	for _, name := range []string{"file-log", "file-revision"} {
		for _, path := range invalid {
			f.call(name, object{"path": path, "oid": oid}, 400)
		}
		for _, wrong := range []any{"--output=x", "HEAD", "", nil, "1234", []string{oid}} {
			f.call(name, object{"path": "normal", "oid": wrong}, 400)
		}
	}
	for _, path := range []string{"oversize", "lines"} {
		f.call("file-revision", object{"path": path, "oid": oid}, 413)
	}
	f.call("file-revision", object{"path": "binary", "oid": oid}, 415)
	equal(t, f.call("file-revision", object{"path": "empty", "oid": oid}, 200)["text"], "")
	equal(t, len(f.call("file-revision", object{"path": "normal", "oid": oid}, 200)["origins"].([]any)), 1)
	if _, err := os.Stat(filepath.Join(f.dir, "triggered")); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("external command was called")
	}
}

func TestCancelAndBoundOutput(t *testing.T) {
	f := newFixture(t, false)
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, code, _ := f.s.Handle(ctx, "/api/git/overview", "", f.raw(nil)); code != 408 {
		t.Fatal(code)
	}
	r, err := openRepository(t.Context(), f.dir)
	if err != nil {
		t.Fatal(err)
	}
	_, err = r.command(false, 1, "version")
	var p *problem
	if !errors.As(err, &p) || p.status != 413 {
		t.Fatal(err)
	}
	f.s.Close()
	f.call("overview", nil, 408)
}

func FuzzGitParsers(f *testing.F) {
	f.Add([]byte("UU path\x00"))
	f.Add([]byte("commit\n\ttest"))
	f.Fuzz(func(t *testing.T, raw []byte) {
		if len(raw) > 16384 {
			return
		}
		_, _ = fileRecords(string(raw))
		_, _ = parseChanges(string(raw))
		_, _, _ = lineOrigins(string(raw), []string{"test"})
	})
}

// Truncate only the visible list. Counts, line statistics and binary flags
// must include changes after the 500th file, just like the full export.
func TestLargeChangeInventory(t *testing.T) {
	f := newFixture(t, false)
	f.write("baseline", "initial\n")
	base := f.commit("base")
	for i := 0; i < 500; i++ {
		f.write(fmt.Sprintf("订单-%03d.txt", i), "一\n二\n")
	}
	limit := f.overview()
	equal(t, len(limit["changes"].([]any)), 500)
	equal(t, limit["moreChanges"], false)
	f.write("额外.bin", "one\x00two")
	more := f.overview()
	equal(t, len(more["changes"].([]any)), 500)
	equal(t, more["moreChanges"], true)
	oid := f.commit("batch")
	for _, result := range []object{
		f.call("files", object{"oid": oid}, 200),
		f.call("compare", object{"base": base, "oid": oid}, 200),
	} {
		equal(t, len(result["files"].([]any)), 500)
		equal(t, result["more"], true)
		if total, ok := result["total"]; ok {
			equal(t, total, float64(501))
			equal(t, result["added"], float64(1000))
			equal(t, result["removed"], float64(0))
			equal(t, result["binary"], float64(1))
		}
	}
}
