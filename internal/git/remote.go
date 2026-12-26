package git

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type remoteAction struct {
	operation, branch, head, tracking, remote string
}

func remoteChanged() error {
	return fail(409, "远端或本机状态已变化，请重新获取并核对分支。")
}
func (a remoteAction) trackRef() string { return "refs/remotes/origin/" + a.branch }

func (t *remoteTarget) inspect(r *repository, root *os.Root, operation string) (remoteAction, error) {
	var a remoteAction
	_, snap, err := r.localState(root, "remote", "sync")
	if err != nil {
		return a, err
	}
	if !newBranch.MatchString(snap.branch) || strings.EqualFold(snap.branch, "HEAD") {
		return a, bad("远程协作仅支持常规分支名。")
	}
	a.operation, a.head, a.branch = operation, snap.head, snap.branch
	for _, name := range []string{"index.lock", "shallow", "objects/info/alternates", "objects/info/http-alternates", "info/grafts"} {
		if _, err := root.Lstat(".git/" + name); !errors.Is(err, os.ErrNotExist) {
			return a, fail(409, "请使用完整独立仓库，等待其他 Git 操作结束后重试。")
		}
	}
	for child := ".git/" + a.trackRef(); child != ".git"; child = filepath.ToSlash(filepath.Dir(child)) {
		info, err := root.Lstat(child)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil || info.Mode()&os.ModeSymlink != 0 {
			return a, fail(409, "跟踪引用路径不可用。")
		}
	}
	for _, ref := range []string{a.trackRef(), "refs/heads/" + a.branch} {
		if target, err := r.optional("symbolic-ref", "--quiet", ref); err != nil || target != "" {
			return a, fail(409, "不允许重定向分支或跟踪引用。")
		}
	}
	urls, err := r.git("config", "--local", "--no-includes", "--null", "--get-all", "remote.origin.url")
	if err != nil || urls != t.address+"\x00" {
		return a, fail(409, "origin 必须与启动时授权的唯一地址完全一致。")
	}
	// Reject ambiguous destinations and non-standard merge behavior, even
	// though the transport itself runs in an isolated Git directory.
	blocked, err := r.optional("config", "--null", "--name-only", "--get-regexp", `^(remote\.origin\.(pushurl|mirror|receivepack|uploadpack|promisor)|url\..*\.(pushinsteadof|insteadof)|branch\..*\.mergeoptions|filter\..*|merge\..*\.driver|merge\.verifysignatures|core\.worktree|extensions\.partialclone)$`)
	if err != nil || blocked != "" {
		return a, fail(409, "仓库包含自定义远程、过滤器或合并配置，请在终端完成同步。")
	}
	id, err := r.optional("rev-parse", "--quiet", "--verify", a.trackRef())
	a.tracking = strings.TrimSpace(id)
	if err != nil || (a.tracking != "" && !validOID.MatchString(a.tracking)) {
		return a, remoteChanged()
	}
	return a, nil
}

func (r *repository) distance(a remoteAction) (ahead, behind int, err error) {
	if a.tracking == "" {
		return 0, 0, nil
	}
	text, err := r.git("rev-list", "--left-right", "--count", a.head+"..."+a.tracking, "--")
	fields := strings.Fields(text)
	if err != nil || len(fields) != 2 {
		return 0, 0, remoteChanged()
	}
	ahead, e1 := strconv.Atoi(fields[0])
	behind, e2 := strconv.Atoi(fields[1])
	if e1 != nil || e2 != nil || ahead < 0 || behind < 0 {
		return 0, 0, remoteChanged()
	}
	return ahead, behind, nil
}

func (r *repository) changedFiles(a remoteAction) ([]object, error) {
	from, to := a.head, a.tracking
	if a.operation == "push" {
		from, to = to, from
	}
	raw, err := r.git("diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--ignore-submodules=none", "--raw", "-z", from, to, "--")
	if err != nil {
		return nil, err
	}
	items := nul(raw)
	if len(items)%2 != 0 || len(items) > 2*fileLimit {
		return nil, fail(409, "变更超过 500 个文件，请在终端核对后操作。")
	}
	files := make([]object, 0, len(items)/2)
	for i := 0; i < len(items); i += 2 {
		meta, path := strings.Fields(strings.TrimPrefix(items[i], ":")), items[i+1]
		if len(meta) != 5 || (meta[0] != "000000" && !regular(meta[0])) || (meta[1] != "000000" && !regular(meta[1])) ||
			(meta[4] != "A" && meta[4] != "D" && meta[4] != "M") || validateTarget(path, "staged") != nil {
			return nil, fail(409, "变更中包含链接、子模块或不支持的路径，请在终端核对。")
		}
		files = append(files, object{"status": meta[4], "path": path})
	}
	return files, nil
}

func (r *repository) requireClean() error {
	// Status alone may hide changes marked assume-unchanged or skip-worktree.
	entries, err := r.git("ls-files", "-v", "-z", "--")
	if err != nil {
		return err
	}
	for _, entry := range nul(entries) {
		if !strings.HasPrefix(entry, "H ") {
			return fail(409, "索引含隐藏修改或特殊标记，请在终端核对后再快进。")
		}
	}
	changes, err := r.git("status", "--porcelain=v1", "-z", "--untracked-files=normal", "--ignore-submodules=none", "--no-renames")
	if err != nil || changes != "" {
		return fail(409, "快进前请先处理暂存区、工作区和未跟踪文件。")
	}
	return nil
}

func (s *Service) syncRemote(r *repository, session, route string, input object) (object, error) {
	ctx, cancel := context.WithTimeout(r.ctx, 75*time.Second)
	defer cancel()
	r.ctx = ctx
	op, _ := input["operation"].(string)
	if route == "/api/git/remote" {
		op = "status"
	} else if op != "fetch" && op != "ff" && op != "push" {
		return nil, bad("不支持此远程操作。")
	}
	var expected *remoteAction
	if route == "/api/git/apply-remote" {
		key, _ := input["token"].(string)
		s.mu.Lock()
		t := s.tickets[key]
		if t.remote == nil || t.remote.operation != op || t.session != session || t.cwd != r.cwd ||
			!t.expires.After(time.Now()) || input["confirm"] != true || input["confirmBranch"] != t.remote.branch {
			s.mu.Unlock()
			return nil, fail(409, "确认已失效或分支名不匹配，请重新预览。")
		}
		delete(s.tickets, key)
		s.mu.Unlock()
		expected = t.remote
	}
	root, err := r.stageRoot()
	if err != nil {
		return nil, err
	}
	defer root.Close()
	a, err := s.remote.inspect(r, root, op)
	if err != nil {
		return nil, err
	}
	if input["head"] != a.head || input["branch"] != a.branch {
		return nil, stale()
	}
	if expected != nil && (expected.head != a.head || expected.branch != a.branch || expected.tracking != a.tracking) {
		return nil, remoteChanged()
	}
	ahead, behind, err := r.distance(a)
	if err != nil {
		return nil, err
	}
	info := object{"head": a.head, "branch": a.branch, "tracking": a.tracking, "ahead": ahead, "behind": behind, "destination": s.remote.address}
	if op == "status" {
		return info, nil
	}
	if input["tracking"] != a.tracking {
		return nil, remoteChanged()
	}
	if op != "fetch" {
		if a.tracking == "" || (op == "ff" && (ahead != 0 || behind == 0)) || (op == "push" && (behind != 0 || ahead == 0)) {
			return nil, fail(409, "请先获取远端。仅允许单向快进，分叉需要在终端处理。")
		}
		if op == "ff" {
			if err = r.requireClean(); err != nil {
				return nil, err
			}
		}
		files, err := r.changedFiles(a)
		if err != nil {
			return nil, err
		}
		info["files"] = files
	}
	// The status endpoint never contacts the destination. Preview reads the
	// exact remote ref, and confirmation verifies it again before any change.
	err = s.remote.transport(r, a.head, func(worker *repository) error {
		remote, err := s.remote.tip(worker, a.branch)
		if err != nil {
			return err
		}
		if op != "fetch" && a.tracking != remote {
			return remoteChanged()
		}
		a.remote = remote
		if expected == nil {
			return nil
		}
		if a != *expected {
			return remoteChanged()
		}
		if op == "fetch" && a.tracking != remote {
			if err = s.remote.fetch(worker, a); err != nil {
				return err
			}
			if a.tracking != "" {
				if _, err = r.git("merge-base", "--is-ancestor", a.tracking, a.remote); err != nil {
					return fail(409, "远端历史已改写，保留现有跟踪分支。请先在终端核查。")
				}
			}
		}
		check, err := s.remote.inspect(r, root, op)
		if err != nil {
			return err
		}
		check.remote = remote
		if check != a {
			return remoteChanged()
		}
		return r.applyRemote(s.remote, worker, a)
	})
	if err != nil {
		return nil, err
	}
	info["remote"] = a.remote
	if expected == nil {
		token, err := s.issue(r, ticket{session: session, remote: &a})
		if err != nil {
			return nil, err
		}
		info["token"] = token
	}
	return info, nil
}

func (r *repository) applyRemote(t *remoteTarget, worker *repository, a remoteAction) error {
	switch a.operation {
	case "ff":
		if err := r.requireClean(); err != nil {
			return err
		}
		_, err := r.git("merge", "--ff-only", "--no-overwrite-ignore", "--no-edit", "--no-autostash", "--no-stat", "--no-log", "--no-gpg-sign", "--", a.remote)
		if err != nil {
			return fail(409, "快进未确认，请核对工作区、忽略文件和当前分支。")
		}
		head, err := r.head()
		if err != nil || head != a.remote {
			return remoteChanged()
		}
		return nil
	case "push":
		if _, err := r.git("merge-base", "--is-ancestor", a.remote, a.head); err != nil {
			return remoteChanged()
		}
		if err := t.push(worker, a); err != nil {
			return err
		}
		a.remote = a.head
	}
	if a.remote == a.tracking {
		return nil
	}
	if _, err := r.git("update-ref", "--no-deref", "-m", "GitDesk "+a.operation, a.trackRef(), a.remote, a.tracking); err != nil {
		if a.operation == "push" {
			return fail(409, "已推送，但本机跟踪引用未更新，请重新获取。")
		}
		return remoteChanged()
	}
	return nil
}
