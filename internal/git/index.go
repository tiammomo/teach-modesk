package git

import (
	"crypto/sha256"
	"io"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"
)

// Compare all logical index entries, including modes and stage numbers.
// Keep unrelated paths in their original order and hash NUL delimiters too.
type inventory struct {
	target string
	rest   [sha256.Size]byte
}

func (r *repository) inventory(path string) (inventory, error) {
	list, err := r.command(false, 16<<20, "ls-files", "--stage", "-z")
	if err != nil {
		return inventory{}, err
	}
	if !utf8.ValidString(list) || strings.ContainsRune(list, utf8.RuneError) {
		return inventory{}, fail(409, "索引包含非 UTF-8 文件名，请使用终端。")
	}
	var items inventory
	rest := sha256.New()
	for line := range strings.SplitSeq(list, "\x00") {
		if line == "" {
			continue
		}
		meta, file, _ := strings.Cut(line, "\t")
		if file != path {
			io.WriteString(rest, line)
			io.WriteString(rest, "\x00")
			continue
		}
		fields := strings.Fields(meta)
		if items.target != "" || len(fields) != 3 || !regular(fields[0]) || fields[2] != "0" || !validOID.MatchString(fields[1]) {
			return inventory{}, fail(409, "不支持冲突文件、链接或子模块。")
		}
		items.target = line
	}
	rest.Sum(items.rest[:0])
	return items, nil
}

// Never let add/reset touch the real index. The caller holds Git's index.lock
// and checks the ticket's original snapshot both before and after this step.
func (r *repository) buildIndex(snap *snapshot, path, group string) ([]byte, error) {
	temp, err := os.MkdirTemp("", "gitdesk-stage-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(temp)
	index := filepath.Join(temp, "index")
	if snap.index.info != nil {
		if err = os.WriteFile(index, snap.indexBytes, 0600); err != nil {
			return nil, err
		}
	}
	worker := *r
	worker.env = append(r.env, "GIT_INDEX_FILE="+index)
	before, err := worker.inventory(path)
	if err != nil {
		return nil, err
	}
	switch {
	case group == "staged":
		_, err = worker.git("reset", "--quiet", "--no-refresh", "--", path)
	case snap.xy[1] == 'M':
		// A copied index has a new mtime. Force a hash rather than
		// trusting a size and timestamp match on the selected file.
		_, err = worker.git("add", "--renormalize", "--", path)
	default:
		_, err = worker.git("add", "--", path)
	}
	if err != nil {
		return nil, err
	}
	after, err := worker.inventory(path)
	if err != nil {
		return nil, err
	}
	if before.rest != after.rest || before.target == after.target {
		return nil, fail(409, "不能准确限定为一个文件，已停止更新索引。")
	}
	root, err := os.OpenRoot(temp)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	info, content, err := readRegular(root, "index", indexLimit)
	if err != nil {
		return nil, err
	}
	if info.info == nil {
		return nil, stale()
	}
	return content, nil
}
