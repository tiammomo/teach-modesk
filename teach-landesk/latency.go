package main

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"sync"
	"time"
)

type LatencyResult struct {
	Target   string  `json:"target"`
	Sent     int     `json:"sent"`
	Received int     `json:"received"`
	Min      float64 `json:"min"`
	Avg      float64 `json:"avg"`
	Max      float64 `json:"max"`
	Samples  []int   `json:"samples"`
	Error    string  `json:"error"`
}

const latencyAttempts = 10

func runLatency() []LatencyResult {
	return collectLatency(measureLatency)
}

func collectLatency(measure func(context.Context, string) ([]int, error)) []LatencyResult {
	targets := [...]string{"192.168.31.1", "223.5.5.5", "1.1.1.1"}
	results := make([]LatencyResult, len(targets))
	ctx, cancel := context.WithTimeout(context.Background(), 14*time.Second)
	defer cancel()

	var wg sync.WaitGroup
	wg.Add(len(targets))
	for i, target := range targets {
		go func(i int, target string) {
			defer wg.Done()
			samples, err := measure(ctx, target)
			results[i] = summarizeLatency(target, samples, err)
		}(i, target)
	}
	wg.Wait()
	return results
}

// Each completed attempt produces one line. Keep the completed prefix if
// the process is interrupted, so missing attempts are not counted as loss.
func parseLatencySamples(output string) ([]int, error) {
	samples := make([]int, 0, latencyAttempts)
	for _, token := range strings.Fields(output) {
		ms, err := strconv.Atoi(token)
		if err != nil || ms < -1 || len(samples) == latencyAttempts {
			return samples, errors.New("系统返回的延迟数据格式异常")
		}
		samples = append(samples, ms)
	}
	if len(samples) != latencyAttempts {
		return samples, errors.New("延迟检测未完成")
	}
	return samples, nil
}

func summarizeLatency(target string, samples []int, err error) LatencyResult {
	if samples == nil {
		samples = []int{}
	}
	r := LatencyResult{Target: target, Sent: len(samples), Samples: samples}
	var sum float64
	for _, ms := range samples {
		if ms < 0 {
			continue
		}
		v := float64(ms)
		if r.Received == 0 || v < r.Min {
			r.Min = v
		}
		if v > r.Max {
			r.Max = v
		}
		sum += v
		r.Received++
	}
	if r.Received > 0 {
		r.Avg = sum / float64(r.Received)
	}
	if err != nil {
		r.Error = err.Error()
	} else if r.Received == 0 {
		r.Error = "未收到 ICMP 回应，目标或网络可能限制了 Ping"
	}
	return r
}
