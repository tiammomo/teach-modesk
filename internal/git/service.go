// Package git reads a trusted local worktree through a bounded Git CLI.
// Changes are opt-in and require a single-use preview ticket.
package git

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"sync"

	"github.com/moyuan-teach/teach-modesk/internal/governance"
)

type object = map[string]any
type problem struct {
	status  int
	message string
}

func (p *problem) Error() string            { return p.message }
func fail(status int, message string) error { return &problem{status, message} }
func bad(message string) error              { return fail(400, message) }

type Service struct {
	allowStage bool
	remote     *remoteTarget
	changeMu   sync.Mutex
	mu         sync.Mutex
	tickets    map[string]ticket
	lifetime   context.Context
	close      context.CancelFunc
}

func New() *Service {
	ctx, cancel := context.WithCancel(context.Background())
	return &Service{allowStage: os.Getenv("GITDESK_ALLOW_STAGE") == "1" && governance.Allowed("git.write"),
		remote:  authorizedRemote(),
		tickets: make(map[string]ticket), lifetime: ctx, close: cancel}
}
func (s *Service) Close() {
	s.close()
	s.mu.Lock()
	clear(s.tickets)
	s.mu.Unlock()
}

func (s *Service) Handle(ctx context.Context, path, session string, body json.RawMessage) (any, int, error) {
	switch path {
	case "/api/git/remote", "/api/git/prepare-remote", "/api/git/apply-remote", "/api/git/prepare-local", "/api/git/apply-local", "/api/git/overview", "/api/git/files", "/api/git/patch", "/api/git/conflict", "/api/git/prepare", "/api/git/stage", "/api/git/compare", "/api/git/file-log", "/api/git/file-revision":
	default:
		return nil, 0, nil
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	unregister := context.AfterFunc(s.lifetime, cancel)
	defer unregister()
	if ctx.Err() != nil || s.lifetime.Err() != nil {
		return nil, 408, errors.New("Git 读取已取消。")
	}
	var input object
	if json.Unmarshal(body, &input) != nil || input == nil {
		return nil, 400, errors.New("请求需要有效的 JSON 对象。")
	}
	result, err := s.dispatch(ctx, path, session, input)
	if err != nil {
		var p *problem
		if errors.As(err, &p) {
			return nil, p.status, p
		}
		if ctx.Err() != nil {
			return nil, 408, errors.New("Git 读取已取消。")
		}
		// File system errors include paths. Never send them or Git stderr
		// to the browser.
		return nil, 409, errors.New("工作区文件不可用，请检查权限并刷新。")
	}
	return result, 200, nil
}

func (s *Service) dispatch(ctx context.Context, route, session string, input object) (any, error) {
	repo, _ := input["repo"].(string)
	r, err := openRepository(ctx, repo)
	if err != nil {
		return nil, err
	}
	path, _ := input["path"].(string)
	group, _ := input["group"].(string)
	base, _ := input["base"].(string)
	oid, _ := input["oid"].(string)
	// GitDesk can serve multiple tabs. Serialize writes to the authorized
	// worktree with remote checks so another tab cannot stage or commit
	// between the final branch check and the native fast-forward.
	if s.remote != nil && s.remote.repo == r.cwd {
		switch route {
		case "/api/git/remote", "/api/git/prepare-remote", "/api/git/apply-remote", "/api/git/stage", "/api/git/apply-local":
			if !s.changeMu.TryLock() {
				return nil, fail(409, "正在处理另一次变更，请稍后重试。")
			}
			defer s.changeMu.Unlock()
		}
	}
	switch route {
	case "/api/git/overview":
		ref, ok := input["ref"].(string)
		if !ok && input["ref"] != nil {
			return nil, bad("找不到该引用，请返回全部提交。")
		}
		result, err := r.overview(ref, s.allowStage)
		if err != nil {
			return nil, err
		}
		result["allowRemote"] = s.remote != nil && r.cwd == s.remote.repo && session != ""
		return result, nil
	case "/api/git/remote", "/api/git/prepare-remote", "/api/git/apply-remote":
		if s.remote == nil || r.cwd != s.remote.repo || session == "" {
			return nil, fail(405, "此仓库未授权远程协作。")
		}
		return s.syncRemote(r, session, route, input)
	case "/api/git/files":
		return r.commitFiles(oid)
	case "/api/git/patch":
		diff, err := r.patch(path, group, base, oid)
		return object{"diff": diff}, err
	case "/api/git/conflict":
		return r.conflict(path)
	case "/api/git/compare":
		return r.compare(base, oid, input["download"] == true)
	case "/api/git/file-log":
		_, specified := input["oid"]
		return r.history(path, oid, specified)
	case "/api/git/file-revision":
		return r.revision(path, oid)
	case "/api/git/prepare-local", "/api/git/apply-local":
		if !s.allowStage || session == "" {
			return nil, fail(405, "此服务未启用本地 Git 操作。")
		}
		return s.local(r, session, input, route == "/api/git/apply-local")
	case "/api/git/prepare", "/api/git/stage":
		if !s.allowStage || session == "" {
			return nil, fail(405, "此服务未启用暂存。")
		}
		if route == "/api/git/prepare" {
			return s.prepare(r, path, group, session, input)
		}
		return s.confirm(r, path, group, session, input)
	}
	return nil, fail(404, "不存在此接口。")
}
