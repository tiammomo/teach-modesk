package main

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"testing"
	"time"
)

// A fresh process exercises the same readiness line and EOF signal used by
// MoDesk. It sees only the synthetic data directory created by this test.
func TestManagedSession(t *testing.T) {
	if os.Getenv("LANDESK_MANAGED_TEST") == "child" {
		opts, err := parseOptions([]string{"--modesk", "--port", os.Getenv("LANDESK_TEST_PORT")})
		if err != nil {
			t.Fatal(err)
		}
		if err := start(opts); err != nil {
			t.Fatal(err)
		}
		return
	}
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := fmt.Sprint(ln.Addr().(*net.TCPAddr).Port)
	origin := "http://" + ln.Addr().String()
	ln.Close()

	dir := t.TempDir()
	ctx, cancel := context.WithTimeout(t.Context(), 12*time.Second)
	defer cancel()
	executable, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	cmd := exec.CommandContext(ctx, executable, "-test.run=^TestManagedSession$")
	cmd.Env = append(os.Environ(), "LANDESK_MANAGED_TEST=child", "LANDESK_TEST_PORT="+port,
		"XDG_DATA_HOME="+dir, "LOCALAPPDATA="+dir, "MODESK_MANAGED=1")
	cmd.Stderr = os.Stderr
	stdin, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() {
		stdin.Close()
		io.Copy(io.Discard, stdout)
		if err := cmd.Wait(); err != nil {
			t.Error(err)
		}
	}()
	line, err := bufio.NewReader(stdout).ReadString('\n')
	if err != nil || line != "LanDesk  "+origin+"\n" {
		t.Fatalf("unexpected ready line %q, %v", line, err)
	}
	client := http.Client{Transport: &http.Transport{DisableKeepAlives: true}, Timeout: 3 * time.Second}
	res, err := client.Get(origin + "/health")
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	stamp, err := io.ReadAll(res.Body)
	if err != nil || res.StatusCode != http.StatusOK || string(stamp) != buildStamp(true) {
		t.Fatalf("expected read-only session: %q, %v", stamp, err)
	}
}
