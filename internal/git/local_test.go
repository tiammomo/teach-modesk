package git

import (
	"maps"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func (f *fixture) localPlan(op, value string) object {
	f.t.Helper()
	req := object{"operation": op, "value": value, "branch": "main", "head": f.git("rev-parse", "HEAD")}
	out := f.call("prepare-local", req, 200)
	if op == "commit" && (!strings.Contains(out["patch"].(string), "+ready") || out["author"] != "Demo" || out["email"] != "demo@example.invalid") {
		f.t.Fatal(out)
	}
	req["token"], req["confirm"] = out["token"], true
	return req
}

func TestLocalOpsReadOnlyAndInvalidTargets(t *testing.T) {
	f := newFixture(t, false)
	for _, name := range []string{"prepare-local", "apply-local"} {
		f.call(name, object{}, 405)
	}
	f.s.allowStage = true
	f.write("work", "start")
	head := f.commit("base")
	req := object{"operation": "branch", "branch": "main", "head": head}
	for _, value := range []string{"", "-other", "HEAD", "../../test", "a//b", "bad.lock", "fix\nmore"} {
		req["value"] = value
		f.call("prepare-local", req, 400)
	}
	req["value"] = "main"
	f.call("prepare-local", req, 409)
	req["operation"] = "commit"
	f.call("prepare-local", req, 409)
	f.write("work", "ready")
	f.git("add", "work")
	f.git("config", "commit.gpgsign", "true")
	f.call("prepare-local", req, 409)
	f.git("config", "commit.gpgsign", "false")
	f.write(".git/MERGE_HEAD", head)
	f.call("prepare-local", req, 409)
}

func TestLocalCommitAndBranchAreBoundToPreview(t *testing.T) {
	f := newFixture(t, true)
	f.write("work", "start")
	parent := f.commit("base")
	f.write("work", "ready")
	f.git("add", "work")
	f.write("work", "later")
	f.write("other", "not staged")
	f.write(".git/hooks/reference-transaction", "#!/bin/sh\necho hook > hook-ran\nexit 1\n")
	if err := os.Chmod(filepath.Join(f.dir, ".git/hooks/reference-transaction"), 0755); err != nil {
		t.Fatal(err)
	}
	req := f.localPlan("commit", "本地版本")
	for _, override := range []object{{"operation": "branch"}, {"value": "changed"}, {"confirm": false}, {"token": "bad"}} {
		changed := maps.Clone(req)
		maps.Copy(changed, override)
		f.call("apply-local", changed, 409)
	}
	f.request("apply-local", "other", req, 409)
	f.call("stage", req, 409)
	out := f.call("apply-local", req, 200)
	f.call("apply-local", req, 409)
	head := f.git("rev-parse", "HEAD")
	if out["head"] != head || head == parent || f.git("rev-parse", "HEAD^") != parent || f.git("log", "-1", "--format=%s") != "本地版本" ||
		f.git("show", "HEAD:work") != "ready" || f.read("work") != "later" || f.git("ls-tree", "--name-only", "HEAD") != "work" {
		t.Fatal("unexpected change to worktree or commit")
	}
	branch := f.localPlan("branch", "feature/demo")
	f.call("apply-local", branch, 200)
	f.call("apply-local", branch, 409)
	if f.git("rev-parse", "feature/demo") != head || f.git("branch", "--show-current") != "main" || f.read("work") != "later" {
		t.Fatal("branch changed HEAD or worktree")
	}
	for _, file := range []string{"hook-ran", ".git/index.lock"} {
		if _, err := os.Stat(filepath.Join(f.dir, file)); !os.IsNotExist(err) {
			t.Fatal("unexpected file " + file)
		}
	}
}

func TestLocalCommitRejectsStaleSnapshots(t *testing.T) {
	f := newFixture(t, true)
	f.write("work", "start")
	head := f.commit("base")
	f.write("work", "ready")
	f.git("add", "work")
	plan := f.localPlan("commit", "expired")
	key := plan["token"].(string)
	ticket := f.s.tickets[key]
	ticket.expires = time.Now().Add(-time.Second)
	f.s.tickets[key] = ticket
	f.call("apply-local", plan, 409)
	plan = f.localPlan("commit", "stale index")
	f.write("work", "ready\nmore")
	f.git("add", "work")
	f.call("apply-local", plan, 409)
	plan = f.localPlan("commit", "author")
	f.git("config", "user.name", "Changed")
	f.call("apply-local", plan, 409)
	f.git("config", "user.name", "Demo")
	plan = f.localPlan("commit", "locked")
	f.write(".git/index.lock", "busy")
	f.call("apply-local", plan, 409)
	if f.read(".git/index.lock") != "busy" || f.git("rev-parse", "HEAD") != head {
		t.Fatal("foreign lock removed or stale commit accepted")
	}
}
