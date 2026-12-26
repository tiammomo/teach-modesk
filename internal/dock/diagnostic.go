package dock

import (
	"encoding/json"
	"math"
	"regexp"
	"strconv"
	"strings"
)

// Restrict the data crossing the CLI boundary. Never serialize a whole
// inspection object, health command, health output, address or bind path.
const diagnosticTemplate = `["status",{{json .Id}},{{json .State.Status}},{{json .State.ExitCode}},{{json .State.OOMKilled}},{{with index .State "Health"}}{{json .Status}},{{json .FailingStreak}}{{else}}"none",0{{end}},{{json .RestartCount}},{{json .HostConfig.RestartPolicy.Name}},{{json .HostConfig.RestartPolicy.MaximumRetryCount}}]
{{range $port, $bindings := .NetworkSettings.Ports}}{{range $bindings}}["port",{{json $port}},{{json .HostPort}},{{if or (eq .HostIp "0.0.0.0") (eq .HostIp "::")}}"all"{{else if or (eq .HostIp "127.0.0.1") (eq .HostIp "::1")}}"loopback"{{else}}"specific"{{end}}]
{{else}}["port",{{json $port}},"","internal"]
{{end}}{{end}}{{range $name, $_ := .NetworkSettings.Networks}}["network",{{json $name}}]
{{end}}{{range .Mounts}}["mount",{{json .Type}},{{if eq .Type "volume"}}{{json .Name}}{{else}}""{{end}},{{json .RW}}]
{{end}}`

var (
	safeName   = regexp.MustCompile("^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,254}$")
	portDigits = regexp.MustCompile("^[0-9]{1,5}$")
)

func resourceName(a any) string {
	value, _ := a.(string)
	if safeName.MatchString(value) {
		return value
	}
	return ""
}
func portNumber(s string) bool {
	if !portDigits.MatchString(s) {
		return false
	}
	port, err := strconv.ParseUint(s, 10, 16)
	return err == nil && port > 0
}
func oneOf(x any, allowed ...string) bool {
	for _, a := range allowed {
		if x == a {
			return true
		}
	}
	return false
}
func whole(x any, negative bool) bool {
	n, ok := x.(float64)
	return ok && (negative || n >= 0) && math.Abs(n) < 1<<53 && math.Trunc(n) == n
}

func badDiagnostic() error {
	return fail(502, "诊断快照不完整或容器已变化，请刷新列表后重试。")
}

func parseDiagnostic(text, id string) (object, error) {
	var status object
	ports, networks, mounts := make([]object, 0), make([]string, 0), make([]object, 0)
	for line := range strings.SplitSeq(text, "\n") {
		line = strings.TrimSuffix(line, "\r")
		if line == "" {
			continue
		}
		var f []any
		if json.Unmarshal([]byte(line), &f) != nil || len(f) == 0 {
			return nil, badDiagnostic()
		}
		if status == nil {
			if len(f) != 10 || f[0] != "status" || f[1] != id || !oneOf(f[2], "created", "running", "restarting", "removing", "paused", "exited", "dead") ||
				!whole(f[3], true) || !oneOf(f[5], "none", "starting", "unhealthy", "healthy") ||
				!whole(f[6], false) || !whole(f[7], false) || !oneOf(f[8], "", "no", "always", "on-failure", "unless-stopped") || !whole(f[9], false) {
				return nil, badDiagnostic()
			}
			oom, ok := f[4].(bool)
			if !ok {
				return nil, badDiagnostic()
			}
			var exit any
			if oneOf(f[2], "exited", "restarting", "dead") {
				exit = f[3]
			}
			if f[8] == "" {
				f[8] = "no"
			}
			status = object{"id": id, "state": f[2], "exit": exit, "oom": oom, "health": f[5], "failures": f[6], "restarts": f[7], "policy": f[8], "retries": f[9]}
			continue
		}
		switch f[0] {
		case "port":
			if len(f) != 4 {
				return nil, badDiagnostic()
			}
			target, _ := f[1].(string)
			published, ok := f[2].(string)
			port, proto, _ := strings.Cut(target, "/")
			if !portNumber(port) || !oneOf(proto, "tcp", "udp", "sctp") || !ok {
				return nil, badDiagnostic()
			}
			if f[3] == "internal" {
				if published != "" {
					return nil, badDiagnostic()
				}
			} else if !oneOf(f[3], "all", "loopback", "specific") || !portNumber(published) {
				return nil, badDiagnostic()
			}
			ports = append(ports, object{"target": target, "published": published, "scope": f[3]})
		case "network":
			if len(f) != 2 {
				return nil, badDiagnostic()
			}
			networks = append(networks, resourceName(f[1]))
		case "mount":
			if len(f) != 4 {
				return nil, badDiagnostic()
			}
			writable, ok := f[3].(bool)
			if !ok {
				return nil, badDiagnostic()
			}
			mount, name := "other", ""
			if oneOf(f[1], "volume", "bind", "tmpfs", "npipe", "cluster", "image") {
				mount = f[1].(string)
			}
			if mount == "volume" {
				name = resourceName(f[2])
			}
			mounts = append(mounts, object{"type": mount, "name": name, "writable": writable})
		default:
			return nil, badDiagnostic()
		}
	}
	if status == nil {
		return nil, badDiagnostic()
	}
	status["ports"], status["networks"], status["mounts"] = ports, networks, mounts
	return status, nil
}
