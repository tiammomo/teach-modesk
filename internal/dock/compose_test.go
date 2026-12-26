package dock

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"testing"
	"time"
)

func composeRequest(t *testing.T, s *Service, path, session string, body object, expected int) object {
	t.Helper()
	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	out, status, err := s.Handle(t.Context(), "/api/docker/compose/"+path, session, raw)
	if status != expected {
		t.Fatalf("status %d expected %d err %v", status, expected, err)
	}
	if expected != 200 {
		return nil
	}
	return out.(object)
}

func TestComposePlanIsScopedAndSingleUse(t *testing.T) {
	other := strings.Repeat("b", 64)
	list := fields(id, "orders-api", "running", "orders", "api", "False") +
		fields(other, "once", "running", "orders", "api", "True") +
		fields(strings.Repeat("c", 64), "other", "running", "other", "api", "False") +
		fields(strings.Repeat("d", 64), "db", "running", "orders", "db", "False")
	var calls int
	service := fixture(t, true, func(_ context.Context, args ...string) (string, error) {
		if args[0] == "ps" {
			return list, nil
		}
		calls++
		if !slices.Equal(args, []string{"container", "restart", id}) {
			t.Fatal(args)
		}
		return "", nil
	})
	input := object{"project": "orders", "service": "api", "action": "restart"}
	plan := func() object {
		out := composeRequest(t, service, "preview", "user", input, 200)
		if len(out["items"].([]row)) != 1 || out["skipped"].(int) != 1 {
			t.Fatal(out)
		}
		return object{"ticket": out["ticket"], "project": "orders", "confirm": true}
	}
	first := plan()
	composeRequest(t, service, "apply", "other", first, 409)
	composeRequest(t, service, "apply", "user", first, 200)
	composeRequest(t, service, "apply", "user", first, 409)
	second := plan()
	list = strings.Replace(list, "orders-api", "replaced", 1)
	composeRequest(t, service, "apply", "user", second, 409)
	third := plan()
	service.changing[id] = true
	composeRequest(t, service, "apply", "user", third, 409)
	delete(service.changing, id)
	next := plan()
	ticket := next["ticket"].(string)
	p := service.plans[ticket]
	p.expires = time.Now().Add(-time.Second)
	service.plans[ticket] = p
	composeRequest(t, service, "apply", "user", next, 409)
	if calls != 1 {
		t.Fatal(calls)
	}
	for _, bad := range []object{
		{"project": "../invalid", "service": "api", "action": "restart"},
		{"project": "orders", "service": "", "action": "rm"},
		{"project": "orders", "service": "api", "action": "stop", "id": id},
	} {
		composeRequest(t, service, "preview", "user", bad, 400)
	}
	service.control = false
	composeRequest(t, service, "preview", "user", input, 403)
}
