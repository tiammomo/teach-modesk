package main

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"time"
)

func TestLatencyCollectFixedTargetsConcurrently(t *testing.T) {
	want := []string{"192.168.31.1", "223.5.5.5", "1.1.1.1"}
	started := make(chan string, len(want))
	release := make(chan struct{})
	done := make(chan []LatencyResult, 1)
	go func() {
		done <- collectLatency(func(ctx context.Context, target string) ([]int, error) {
			if _, ok := ctx.Deadline(); !ok {
				t.Error("latency measurement missing deadline")
			}
			started <- target
			<-release
			return make([]int, latencyAttempts), nil
		})
	}()
	seen := map[string]int{}
	timeout := time.After(2 * time.Second)
	for range want {
		select {
		case target := <-started:
			seen[target]++
		case <-timeout:
			close(release)
			t.Fatal("measurements did not start concurrently")
		}
	}
	close(release)
	got := <-done
	if len(got) != len(want) {
		t.Fatalf("got %d results", len(got))
	}
	for i, target := range want {
		if seen[target] != 1 || got[i].Target != target || got[i].Received != 10 || got[i].Error != "" {
			t.Errorf("unexpected targets or result order: %v, %+v", seen, got)
		}
	}
}

func TestLatencyMixedSamples(t *testing.T) {
	samples, err := parseLatencySamples("-1\r\n0\r\n3\r\n-1\r\n2\r\n3\r\n1\r\n-1\r\n4\r\n1\r\n")
	got := summarizeLatency("192.168.31.1", samples, err)
	want := LatencyResult{
		Target: "192.168.31.1", Sent: 10, Received: 7, Min: 0, Avg: 2, Max: 4,
		Samples: []int{-1, 0, 3, -1, 2, 3, 1, -1, 4, 1},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %+v, want %+v", got, want)
	}
}

func TestLatencyNoReplies(t *testing.T) {
	samples, err := parseLatencySamples("-1 -1 -1 -1 -1 -1 -1 -1 -1 -1")
	if err != nil {
		t.Fatal(err)
	}
	got := summarizeLatency("223.5.5.5", samples, nil)
	if got.Sent != 10 || got.Received != 0 || got.Min != 0 || got.Avg != 0 || got.Max != 0 || got.Error == "" {
		t.Fatalf("unexpected all-timeout result: %+v", got)
	}
}

func TestLatencyInterruptedAndMalformed(t *testing.T) {
	for _, output := range []string{"8 -1 9", "8 -1 9 invalid", "8 -1 9 -2"} {
		samples, err := parseLatencySamples(output)
		got := summarizeLatency("1.1.1.1", samples, err)
		if got.Sent != 3 || got.Received != 2 || got.Min != 8 || got.Max != 9 || got.Avg != 8.5 || got.Error == "" {
			t.Errorf("unexpected partial result: %+v", got)
		}
	}
	if _, err := parseLatencySamples("1 1 1 1 1 1 1 1 1 1 1"); err == nil {
		t.Error("extra sample should be rejected")
	}
	got := summarizeLatency("1.1.1.1", nil, errors.New("unavailable"))
	if got.Samples == nil || got.Sent != 0 || got.Error != "unavailable" {
		t.Fatalf("unexpected startup error: %+v", got)
	}
}
