package main

import (
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestSharedSuitesAndAuthority(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("MODESK_TEAM_DIR", dir)
	t.Setenv("MODESK_TEAM_ROLE", "viewer")
	c := newControl(t.Context(), "127.0.0.1:12345")
	const valid = `{"action":"publish","suite":{"name":"订单服务","list":["api","data"]}}`
	post := func(data string) int { return invoke(c, "POST", "/query/team", data, nil).Code }
	if post(valid) != 403 {
		t.Fatal("viewer wrote data")
	}
	t.Setenv("MODESK_TEAM_ROLE", "editor")
	for _, data := range []string{strings.Replace(valid, "data", "api", 1), strings.Replace(valid, "api", "../x", 1), strings.Replace(valid, "name", "token", 1), strings.Replace(valid, `"name"`, `"token":"hidden","name"`, 1), `{"action":"publish","path":"/tmp"}`, strings.Repeat("a", 32769)} {
		if post(data) != 400 {
			t.Fatal("accepted unexpected fields")
		}
	}
	if invoke(c, "POST", "/query/team", valid, func(r *http.Request) { r.Header.Del("Authorization") }).Code != 403 {
		t.Fatal("missing auth")
	}
	if post(valid) != 200 {
		t.Fatal("editor refused")
	}
	items, _ := os.ReadDir(dir)
	if len(items) != 1 {
		t.Fatal(items)
	}
	_ = os.WriteFile(filepath.Join(dir, "unrelated.json"), []byte("hidden"), 0600)
	r := invoke(c, "POST", "/query/team", `{"action":"list"}`, nil)
	if r.Code != 200 || !strings.Contains(r.Body.String(), "订单服务") || strings.Contains(r.Body.String(), "hidden") {
		t.Fatal(r)
	}
}
func TestWriteFlagsScoped(t *testing.T) {
	t.Setenv("MODESK_GIT_STAGE", "1")
	t.Setenv("MODESK_DOCKER_CONTROL", "1")
	for _, s := range tools {
		cmd := s.command(t.Context(), t.TempDir())
		if slices.Contains(cmd.Env, "GITDESK_ALLOW_STAGE=1") != (s.ID == "git") || slices.Contains(cmd.Env, "DOCKDESK_ALLOW_CONTROL=1") != (s.ID == "dock") {
			t.Fatal("unexpected write policy", s.ID)
		}
	}
}

func TestRemoteSettingsScopedToGitDesk(t *testing.T) {
	for _, key := range []string{"REPO", "URL", "TOKEN"} {
		t.Setenv("MODESK_GIT_REMOTE_"+key, "fixture-"+key)
	}
	for _, s := range tools {
		cmd := s.command(t.Context(), t.TempDir())
		for _, key := range []string{"REPO", "URL", "TOKEN"} {
			if slices.Contains(cmd.Env, "GITDESK_REMOTE_"+key+"=fixture-"+key) != (s.ID == "git") {
				t.Errorf("unexpected remote setting %s %s", s.ID, key)
			}
		}
	}
	if strings.Contains(strings.Join(childEnv(true), "\n"), "fixture-TOKEN") {
		t.Error("hub got Git token")
	}
}

func TestPublicationLockIsSharedAndExclusive(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("MODESK_TEAM_DIR", dir)
	t.Setenv("MODESK_TEAM_ROLE", "editor")
	lock := filepath.Join(dir, ".modesk-publish.lock")
	if err := os.WriteFile(lock, []byte("other"), 0600); err != nil {
		t.Fatal(err)
	}
	data := []byte(`{"action":"publish","suite":{"name":"work","list":["api"]}}`)
	if _, code, _ := teamQuery(data); code != 409 {
		t.Fatal(code)
	}
	if b, err := os.ReadFile(lock); err != nil || string(b) != "other" {
		t.Fatal("other publisher lock overwritten")
	}
	if err := os.Remove(lock); err != nil {
		t.Fatal(err)
	}
	if _, code, _ := teamQuery(data); code != 200 {
		t.Fatal(code)
	}
	if _, err := os.Stat(lock); !os.IsNotExist(err) {
		t.Fatal("lock leaked")
	}
}
