package api

import (
	"bufio"
	"bytes"
	"compress/flate"
	"compress/gzip"
	"compress/zlib"
	"context"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/andybalholm/brotli"
	"golang.org/x/text/encoding/htmlindex"
)

const entityLimit = 2 << 20

var (
	errDecode   = errors.New("无法读取或解压响应，请检查目标服务的编码。")
	errTooLarge = errors.New("响应解压后超过 2 MiB，已停止接收")
	charset     = regexp.MustCompile(";\\s*(?i:charset)\\s*=\\s*[\"']?([\\w.-]+)")
	binaryType  = regexp.MustCompile("^(?:image/|audio/|video/|font/|multipart/|application/(?:octet-stream|zip|pdf|gzip|wasm|cbor|[\\w.-]+\\+cbor|protobuf|x-protobuf|msgpack|x-msgpack|x-7z-compressed)$)")
)

type content struct {
	Binary    bool   `json:"binary"`
	Body      string `json:"body"`
	RawBase64 string `json:"rawBase64,omitempty"`
}

type cancellableReader struct {
	ctx    context.Context
	source io.Reader
}

func (r cancellableReader) Read(p []byte) (int, error) {
	if err := r.ctx.Err(); err != nil {
		return 0, err
	}
	return r.source.Read(p)
}

// Decode transfer codings in reverse order. Never size an allocation from
// Content-Length. The decoded byte cap applies to chunked responses too.
func readEntity(ctx context.Context, res *http.Response) ([]byte, error) {
	if res.Body == http.NoBody || res.StatusCode == 204 || res.StatusCode == 304 || res.Request != nil && res.Request.Method == "HEAD" {
		return nil, nil
	}
	input := bufio.NewReader(res.Body)
	if _, err := input.Peek(1); err == io.EOF {
		return nil, nil
	} else if err != nil {
		return nil, errDecode
	}
	var reader io.Reader = input
	codings := strings.Split(strings.Join(res.Header.Values("Content-Encoding"), ","), ",")
	if len(codings) > 4 {
		return nil, errDecode
	}
	for i := len(codings) - 1; i >= 0; i-- {
		var stream io.ReadCloser
		var err error
		switch strings.ToLower(strings.TrimSpace(codings[i])) {
		case "", "identity":
			continue
		case "gzip", "x-gzip":
			stream, err = gzip.NewReader(reader)
		case "deflate", "x-deflate":
			buffer := bufio.NewReader(reader)
			prefix, readErr := buffer.Peek(2)
			if readErr != nil {
				return nil, errDecode
			}
			if prefix[0]&15 == 8 && binary.BigEndian.Uint16(prefix)%31 == 0 {
				stream, err = zlib.NewReader(buffer)
			} else {
				stream = flate.NewReader(buffer)
			}
		case "br":
			reader = brotli.NewReader(reader)
			continue
		default:
			return nil, errDecode
		}
		if err != nil {
			return nil, errDecode
		}
		defer stream.Close()
		reader = stream
	}
	data, err := io.ReadAll(io.LimitReader(cancellableReader{ctx, reader}, entityLimit+1))
	if len(data) > entityLimit {
		return nil, errTooLarge
	}
	if err != nil {
		return nil, errDecode
	}
	return data, nil
}

func decodeBody(data []byte, contentType string) content {
	asBinary := func() content { return content{Binary: true, Body: base64.StdEncoding.EncodeToString(data)} }
	media, _, _ := strings.Cut(contentType, ";")
	media = strings.ToLower(strings.TrimSpace(media))
	if media != "image/svg+xml" && binaryType.MatchString(media) {
		return asBinary()
	}

	charsetName := "utf-8"
	if m := charset.FindStringSubmatch(contentType); m != nil {
		charsetName = strings.ToLower(m[1])
	} else if bytes.HasPrefix(data, []byte{0xff, 0xfe}) {
		charsetName = "utf-16le"
	} else if bytes.HasPrefix(data, []byte{0xfe, 0xff}) {
		charsetName = "utf-16be"
	}
	var text string
	switch charsetName {
	case "utf-8", "utf8", "unicode-1-1-utf-8":
		if !utf8.Valid(data) {
			return asBinary()
		}
		text = strings.TrimPrefix(string(data), "\uFEFF")
	case "utf-16", "utf-16le", "utf-16be":
		var order binary.ByteOrder = binary.LittleEndian
		if charsetName == "utf-16be" {
			order = binary.BigEndian
		}
		if len(data)%2 != 0 {
			return asBinary()
		}
		var b strings.Builder
		for i := 0; i < len(data); i += 2 {
			code := rune(order.Uint16(data[i:]))
			if i == 0 && code == '\uFEFF' {
				continue
			}
			if utf16.IsSurrogate(code) {
				if i+4 > len(data) {
					return asBinary()
				}
				code = utf16.DecodeRune(code, rune(order.Uint16(data[i+2:])))
				if code == utf8.RuneError {
					return asBinary()
				}
				i += 2
			}
			b.WriteRune(code)
		}
		text = b.String()
	default:
		encoding, err := htmlindex.Get(charsetName)
		if err != nil || encoding == nil {
			return asBinary()
		}
		converted, err := encoding.NewDecoder().Bytes(data)
		// Replacement output from an invalid sequence is not a faithful preview.
		if err != nil || bytes.ContainsRune(converted, utf8.RuneError) {
			return asBinary()
		}
		text = string(converted)
	}
	if strings.ContainsRune(text, 0) {
		return asBinary()
	}
	result := content{Body: text}
	if string(data) != text {
		result.RawBase64 = base64.StdEncoding.EncodeToString(data)
	}
	return result
}
