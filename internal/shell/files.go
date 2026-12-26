package shell

import (
	"context"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"golang.org/x/crypto/ssh"
)

const (
	previewLimit  = 64 << 10
	downloadLimit = 2 << 20
	maxEntries    = 500
	tailInterval  = time.Second
)

var requestID = regexp.MustCompile(`^[a-zA-Z0-9-]{1,64}$`)

func validName(s string) bool {
	if s == "" || s == "." || s == ".." || !utf8.ValidString(s) {
		return false
	}
	for _, r := range s {
		if r == '/' || r == '\\' || r == utf8.RuneError || unicode.IsControl(r) || unicode.Is(unicode.Bidi_Control, r) {
			return false
		}
	}
	return true
}

func validPath(path string) bool {
	if path == "/" {
		return true
	}
	if !strings.HasPrefix(path, "/") || units(path) > 4096 {
		return false
	}
	for segment := range strings.SplitSeq(path[1:], "/") {
		if !validName(segment) {
			return false
		}
	}
	return true
}

// Returned byte length refers to the undecorated text. Never count a masked
// bidi mark as three bytes when calculating offsets in the original log.
func previewText(data []byte, partial bool) (*string, int) {
	n := 0
	for n < len(data) {
		if partial && !utf8.FullRune(data[n:]) {
			break
		}
		r, width := utf8.DecodeRune(data[n:])
		if r == utf8.RuneError && width == 1 || unicode.IsControl(r) && r != '\n' && r != '\t' && r != '\r' {
			return nil, 0
		}
		n += width
	}
	text := strings.Map(func(r rune) rune {
		if unicode.Is(unicode.Bidi_Control, r) {
			return utf8.RuneError
		}
		return r
	}, string(data[:n]))
	return &text, n
}

func tailSnapshot(data []byte, base uint64) (payload, error) {
	size := base + uint64(len(data))
	if base > 0 {
		for skipped := 0; skipped < 3 && len(data) > 0 && !utf8.RuneStart(data[0]); skipped++ {
			data = data[1:]
			base++
		}
	}
	text, n := previewText(data, true)
	if text == nil {
		return nil, fileError("末尾包含二进制或非 UTF-8 内容，无法作为日志查看。")
	}
	return payload{"size": size, "start": base, "end": base + uint64(n), "text": *text}, nil
}

type fileRequest struct {
	ID     string `json:"id"`
	Action string `json:"action"`
	Path   string `json:"path"`
}

type task struct {
	id     string
	ctx    context.Context
	cancel context.CancelFunc
}

type result struct {
	task *task
	data payload
	err  error
}

type fileService struct {
	ctx         context.Context
	client      *ssh.Client
	active      *task
	outstanding int
	lastTail    time.Time
	done        chan result
	timeout     time.Duration
}

func newFiles(ctx context.Context) *fileService {
	return &fileService{ctx: ctx, done: make(chan result), timeout: 20 * time.Second}
}

func failure(id, msg string) payload {
	return payload{"type": "files", "id": id, "error": msg}
}

// Only the WebSocket dispatcher mutates this state. A cancelled request is
// retired by pointer identity so a late reply cannot complete its successor.
func (f *fileService) request(req fileRequest, congested bool) payload {
	if !requestID.MatchString(req.ID) {
		return nil
	}
	switch req.Action {
	case "cancel":
		if f.active != nil && f.active.id == req.ID {
			f.active.cancel()
			f.active = nil
		}
		return nil
	case "list", "tail", "preview", "download":
		if !validPath(req.Path) && !(req.Action == "list" && req.Path == ".") {
			return failure(req.ID, "文件请求或路径无效。")
		}
	default:
		return failure(req.ID, "文件请求或路径无效。")
	}
	switch {
	case congested:
		return failure(req.ID, "终端输出繁忙，请稍后重试。")
	case f.active != nil:
		return failure(req.ID, "SFTP 通道忙，请稍后重试。")
	case f.outstanding >= 2:
		return failure(req.ID, "SFTP 未响应。请稍后重试或重新连接。")
	}
	if req.Action == "tail" {
		if time.Since(f.lastTail) < tailInterval {
			return failure(req.ID, "读取过于频繁，请稍后重试。")
		}
		f.lastTail = time.Now()
	}
	ctx, cancel := context.WithTimeout(f.ctx, f.timeout)
	current := &task{id: req.ID, ctx: ctx, cancel: cancel}
	f.active = current
	f.outstanding++
	go func() {
		data, err := readSFTP(ctx, f.client, req)
		select {
		case f.done <- result{task: current, data: data, err: err}:
		case <-f.ctx.Done():
		}
	}()
	return nil
}

func (f *fileService) deadline() <-chan struct{} {
	if f.active == nil {
		return nil
	}
	return f.active.ctx.Done()
}

func (f *fileService) expire() payload {
	current := f.active
	current.cancel()
	f.active = nil
	return failure(current.id, "读取超时，请重试。")
}

func (f *fileService) finish(r result) payload {
	f.outstanding--
	if r.task != f.active {
		return nil
	}
	if r.task.ctx.Err() != nil {
		return f.expire()
	}
	f.active.cancel()
	f.active = nil
	if r.err != nil {
		if public, ok := r.err.(fileError); ok {
			return failure(r.task.id, public.Error())
		}
		return failure(r.task.id, "读取失败，请检查 SFTP 服务和访问权限。")
	}
	r.data["type"] = "files"
	r.data["id"] = r.task.id
	return r.data
}
