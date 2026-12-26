package git

import (
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

// Never switch branches, touch worktree content, push or pass arbitrary Git
// arguments. Branch creation only makes a new pointer at the inspected HEAD.
// A commit publishes an immutable tree built from the exact reviewed index.
type localAction struct {
	operation, value string
	author, email    string
}

var newBranch = regexp.MustCompile(`^[\p{L}\p{N}_][\p{L}\p{N}_./-]{0,127}$`)

func (r *repository) localState(root *os.Root, op, value string) (*localAction, *snapshot, error) {
	for _, name := range []string{"MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "REBASE_HEAD", "BISECT_LOG", "rebase-merge", "rebase-apply", "sequencer", "commondir", "worktrees"} {
		if _, err := root.Lstat(".git/" + name); !errors.Is(err, os.ErrNotExist) {
			return nil, nil, fail(409, "请先在 Git 终端检查正在进行的操作或关联工作区。")
		}
	}
	if value == "" || strings.TrimSpace(value) != value || strings.ContainsAny(value, "\r\n\x00") ||
		!utf8.ValidString(value) || utf8.RuneCountInString(value) > 160 || strings.ContainsAny(value, "\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069") {
		return nil, nil, bad("请填写有效的单行提交标题或新分支名。")
	}
	head, err := r.head()
	if err != nil {
		return nil, nil, err
	}
	_, raw, err := readRegular(root, ".git/HEAD", 4096)
	if err != nil {
		return nil, nil, err
	}
	branch, ok := strings.CutPrefix(strings.TrimSuffix(string(raw), "\n"), "ref: refs/heads/")
	if !ok || branch == "" || forbidden.MatchString(branch) || !validOID.MatchString(head) {
		return nil, nil, fail(409, "仅支持已存在提交且当前指向普通本地分支的仓库。")
	}
	snap := &snapshot{state: state{branch: branch, head: head}}
	for _, name := range []string{branch, value} {
		if op != "branch" && name != branch {
			continue
		}
		if name != branch && (!newBranch.MatchString(name) || strings.EqualFold(name, "HEAD")) {
			return nil, nil, bad("无效的分支名。")
		}
		if _, err = r.git("check-ref-format", "refs/heads/"+name); err != nil {
			return nil, nil, bad("无效的分支名。")
		}
		// Refuse redirected refs and paths beneath linked directories.
		for path := ".git/refs/heads/" + name; path != ".git"; path = filepath.ToSlash(filepath.Dir(path)) {
			info, e := root.Lstat(path)
			if errors.Is(e, os.ErrNotExist) {
				continue
			}
			if e != nil || info.Mode()&os.ModeSymlink != 0 {
				return nil, nil, fail(409, "分支路径无效。")
			}
		}
	}
	act := &localAction{operation: op, value: value}
	switch op {
	case "remote":
	// The remote flow reuses the same checked HEAD and worktree restrictions.
	case "branch":
		exists, err := r.optional("rev-parse", "--quiet", "--verify", "refs/heads/"+value)
		if err != nil {
			return nil, nil, err
		}
		if exists != "" {
			return nil, nil, fail(409, "该分支名已存在，请选择其他名称。")
		}
	case "commit":
		if signed, err := r.optional("config", "--bool", "--get", "commit.gpgsign"); err != nil || strings.TrimSpace(signed) == "true" {
			return nil, nil, fail(409, "此仓库使用提交签名，请在本机终端提交。")
		}
		// Only use explicitly configured repository identities. Do not infer a
		// name or email from the current machine or expose global settings.
		for key, dest := range map[string]*string{"user.name": &act.author, "user.email": &act.email} {
			text, err := r.optional("config", "--local", "--get", key)
			text = strings.TrimSuffix(text, "\n")
			if err != nil || text == "" || len(text) > 256 || strings.TrimSpace(text) != text || strings.ContainsAny(text, "<>\r\n\x00") || !readable(text) {
				return nil, nil, fail(409, "请先在本机仓库配置有效的 user.name 和 user.email。")
			}
			*dest = text
		}
		snap.index, snap.indexBytes, err = readRegular(root, indexPath, indexLimit)
		if err != nil || snap.index.info == nil {
			return nil, nil, fail(409, "请先暂存需要提交的文件。")
		}
	default:
		return nil, nil, bad("不支持此 Git 操作。")
	}
	return act, snap, nil
}

func (r *repository) commitPreview() (string, error) {
	args := []string{"diff", "--cached", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", "--ignore-submodules=none"}
	raw, err := r.git(append(args, "--raw", "-z", "--")...)
	if err != nil {
		return "", err
	}
	items := nul(raw)
	if len(items) == 0 {
		return "", fail(409, "没有已暂存的修改。")
	}
	if len(items)%2 != 0 || len(items) > fileLimit*2 {
		return "", fail(409, "暂存变更数量超过可预览范围。")
	}
	for i := 0; i < len(items); i += 2 {
		meta := strings.Fields(strings.TrimPrefix(items[i], ":"))
		if len(meta) != 5 || (meta[0] != "000000" && !regular(meta[0])) || (meta[1] != "000000" && !regular(meta[1])) ||
			(meta[4] != "A" && meta[4] != "D" && meta[4] != "M") || validateTarget(items[i+1], "staged") != nil {
			return "", fail(409, "暂存区包含冲突、链接、子模块或不支持的路径。")
		}
	}
	patch, err := r.command(false, 512<<10, append(args, "--")...)
	if err != nil {
		return "", err
	}
	if !readable(patch) || strings.Contains(patch, "\nBinary files ") || patch == "" {
		return "", fail(409, "仅支持可完整预览的 UTF-8 文本修改。")
	}
	return patch, nil
}

func (s *Service) local(r *repository, session string, input object, apply bool) (object, error) {
	op, _ := input["operation"].(string)
	value, _ := input["value"].(string)
	if op != "commit" && op != "branch" {
		return nil, bad("不支持此 Git 操作。")
	}
	root, err := r.stageRoot()
	if err != nil {
		return nil, err
	}
	defer root.Close()
	var saved ticket
	if apply {
		key, _ := input["token"].(string)
		s.mu.Lock()
		saved = s.tickets[key]
		if saved.local == nil || saved.session != session || saved.cwd != r.cwd || !saved.expires.After(time.Now()) ||
			input["confirm"] != true || saved.local.operation != op || saved.local.value != value {
			s.mu.Unlock()
			return nil, fail(409, "确认失效，请重新预览。")
		}
		delete(s.tickets, key)
		s.mu.Unlock()
		lock, err := root.OpenFile(lockPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			return nil, fail(409, "暂存区正被占用或不可写，请刷新后重试。")
		}
		info, err := lock.Stat()
		defer func() {
			lock.Close()
			if now, e := root.Lstat(lockPath); e == nil && info != nil && os.SameFile(info, now) {
				_ = root.Remove(lockPath)
			}
		}()
		if err != nil {
			return nil, err
		}
	}
	act, before, err := r.localState(root, op, value)
	if err != nil {
		return nil, err
	}
	if input["branch"] != before.branch || input["head"] != before.head {
		return nil, stale()
	}
	if !apply {
		patch := ""
		if op == "commit" {
			patch, err = r.commitPreview()
			if err != nil {
				return nil, err
			}
			index, _, err := readRegular(root, indexPath, indexLimit)
			if err != nil || !before.index.matches(index) {
				return nil, stale()
			}
		}
		token, err := s.issue(r, ticket{session: session, local: act, state: before.state})
		if err != nil {
			return nil, err
		}
		return object{"token": token, "patch": patch, "author": act.author, "email": act.email}, nil
	}
	if *saved.local != *act || !saved.state.matches(before.state) {
		return nil, stale()
	}
	target, old, next := value, "", before.head
	if op == "commit" {
		dir, err := os.MkdirTemp("", "gitdesk-tree-")
		if err != nil {
			return nil, err
		}
		defer os.RemoveAll(dir)
		path := filepath.Join(dir, "index")
		if err = os.WriteFile(path, before.indexBytes, 0600); err != nil {
			return nil, err
		}
		worker := *r
		worker.env = append(r.env, "GIT_INDEX_FILE="+path, "GIT_AUTHOR_NAME="+act.author, "GIT_AUTHOR_EMAIL="+act.email,
			"GIT_COMMITTER_NAME="+act.author, "GIT_COMMITTER_EMAIL="+act.email)
		tree, err := worker.git("write-tree")
		tree = strings.TrimSpace(tree)
		if err != nil || !validOID.MatchString(tree) {
			return nil, stale()
		}
		newID, err := worker.git("commit-tree", "--no-gpg-sign", tree, "-p", before.head, "-m", value)
		next = strings.TrimSpace(newID)
		if err != nil || !validOID.MatchString(next) {
			return nil, fail(409, "无法创建本地提交对象，请核对用户配置和文件权限。")
		}
		target, old = before.branch, before.head
	}
	// Compare-and-swap the ref last. An empty old value only permits creation.
	after, check, err := r.localState(root, op, value)
	if err != nil || *after != *act || !before.state.matches(check.state) {
		return nil, stale()
	}
	if _, err = r.git("update-ref", "--no-deref", "-m", "GitDesk "+op, "refs/heads/"+target, next, old); err != nil {
		return nil, fail(409, "无法更新本地分支。请先刷新仓库，核对已生效的变更。")
	}
	return object{"branch": target, "head": next}, nil
}
