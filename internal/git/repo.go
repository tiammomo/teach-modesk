package git

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

const maxOutput = 2 << 20

var (
	validOID   = regexp.MustCompile("^(?:[0-9a-f]{40}|[0-9a-f]{64})$")
	filterName = regexp.MustCompile("^filter\\.[a-zA-Z0-9_.-]+$")
)

type repository struct {
	ctx     context.Context
	cwd     string
	env     []string
	flags   []string
	timeout time.Duration
}

func isolatedGit(ctx context.Context, cwd string) *repository {
	// Do not inherit GIT_DIR, credentials, user configuration, transfer
	// protocols, or any client-supplied command-line options.
	return &repository{
		ctx: ctx, cwd: cwd,
		env: []string{
			"PATH=" + os.Getenv("PATH"), "GIT_TERMINAL_PROMPT=0", "GIT_ALLOW_PROTOCOL=", "GIT_NO_LAZY_FETCH=1",
			"GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL=" + os.DevNull, "GIT_ATTR_NOSYSTEM=1", "LC_ALL=C",
		},
		flags: []string{
			"--no-pager", "--no-optional-locks", "--no-replace-objects", "--literal-pathspecs",
			"-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false", "-c", "core.hooksPath=" + os.DevNull,
			"-c", "core.splitIndex=false", "-c", "maintenance.auto=false", "-c", "gc.auto=0",
			"-c", "log.showSignature=false", "-c", "color.ui=false", "-c", "submodule.recurse=false",
			"-c", "diff.submodule=short", "-c", "core.quotePath=false",
		},
	}
}

func openRepository(ctx context.Context, path string) (*repository, error) {
	if !filepath.IsAbs(path) || strings.ContainsRune(path, 0) {
		return nil, bad("请输入仓库根目录的绝对路径。")
	}
	cwd, err := filepath.EvalSymlinks(path)
	if err == nil {
		_, err = os.Stat(filepath.Join(cwd, ".git"))
	}
	if err != nil {
		return nil, bad("找不到 .git，请检查目录、读取权限与运行环境。")
	}
	r := isolatedGit(ctx, cwd)
	inside, err := r.git("rev-parse", "--is-inside-work-tree")
	if err != nil {
		return nil, err
	}
	prefix, err := r.git("rev-parse", "--show-prefix")
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(inside) != "true" || prefix != "\n" {
		return nil, bad("需要普通 Git 工作区的根目录。")
	}
	// Reads such as git status can otherwise execute a local clean filter.
	keys, err := r.optional("config", "--null", "--name-only", "--get-regexp", "^filter\\.")
	if err != nil {
		return nil, err
	}
	disabled := make(map[string]bool)
	for key := range strings.SplitSeq(keys, "\x00") {
		if key == "" {
			continue
		}
		cut := strings.LastIndexByte(key, '.')
		if cut < 0 || !filterName.MatchString(key[:cut]) || len(r.flags) > 500 {
			return nil, bad("仓库过滤器配置超出支持范围。")
		}
		driver := key[:cut]
		if !disabled[driver] {
			disabled[driver] = true
			r.flags = append(r.flags, "-c", driver+".clean=", "-c", driver+".process=", "-c", driver+".required=false")
		}
	}
	return r, nil
}

type stream struct {
	data      bytes.Buffer
	remaining int
	discard   bool
	stop      context.CancelFunc
}

func (s *stream) Write(p []byte) (int, error) {
	s.remaining -= len(p)
	if s.remaining < 0 {
		s.stop()
		return len(p), nil
	}
	if s.discard {
		return len(p), nil
	}
	return s.data.Write(p)
}

func (r *repository) git(args ...string) (string, error) {
	return r.command(false, maxOutput, args...)
}
func (r *repository) optional(args ...string) (string, error) {
	return r.command(true, maxOutput, args...)
}
func (r *repository) command(optional bool, limit int, args ...string) (string, error) {
	timeout := r.timeout
	if timeout == 0 {
		timeout = 10 * time.Second
	}
	ctx, cancel := context.WithTimeout(r.ctx, timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, "git", append(r.flags, args...)...)
	cmd.Dir, cmd.Env = r.cwd, r.env
	if r.timeout > 0 {
		cancelTransferGroup(cmd)
	}
	stdout, stderr := &stream{remaining: limit, stop: cancel}, &stream{remaining: limit, stop: cancel, discard: true}
	cmd.Stdout, cmd.Stderr = stdout, stderr
	cmd.WaitDelay = time.Second
	err := cmd.Run()
	switch {
	case stdout.remaining < 0 || stderr.remaining < 0:
		return "", fail(413, "结果过大，请在本机终端查看。")
	case ctx.Err() != nil:
		return "", fail(408, "Git 读取超时或已被取消。")
	case err == nil:
		return stdout.data.String(), nil
	case optional && cmd.ProcessState != nil && cmd.ProcessState.ExitCode() == 1:
		return "", nil
	case errors.Is(err, exec.ErrNotFound), errors.Is(err, os.ErrNotExist):
		return "", bad("无法运行 Git。请检查 Git 安装和仓库路径。")
	default:
		return "", bad("Git 读取失败，请检查仓库权限、引用和本地对象是否完整。")
	}
}
func (r *repository) head() (string, error) {
	text, err := r.optional("rev-parse", "--verify", "--quiet", "HEAD")
	return strings.TrimSpace(text), err
}
func (r *repository) branch() (string, error) {
	text, err := r.optional("symbolic-ref", "--quiet", "--short", "HEAD")
	if strings.TrimSpace(text) == "" {
		return "分离头指针", err
	}
	return strings.TrimSpace(text), err
}
func nul(s string) []string {
	if s == "" {
		return []string{}
	}
	return strings.Split(strings.TrimSuffix(s, "\x00"), "\x00")
}
func regular(mode string) bool { return mode == "100644" || mode == "100755" }
