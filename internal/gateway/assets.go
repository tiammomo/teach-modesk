package gateway

import (
	"io"
	"io/fs"
	"net/http"
	"regexp"
	"strconv"
	"strings"
)

var versioned = regexp.MustCompile(`-[a-zA-Z0-9_-]{8}\.[a-z0-9]+$`)

func acceptsGzip(header string) bool {
	for _, item := range strings.Split(header, ",") {
		coding, param, hasParam := strings.Cut(item, ";")
		if !strings.EqualFold(strings.TrimSpace(coding), "gzip") {
			continue
		}
		if !hasParam {
			return true
		}
		key, value, _ := strings.Cut(param, "=")
		q, err := strconv.ParseFloat(strings.TrimSpace(value), 64)
		return strings.EqualFold(strings.TrimSpace(key), "q") && err == nil && q > 0 && q <= 1
	}
	return false
}

// Stream the embedded representation directly. No per-request copy of the
// whole editor bundle, and no compression work while serving the UI.
func serveAsset(w http.ResponseWriter, r *http.Request, assets fs.FS, path string) bool {
	ext := path[strings.LastIndexByte(path, '.')+1:]
	h := w.Header()
	immutable := versioned.MatchString(path)
	var file fs.File
	compressed := false
	if immutable && (ext == "js" || ext == "css") {
		h.Set("Vary", "Accept-Encoding")
		if acceptsGzip(r.Header.Get("Accept-Encoding")) {
			file, _ = assets.Open(path[1:] + ".gz")
			compressed = file != nil
		}
	}
	if file == nil {
		var err error
		file, err = assets.Open(path[1:])
		if err != nil {
			return false
		}
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		return false
	}
	if compressed {
		h.Set("Content-Encoding", "gzip")
	}
	if immutable {
		h.Set("Cache-Control", "private, max-age=31536000, immutable")
	}
	h.Set("Content-Type", types[ext])
	h.Set("Content-Length", strconv.FormatInt(info.Size(), 10))
	if r.Method != http.MethodHead {
		_, _ = io.Copy(w, file)
	}
	return true
}
