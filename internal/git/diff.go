package git

import (
	"path/filepath"
	"strconv"
	"strings"
	"unicode/utf8"
)

var safeDiff = []string{"--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "--ignore-submodules=all"}

const fileLimit = 500

func parseChanges(status string) ([]object, error) {
	items := make([]object, 0)
	for entry := range strings.SplitSeq(status, "\x00") {
		if entry == "" {
			continue
		}
		if len(entry) < 4 || entry[2] != ' ' {
			return nil, bad("无法读取文件状态。")
		}
		xy, path := entry[:2], entry[3:]
		add := func(group, status string) {
			items = append(items, object{"group": group, "status": status, "path": path})
		}
		switch xy {
		case "??":
			add("untracked", "?")
		case "DD", "AU", "UD", "UA", "DU", "AA", "UU":
			add("conflict", "U")
		default:
			if xy[0] != ' ' {
				add("staged", xy[:1])
			}
			if xy[1] != ' ' {
				add("work", xy[1:2])
			}
		}
		if len(items) > fileLimit {
			break
		}
	}
	return items, nil
}

func (r *repository) overview(ref string, allowStage bool) (object, error) {
	heads, err := r.git("for-each-ref", "--format=%(refname)%00%(objectname)%00%(*objectname)", "--sort=-committerdate", "refs/heads", "refs/remotes", "refs/tags")
	if err != nil {
		return nil, err
	}
	var focus string
	refs := make([]object, 0)
	for line := range strings.SplitSeq(heads, "\n") {
		if line == "" {
			continue
		}
		id, rest, _ := strings.Cut(line, "\x00")
		oid, peeled, _ := strings.Cut(rest, "\x00")
		if peeled != "" {
			oid = peeled
		}
		kind, name, _ := strings.Cut(strings.TrimPrefix(id, "refs/"), "/")
		if name == "" || !validOID.MatchString(oid) {
			return nil, bad("无法解析仓库引用。")
		}
		refs = append(refs, object{"id": id, "type": kind, "name": name, "hash": oid})
		if id == ref {
			focus = oid
		}
	}
	if ref != "" && focus == "" {
		return nil, bad("找不到该引用，请返回全部提交。")
	}
	branch, err := r.branch()
	if err != nil {
		return nil, err
	}
	tip, err := r.head()
	if err != nil {
		return nil, err
	}
	mode := "--untracked-files=normal"
	if allowStage {
		mode = "--untracked-files=all"
	}
	status, err := r.git("status", "--porcelain=v1", "-z", mode, "--ignore-submodules=all", "--no-renames")
	if err != nil {
		return nil, err
	}
	changes, err := parseChanges(status)
	if err != nil {
		return nil, err
	}

	logArgs := []string{"log", "--topo-order", "-n", "201", "-z", "--format=%H%x00%P%x00%an%x00%aI%x00%s"}
	if focus != "" {
		logArgs = append(logArgs, focus)
	} else {
		logArgs = append(logArgs, "--branches", "--remotes", "--tags")
		if tip != "" {
			logArgs = append(logArgs, "HEAD")
		}
	}
	log, err := r.git(append(logArgs, "--")...)
	if err != nil {
		return nil, err
	}
	fields := nul(log)
	commits := make([]object, 0)
	for i := 0; i+4 < len(fields); i += 5 {
		parents := []string{}
		if fields[i+1] != "" {
			parents = strings.Fields(fields[i+1])
		}
		commits = append(commits, object{"hash": fields[i], "parents": parents, "author": fields[i+2], "time": fields[i+3], "subject": fields[i+4]})
	}
	return object{
		"name": filepath.Base(r.cwd), "branch": branch, "tip": tip, "refs": refs, "allowStage": allowStage, "allowLocal": allowStage,
		"commits": commits[:min(200, len(commits))], "more": len(commits) > 200,
		"changes": changes[:min(fileLimit, len(changes))], "moreChanges": len(changes) > fileLimit,
	}, nil
}

func commitArgs(oid string) ([]string, error) {
	if !validOID.MatchString(oid) {
		return nil, bad("无效的提交标识。")
	}
	args := append([]string{"show", "--format=", "--diff-merges=first-parent", "--root"}, safeDiff...)
	return append(args, oid+"^{commit}"), nil
}
func (r *repository) commitFiles(oid string) (object, error) {
	args, err := commitArgs(oid)
	if err != nil {
		return nil, err
	}
	text, err := r.git(append(args, "--name-status", "-z", "--")...)
	if err != nil {
		return nil, err
	}
	fields := nul(text)
	files := make([]object, 0)
	for i := 0; i+1 < len(fields) && len(files) < fileLimit; i += 2 {
		files = append(files, object{"status": fields[i], "path": fields[i+1], "group": "commit"})
	}
	return object{"files": files, "more": len(fields) > 2*fileLimit}, nil
}

func comparison(base, oid string) ([]string, error) {
	if !validOID.MatchString(base) || !validOID.MatchString(oid) {
		return nil, bad("需要两个完整的提交标识。")
	}
	args := append([]string{"diff"}, safeDiff...)
	return append(args, base+"^{commit}", oid+"^{commit}"), nil
}
func (r *repository) compare(base, oid string, download bool) (object, error) {
	args, err := comparison(base, oid)
	if err != nil {
		return nil, err
	}
	if download {
		diff, err := r.git(append(args, "--")...)
		if err != nil {
			return nil, err
		}
		if !utf8.ValidString(diff) || strings.ContainsRune(diff, utf8.RuneError) {
			return nil, bad("差异含非 UTF-8 内容，请在终端导出。")
		}
		return object{"diff": diff}, nil
	}
	raw, err := r.git(append(args, "--name-status", "-z", "--")...)
	if err != nil {
		return nil, err
	}
	stats, err := r.git(append(args, "--numstat", "-z", "--")...)
	if err != nil {
		return nil, err
	}
	names, counts := nul(raw), nul(stats)
	unmatched := bad("无法关联变更数量，请在终端核对。")
	if len(names) != 2*len(counts) {
		return nil, unmatched
	}
	files := make([]object, 0)
	added, removed, binary := 0, 0, 0
	for i, line := range counts {
		add, rest, _ := strings.Cut(line, "\t")
		del, path, ok := strings.Cut(rest, "\t")
		if !ok || path != names[2*i+1] {
			return nil, unmatched
		}
		file := object{"status": names[2*i], "path": path, "group": "compare"}
		if add == "-" && del == "-" {
			binary++
		} else {
			a, errA := strconv.Atoi(add)
			b, errB := strconv.Atoi(del)
			if errA != nil || errB != nil || a < 0 || b < 0 {
				return nil, unmatched
			}
			file["added"], file["removed"] = a, b
			added += a
			removed += b
		}
		if len(files) < fileLimit {
			files = append(files, file)
		}
	}
	return object{"files": files, "more": len(counts) > fileLimit, "total": len(counts), "added": added, "removed": removed, "binary": binary}, nil
}

func checkFile(path string) error {
	if path == "" || strings.ContainsRune(path, 0) || filepath.IsAbs(path) {
		return bad("无效的文件路径。")
	}
	for part := range strings.SplitSeq(strings.ReplaceAll(path, "\\", "/"), "/") {
		if part == "" || part == ".." || part == "." || strings.EqualFold(part, ".git") {
			return bad("无效的文件路径。")
		}
	}
	return nil
}

func (r *repository) patch(path, group, base, oid string) (string, error) {
	if err := checkFile(path); err != nil {
		return "", err
	}
	args := append([]string{"diff"}, safeDiff...)
	var err error
	switch group {
	case "commit":
		args, err = commitArgs(oid)
	case "compare":
		args, err = comparison(base, oid)
	case "work":
	case "staged":
		args = append(args, "--cached")
	case "conflict":
		args = append(args, "--ours")
	default:
		return "", bad("无效的比较方式。")
	}
	if err != nil {
		return "", err
	}
	return r.command(false, 512<<10, append(args, "--", path)...)
}

func (r *repository) conflict(path string) (object, error) {
	if err := checkFile(path); err != nil {
		return nil, err
	}
	text, err := r.git("ls-files", "--unmerged", "-z", "--", path)
	if err != nil {
		return nil, err
	}
	stages := make(map[string]string)
	for _, line := range nul(text) {
		meta, file, ok := strings.Cut(line, "\t")
		parts := strings.Fields(meta)
		if ok && file == path && len(parts) == 3 && regular(parts[0]) && validOID.MatchString(parts[1]) {
			stages[parts[2]] = parts[1]
		}
	}
	if stages["2"] == "" || stages["3"] == "" {
		return nil, bad("需要双方均有普通文件的内容冲突。请刷新工作区或在本机处理。")
	}
	result := object{}
	for key, num := range map[string]string{"ours": "2", "theirs": "3"} {
		side, err := r.command(false, 256<<10, "cat-file", "blob", stages[num])
		if err != nil {
			return nil, err
		}
		if !readable(side) {
			return nil, bad("仅支持可读的 UTF-8 文本冲突。")
		}
		result[key] = side
	}
	return result, nil
}
