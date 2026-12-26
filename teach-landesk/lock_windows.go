package main

import (
	"fmt"
	"path/filepath"
	"syscall"
)

func lockDir(dir string) (func(), error) {
	path, e := syscall.UTF16PtrFromString(filepath.Join(dir, ".running.lock"))
	if e != nil {
		return nil, e
	}
	handle, e := syscall.CreateFile(path, syscall.GENERIC_WRITE, 0, nil, syscall.OPEN_ALWAYS, syscall.FILE_ATTRIBUTE_NORMAL, 0)
	if e != nil {
		return nil, fmt.Errorf("台账已被其他程序使用，请先退出旧版。%w", e)
	}
	return func() { _ = syscall.CloseHandle(handle) }, nil
}
