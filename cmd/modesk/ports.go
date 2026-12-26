package main

import "fmt"

const defaultPort = 4310

// The hub validates each tool's port against this same small set of offsets.
// Pick once per launcher session so browser data stays on a stable origin.
type selection struct {
	spec
	preferred int
	blocked   bool
}

func choose(item spec, automatic bool, usable func(int) bool) selection {
	result := selection{spec: item, preferred: item.Port}
	if !automatic || item.Port == 0 {
		result.blocked = !usable(item.Port)
		return result
	}
	for _, offset := range [...]int{0, 30000, 40000, 50000} {
		if port := item.Port + offset; usable(port) {
			result.Port = port
			return result
		}
	}
	// Only Node can choose an ephemeral port. No arbitrary tool URLs may
	// reach the browser, even when an entire range is reserved by Windows.
	if item.ID == "hub" {
		result.Port = 0
		result.blocked = !usable(0)
	} else {
		result.blocked = true
	}
	return result
}

func toolPorts(hub, control int, usable func(int) bool) []selection {
	choices := make([]selection, 0, len(tools))
	for _, item := range tools {
		choices = append(choices, choose(item, true, func(port int) bool {
			return port != hub && port != control && usable(port)
		}))
	}
	return choices
}

func (s selection) location() string {
	place := address(s.Port)
	if s.Port == 0 {
		place = "自动分配端口"
	}
	if s.Port != s.preferred {
		return fmt.Sprintf("默认端口 %d 不可用，改用 %s", s.preferred, place)
	}
	return place
}

func (s selection) problem() string {
	if s.ID == "hub" {
		return fmt.Sprintf("主页端口 %d 被占用或不可用，请指定其他端口。", s.Port)
	}
	return fmt.Sprintf("%s 的默认端口和备用端口均不可用，请释放端口后重启 MoDesk。", s.title)
}
