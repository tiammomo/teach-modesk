//go:build !linux && !windows && !darwin

package main

import "errors"

func lockDir(string) (func(), error) { return nil, errors.New("台账锁支持 Linux、macOS 和 Windows") }
