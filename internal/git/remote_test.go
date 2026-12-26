package git

import (
	"encoding/pem"
	"maps"
	"net/http"
	"net/http/cgi"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// All remotes are disposable fixture directories or loopback TLS servers.
// Never read user Git config or invoke authentication programs.
func remoteFixture(t *testing.T) (*fixture, *fixture, string) {
	t.Helper()
	local := newFixture(t, false)
	other := newFixture(t, false)
	local.write("first", "base")
	base := local.commit("base")
	bare := filepath.Join(t.TempDir(), "remote 仓库.git")
	local.git("init", "--bare", "--template=", "--initial-branch=main", bare)
	local.git("remote", "add", "origin", bare)
	other.git("remote", "add", "origin", bare)
	local.transfer("push", bare, "main:main")
	other.transfer("fetch", "origin")
	other.git("reset", "--hard", base)
	t.Setenv("GITDESK_REMOTE_REPO", local.dir)
	t.Setenv("GITDESK_REMOTE_URL", bare)
	t.Setenv("GITDESK_REMOTE_TOKEN", "")
	local.s.remote = authorizedRemote()
	if local.s.remote == nil {
		t.Fatalf("missing authorization")
	}
	return local, other, bare
}

func (f *fixture) transfer(args ...string) {
	f.t.Helper()
	cmd := f.exec(args...)
	cmd.Env = append(cmd.Env, "GIT_ALLOW_PROTOCOL=file")
	if out, err := cmd.CombinedOutput(); err != nil {
		f.t.Fatalf("transfer: %v %s", err, out)
	}
}
func (f *fixture) remoteInput(op string) object {
	f.t.Helper()
	in := object{"branch": "main", "head": f.git("rev-parse", "HEAD")}
	snapshot := f.call("remote", in, 200)
	in["tracking"], in["operation"] = snapshot["tracking"], op
	return in
}
func (f *fixture) planRemote(op string) object {
	f.t.Helper()
	in := f.remoteInput(op)
	out := f.call("prepare-remote", in, 200)
	in["token"], in["confirm"], in["confirmBranch"] = out["token"], true, "main"
	return in
}
func (f *fixture) sync(op string) {
	f.t.Helper()
	in := f.planRemote(op)
	f.call("apply-remote", in, 200)
	f.call("apply-remote", in, 409)
}

func TestRemoteFlow(t *testing.T) {
	f, peer, bare := remoteFixture(t)
	equal(t, f.overview()["allowRemote"], true)
	equal(t, f.overview()["allowLocal"], false)
	for _, hook := range []string{"pre-push", "post-merge", "reference-transaction"} {
		f.write(".git/hooks/"+hook, "#!/bin/sh\necho ran > hook-ran\nexit 1\n")
		if err := os.Chmod(filepath.Join(f.dir, ".git/hooks", hook), 0755); err != nil {
			t.Fatal(err)
		}
	}
	base := f.git("rev-parse", "HEAD")
	equal(t, f.remoteInput("fetch")["tracking"], "")
	peer.write("from-peer", "peer")
	next := peer.commit("received")
	peer.transfer("push", "origin", "main")
	plan := f.planRemote("fetch")
	for _, override := range []object{{"operation": "push"}, {"confirm": false}, {"token": "wrong"}, {"confirmBranch": "wrong"}} {
		invalid := maps.Clone(plan)
		maps.Copy(invalid, override)
		f.call("apply-remote", invalid, 409)
	}
	f.request("apply-remote", "other", plan, 409)
	f.call("stage", plan, 405)
	f.call("apply-remote", plan, 200)
	equal(t, f.git("rev-parse", "origin/main"), next)
	equal(t, f.git("rev-parse", "HEAD"), base)
	status := f.call("remote", object{"head": base, "branch": "main"}, 200)
	equal(t, status["ahead"], float64(0))
	equal(t, status["behind"], float64(1))
	f.call("prepare-remote", f.remoteInput("push"), 409)
	apply := f.planRemote("ff")
	f.write("first", "working")
	f.call("apply-remote", apply, 409)
	equal(t, f.read("first"), "working")
	f.write("first", "base")
	f.sync("ff")
	equal(t, f.git("rev-parse", "HEAD"), next)
	equal(t, f.read("from-peer"), "peer")
	f.write("first", "edited")
	f.git("add", "first")
	f.git("-c", "core.hooksPath="+os.DevNull, "commit", "-qm", "publish")
	published := f.git("rev-parse", "HEAD")
	f.write("first", "not yet staged")
	f.sync("push")
	equal(t, f.git("--git-dir", bare, "rev-parse", "main"), published)
	equal(t, f.git("rev-parse", "origin/main"), published)
	equal(t, f.read("first"), "not yet staged")
	if _, err := os.Stat(filepath.Join(f.dir, "hook-ran")); !os.IsNotExist(err) {
		t.Fatal("client hook ran")
	}
}

func TestRemoteRejectsAmbiguity(t *testing.T) {
	f, peer, bare := remoteFixture(t)
	for _, url := range []string{"", "git@host:repo", "file:///tmp/r", "ext::whoami", "ssh://git@host/repo", "http://host/repo", "https://user:secret@host/repo", "https://host/repo?key=abc", "https://host/repo#fragment", "https://host/../repo", "https://host/%2e", "https://host/hello\r\n"} {
		t.Setenv("GITDESK_REMOTE_URL", url)
		if authorizedRemote() != nil {
			t.Fatal("accepted ambiguous endpoint")
		}
	}
	t.Setenv("GITDESK_REMOTE_URL", bare)
	t.Setenv("GITDESK_REMOTE_TOKEN", "not-for-local")
	if authorizedRemote() != nil {
		t.Fatal("local credential")
	}
	t.Setenv("GITDESK_REMOTE_URL", "https://host/repo")
	t.Setenv("GITDESK_REMOTE_TOKEN", "abc\r\nUnexpected: other")
	if authorizedRemote() != nil {
		t.Fatal("unsafe token")
	}
	in := f.remoteInput("fetch")
	f.request("remote", "", in, 405)
	f.call("remote", object{"repo": peer.dir}, 405)
	f.call("prepare-remote", object{"operation": "delete"}, 400)
	f.git("config", "remote.origin.pushurl", "https://example.invalid/bad")
	f.call("prepare-remote", in, 409)
	f.git("config", "--unset", "remote.origin.pushurl")
	f.git("config", "url.ext::dummy.insteadOf", bare)
	f.call("prepare-remote", in, 409)
	f.git("config", "--unset", "url.ext::dummy.insteadOf")
	f.git("config", "remote.origin.url", "https://example.invalid/unexpected")
	f.call("prepare-remote", in, 409)
	f.git("config", "remote.origin.url", bare)
	f.git("--git-dir", bare, "config", "core.hooksPath", "../custom")
	f.call("prepare-remote", in, 409)
	f.s.remote = nil
	for _, route := range []string{"remote", "prepare-remote", "apply-remote"} {
		f.call(route, in, 405)
	}
	equal(t, f.overview()["allowRemote"], false)
}

func TestRemoteConcurrentUpdateAndDivergence(t *testing.T) {
	f, peer, bare := remoteFixture(t)
	f.sync("fetch")
	f.write("first", "mine")
	f.commit("mine")
	expired := f.planRemote("push")
	token := expired["token"].(string)
	item := f.s.tickets[token]
	item.expires = time.Now().Add(-time.Second)
	f.s.tickets[token] = item
	f.call("apply-remote", expired, 409)
	plan := f.planRemote("push")
	peer.write("theirs", "their work")
	theirs := peer.commit("other")
	peer.transfer("push", "origin", "main")
	f.call("apply-remote", plan, 409)
	equal(t, f.git("--git-dir", bare, "rev-parse", "main"), theirs)
	f.sync("fetch")
	f.call("prepare-remote", f.remoteInput("push"), 409)
	f.call("prepare-remote", f.remoteInput("ff"), 409)
	equal(t, f.read("first"), "mine")
}

func TestRemoteHTTPSCredentialIsScoped(t *testing.T) {
	f := newFixture(t, false)
	f.write("x", "base")
	head := f.commit("base")
	var attempted, leaked atomic.Bool
	sink := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { leaked.Store(true) }))
	defer sink.Close()
	source := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") == "Bearer secret-token" && r.URL.Path == "/org/project.git/info/refs" {
			attempted.Store(true)
		}
		http.Redirect(w, r, sink.URL+"/org/project.git/info/refs", 307)
	}))
	defer source.Close()
	ca := filepath.Join(t.TempDir(), "fixture.pem")
	var certs []byte
	for _, server := range []*httptest.Server{source, sink} {
		certs = append(certs, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: server.Certificate().Raw})...)
	}
	if err := os.WriteFile(ca, certs, 0600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("GITDESK_REMOTE_REPO", f.dir)
	t.Setenv("GITDESK_REMOTE_URL", source.URL+"/org/project.git")
	t.Setenv("GITDESK_REMOTE_TOKEN", "secret-token")
	target := authorizedRemote()
	if target == nil {
		t.Fatal("did not authorize HTTPS")
	}
	r, err := openRepository(t.Context(), f.dir)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(strings.Join(r.env, ";"), "secret-token") {
		t.Fatal("local Git environment leaked token")
	}
	err = target.transport(r, head, func(w *repository) error {
		w.env = append(w.env, "GIT_SSL_CAINFO="+ca)
		_, err := target.tip(w, "main")
		return err
	})
	if !attempted.Load() || leaked.Load() || err == nil || strings.Contains(err.Error(), "secret-token") {
		t.Fatalf("redirect protection failed: attempted=%v redirected=%v err=%v", attempted.Load(), leaked.Load(), err)
	}
}

func TestRemoteHTTPSRoundTrip(t *testing.T) {
	f, peer, bare := remoteFixture(t)
	path := filepath.Join(f.git("--exec-path"), "git-http-backend")
	if info, err := os.Stat(path); err != nil || !info.Mode().IsRegular() {
		t.Skip("git-http-backend fixture unavailable")
	}
	base := f.git("rev-parse", "HEAD")
	f.write("first", "https write")
	publication := f.commit("publish over HTTPS")
	// Use an isolated smart HTTP Git endpoint. Require the scoped bearer for
	// every Git request, including both upload-pack and receive-pack POSTs.
	handler := &cgi.Handler{Path: path, Dir: filepath.Dir(bare), Env: []string{
		"GIT_PROJECT_ROOT=" + filepath.Dir(bare), "GIT_HTTP_EXPORT_ALL=1", "GIT_CONFIG_GLOBAL=" + os.DevNull,
		"GIT_CONFIG_NOSYSTEM=1", "REMOTE_USER=fixture",
	}}
	var reads, writes atomic.Int32
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.Header.Get("Authorization") != "Bearer fixture-token" {
			http.Error(w, "denied", 401)
			return
		}
		if req.Method == "POST" {
			switch filepath.Base(req.URL.Path) {
			case "git-receive-pack":
				writes.Add(1)
			case "git-upload-pack":
				reads.Add(1)
			}
		}
		handler.ServeHTTP(w, req)
	}))
	defer server.Close()
	ascii := filepath.Join(filepath.Dir(bare), "demo.git")
	if err := os.Rename(bare, ascii); err != nil {
		t.Fatal(err)
	}
	ca := filepath.Join(t.TempDir(), "fixture.pem")
	if err := os.WriteFile(ca, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: server.Certificate().Raw}), 0600); err != nil {
		t.Fatal(err)
	}
	target := &remoteTarget{protocol: "https", address: server.URL + "/demo.git", token: "fixture-token"}
	transfer := func(fixture *fixture, fn func(*repository) error) {
		t.Helper()
		repo, err := openRepository(t.Context(), fixture.dir)
		if err != nil {
			t.Fatal(err)
		}
		err = target.transport(repo, fixture.git("rev-parse", "HEAD"), func(worker *repository) error {
			worker.env = append(worker.env, "GIT_SSL_CAINFO="+ca)
			return fn(worker)
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	act := remoteAction{branch: "main", head: publication, remote: base}
	transfer(f, func(worker *repository) error {
		old, err := target.tip(worker, "main")
		if err != nil {
			return err
		}
		equal(t, old, base)
		return target.push(worker, act)
	})
	equal(t, f.git("--git-dir", ascii, "rev-parse", "main"), publication)
	act.remote = publication
	transfer(peer, func(worker *repository) error { return target.fetch(worker, act) })
	equal(t, peer.git("show", publication+":first"), "https write")
	if reads.Load() != 1 || writes.Load() != 1 {
		t.Fatal("missing authenticated transfer")
	}
}

func TestRemoteNoOverwrite(t *testing.T) {
	f, peer, _ := remoteFixture(t)
	f.write(".git/info/exclude", "private.txt\n")
	f.write("private.txt", "my private data")
	base := f.git("rev-parse", "HEAD")
	peer.write("private.txt", "unrelated")
	peer.commit("add file")
	peer.transfer("push", "origin", "main")
	f.sync("fetch")
	plan := f.planRemote("ff")
	f.call("apply-remote", plan, 409)
	equal(t, f.read("private.txt"), "my private data")
	equal(t, f.git("rev-parse", "HEAD"), base)
}

func TestRemoteRejectsHiddenWorkingChange(t *testing.T) {
	f, peer, _ := remoteFixture(t)
	peer.write("first", "updated")
	peer.commit("change existing file")
	peer.transfer("push", "origin", "main")
	f.sync("fetch")
	plan := f.planRemote("ff")
	f.git("update-index", "--assume-unchanged", "first")
	f.write("first", "working")
	equal(t, f.git("status", "--porcelain"), "")
	f.call("apply-remote", plan, 409)
	equal(t, f.read("first"), "working")
}

func TestRemoteSerializesLocalWrites(t *testing.T) {
	f, _, _ := remoteFixture(t)
	f.s.allowStage = true
	plan := f.planRemote("fetch")
	f.changeLock(t, func() {
		f.call("apply-remote", plan, 409)
		f.call("apply-local", object{}, 409)
		f.call("stage", object{}, 409)
	})
	f.call("apply-remote", plan, 200)
}
func (f *fixture) changeLock(t *testing.T, fn func()) {
	t.Helper()
	f.s.changeMu.Lock()
	defer f.s.changeMu.Unlock()
	fn()
}
