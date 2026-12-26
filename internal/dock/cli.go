package dock

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"sync/atomic"
	"time"
)

const bytesLimit = 2 << 20

func localHost() string {
	if runtime.GOOS == "windows" {
		return "npipe:////./pipe/docker_engine"
	}
	return "unix:///var/run/docker.sock"
}

func dockerEnv() []string {
	env := os.Environ()
	return slices.DeleteFunc(env, func(v string) bool {
		key, _, _ := strings.Cut(v, "=")
		return strings.HasPrefix(strings.ToUpper(key), "DOCKER_")
	})
}

// count stdout and stderr against the same cap while decoding them separately.
// The two writers run concurrently. Once over budget, kill the child immediately.
type stream struct {
	data    bytes.Buffer
	total   *atomic.Int64
	stop    context.CancelFunc
	discard bool
}

func (w *stream) Write(p []byte) (int, error) {
	if w.total.Add(int64(len(p))) > bytesLimit {
		w.stop()
		return len(p), nil
	}
	if w.discard {
		return len(p), nil
	}
	return w.data.Write(p)
}

func cli(ctx context.Context, args ...string) (string, error) {
	timeout := 12 * time.Second
	if args[0] == "container" {
		timeout = 25 * time.Second
	}
	ctx, stop := context.WithTimeout(ctx, timeout)
	defer stop()
	logs := args[0] == "logs"
	total := new(atomic.Int64)
	out, stderr := &stream{total: total, stop: stop}, &stream{total: total, stop: stop, discard: !logs}
	cmd := exec.CommandContext(ctx, "docker", append([]string{"--host", localHost()}, args...)...)
	cmd.Env = dockerEnv()
	cmd.Stdout, cmd.Stderr = out, stderr
	cmd.WaitDelay = time.Second
	err := cmd.Run()
	switch {
	case total.Load() > bytesLimit:
		return "", fail(413, "Docker 输出超过 2 MiB，请缩小日志范围或在终端核对。")
	case errors.Is(ctx.Err(), context.DeadlineExceeded):
		return "", fail(504, "Docker 操作超时。请刷新核对实际状态。")
	case ctx.Err() != nil:
		return "", ctx.Err()
	case err == nil:
		if logs {
			return joinLogs(out.data.String(), stderr.data.String()), nil
		}
		return out.data.String(), nil
	case errors.Is(err, exec.ErrNotFound), errors.Is(err, os.ErrNotExist):
		return "", fail(503, "未找到 Docker CLI。请先安装并确认 docker 在 PATH 中。")
	case cmd.ProcessState == nil:
		return "", fail(503, "无法运行 Docker CLI。请检查本机权限。")
	}
	switch args[0] {
	case "logs":
		return "", fail(502, "无法读取容器日志。请核对日志驱动和容器状态。")
	case "inspect":
		return "", fail(502, "读取容器诊断失败，请核对权限和容器是否仍存在。")
	case "stats":
		return "", fail(502, "无法读取资源快照。请刷新容器列表并确认容器仍在运行。")
	case "container":
		return "", fail(502, "操作未完成，请刷新核对实际状态。")
	}
	return "", fail(502, "无法连接本机 Docker。请检查 Docker 是否运行，以及当前用户是否有权访问 "+localHost()+"。")
}

var timestamp = regexp.MustCompile("^([0-9T:.\\-]+Z) ")

func joinLogs(stdout, stderr string) string {
	if stderr == "" {
		return stdout
	}
	if stdout == "" {
		return stderr
	}
	type record struct{ text, time string }
	lines := make([]record, 0)
	for _, text := range []string{stdout, stderr} {
		for line := range strings.SplitSeq(text, "\n") {
			line = strings.TrimSuffix(line, "\r")
			if line == "" {
				continue
			}
			var stamp string
			if m := timestamp.FindStringSubmatch(line); m != nil {
				stamp = m[1]
			}
			lines = append(lines, record{line, stamp})
		}
	}
	slices.SortStableFunc(lines, func(a, b record) int { return strings.Compare(a.time, b.time) })
	var text strings.Builder
	for i, line := range lines {
		if i != 0 {
			text.WriteByte('\n')
		}
		text.WriteString(line.text)
	}
	return text.String()
}
