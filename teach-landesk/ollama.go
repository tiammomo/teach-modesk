package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"
)

// The model receives numeric observations only, never device labels,
// network identifiers, notes, or the operator's free-form question.
type metrics struct {
	Devices     int
	Unconfirmed int
	Tunnel      bool
	LinkMbps    int64
	Tests       [][]metricResult
}
type metricResult struct {
	Sent     int
	Received int
	AvgMs    float64
	PeakMs   float64
}

func (a *App) facts() metrics {
	a.Lock()
	defer a.Unlock()
	m := metrics{Devices: len(a.Devices), Tunnel: a.network.Tunnel != "", LinkMbps: a.network.LinkMbps}
	for _, v := range a.Devices {
		if !v.Known {
			m.Unconfirmed++
		}
	}
	for _, test := range a.Tests[:min(3, len(a.Tests))] {
		trial := []metricResult{}
		for _, r := range test.Results {
			trial = append(trial, metricResult{r.Sent, r.Received, r.Avg, r.Max})
		}
		m.Tests = append(m.Tests, trial)
	}
	return m
}

var allowedModelName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$`)

const ollamaHost = "http://127.0.0.1:11434"

var modelUnavailable = errors.New("没有可用的本机 Ollama 服务，请继续使用离线问答")
var localClient = &http.Client{
	Transport:     &http.Transport{Proxy: nil, DisableKeepAlives: true},
	Timeout:       50 * time.Second,
	CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse },
}

type localModels struct {
	Models []struct {
		Name        string `json:"name"`
		Size        int64  `json:"size"`
		RemoteHost  string `json:"remote_host"`
		RemoteModel string `json:"remote_model"`
	} `json:"models"`
}

func localCall(ctx context.Context, client *http.Client, path string, body any, out any) error {
	method := http.MethodGet
	var payload []byte
	if body != nil {
		method = http.MethodPost
		payload, _ = json.Marshal(body)
	}
	req, e := http.NewRequestWithContext(ctx, method, ollamaHost+path, bytes.NewReader(payload))
	if e != nil {
		return modelUnavailable
	}
	req.Header.Set("Content-Type", "application/json")
	resp, e := client.Do(req)
	if e != nil {
		return modelUnavailable
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return errors.New("本机模型未完成请求，请检查 Ollama 状态和模型")
	}
	if json.NewDecoder(io.LimitReader(resp.Body, 1024*1024)).Decode(out) != nil {
		return errors.New("本机模型响应无效")
	}
	return nil
}
func modelList(ctx context.Context, client *http.Client) ([]string, error) {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	var list localModels
	if e := localCall(ctx, client, "/api/tags", nil, &list); e != nil {
		return nil, e
	}
	out := []string{}
	for _, v := range list.Models {
		if v.Size > 0 && v.RemoteHost == "" && v.RemoteModel == "" && allowedModelName.MatchString(v.Name) && !strings.Contains(strings.ToLower(v.Name), "cloud") {
			out = append(out, v.Name)
		}
	}
	return out, nil
}
func inferLocal(ctx context.Context, client *http.Client, model string, m metrics) (string, error) {
	list, e := modelList(ctx, client)
	if e != nil {
		return "", e
	}
	ok := false
	for _, name := range list {
		if name == model {
			ok = true
		}
	}
	if !ok {
		return "", errors.New("请选择本机已安装的非云端模型")
	}
	numeric, _ := json.Marshal(m)
	prompt := fmt.Sprintf("你是网络运维助教。只依据以下本机聚合数值，以中文给出不超过180字的观察、局限和两个下一步对照实验。三列依次是网关、公网甲、公网乙，最新检测在前，时间单位为毫秒。未响应不能直接判定线路故障。无测试数据时先建议测量。虚拟网卡可能影响公网结果。不生成命令，不建议修改安全设置，不编造在线设备和带宽。数据 %s", numeric)
	var out struct {
		Response string
		Done     bool
	}
	err := localCall(ctx, client, "/api/generate", map[string]any{"model": model, "prompt": prompt, "stream": false, "options": map[string]any{"temperature": 0.2, "num_predict": 520}}, &out)
	if err != nil {
		return "", err
	}
	if !out.Done || strings.TrimSpace(out.Response) == "" {
		return "", errors.New("模型未生成可用文字，请使用离线问答")
	}
	return strings.TrimSpace(out.Response), nil
}
func (d *Desk) infer(w http.ResponseWriter, r *http.Request, dec *json.Decoder) {
	select {
	case d.modelBusy <- struct{}{}:
		defer func() { <-d.modelBusy }()
	default:
		failure(w, "本机模型正在分析，请稍候")
		return
	}
	if r.URL.Path == "/api/ollama/models" {
		values, e := modelList(r.Context(), localClient)
		if e != nil {
			failure(w, e.Error())
			return
		}
		respond(w, 200, map[string]any{"models": values})
		return
	}
	var in struct {
		Model string `json:"model"`
	}
	if !decodeOne(dec, &in) {
		failure(w, "请选择本机模型")
		return
	}
	advice, e := inferLocal(r.Context(), localClient, in.Model, d.active.facts())
	if e != nil {
		failure(w, e.Error())
		return
	}
	respond(w, 200, map[string]string{"text": advice})
}
