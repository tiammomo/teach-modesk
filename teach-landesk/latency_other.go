//go:build !windows && !linux

package main

import (
	"context"
	"errors"
)

func measureLatency(context.Context, string) ([]int, error) {
	return nil, errors.New("延迟检测仅支持 Windows 和 Linux")
}
