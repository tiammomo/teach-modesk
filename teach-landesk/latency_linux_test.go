package main

import (
	"bytes"
	"context"
	"errors"
	"io"
	"io/fs"
	"os"
	"strings"
	"syscall"
	"testing"
	"testing/fstest"
	"time"
)

// No sockets, external programs or real interfaces in these tests.
type fakeLinuxEcho struct {
	deadline         time.Time
	request          []byte
	responses        [][]byte
	sendErr, readErr error
}

func (f *fakeLinuxEcho) SetDeadline(d time.Time) error { f.deadline = d; return nil }
func (f *fakeLinuxEcho) Write(p []byte) (int, error) {
	if f.sendErr != nil {
		return 0, f.sendErr
	}
	f.request = append([]byte(nil), p...)
	return len(p), nil
}
func (f *fakeLinuxEcho) Read(p []byte) (int, error) {
	if len(f.responses) == 0 {
		if f.readErr != nil {
			return 0, f.readErr
		}
		return 0, io.EOF
	}
	packet := f.responses[0]
	f.responses = f.responses[1:]
	return copy(p, packet), nil
}

func TestLinuxLatencyTargets(t *testing.T) {
	for _, s := range []string{"192.168.31.1", "223.5.5.5", "1.1.1.1"} {
		ip, err := linuxLatencyAddress(s)
		if err != nil || ip.String() != s {
			t.Fatalf("%s: %v", s, err)
		}
	}
	for _, s := range []string{"", "localhost", "192.168.31.2", "1.1.1.1 ", "::1", "-c 1", "192.168.31.0/24"} {
		if _, err := linuxLatencyAddress(s); err == nil {
			t.Errorf("unexpected target accepted %q", s)
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if samples, err := measureLatency(ctx, "1.1.1.1"); err == nil || len(samples) != 0 {
		t.Fatalf("cancelled probe: %v %v", samples, err)
	}
}

func TestLinuxEchoResponseAndDeadline(t *testing.T) {
	correct := []byte{0, 0, 1, 2, 3, 4, 0, 3, 'L', 'a', 'n', 'D', 'e', 's', 'k'}
	previous := bytes.Clone(correct)
	previous[7] = 2
	corrupt := bytes.Clone(correct)
	corrupt[8] = '?'
	wrongType := bytes.Clone(correct)
	wrongType[0] = 8
	socket := &fakeLinuxEcho{responses: [][]byte{{0}, previous, corrupt, wrongType, correct}}
	started := time.Now()
	ms, err := linuxEcho(socket, 3)
	if err != nil || ms < 0 || len(socket.responses) != 0 {
		t.Fatalf("wrong reply matched: %d %v", ms, err)
	}
	if socket.deadline.Before(started.Add(time.Second)) || socket.deadline.After(time.Now().Add(time.Second)) {
		t.Fatal("missing 1 second deadline")
	}
	if socket.request[0] != 8 || !bytes.Equal(socket.request[6:], correct[6:]) {
		t.Fatalf("wrong echo request %v", socket.request)
	}
}

func TestLinuxEchoLossAndErrors(t *testing.T) {
	if ms, err := linuxEcho(&fakeLinuxEcho{readErr: os.ErrDeadlineExceeded}, 2); ms != -1 || err != nil {
		t.Fatalf("no reply: %d %v", ms, err)
	}
	for _, socket := range []*fakeLinuxEcho{{sendErr: syscall.EPERM}, {readErr: syscall.ENETUNREACH}, {sendErr: os.ErrDeadlineExceeded}} {
		if ms, err := linuxEcho(socket, 2); err == nil || ms < 0 {
			t.Fatalf("local failure counted as loss: %d %v", ms, err)
		}
	}
}

func TestLinuxSystemPingParsing(t *testing.T) {
	for _, tc := range []struct {
		out      string
		exit, ms int
	}{
		{"64 bytes from 192.168.31.1: icmp_seq=1 ttl=64 time=0.643 ms", 0, 0},
		{"64 bytes from 1.1.1.1: seq=0 ttl=63 time=12.915 ms", 0, 12},
		{"64 bytes from 192.168.31.1: icmp_seq=1 ttl=64 time<1 ms", 0, 0},
		{"1 packets transmitted, 0 received, 100% packet loss", 1, -1},
		{"1 packets transmitted, 0 packets received, 100% packet loss", 1, -1},
	} {
		if ms, err := parseLinuxPing(tc.out, tc.exit); err != nil || ms != tc.ms {
			t.Errorf("%s: got %d %v", tc.out, ms, err)
		}
	}
	for _, tc := range []struct {
		out  string
		exit int
	}{
		{"time=not-ms", 0}, {"time=9999999 ms", 0}, {"1 packets transmitted, 1 received, time 0ms", 0},
		{"ping: socket: Operation not permitted", 1}, {"ping: Permission denied", 2}, {"unknown option", 1},
		{"ping: connect: Network is unreachable", 2}, {"", 1},
	} {
		if _, err := parseLinuxPing(tc.out, tc.exit); err == nil {
			t.Errorf("unexpected acceptance: %q", tc.out)
		}
	}
}

func TestLinuxSystemPingPath(t *testing.T) {
	files := fstest.MapFS{"bin/ping": &fstest.MapFile{Mode: 0755}, "tmp/ping": &fstest.MapFile{Mode: 0755}}
	stat := func(name string) (os.FileInfo, error) { return fs.Stat(files, strings.TrimPrefix(name, "/")) }
	if got, err := linuxPingPath(stat); err != nil || got != "/bin/ping" {
		t.Fatalf("wrong path: %s %v", got, err)
	}
	files["usr/bin/ping"] = &fstest.MapFile{Mode: 0755}
	if got, err := linuxPingPath(stat); err != nil || got != "/usr/bin/ping" {
		t.Fatalf("wrong path: %s %v", got, err)
	}
	delete(files, "usr/bin/ping")
	files["bin/ping"].Mode = 0644
	if _, err := linuxPingPath(stat); err == nil || !strings.Contains(err.Error(), "权限") {
		t.Fatal("did not report permission issue")
	}
	delete(files, "bin/ping")
	if _, err := linuxPingPath(stat); err == nil || !strings.Contains(err.Error(), "未找到") {
		t.Fatal("did not report missing ping")
	}
	if !pingDenied(&os.PathError{Op: "test", Err: syscall.EACCES}) || !pingDenied(syscall.EPERM) || pingDenied(errors.New("other")) {
		t.Fatal("wrong permission classification")
	}
}
