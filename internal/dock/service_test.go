package dock

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"
	"text/template"
	"time"
)

var (
	id       = strings.Repeat("a", 64)
	ps       = fields(id, "orders", "running", "Up", "orders:v1", "8080/tcp", "demo", "api\tblue")
	image    = fields("sha256:"+id, "orders", "v1", "27 MB", "3 days ago")
	snapshot = fields(id, "42%", "4KiB / 500KiB", "0.80%", "1kB / 2kB", "0B / 0B", "15")
)

func fields(values ...string) string {
	var encoded []string
	for _, v := range values {
		data, _ := json.Marshal(v)
		encoded = append(encoded, string(data))
	}
	return strings.Join(encoded, "\t") + "\n"
}
func fixture(t *testing.T, control bool, fn runner) *Service {
	t.Helper()
	s := newService(fn, control)
	t.Cleanup(s.Close)
	return s
}

func query(t *testing.T, s *Service, path string, body object, want int) object {
	t.Helper()
	if body == nil {
		body = object{}
	}
	data, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	value, status, err := s.Handle(t.Context(), "/api/docker/"+path, "browser", data)
	if status != want || (err == nil) != (status < 400) {
		t.Fatalf("%s returned %v %v, expected %d", path, status, err, want)
	}
	if err != nil && strings.Contains(err.Error(), "private") {
		t.Fatal("unfiltered process error")
	}
	if status != 200 {
		if value != nil {
			t.Fatal("unexpected failure payload")
		}
		return nil
	}
	encoded, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	var obj object
	if err = json.Unmarshal(encoded, &obj); err != nil {
		t.Fatal(err)
	}
	return obj
}

func TestInventoryAndLabels(t *testing.T) {
	calls := []string{}
	s := fixture(t, false, func(_ context.Context, args ...string) (string, error) {
		calls = append(calls, args[0])
		format := args[len(args)-1]
		for _, key := range []string{".Env", ".Command", ".Labels", ".Mounts", "Mountpoint", "Options", "private"} {
			if strings.Contains(format, key) {
				t.Fatalf("requested %s", key)
			}
		}
		switch args[0] {
		case "ps":
			return ps, nil
		case "image":
			return image, nil
		case "network":
			return fields(id, "orders", "bridge", "local", "shop"), nil
		case "volume":
			return fields("orders-data", "local", "local", "shop"), nil
		default:
			t.Fatal(args)
			return "", nil
		}
	})
	got := query(t, s, "list", nil, 200)
	if got["control"] != false || got["host"] != localHost() {
		t.Fatal(got)
	}
	if got["containers"].([]any)[0].(object)["service"] != "api\tblue" || got["images"].([]any)[0].(object)["repository"] != "orders" {
		t.Fatal(got)
	}
	for _, path := range []string{"networks", "volumes"} {
		row := query(t, s, path, object{"format": "private"}, 200)["items"].([]any)[0].(object)
		if row["scope"] != "local" || row["project"] != "shop" {
			t.Fatal(row)
		}
	}
	query(t, s, "volume/rm", nil, 0)
	if strings.Join(calls, ",") != "ps,image,network,volume" {
		t.Fatal(calls)
	}
	for _, bad := range []string{"bad\n", strings.Replace(ps, id, "short", 1), strings.Replace(ps, "\"orders\"", "null", 1), strings.TrimSpace(ps) + "\t\"private\""} {
		query(t, fixture(t, false, func(context.Context, ...string) (string, error) { return bad, nil }), "list", nil, 502)
	}
}

func TestScopeAndTail(t *testing.T) {
	calls := [][]string{}
	s := fixture(t, false, func(_ context.Context, args ...string) (string, error) {
		calls = append(calls, args)
		if args[0] == "stats" {
			return snapshot, nil
		}
		return "hello", nil
	})
	for _, path := range []string{"logs", "stats", "control", "diagnostic"} {
		for _, bad := range []any{nil, id[:12], "--all", id + "\n", []string{id}, 42} {
			query(t, s, path, object{"id": bad, "tail": 50}, 400)
		}
	}
	for _, bad := range []any{"200", 0, -1, 1e5, []int{50}} {
		query(t, s, "logs", object{"id": id, "tail": bad}, 400)
	}
	if len(calls) != 0 {
		t.Fatal(calls)
	}
	if got := query(t, s, "logs", object{"id": id, "tail": 50}, 200)["text"]; got != "hello" {
		t.Fatal(got)
	}
	if got := query(t, s, "stats", object{"id": id, "format": "private"}, 200)["pids"]; got != "15" {
		t.Fatal(got)
	}
	if !slices.Equal(calls[0], []string{"logs", "--timestamps", "--tail", "50", id}) ||
		!slices.Equal(calls[1], []string{"stats", "--no-stream", "--no-trunc", "--format", format(stats), id}) {
		t.Fatal(calls)
	}
	for _, bad := range []string{"", snapshot + snapshot, strings.Replace(snapshot, id, strings.Repeat("b", 64), 1), strings.Replace(snapshot, "42%", "--", 1)} {
		query(t, fixture(t, false, func(context.Context, ...string) (string, error) { return bad, nil }), "stats", object{"id": id}, 409)
	}
}

func operation() object {
	return object{"action": "stop", "id": id, "name": "orders", "state": "running", "confirm": true}
}

func TestConfirmAndRevalidate(t *testing.T) {
	calls := [][]string{}
	s := fixture(t, false, func(_ context.Context, args ...string) (string, error) {
		calls = append(calls, args)
		return ps, nil
	})
	query(t, s, "control", operation(), 409)
	s.control = true
	for _, bad := range []any{"rm", "exec", nil, []string{"stop"}} {
		body := operation()
		body["action"] = bad
		query(t, s, "control", body, 400)
	}
	for _, bad := range []any{false, "true", nil, []bool{true}} {
		body := operation()
		body["confirm"] = bad
		body["Confirm"] = true
		query(t, s, "control", body, 400)
	}
	if len(calls) != 0 {
		t.Fatal(calls)
	}
	for key, value := range map[string]string{"name": "other", "state": "exited", "id": strings.Repeat("b", 64), "action": "start"} {
		body := operation()
		body[key] = value
		query(t, s, "control", body, 409)
	}
	for _, args := range calls {
		if args[0] != "ps" {
			t.Fatal("premature mutation")
		}
	}
	if query(t, s, "control", operation(), 200)["ok"] != true {
		t.Fatal("mutation failed")
	}
	if !slices.Equal(calls[len(calls)-1], []string{"container", "stop", id}) {
		t.Fatal(calls)
	}
	if a := calls[len(calls)-2]; !slices.Equal(a[len(a)-2:], []string{"--filter", "id=" + id}) {
		t.Fatal(a)
	}
}

func TestLocksAndAdmission(t *testing.T) {
	ready := make(chan struct{}, 4)
	wait := make(chan struct{})
	s := fixture(t, true, func(ctx context.Context, args ...string) (string, error) {
		if args[0] == "ps" {
			return ps, nil
		}
		if args[0] == "container" || args[0] == "stats" {
			ready <- struct{}{}
			select {
			case <-wait:
			case <-ctx.Done():
				return "", ctx.Err()
			}
		}
		if args[0] == "container" {
			return "", errors.New("private")
		}
		return snapshot, nil
	})
	data, _ := json.Marshal(operation())
	var tasks sync.WaitGroup
	canceled := make(chan struct{})
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	start := func(ctx context.Context, path string, want int) {
		tasks.Go(func() {
			_, status, err := s.Handle(ctx, "/api/docker/"+path, "", data)
			if want == 408 {
				close(canceled)
			}
			if status != want || err != nil && strings.Contains(err.Error(), "private") {
				t.Errorf("%d %v", status, err)
			}
		})
		<-ready
	}
	start(t.Context(), "control", 502)
	query(t, s, "control", operation(), 409)
	start(ctx, "stats", 408)
	for i := 0; i < 2; i++ {
		start(t.Context(), "stats", 200)
	}
	query(t, s, "stats", operation(), 429)
	cancel()
	<-canceled
	close(wait)
	tasks.Wait()
	query(t, s, "control", operation(), 502)
	query(t, s, "stats", operation(), 200)
	s.Close()
	query(t, s, "stats", operation(), 408)
}

func TestDiagnosticFiltering(t *testing.T) {
	// Run the Docker format string as a Go template on synthetic data.
	raw, err := template.New("diagnostic").Funcs(template.FuncMap{"json": func(v any) string { b, _ := json.Marshal(v); return string(b) }}).Parse(diagnosticTemplate)
	if err != nil {
		t.Fatal(err)
	}
	doc := object{
		"Id": id, "State": object{"Status": "running", "ExitCode": 137, "OOMKilled": false, "Health": object{"Status": "healthy", "FailingStreak": 0, "Log": "private"}},
		"HostConfig":   object{"RestartPolicy": object{"Name": "on-failure", "MaximumRetryCount": 3}},
		"RestartCount": 2, "Config": object{"Env": "private"},
		"NetworkSettings": object{"Ports": object{"443/tcp": []object{{"HostPort": "9443", "HostIp": "0.0.0.0"}}, "8080/tcp": []object{}}, "Networks": object{"orders-net": object{"IPAddress": "private"}}},
		"Mounts":          []object{{"Type": "volume", "Name": "db-v1", "RW": true}, {"Type": "bind", "Source": "private", "RW": false}},
	}
	var buf bytes.Buffer
	if err = raw.Execute(&buf, doc); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(buf.String(), "private") {
		t.Fatal("private metadata crossed CLI boundary")
	}
	s := fixture(t, false, func(_ context.Context, args ...string) (string, error) {
		if !slices.Equal(args, []string{"inspect", "--type", "container", "--format", diagnosticTemplate, id}) {
			t.Fatal(args)
		}
		return buf.String(), nil
	})
	result := query(t, s, "diagnostic", object{"id": id, "format": "private"}, 200)
	if result["exit"] != nil || result["health"] != "healthy" || result["restarts"] != float64(2) {
		t.Fatal(result)
	}
	if !reflect.DeepEqual(result["ports"], []any{object{"target": "443/tcp", "published": "9443", "scope": "all"}, object{"target": "8080/tcp", "published": "", "scope": "internal"}}) {
		t.Fatal(result["ports"])
	}
	if result["mounts"].([]any)[1].(object)["name"] != "" {
		t.Fatal("unexpected host metadata")
	}
	status := strings.Split(buf.String(), "\n")[0] + "\n"
	for _, bad := range []string{"", status + status, strings.Replace(status, id, "bad", 1), status + "[]", status + "[\"port\",\"1/tcp\",\"65536\",\"all\"]", status + "[\"mount\",\"volume\",\"db\",\"wrong\"]", status + "[\"other\",\"private\"]", strings.Replace(status, "healthy", "private", 1)} {
		buf.Reset()
		buf.WriteString(bad)
		query(t, s, "diagnostic", object{"id": id}, 502)
	}
	buf.Reset()
	buf.WriteString(status + "[\"network\",\"/private/path\"]\n[\"mount\",\"bind\",\"/private/bind\",true]")
	got := query(t, s, "diagnostic", object{"id": id}, 200)
	if strings.Contains(fmt.Sprint(got), "private") {
		t.Fatal(got)
	}
}

func TestCLIWithLocalFixture(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("shell fixture requires POSIX")
	}
	dir := t.TempDir()
	t.Setenv("PATH", dir)
	t.Setenv("DOCKER_HOST", "private")
	t.Setenv("DOCKER_CONTEXT", "private")
	t.Setenv("DOCKER_CUSTOM_HEADERS", "private")
	t.Setenv("DOCKDESK_ALLOW_CONTROL", "true")
	fake := filepath.Join(dir, "docker")
	if err := os.WriteFile(fake, []byte("#!/bin/sh\n"+`[ "$1" = '--host' ] && [ "$2" = 'unix:///var/run/docker.sock' ] || exit 1
[ -z "$DOCKER_HOST$DOCKER_CONTEXT$DOCKER_CUSTOM_HEADERS" ] || exit 1
case "$MODE" in
slow) exec /bin/sleep 10 ;;
large) exec /bin/dd if=/dev/zero bs=1048576 count=3 ;;
error) echo private >&2; exit 2 ;;
esac
printf '2026-01-01T00:00:01.1Z 开始\n2026-01-01T00:00:03.1Z 完成\n'
printf '2026-01-01T00:00:02.1Z 处理中\r\n' >&2
`), 0700); err != nil {
		t.Fatal(err)
	}
	if path, err := exec.LookPath("docker"); err != nil || path != fake {
		t.Fatal("test must never invoke a real Docker CLI")
	}
	s := New()
	defer s.Close()
	if s.control {
		t.Fatal("control requires explicit 1")
	}
	body := object{"id": id, "tail": 50}
	t.Setenv("MODE", "ok")
	text := query(t, s, "logs", body, 200)["text"].(string)
	if text != "2026-01-01T00:00:01.1Z 开始\n2026-01-01T00:00:02.1Z 处理中\n2026-01-01T00:00:03.1Z 完成" {
		t.Fatal(text)
	}
	t.Setenv("MODE", "error")
	query(t, s, "logs", body, 502)
	t.Setenv("MODE", "large")
	query(t, s, "logs", body, 413)
	t.Setenv("MODE", "slow")
	ctx, cancel := context.WithTimeout(t.Context(), 100*time.Millisecond)
	defer cancel()
	data, _ := json.Marshal(body)
	if _, status, _ := s.Handle(ctx, "/api/docker/logs", "", data); status != 504 {
		t.Fatal(status)
	}
	if err := os.Remove(fake); err != nil {
		t.Fatal(err)
	}
	query(t, s, "logs", body, 503)
}

func TestCloseCancelsPendingControlAndReleasesCapacity(t *testing.T) {
	started := make(chan struct{})
	s := fixture(t, true, func(ctx context.Context, args ...string) (string, error) {
		if args[0] == "ps" {
			return ps, nil
		}
		close(started)
		<-ctx.Done()
		return "", ctx.Err()
	})
	request, _ := json.Marshal(operation())
	status := make(chan int, 1)
	go func() {
		_, code, _ := s.Handle(t.Context(), "/api/docker/control", "browser", request)
		status <- code
	}()
	select {
	case <-started:
	case <-time.After(3 * time.Second):
		t.Fatal("control did not start")
	}
	s.Close()
	select {
	case code := <-status:
		if code != 408 || len(s.slots) != 0 || len(s.changing) != 0 {
			t.Fatalf("close left a request active: status=%d slots=%d locks=%d", code, len(s.slots), len(s.changing))
		}
	case <-time.After(3 * time.Second):
		t.Fatal("service did not release request")
	}
	query(t, s, "control", operation(), 408)
}
