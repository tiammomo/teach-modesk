package git

import (
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	byline    = "%H%x00%an%x00%aI%x00%s"
	blobLimit = 256 << 10
)

var (
	fileStatus   = regexp.MustCompile("^[ADMTRC][0-9]*$")
	blameHeader  = regexp.MustCompile("^([0-9a-f]{40}|[0-9a-f]{64}) ([0-9]+) ([0-9]+)(?: [0-9]+)?$")
	volumePrefix = regexp.MustCompile("^[A-Za-z]:")
)

func readable(text string) bool {
	return utf8.ValidString(text) && !strings.ContainsAny(text, "\x00\uFFFD")
}

func historyFile(path string) error {
	if checkFile(path) != nil || utf8.RuneCountInString(path) > 4096 || !readable(path) ||
		strings.ContainsAny(path, "\\\r\n") || volumePrefix.MatchString(path) {
		return bad("请选择仓库内的普通文件。")
	}
	return nil
}

// Resolve exactly one normal file at a pinned commit. Never pass a path
// supplied by a client as an object locator to cat-file.
func (r *repository) blob(path, oid string) (string, int64, error) {
	if !validOID.MatchString(oid) {
		return "", 0, bad("需要完整的提交标识。")
	}
	tree, err := r.git("ls-tree", "-l", "-z", oid+"^{commit}", "--", path)
	if err != nil || tree == "" {
		return "", 0, err
	}
	meta, name, _ := strings.Cut(strings.TrimSuffix(tree, "\x00"), "\t")
	parts := strings.Fields(meta)
	if name != path || len(parts) != 4 || !regular(parts[0]) || parts[1] != "blob" || !validOID.MatchString(parts[2]) {
		return "", 0, bad("仅支持已提交的普通文件。")
	}
	size, err := strconv.ParseInt(parts[3], 10, 64)
	if err != nil || size < 0 {
		return "", 0, bad("无法识别文件大小。")
	}
	return parts[2], size, nil
}

func itemByline(fields []string, path, status string) object {
	return object{"hash": fields[0], "author": fields[1], "time": fields[2], "subject": fields[3], "path": path, "status": status}
}
func fileRecords(text string) ([]object, error) {
	records := make([]object, 0)
	fields := nul(text)
	invalid := bad("无法识别文件历史。")
	for len(fields) > 0 {
		if len(fields) < 4 || !validOID.MatchString(fields[0]) {
			return nil, invalid
		}
		meta := fields[:4]
		fields = fields[4:]
		for len(fields) > 0 && !validOID.MatchString(fields[0]) {
			status := strings.TrimSpace(fields[0])
			fields = fields[1:]
			if status == "" {
				continue
			}
			if len(fields) == 0 || !fileStatus.MatchString(status) {
				return nil, invalid
			}
			previous := ""
			if status[0] == 'R' || status[0] == 'C' {
				if len(fields) < 2 {
					return nil, invalid
				}
				previous = fields[0]
				fields = fields[1:]
			}
			item := itemByline(meta, fields[0], status[:1])
			if previous != "" {
				item["from"] = previous
			}
			records = append(records, item)
			fields = fields[1:]
		}
	}
	return records, nil
}

func (r *repository) history(path, oid string, specified bool) (object, error) {
	if err := historyFile(path); err != nil {
		return nil, err
	}
	if !specified {
		head, err := r.head()
		if err != nil {
			return nil, err
		}
		if head == "" {
			return object{"items": []object{}, "more": false}, nil
		}
		oid = head
	}
	blob, _, err := r.blob(path, oid)
	if err != nil {
		return nil, err
	}
	at := oid + "^{commit}"
	log, err := r.git("log", "--follow", "--find-renames", "--no-ext-diff", "--no-textconv", "-n", "101", "--format="+byline, "--name-status", "-z", at, "--", path)
	if err != nil {
		return nil, err
	}
	items, err := fileRecords(log)
	if err != nil {
		return nil, err
	}
	if blob != "" && (len(items) == 0 || items[0]["hash"] != oid) {
		top, err := r.git("log", "--no-walk", "--format=format:"+byline, at, "--")
		if err != nil {
			return nil, err
		}
		meta := strings.Split(top, "\x00")
		if len(meta) != 4 || meta[0] != oid {
			return nil, bad("无法识别文件历史。")
		}
		items = append([]object{itemByline(meta, path, "=")}, items...)
	}
	return object{"items": items[:min(100, len(items))], "more": len(items) > 100}, nil
}

// Verify that each porcelain row maps to the expected line of the pinned
// blob, including CRLF and files without a final newline.
func lineOrigins(output string, lines []string) ([]object, map[string]object, bool) {
	commits := make(map[string]object)
	items := make([]object, 0, len(lines))
	var meta object
	var original int
	for line := range strings.SplitSeq(output, "\n") {
		if len(line) > 0 && line[0] == '\t' {
			if meta == nil || len(items) >= len(lines) || line[1:] != lines[len(items)] {
				return nil, nil, false
			}
			items = append(items, object{"hash": meta["hash"], "line": original})
			meta = nil
		} else if fields := blameHeader.FindStringSubmatch(line); fields != nil {
			n, err := strconv.Atoi(fields[3])
			if err != nil || n != len(items)+1 || meta != nil {
				return nil, nil, false
			}
			original, err = strconv.Atoi(fields[2])
			if err != nil || original < 1 {
				return nil, nil, false
			}
			meta = commits[fields[1]]
			if meta == nil {
				meta = object{"hash": fields[1]}
				commits[fields[1]] = meta
			}
		} else if meta != nil {
			key, value, _ := strings.Cut(line, " ")
			switch key {
			case "author":
				meta["author"] = value
			case "summary":
				meta["subject"] = value
			case "author-time":
				stamp, err := strconv.ParseInt(value, 10, 64)
				if err == nil && stamp >= -8640000000000 && stamp <= 8640000000000 {
					meta["time"] = time.Unix(stamp, 0).UTC().Format("2006-01-02T15:04:05.000Z")
				}
			case "filename":
				if strings.HasPrefix(value, "\"") {
					var err error
					value, err = strconv.Unquote(value)
					if err != nil {
						return nil, nil, false
					}
				}
				meta["path"] = value
			}
		}
	}
	return items, commits, len(items) == len(lines) && meta == nil
}

func (r *repository) revision(path, oid string) (object, error) {
	if err := historyFile(path); err != nil {
		return nil, err
	}
	blob, size, err := r.blob(path, oid)
	if err != nil {
		return nil, err
	}
	if blob == "" {
		return object{"missing": true}, nil
	}
	if size > blobLimit {
		return nil, fail(413, "文件超过 256 KiB，请在本机查看。")
	}
	text, err := r.command(false, blobLimit, "cat-file", "blob", blob)
	if err != nil {
		return nil, err
	}
	if !readable(text) {
		return nil, fail(415, "文件为二进制或非 UTF-8 文本，无法逐行预览。")
	}
	result := object{"text": text, "origins": []object{}, "commits": object{}}
	if text == "" {
		return result, nil
	}
	lines := strings.Split(strings.TrimSuffix(text, "\n"), "\n")
	if len(lines) > 2500 {
		return nil, fail(413, "文件超过 2500 行，请在本机查看。")
	}
	blame, err := r.git("blame", "--porcelain", "--no-textconv", "--encoding=UTF-8", oid+"^{commit}", "--", path)
	if r.ctx.Err() != nil {
		return nil, r.ctx.Err()
	}
	if err == nil {
		if info, commits, ok := lineOrigins(blame, lines); ok {
			result["origins"], result["commits"] = info, commits
			return result, nil
		}
	}
	result["warning"] = "缺少完整的逐行记录，当前展示原始文件。"
	return result, nil
}
