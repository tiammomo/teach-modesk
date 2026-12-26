package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// Simulate excluded Windows port ranges. Never claim the user's actual tools.
func TestHubPortFallbackAndExplicitOverride(t *testing.T) {
	for _, tc := range []struct {
		requested int
		automatic bool
		allowed   int
		probes    []int
		expected  int
		blocked   bool
	}{
		{4310, true, 4310, []int{4310}, 4310, false},
		{4310, true, 34310, []int{4310, 34310}, 34310, false},
		{4310, true, 44310, []int{4310, 34310, 44310}, 44310, false},
		{4310, true, 54310, []int{4310, 34310, 44310, 54310}, 54310, false},
		{4310, true, 0, []int{4310, 34310, 44310, 54310, 0}, 0, false},
		{4310, true, -1, []int{4310, 34310, 44310, 54310, 0}, 0, true},
		{4310, false, 34310, []int{4310}, 4310, true},
		{34312, false, 34312, []int{34312}, 34312, false},
		{0, false, 0, []int{0}, 0, false},
	} {
		var probes []int
		home := choose(spec{"hub", tc.requested, "MoDesk"}, tc.automatic, func(port int) bool {
			probes = append(probes, port)
			return port == tc.allowed
		})
		if !slices.Equal(probes, tc.probes) || home.Port != tc.expected || home.blocked != tc.blocked {
			t.Fatalf("%+v: got %+v probes %v", tc, home, probes)
		}
		if tc.expected != tc.requested && !strings.Contains(home.location(), "改用") {
			t.Fatal("missing fallback notice", home.location())
		}
	}
}

func TestServicePortsAreStableAndAvoidBothListeners(t *testing.T) {
	for _, offset := range []int{0, 30000, 40000, 50000} {
		choices := toolPorts(4310, 12345, func(port int) bool { return port >= 4311+offset })
		for i, choice := range choices {
			base := 4311 + i
			if choice.blocked || choice.Port != base+offset || choice.preferred != base || tools[i].Port != base {
				t.Fatalf("tool %d at offset %d got %+v", i, offset, choice)
			}
			if !strings.Contains(choice.location(), address(choice.Port)) ||
				(offset > 0 && !strings.Contains(choice.location(), strconv.Itoa(base))) {
				t.Fatal("diagnostics", choice.location())
			}
			cmd := choice.command(t.Context(), t.TempDir())
			if cmd.Args[len(cmd.Args)-1] != strconv.Itoa(choice.Port) {
				t.Fatal("wrong command", cmd.Args)
			}
		}
	}
	// Both the home and private listener occupy candidates for the first
	// tool. Make a second tool skip a different candidate independently.
	choices := toolPorts(4311, 34311, func(port int) bool {
		if port == 4311 || port == 34311 {
			t.Fatal("probed a launcher listener")
		}
		return port != 44311 && port != 4312
	})
	for i, port := range []int{54311, 34312, 4313, 4314, 4315, 4316, 4317} {
		if choices[i].Port != port || choices[i].blocked {
			t.Fatal(choices[i])
		}
	}
}

func TestNoServicePortDisablesOnlyThatTool(t *testing.T) {
	root := t.TempDir()
	if err := os.Mkdir(filepath.Join(root, "bin"), 0700); err != nil {
		t.Fatal(err)
	}
	for _, tool := range tools {
		if err := os.WriteFile(tool.binary(root), []byte("fixture"), 0700); err != nil {
			t.Fatal(err)
		}
	}
	c := newControl(t.Context(), address(12345))
	c.configure(root, toolPorts(4310, 12345, func(port int) bool {
		return port > 4317 && port%10000 != 4311
	}))
	response := invoke(c, "GET", "/status", "", nil)
	var body struct {
		Services []struct {
			ID, State string
			Port      int
		}
	}
	if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &body) != nil || len(body.Services) != len(tools) {
		t.Fatal(response.Body)
	}
	for i, status := range body.Services {
		port, state := 34311+i, "stopped"
		if i == 0 {
			port, state = 4311, "unavailable"
		}
		if status.ID != tools[i].ID || status.Port != port || status.State != state {
			t.Fatal(status)
		}
	}
	response = invoke(c, "POST", "/open", `{"id":"api"}`, nil)
	if response.Code != 409 || !strings.Contains(response.Body.String(), "备用端口均不可用") || c.services[0].child != nil {
		t.Fatal(response.Body)
	}
}

func TestFallbackReadinessRejectsOtherCandidates(t *testing.T) {
	choice := choose(tools[0], true, func(port int) bool { return port == 44311 })
	r := readiness{expected: choice.spec, ready: make(chan struct{})}
	for _, p := range []int{4311, 34311, 54311} {
		fmt.Fprintf(&r, "ApiDesk  http://%s\n", address(p))
	}
	if r.port != 0 || r.url != "" {
		t.Fatal("accepted a different port")
	}
	fmt.Fprintf(&r, "ApiDesk  http://%s\n", address(choice.Port))
	if r.port != 44311 || r.url != "http://127.0.0.1:44311/" {
		t.Fatal(r.url)
	}
}
