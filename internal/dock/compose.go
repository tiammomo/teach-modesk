package dock

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"maps"
	"regexp"
	"slices"
	"strings"
	"time"
)

// Resolve existing containers by Compose labels. Never run Compose files,
// interpolate a shell command or pass external project names to a CLI.
var composeFields = []column{
	{"id", ".ID"}, {"name", ".Names"}, {"state", ".State"},
	{"project", `.Label "com.docker.compose.project"`},
	{"service", `.Label "com.docker.compose.service"`},
	{"oneoff", `.Label "com.docker.compose.oneoff"`},
}
var labelName = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$`)

type composePlan struct {
	session, project, service, action string
	expires                           time.Time
	members                           []row
}

func (s *Service) members(ctx context.Context, p composePlan) ([]row, error) {
	rows, err := s.rows(ctx, composeFields, "ps", "--all", "--no-trunc", "--format", format(composeFields))
	if err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	members := []row{}
	for _, c := range rows {
		if c["project"] != p.project || p.service != "" && c["service"] != p.service {
			continue
		}
		if seen[c["id"]] {
			return nil, badFormat()
		}
		seen[c["id"]] = true
		if len(members) == 64 {
			return nil, fail(413, "本次范围超过 64 个容器，请缩小到单个服务。")
		}
		if !labelName.MatchString(c["service"]) || len(c["name"]) > 256 || len(c["state"]) > 32 || len(c["oneoff"]) > 12 {
			return nil, fail(409, "部分服务标签或容器信息异常，请单独检查。")
		}
		members = append(members, c)
	}
	slices.SortFunc(members, func(a, b row) int { return strings.Compare(a["id"], b["id"]) })
	return members, nil
}
func (p composePlan) selected() []row {
	result := []row{}
	for _, c := range p.members {
		if (c["oneoff"] == "" || strings.EqualFold(c["oneoff"], "false")) && slices.Contains(transitions[p.action], c["state"]) {
			result = append(result, c)
		}
	}
	return result
}
func (s *Service) compose(ctx context.Context, path, session string, req object) (any, error) {
	if !s.control {
		return nil, fail(403, "当前连接只允许查看。")
	}
	if session == "" {
		return nil, fail(403, "请重新验证当前会话。")
	}
	project, _ := req["project"].(string)
	if !labelName.MatchString(project) {
		return nil, fail(400, "请选择有效的 Compose 项目。")
	}
	if path == "/api/docker/compose/preview" {
		action, _ := req["action"].(string)
		service, ok := req["service"].(string)
		if len(req) != 3 || !ok || service != "" && !labelName.MatchString(service) || transitions[action] == nil {
			return nil, fail(400, "请确认项目、服务和操作。")
		}
		plan := composePlan{session: session, action: action, project: project, service: service}
		members, err := s.members(ctx, plan)
		if err != nil {
			return nil, err
		}
		plan.members = members
		targets := plan.selected()
		if len(targets) == 0 {
			return nil, fail(409, "没有符合操作条件的常驻容器，请刷新列表。")
		}
		var nonce [24]byte
		rand.Read(nonce[:])
		token := hex.EncodeToString(nonce[:])
		s.mu.Lock()
		defer s.mu.Unlock()
		now := time.Now()
		maps.DeleteFunc(s.plans, func(k string, p composePlan) bool { return !now.Before(p.expires) })
		if len(s.plans) >= 64 {
			return nil, fail(429, "预览请求过多，请稍后再试。")
		}
		plan.expires = now.Add(90 * time.Second)
		s.plans[token] = plan
		return object{"ticket": token, "items": targets, "skipped": len(members) - len(targets), "expires": plan.expires.UnixMilli()}, nil
	}
	token, _ := req["ticket"].(string)
	if len(req) != 3 || req["confirm"] != true || len(token) != 48 {
		return nil, fail(400, "请核对并确认项目名。")
	}
	s.mu.Lock()
	plan, ok := s.plans[token]
	if !ok || session != plan.session || project != plan.project || !time.Now().Before(plan.expires) {
		s.mu.Unlock()
		return nil, fail(409, "预览已失效，请重新核对。")
	}
	delete(s.plans, token)
	selected := plan.selected()
	for _, c := range selected {
		if s.changing[c["id"]] {
			s.mu.Unlock()
			return nil, fail(409, "有容器正在变更，请刷新后重新预览。")
		}
	}
	args := []string{"container", plan.action}
	for _, c := range selected {
		s.changing[c["id"]] = true
		args = append(args, c["id"])
	}
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		for _, c := range selected {
			delete(s.changing, c["id"])
		}
	}()
	current, err := s.members(ctx, plan)
	if err != nil {
		return nil, err
	}
	if !slices.EqualFunc(plan.members, current, func(a, b row) bool { return maps.Equal(a, b) }) || !time.Now().Before(plan.expires) {
		return nil, fail(409, "项目成员或状态已变化，请刷新后重新预览。")
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if _, err = s.run(ctx, args...); err != nil {
		return nil, fail(502, "可能仅部分容器完成操作，请刷新核对每个容器的状态，勿直接重试。")
	}
	return object{"count": len(selected)}, nil
}
