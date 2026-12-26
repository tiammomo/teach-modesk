package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

type spec struct {
	ID    string `json:"id"`
	Port  int    `json:"port"`
	title string
}

// Never accept an executable, argument or URL from the browser.
var tools = [...]spec{
	{"api", 4311, "ApiDesk"},
	{"data", 4312, "DataDesk"},
	{"shell", 4313, "ShellDesk"},
	{"lan", 4314, "LanDesk"},
	{"git", 4315, "GitDesk"},
	{"dock", 4316, "DockDesk"},
	{"dev", 4317, "DevDesk"},
}

func address(port int) string { return "127.0.0.1:" + strconv.Itoa(port) }

func executable(name string) string {
	if runtime.GOOS == "windows" {
		return name + ".exe"
	}
	return name
}

func programExists(path string) bool {
	stat, err := os.Lstat(path)
	return err == nil && stat.Mode().IsRegular() && stat.Size() > 0 &&
		(runtime.GOOS == "windows" || stat.Mode().Perm()&0111 != 0)
}

// Only the hub needs Python configuration and the local control credential.
// Never pass unrelated shell secrets or startup flags to managed processes.
func childEnv(hub bool) []string {
	keys := []string{"PATH", "PATHEXT", "SystemRoot", "WINDIR", "TEMP", "TMP", "TMPDIR",
		"USERPROFILE", "APPDATA", "LOCALAPPDATA", "HOME", "XDG_DATA_HOME", "XDG_CONFIG_HOME",
		"XDG_RUNTIME_DIR", "LANG", "LC_ALL", "TZ", "SSL_CERT_FILE", "SSL_CERT_DIR"}
	if hub {
		keys = append(keys, "DESK_PYTHON", "DESK_CPU_ONLY", "DESK_DEBUG", "DESK_OLLAMA_MODEL",
			"DESK_LLM_GATEWAY_KEY", "DESK_LLM_GATEWAY_MODEL", "DESK_LLM_GATEWAY_PORT",
			"DESK_ASR_PORT", "DESK_ASR_MODEL", "CUDA_VISIBLE_DEVICES", "CUDA_PATH", "LD_LIBRARY_PATH")
	}
	env := []string{"MODESK_MANAGED=1"}
	for _, key := range keys {
		if value, ok := os.LookupEnv(key); ok {
			env = append(env, key+"="+value)
		}
	}
	return env
}

func (s spec) binary(root string) string {
	return filepath.Join(root, "bin", executable("teach-"+s.ID+"desk"))
}

func (s spec) command(ctx context.Context, root string) *exec.Cmd {
	args := []string{"-port", strconv.Itoa(s.Port)}
	if s.ID == "lan" {
		args = []string{"--modesk", "--no-open", "--port", strconv.Itoa(s.Port)}
	}
	cmd := exec.CommandContext(ctx, s.binary(root), args...)
	cmd.Dir = root
	// Sibling tools may be stopped. A direct suite link could otherwise send
	// a user to a different process occupying a sibling's well-known port.
	stage, control := "0", "0"
	if s.ID == "git" && os.Getenv("MODESK_GIT_STAGE") == "1" {
		stage = "1"
	}
	if s.ID == "dock" && os.Getenv("MODESK_DOCKER_CONTROL") == "1" {
		control = "1"
	}
	cmd.Env = append(childEnv(false), "DESK_SUITE=0", "GITDESK_ALLOW_STAGE="+stage, "DOCKDESK_ALLOW_CONTROL="+control)
	if s.ID != "lan" && s.ID != "dev" {
		for _, key := range []string{"MODESK_AUDIT_DIR", "MODESK_POLICY_FILE"} {
			if value, ok := os.LookupEnv(key); ok {
				cmd.Env = append(cmd.Env, key+"="+value)
			}
		}
	}
	if s.ID == "git" {
		for _, key := range []string{"REMOTE_REPO", "REMOTE_URL", "REMOTE_TOKEN"} {
			if value, ok := os.LookupEnv("MODESK_GIT_" + key); ok {
				cmd.Env = append(cmd.Env, "GITDESK_"+key+"="+value)
			}
		}
	}
	return cmd
}

// A readiness message arrives only after the child binds its own socket.
// Trusting a health request alone would admit an unrelated loopback service.
type readiness struct {
	expected spec
	line     []byte
	ready    chan struct{}
	port     int
	url      string
}

// Write may receive a partial line or several lines in one chunk.
func (r *readiness) Write(chunk []byte) (int, error) {
	n := len(chunk)
	for len(chunk) > 0 && r.url == "" {
		end := bytes.IndexByte(chunk, '\n')
		if end < 0 {
			if len(r.line) < 512 {
				r.line = append(r.line, chunk[:min(512-len(r.line), len(chunk))]...)
			}
			break
		}
		if len(r.line)+end < 512 {
			r.line = append(r.line, chunk[:end]...)
			fields := strings.Fields(string(r.line))
			if len(fields) == 2 && fields[0] == r.expected.title {
				raw := strings.TrimSuffix(fields[1], "/")
				port, _ := strconv.Atoi(strings.TrimPrefix(raw, "http://127.0.0.1:"))
				if port > 0 && port <= 65535 && raw == "http://"+address(port) && (r.expected.Port == 0 || r.expected.Port == port) {
					r.port = port
					r.url = raw + "/"
					close(r.ready)
				}
			}
		}
		r.line = r.line[:0]
		chunk = chunk[end+1:]
	}
	return n, nil
}

type process struct {
	ctx    context.Context
	cancel context.CancelFunc
	output readiness
	done   chan struct{}
	err    error // available after done closes

	// Protected by the owning service mutex. These belong to this specific
	// generation, even if a new process starts before its last waiter returns.
	readyBy time.Time
	waiters int
	opened  bool
}

func launch(ctx context.Context, s spec, makeCmd func(context.Context) *exec.Cmd) (*process, error) {
	ctx, cancel := context.WithCancel(ctx)
	p := &process{ctx: ctx, cancel: cancel, output: readiness{expected: s, ready: make(chan struct{})}, done: make(chan struct{})}
	cmd := makeCmd(ctx)
	if cmd.Stdout == nil {
		cmd.Stdout = &p.output
	} else {
		cmd.Stdout = io.MultiWriter(&p.output, cmd.Stdout)
	}
	input, err := cmd.StdinPipe()
	if err != nil {
		cancel()
		return nil, err
	}
	// EOF is the shutdown signal on all platforms, including when the parent
	// process disappears unexpectedly. Kill only if graceful cleanup stalls.
	cmd.Cancel = input.Close
	cmd.WaitDelay = 3 * time.Second
	if err = cmd.Start(); err != nil {
		cancel()
		input.Close()
		return nil, err
	}
	go func() {
		p.err = cmd.Wait()
		cancel()
		close(p.done)
	}()
	return p, nil
}

func (p *process) waitReady(request context.Context, timeout time.Duration) bool {
	// Opening another tab for an existing service needs no timer.
	select {
	case <-p.output.ready:
		return request.Err() == nil && p.ctx.Err() == nil
	default:
	}
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case <-p.output.ready:
		return request.Err() == nil && p.ctx.Err() == nil
	case <-request.Done():
		return false
	case <-p.ctx.Done():
		return false
	case <-timer.C:
		return false
	}
}

func (p *process) stop() {
	p.cancel()
	<-p.done
}

type service struct {
	hubPort int
	selection
	root  string
	mu    sync.Mutex
	child *process
}

// Only reap state after cmd.Wait has closed the child's descriptors.
func (s *service) running() *process {
	if s.child != nil {
		select {
		case <-s.child.done:
			s.child = nil
		default:
		}
	}
	return s.child
}

func (s *service) state() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	if child := s.running(); child != nil {
		select {
		case <-child.output.ready:
			if child.ctx.Err() == nil {
				return "ready"
			}
		default:
		}
		return "starting"
	}
	if s.blocked || !programExists(s.binary(s.root)) {
		return "unavailable"
	}
	return "stopped"
}

// The child inherits the launcher's lifetime, never that of one browser tab.
func (s *service) acquire(ctx, request context.Context) (*process, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if ctx.Err() != nil || request.Err() != nil {
		return nil, errors.New("操作已取消。")
	}
	if current := s.running(); current != nil {
		if current.ctx.Err() != nil {
			return nil, errors.New("工具正在停止，请稍后再试。")
		}
		current.waiters++
		return current, nil
	}
	if s.blocked {
		return nil, errors.New(s.problem())
	}
	if !programExists(s.binary(s.root)) {
		return nil, fmt.Errorf("找不到 %s 可执行文件，请检查安装包和执行权限。", s.title)
	}
	if !available(s.Port) {
		return nil, fmt.Errorf("端口 %d 被占用或不可用，请关闭冲突的程序。", s.Port)
	}
	child, err := launch(ctx, s.spec, func(ctx context.Context) *exec.Cmd {
		cmd := s.command(ctx, s.root)
		if s.hubPort > 0 && (s.ID == "api" || s.ID == "data" || s.ID == "shell") {
			cmd.Env = append(cmd.Env, "MODESK_HUB_PORT="+strconv.Itoa(s.hubPort))
		}
		return cmd
	})
	if err != nil {
		return nil, fmt.Errorf("无法启动 %s，请检查安装目录和平台。", s.title)
	}
	child.readyBy = time.Now().Add(6 * time.Second)
	child.waiters = 1
	s.child = child
	return child, nil
}

func (s *service) open(ctx, request context.Context) (string, error) {
	child, err := s.acquire(ctx, request)
	if err != nil {
		return "", err
	}
	return s.awaitOpen(request, child)
}

func (s *service) awaitOpen(request context.Context, child *process) (string, error) {
	ready := child.waitReady(request, time.Until(child.readyBy))
	s.mu.Lock()
	child.waiters--
	if ready && request.Err() == nil && child.ctx.Err() == nil && s.child == child {
		child.opened = true
		s.mu.Unlock()
		return child.output.url, nil
	}
	// A closed tab cannot cancel another client's startup, or stop a service
	// that previously returned a URL. Cancel an orphan before unlocking so a
	// subsequent open cannot join a child that is about to be terminated.
	if !child.opened && child.waiters == 0 {
		child.cancel()
	} else if !ready && time.Now().After(child.readyBy) {
		// New waiters must not keep a hung startup alive indefinitely.
		select {
		case <-child.output.ready:
		default:
			child.cancel()
		}
	}
	s.mu.Unlock()
	if request.Err() != nil {
		return "", errors.New("操作已取消。")
	}
	if child.ctx.Err() != nil {
		<-child.done
	}
	return "", errors.New("工具未正常启动或已停止，请检查端口后重试。")
}

func (s *service) stop() {
	s.mu.Lock()
	running := s.running()
	if running != nil {
		running.cancel()
	}
	s.mu.Unlock()
	if running != nil {
		<-running.done
	}
}

func available(port int) bool {
	l, err := net.Listen("tcp4", address(port))
	if err != nil {
		return false
	}
	l.Close()
	return true
}
