// Package dock exposes a small, fixed set of local Docker operations. It does
// not connect to Docker at startup or when a browser is in demo mode.
package dock

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"

	"github.com/moyuan-teach/teach-modesk/internal/governance"
)

type runner func(context.Context, ...string) (string, error)

type Service struct {
	run      runner
	control  bool
	slots    chan struct{}
	mu       sync.Mutex
	changing map[string]bool
	plans    map[string]composePlan
	lifetime context.Context
	stop     context.CancelFunc
}

func New() *Service {
	return newService(cli, os.Getenv("DOCKDESK_ALLOW_CONTROL") == "1" && governance.Allowed("dock.control"))
}

func newService(run runner, control bool) *Service {
	lifetime, stop := context.WithCancel(context.Background())
	return &Service{
		run: run, control: control, slots: make(chan struct{}, 4), changing: make(map[string]bool), plans: make(map[string]composePlan),
		lifetime: lifetime, stop: stop,
	}
}

func (s *Service) Close() { s.stop() }

type problem struct {
	status  int
	message string
}

func (p *problem) Error() string { return p.message }

func fail(status int, message string) error {
	return &problem{status, message}
}

type object = map[string]any

var containerID = regexp.MustCompile("^[a-f0-9]{64}$")

func (s *Service) Handle(ctx context.Context, path, session string, body json.RawMessage) (any, int, error) {
	switch path {
	case "/api/docker/list", "/api/docker/networks", "/api/docker/volumes", "/api/docker/logs", "/api/docker/stats", "/api/docker/diagnostic", "/api/docker/control", "/api/docker/compose/preview", "/api/docker/compose/apply":
	default:
		return nil, 0, nil
	}
	select {
	case s.slots <- struct{}{}:
		defer func() { <-s.slots }()
	default:
		return nil, 429, errors.New("已有 4 个 Docker 请求在运行，请稍后重试。")
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	unregister := context.AfterFunc(s.lifetime, cancel)
	defer unregister()
	if ctx.Err() != nil || s.lifetime.Err() != nil {
		return nil, 408, errors.New("Docker 操作已取消。")
	}
	var request object
	if json.Unmarshal(body, &request) != nil || request == nil {
		return nil, 400, errors.New("请求需要有效的 JSON 对象。")
	}
	var result any
	var err error
	if strings.HasPrefix(path, "/api/docker/compose/") {
		result, err = s.compose(ctx, path, session, request)
	} else {
		result, err = s.dispatch(ctx, path, request)
	}
	if err != nil {
		var problem *problem
		if errors.As(err, &problem) {
			return nil, problem.status, err
		}
		if ctx.Err() != nil {
			return nil, 408, errors.New("Docker 操作已取消。请刷新核对实际状态。")
		}
		// Never forward a process error, since it may contain host paths or CLI output.
		return nil, 502, errors.New("读取本机 Docker 失败，请检查引擎状态和访问权限。")
	}
	return result, 200, nil
}

// Only query the columns displayed in the UI. Go template JSON encoding
// preserves tabs and newlines in user-supplied labels.
type column struct{ key, expression string }

var (
	containers = []column{
		{"id", ".ID"}, {"name", ".Names"}, {"state", ".State"}, {"status", ".Status"},
		{"image", ".Image"}, {"ports", ".Ports"}, {"project", `.Label "com.docker.compose.project"`},
		{"service", `.Label "com.docker.compose.service"`},
	}
	images = []column{
		{"id", ".ID"}, {"repository", ".Repository"}, {"tag", ".Tag"}, {"size", ".Size"}, {"age", ".CreatedSince"},
	}
	stats = []column{
		{"id", ".ID"}, {"cpu", ".CPUPerc"}, {"memory", ".MemUsage"}, {"percent", ".MemPerc"},
		{"network", ".NetIO"}, {"disk", ".BlockIO"}, {"pids", ".PIDs"},
	}
	volumes = []column{
		{"name", ".Name"}, {"driver", ".Driver"}, {"scope", ".Scope"}, {"project", `.Label "com.docker.compose.project"`},
	}
	networks = append([]column{{"id", ".ID"}}, volumes...)
)

type row = map[string]string

func format(spec []column) string {
	fields := make([]string, len(spec))
	for i, field := range spec {
		fields[i] = "{{json (" + field.expression + ")}}"
	}
	return strings.Join(fields, "\t")
}

func badFormat() error { return fail(502, "Docker CLI 返回格式异常，请核对版本。") }

func (s *Service) rows(ctx context.Context, spec []column, args ...string) ([]row, error) {
	text, err := s.run(ctx, args...)
	if err != nil {
		return nil, err
	}
	items := make([]row, 0)
	for line := range strings.SplitSeq(text, "\n") {
		line = strings.TrimSuffix(line, "\r")
		if line == "" {
			continue
		}
		fields := strings.SplitN(line, "\t", len(spec)+1)
		if len(fields) != len(spec) {
			return nil, badFormat()
		}
		item := make(row, len(fields))
		for i, field := range fields {
			var value *string
			if json.Unmarshal([]byte(field), &value) != nil || value == nil {
				return nil, badFormat()
			}
			item[spec[i].key] = *value
		}
		if args[0] == "ps" && !containerID.MatchString(item["id"]) {
			return nil, badFormat()
		}
		items = append(items, item)
	}
	return items, nil
}

func (s *Service) list(ctx context.Context, id string) ([]row, error) {
	args := []string{"ps", "--all", "--no-trunc", "--format", format(containers)}
	if id != "" {
		args = append(args, "--filter", "id="+id)
	}
	return s.rows(ctx, containers, args...)
}

func (s *Service) dispatch(ctx context.Context, path string, req object) (any, error) {
	switch path {
	case "/api/docker/networks":
		items, err := s.rows(ctx, networks, "network", "ls", "--no-trunc", "--format", format(networks))
		return object{"items": items}, err
	case "/api/docker/volumes":
		items, err := s.rows(ctx, volumes, "volume", "ls", "--format", format(volumes))
		return object{"items": items}, err
	case "/api/docker/list":
		rows, err := s.list(ctx, "")
		if err != nil {
			return nil, err
		}
		refs, err := s.rows(ctx, images, "image", "ls", "--no-trunc", "--format", format(images))
		return object{"containers": rows, "images": refs, "control": s.control, "host": localHost()}, err
	}
	id, _ := req["id"].(string)
	if !containerID.MatchString(id) {
		return nil, fail(400, "请使用完整的容器 ID。")
	}
	switch path {
	case "/api/docker/logs":
		tail, _ := req["tail"].(float64)
		if tail != 50 && tail != 200 && tail != 500 {
			return nil, fail(400, "不支持此日志行数。")
		}
		logs, err := s.run(ctx, "logs", "--timestamps", "--tail", strconv.Itoa(int(tail)), id)
		return object{"text": logs}, err
	case "/api/docker/stats":
		rows, err := s.rows(ctx, stats, "stats", "--no-stream", "--no-trunc", "--format", format(stats), id)
		if err != nil {
			return nil, err
		}
		if len(rows) != 1 || rows[0]["id"] != id || rows[0]["cpu"] == "--" {
			return nil, fail(409, "未收到该容器的有效快照，请刷新列表核对运行状态。")
		}
		return rows[0], nil
	case "/api/docker/diagnostic":
		text, err := s.run(ctx, "inspect", "--type", "container", "--format", diagnosticTemplate, id)
		if err != nil {
			return nil, err
		}
		return parseDiagnostic(text, id)
	case "/api/docker/control":
		return s.change(ctx, id, req)
	}
	return nil, fail(404, "不存在此接口。")
}

var transitions = map[string][]string{
	"start":   {"exited", "created"},
	"stop":    {"running", "restarting"},
	"restart": {"running", "restarting"},
}

func (s *Service) change(ctx context.Context, id string, req object) (any, error) {
	if !s.control {
		return nil, fail(409, "当前服务只允许查看。")
	}
	action, _ := req["action"].(string)
	allowed, ok := transitions[action]
	if !ok || req["confirm"] != true {
		return nil, fail(400, "请确认要执行的容器操作。")
	}
	s.mu.Lock()
	if s.changing[id] {
		s.mu.Unlock()
		return nil, fail(409, "此容器有正在执行的操作。")
	}
	s.changing[id] = true
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		delete(s.changing, id)
		s.mu.Unlock()
	}()
	current, err := s.list(ctx, id)
	if err != nil {
		return nil, err
	}
	if len(current) != 1 || current[0]["id"] != id || current[0]["name"] != req["name"] ||
		current[0]["state"] != req["state"] || !slices.Contains(allowed, current[0]["state"]) {
		return nil, fail(409, "容器或运行状态已变化，请刷新后重试。")
	}
	if err = ctx.Err(); err != nil {
		return nil, err
	}
	_, err = s.run(ctx, "container", action, id)
	return object{"ok": true}, err
}
