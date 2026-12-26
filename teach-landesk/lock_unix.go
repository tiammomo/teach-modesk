//go:build linux || darwin

package main

import (
	"fmt"
	"os"
	"syscall"
)

func lockDir(path string) (func(), error) {
	f, e := os.Open(path)
	if e != nil {
		return nil, e
	}
	if e = syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); e != nil {
		_ = f.Close()
		return nil, fmt.Errorf("台账已被其他实例使用或目录不支持锁定，%w", e)
	}
	return func() { _ = f.Close() }, nil
}
