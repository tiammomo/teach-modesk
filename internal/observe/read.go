// Package observe reads named resources only. It never exposes a generic
// HTTP proxy, kubectl invocation, cluster secrets or Kubernetes object specs.
package observe

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

type query struct {
	Host      string `json:"host"`
	Port      int    `json:"port"`
	TLS       bool   `json:"tls"`
	Token     string `json:"token"`
	Namespace string `json:"namespace"`
	Pod       string `json:"pod"`
	Container string `json:"container"`
	Label     string `json:"label"`
	Value     string `json:"value"`
	Minutes   int    `json:"minutes"`
}

type row struct {
	Name       string   `json:"name"`
	Status     string   `json:"status"`
	Ready      string   `json:"ready"`
	Restarts   int      `json:"restarts"`
	Containers []string `json:"containers"`
}
type entry struct {
	At     string `json:"at"`
	Source string `json:"source"`
	Text   string `json:"text"`
}
type result struct {
	Pods    []row   `json:"pods,omitempty"`
	Entries []entry `json:"entries,omitempty"`
	More    bool    `json:"more"`
}

var (
	hostname = regexp.MustCompile(`^[a-zA-Z0-9_-]+(\.[a-zA-Z0-9_-]+)*$`)
	label    = regexp.MustCompile(`^[a-zA-Z_][a-zA-Z_0-9]{0,63}$`)
	resource = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`)
	invalid  = errors.New("请检查主机、端口、命名空间或日志条件。")
	bad      = errors.New("响应格式异常，请核对服务类型和地址。")
)

func endpoint(kind string, q query) (string, error) {
	ip := net.ParseIP(q.Host)
	if q.Port < 1 || q.Port > 65535 || len(q.Host) > 253 || (ip == nil && !hostname.MatchString(q.Host)) || len(q.Token) > 4096 || strings.ContainsAny(q.Token, "\r\n\x00") {
		return "", invalid
	}
	u := url.URL{Scheme: "https", Host: net.JoinHostPort(q.Host, strconv.Itoa(q.Port))}
	if !q.TLS {
		if !ip.IsLoopback() {
			return "", errors.New("仅允许本机回环地址使用 HTTP，其他地址请启用 HTTPS。")
		}
		u.Scheme = "http"
	}
	v := url.Values{}
	switch kind {
	case "kube":
		if !resource.MatchString(q.Namespace) {
			return "", invalid
		}
		u.Path = "/api/v1/namespaces/" + q.Namespace + "/pods"
		if q.Pod == "" {
			if q.Container != "" {
				return "", invalid
			}
			v.Set("limit", "100")
		} else {
			if len(q.Pod) > 253 || !resource.MatchString(q.Container) {
				return "", invalid
			}
			for _, name := range strings.Split(q.Pod, ".") {
				if !resource.MatchString(name) {
					return "", invalid
				}
			}
			u.Path += "/" + q.Pod + "/log"
			v.Set("container", q.Container)
			v.Set("tailLines", "200")
			v.Set("timestamps", "true")
			v.Set("limitBytes", "262144")
		}
	case "loki":
		if !label.MatchString(q.Label) || len(q.Value) == 0 || len(q.Value) > 128 || strings.ContainsAny(q.Value, "\n\r\x00") || (q.Minutes != 5 && q.Minutes != 15 && q.Minutes != 60) {
			return "", invalid
		}
		u.Path = "/loki/api/v1/query_range"
		now := time.Now()
		v.Set("query", fmt.Sprintf("{%s=%q}", q.Label, q.Value))
		v.Set("limit", "200")
		v.Set("start", strconv.FormatInt(now.Add(-time.Duration(q.Minutes)*time.Minute).UnixNano(), 10))
		v.Set("end", strconv.FormatInt(now.UnixNano(), 10))
		v.Set("direction", "backward")
	default:
		return "", invalid
	}
	u.RawQuery = v.Encode()
	return u.String(), nil
}

func Query(ctx context.Context, kind string, raw json.RawMessage) (any, int, error) {
	var q query
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if d.Decode(&q) != nil {
		return nil, 400, invalid
	}
	address, err := endpoint(kind, q)
	if err != nil {
		return nil, 400, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, 400, invalid
	}
	if q.Token != "" {
		req.Header.Set("Authorization", "Bearer "+q.Token)
	}
	client := http.Client{Transport: &http.Transport{DisableKeepAlives: true, MaxResponseHeaderBytes: 32768}, Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		return nil, 502, errors.New("读取失败，请核对服务地址、证书和网络。")
	}
	defer res.Body.Close()
	if res.StatusCode == 401 || res.StatusCode == 403 {
		return nil, 403, errors.New("没有读取权限，请核对令牌和授权范围。")
	}
	if res.StatusCode != 200 {
		return nil, 502, fmt.Errorf("服务返回 HTTP %d，请核对查询范围。", res.StatusCode)
	}
	const limit = 4 << 20
	b, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil || len(b) > limit {
		return nil, 502, errors.New("结果不完整或超过 4 MiB，请缩小查询范围。")
	}
	out, err := summarize(kind, q, b)
	if err != nil {
		return nil, 502, err
	}
	return out, 200, nil
}
func short(text string, n int) string {
	if len(text) <= n {
		return text
	}
	return strings.ToValidUTF8(text[:n], "") + "…"
}
func summarize(kind string, q query, b []byte) (result, error) {
	var out result
	if kind == "loki" {
		var envelope struct {
			Status string
			Data   struct {
				ResultType string
				Result     []struct {
					Stream map[string]string
					Values [][]string
				}
			}
		}
		if json.Unmarshal(b, &envelope) != nil || envelope.Status != "success" || envelope.Data.ResultType != "streams" {
			return out, bad
		}
		for _, stream := range envelope.Data.Result {
			source := stream.Stream["pod"]
			if source == "" {
				source = stream.Stream[q.Label]
			}
			for _, pair := range stream.Values {
				if len(pair) != 2 {
					return out, bad
				}
				n, err := strconv.ParseInt(pair[0], 10, 64)
				if err != nil {
					return out, bad
				}
				if len(out.Entries) >= 200 {
					out.More = true
					return out, nil
				}
				out.Entries = append(out.Entries, entry{time.Unix(0, n).UTC().Format(time.RFC3339Nano), short(source, 128), short(pair[1], 4096)})
			}
		}
		out.More = len(out.Entries) == 200
	} else if q.Pod != "" {
		out.More = len(b) >= 262144 || strings.Count(strings.TrimSuffix(string(b), "\n"), "\n") >= 199
		for _, line := range strings.Split(strings.TrimRight(string(b), "\n"), "\n") {
			if line == "" {
				continue
			}
			if len(out.Entries) >= 200 {
				out.More = true
				break
			}
			at, text, ok := strings.Cut(line, " ")
			if !ok {
				at = ""
				text = line
			}
			out.Entries = append(out.Entries, entry{short(at, 48), q.Pod, short(text, 4096)})
		}
	} else {
		var list struct {
			Kind     string
			Metadata struct{ Continue string }
			Items    []struct {
				Metadata struct{ Name string }
				Spec     struct{ Containers []struct{ Name string } }
				Status   struct {
					Phase             string
					ContainerStatuses []struct {
						Ready        bool
						RestartCount int
					}
				}
			}
		}
		if json.Unmarshal(b, &list) != nil || list.Kind != "PodList" {
			return out, bad
		}
		out.More = list.Metadata.Continue != "" || len(list.Items) > 100
		for _, p := range list.Items[:min(100, len(list.Items))] {
			r := row{Name: short(p.Metadata.Name, 253), Status: short(p.Status.Phase, 64)}
			ready := 0
			for _, s := range p.Status.ContainerStatuses {
				if s.Ready {
					ready++
				}
				r.Restarts += s.RestartCount
			}
			for _, c := range p.Spec.Containers[:min(50, len(p.Spec.Containers))] {
				r.Containers = append(r.Containers, short(c.Name, 63))
			}
			r.Ready = fmt.Sprintf("%d/%d", ready, len(p.Spec.Containers))
			out.Pods = append(out.Pods, r)
		}
	}
	return out, nil
}
