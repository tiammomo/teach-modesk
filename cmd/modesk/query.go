package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/moyuan-teach/teach-modesk/internal/broker"
	"github.com/moyuan-teach/teach-modesk/internal/governance"
	"github.com/moyuan-teach/teach-modesk/internal/observe"
)

// The hub has already checked the browser origin and session. This private
// listener separately checks the launcher credential and exact action path.
func (c *control) query(w http.ResponseWriter, r *http.Request) {
	select {
	case c.queries <- struct{}{}:
		defer func() { <-c.queries }()
	default:
		failure(w, 429, "并发连接已满，请稍后重试。")
		return
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 32<<10))
	if err != nil || !json.Valid(data) || len(data) == 0 || data[0] != '{' {
		failure(w, 400, "请检查连接参数和大小。")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 9*time.Second)
	defer cancel()
	stop := context.AfterFunc(c.ctx, cancel)
	defer stop()
	kind := strings.TrimPrefix(r.RequestURI, "/query/")
	var out any
	var status int
	if kind != "access" {
		action := "ops." + kind
		if kind == "team" {
			var q struct{ Action string }
			if json.Unmarshal(data, &q) != nil {
				failure(w, 400, "请检查操作参数。")
				return
			}
			action = "team.list"
			if q.Action == "publish" {
				action = "team.publish"
			}
		}
		finish, code := governance.Begin(action)
		if code != 0 {
			if code == 503 {
				failure(w, 503, "审计不可用，请检查目录和权限。")
			} else {
				failure(w, 403, "当前角色没有此操作的权限。")
			}
			return
		}
		defer func() {
			if status == 0 {
				status = 500
			}
			finish(status)
		}()
	}
	switch kind {
	case "access":
		out, status, err = governance.Query(data)
	case "team":
		out, status, err = teamQuery(data)
	case "kube", "loki":
		out, status, err = observe.Query(ctx, kind, data)
	case "cache", "queue":
		out, status, err = broker.Query(ctx, kind, data)
	default:
		failure(w, 404, "不支持该连接。")
		return
	}
	if ctx.Err() != nil {
		status = 504
		failure(w, 504, "请求中断或超时，请检查连接。")
		return
	}
	if status >= 400 && status <= 599 && err != nil {
		failure(w, status, err.Error())
		return
	}
	if err != nil || status != 200 {
		status = 502
		failure(w, 502, "服务未返回预期结果。")
		return
	}
	reply(w, status, out)
}
