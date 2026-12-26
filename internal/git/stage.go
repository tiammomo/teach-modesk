package git

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	indexPath    = ".git/index"
	lockPath     = ".git/index.lock"
	indexLimit   = 32 << 20
	workingLimit = 8 << 20
)

var forbidden = regexp.MustCompile("[\\x00-\\x1f\\x7f\\\\:\u202a-\u202e\u2066-\u2069]")

func validateTarget(path, group string) error {
	invalid := bad("只能操作单个常规文件。")
	if historyFile(path) != nil || utf8.RuneCountInString(path) > 2048 || forbidden.MatchString(path) ||
		(group != "work" && group != "staged" && group != "untracked") {
		return invalid
	}
	for part := range strings.SplitSeq(path, "/") {
		if strings.HasSuffix(part, ".") || strings.HasSuffix(part, " ") {
			return invalid
		}
	}
	return nil
}

func stale() error {
	return fail(409, "文件、分支或暂存区已变化，请刷新工作区并重新确认。")
}

// The ticket retains neither raw file contents nor index bytes.
type fileStamp struct {
	info   os.FileInfo
	digest [sha256.Size]byte
}

func (f fileStamp) matches(other fileStamp) bool {
	if f.info == nil || other.info == nil {
		return f.info == nil && other.info == nil
	}
	return os.SameFile(f.info, other.info) && f.info.Mode() == other.info.Mode() &&
		f.info.ModTime() == other.info.ModTime() && f.digest == other.digest
}

type state struct {
	head, branch, xy string
	index, working   fileStamp
}

func (s state) matches(other state) bool {
	return s.head == other.head && s.branch == other.branch && s.xy == other.xy &&
		s.index.matches(other.index) && s.working.matches(other.working)
}

type snapshot struct {
	state
	workingBytes, indexBytes []byte
}

type ticket struct {
	local                     *localAction
	remote                    *remoteAction
	cwd, path, group, session string
	state                     state
	expires                   time.Time
}

func checkFileShape(f os.FileInfo, size int64) bool { return f.Mode().IsRegular() && f.Size() <= size }

func readRegular(root *os.Root, name string, limit int64) (fileStamp, []byte, error) {
	info, err := root.Lstat(name)
	if errors.Is(err, os.ErrNotExist) {
		return fileStamp{}, nil, nil
	}
	if err != nil {
		return fileStamp{}, nil, err
	}
	invalid := fail(409, "仅支持小型常规文件，不支持链接或目录。")
	if !checkFileShape(info, limit) {
		return fileStamp{}, nil, invalid
	}
	f, err := root.Open(name)
	if err != nil {
		return fileStamp{}, nil, err
	}
	defer f.Close()
	opened, err := f.Stat()
	if err != nil || !os.SameFile(info, opened) || !checkFileShape(opened, limit) || !singleLink(f, opened) {
		return fileStamp{}, nil, invalid
	}
	content, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil {
		return fileStamp{}, nil, err
	}
	after, err := f.Stat()
	if err != nil || int64(len(content)) != info.Size() || after.ModTime() != info.ModTime() || after.Mode() != info.Mode() || !singleLink(f, after) {
		return fileStamp{}, nil, stale()
	}
	return fileStamp{info, sha256.Sum256(content)}, content, nil
}

// Updating a linked worktree, sparse checkout, split index or redirected
// object directory would require a different locking protocol.
func (r *repository) stageRoot() (*os.Root, error) {
	invalid := fail(409, "暂存仅支持使用独立 .git 目录和普通索引的完整工作区。")
	for _, p := range []string{".git", ".git/objects"} {
		info, err := os.Lstat(filepath.Join(r.cwd, p))
		if err != nil || !info.IsDir() {
			return nil, invalid
		}
	}
	top, err := r.git("rev-parse", "--show-toplevel")
	if err != nil {
		return nil, err
	}
	top, err = filepath.EvalSymlinks(strings.TrimSuffix(top, "\n"))
	if err != nil || top != r.cwd {
		return nil, invalid
	}
	dir, err := r.git("rev-parse", "--absolute-git-dir")
	if err != nil {
		return nil, err
	}
	if filepath.Clean(strings.TrimSuffix(dir, "\n")) != filepath.Join(r.cwd, ".git") {
		return nil, invalid
	}
	shared, err := r.git("rev-parse", "--shared-index-path")
	if err != nil {
		return nil, err
	}
	sparse, err := r.optional("config", "--bool", "--get", "core.sparsecheckout")
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(shared) != "" || strings.TrimSpace(sparse) == "true" {
		return nil, invalid
	}
	return os.OpenRoot(r.cwd)
}

func (r *repository) snapshot(root *os.Root, path, group string) (*snapshot, error) {
	parent := ""
	components := strings.Split(path, "/")
	for _, part := range components[:len(components)-1] {
		parent = filepath.Join(parent, part)
		info, err := root.Lstat(parent)
		if errors.Is(err, os.ErrNotExist) {
			break
		}
		if err != nil {
			return nil, err
		}
		if _, err = root.Lstat(filepath.Join(parent, ".git")); !info.IsDir() || !errors.Is(err, os.ErrNotExist) {
			return nil, fail(409, "不能通过链接或嵌套仓库操作文件。")
		}
	}
	s := &snapshot{}
	var err error
	if s.head, err = r.head(); err != nil {
		return nil, err
	}
	if s.branch, err = r.optional("symbolic-ref", "--quiet", "HEAD"); err != nil {
		return nil, err
	}
	if s.index, s.indexBytes, err = readRegular(root, indexPath, indexLimit); err != nil {
		return nil, err
	}
	if s.working, s.workingBytes, err = readRegular(root, path, workingLimit); err != nil {
		return nil, err
	}
	attrs, err := r.git("check-attr", "-z", "filter", "--", path)
	if err != nil {
		return nil, err
	}
	fields := nul(attrs)
	if len(fields) != 3 || fields[0] != path || fields[1] != "filter" || (fields[2] != "unset" && fields[2] != "unspecified") {
		return nil, fail(409, "文件使用 Git 过滤器，请在终端操作。")
	}
	status, err := r.git("status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignore-submodules=all", "--no-renames", "--", path)
	if err != nil {
		return nil, err
	}
	if len(status) < 4 || status[2:] != " "+path+"\x00" {
		return nil, stale()
	}
	s.xy = status[:2]
	if group == "untracked" {
		if s.xy != "??" || s.working.info == nil {
			return nil, stale()
		}
	} else {
		x, y := s.xy[0], s.xy[1]
		if !strings.ContainsAny(s.xy, "MAD") || !strings.Contains(" MAD", s.xy[:1]) || !strings.Contains(" MD", s.xy[1:]) || s.xy == "DD" ||
			(group == "staged" && x == ' ') || (group == "work" && y == ' ') ||
			(s.working.info == nil && !strings.Contains(s.xy, "D")) {
			return nil, stale()
		}
	}
	return s, nil
}

func (s *Service) prepare(r *repository, path, group, session string, input object) (object, error) {
	if err := validateTarget(path, group); err != nil {
		return nil, err
	}
	root, err := r.stageRoot()
	if err != nil {
		return nil, err
	}
	defer root.Close()
	snap, err := r.snapshot(root, path, group)
	if err != nil {
		return nil, err
	}
	if expected, ok := input["expectedDiff"]; ok && group != "untracked" {
		actual, err := r.patch(path, group, "", "")
		if err != nil {
			return nil, err
		}
		if actual != expected {
			return nil, stale()
		}
	}
	if expected, ok := input["branch"]; ok {
		actual, err := r.branch()
		if err != nil {
			return nil, err
		}
		if actual != expected {
			return nil, stale()
		}
	}

	token, err := s.issue(r, ticket{path: path, group: group, session: session, state: snap.state})
	if err != nil {
		return nil, err
	}

	result := object{"token": token, "path": path, "group": group, "status": snap.xy}
	if snap.working.info != nil {
		result["bytes"] = len(snap.workingBytes)
		sample := string(snap.workingBytes[:min(4096, len(snap.workingBytes))])
		if group == "untracked" && !strings.ContainsRune(sample, 0) {
			result["sample"] = sample
		}
	}
	return result, nil
}

func (s *Service) issue(r *repository, item ticket) (string, error) {
	var raw [24]byte
	rand.Read(raw[:])
	token := hex.EncodeToString(raw[:])
	current := time.Now()
	s.mu.Lock()
	if r.ctx.Err() != nil || s.lifetime.Err() != nil {
		s.mu.Unlock()
		return "", stale()
	}
	oldest := ""
	for key, t := range s.tickets {
		if !t.expires.After(current) {
			delete(s.tickets, key)
			continue
		}
		if oldest == "" || t.expires.Before(s.tickets[oldest].expires) {
			oldest = key
		}
	}
	if len(s.tickets) >= 128 {
		delete(s.tickets, oldest)
	}
	item.cwd, item.expires = r.cwd, current.Add(90*time.Second)
	s.tickets[token] = item
	s.mu.Unlock()
	return token, nil
}

func (s *Service) confirm(r *repository, path, group, session string, input object) (object, error) {
	key, _ := input["token"].(string)
	s.mu.Lock()
	t, ok := s.tickets[key]
	if !ok || t.local != nil || t.remote != nil || t.session != session || t.cwd != r.cwd || t.path != path || t.group != group || input["confirm"] != true || !t.expires.After(time.Now()) {
		s.mu.Unlock()
		return nil, fail(409, "确认已失效，请重新检查文件。")
	}
	delete(s.tickets, key)
	s.mu.Unlock()

	root, err := r.stageRoot()
	if err != nil {
		return nil, err
	}
	defer root.Close()
	lock, err := root.OpenFile(lockPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return nil, fail(409, "索引被其他任务占用或不可写，请稍后刷新。")
	}
	published := false
	initial, err := lock.Stat()
	owned := func() bool {
		stat, err := root.Lstat(lockPath)
		return err == nil && initial != nil && os.SameFile(initial, stat)
	}
	defer func() {
		lock.Close()
		if !published && owned() {
			_ = root.Remove(lockPath)
		}
	}()
	if err != nil {
		return nil, err
	}

	before, err := r.snapshot(root, path, group)
	if err != nil {
		return nil, err
	}
	if !t.state.matches(before.state) {
		return nil, stale()
	}
	updated, err := r.buildIndex(before, path, group)
	if err != nil {
		return nil, err
	}
	if _, err = lock.Write(updated); err != nil {
		return nil, err
	}
	if before.index.info != nil {
		if err = lock.Chmod(before.index.info.Mode().Perm()); err != nil {
			return nil, err
		}
	}
	if err = lock.Sync(); err != nil {
		return nil, err
	}
	if err = lock.Close(); err != nil {
		return nil, err
	}
	after, err := r.snapshot(root, path, group)
	if err != nil {
		return nil, err
	}
	if !t.state.matches(after.state) || !owned() {
		return nil, stale()
	}
	if err = r.ctx.Err(); err != nil {
		return nil, err
	}
	if err = root.Rename(lockPath, indexPath); err != nil {
		return nil, err
	}
	published = true
	return object{"updated": true}, nil
}
