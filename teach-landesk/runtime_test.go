package main

import (
	"errors"
	"net"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"testing"
)

func TestStartupOptions(t *testing.T) {
	for _, args := range [][]string{{"--port", "1"}, {"--port=88888"}, {"--idle=-2"}, {"--demo", "--readonly"}, {"--host", "0.0.0.0"}} {
		if _, err := parseOptions(args); err == nil {
			t.Fatal(args)
		}
	}
	c, e := parseOptions([]string{"--port=14314", "--no-open", "--idle=5"})
	if e != nil || c.Port != 14314 || !c.Headless || c.Idle != 5 {
		t.Fatal(c, e)
	}
}
func TestLocalStorageLock(t *testing.T) {
	if runtime.GOOS != "linux" && runtime.GOOS != "windows" && runtime.GOOS != "darwin" {
		t.Skip()
	}
	root := t.TempDir()
	if runtime.GOOS == "linux" {
		t.Setenv("XDG_DATA_HOME", root)
		d, e := appDir()
		if e != nil || d != filepath.Join(root, "landesk") {
			t.Fatal(d, e)
		}
	}
	release, e := lockDir(root)
	if e != nil {
		t.Fatal(e)
	}
	if other, e := lockDir(root); e == nil {
		other()
		t.Fatal("concurrent writers")
	}
	release()
	finish, e := lockDir(root)
	if e != nil {
		t.Fatal(e)
	}
	finish()
}

func TestListenFailureIsolation(t *testing.T) {
	inUse := &net.OpError{Op: "listen", Net: "tcp4", Err: syscall.EADDRINUSE}
	// No listener, HTTP request or external browser is needed for this test.
	failReuse := func(options) bool { t.Fatal("unexpected attempt to contact or reopen another instance"); return true }
	for _, c := range []options{{Port: 4314}, {Port: 4314, Readonly: true}, {Port: 4314, Demo: true}, {Port: 4314, Headless: true}} {
		err := listenFailure("linux", c, inUse, failReuse)
		if err == nil || !strings.Contains(err.Error(), "4314 已被占用") || !strings.Contains(err.Error(), "--port") {
			t.Fatalf("missing port conflict guidance: %v", err)
		}
	}
	if err := listenFailure("linux", options{Port: 4314}, syscall.EACCES, failReuse); !errors.Is(err, syscall.EACCES) {
		t.Fatalf("lost underlying bind failure: %v", err)
	}
	win := options{Port: 4314, Readonly: true}
	if err := listenFailure("windows", win, inUse, func(got options) bool { return got == win }); err != nil {
		t.Fatalf("expected a matching Windows instance to be reused: %v", err)
	}
	if listenFailure("windows", win, inUse, func(options) bool { return false }) == nil {
		t.Fatal("mismatched Windows instance")
	}
	win.Demo = true
	if listenFailure("windows", win, inUse, failReuse) == nil {
		t.Fatal("teaching mode must remain separate")
	}
}

func TestMoDeskStartupMode(t *testing.T) {
	opt, err := parseOptions([]string{"--modesk", "--idle", "5", "--readonly=false", "--no-open=false"})
	if err != nil || !opt.MoDesk || !opt.Readonly || !opt.Headless || opt.Idle != 0 || opt.Port != 4314 {
		t.Fatalf("managed defaults changed: %+v %v", opt, err)
	}
	if _, err := parseOptions([]string{"--modesk", "--demo"}); err == nil {
		t.Fatal("managed service cannot run as a classroom demo")
	}
	if err := listenFailure("windows", opt, syscall.EADDRINUSE, func(options) bool {
		t.Fatal("must not reuse another service")
		return true
	}); err == nil {
		t.Fatal("existing Windows instance must block managed startup")
	}
}
