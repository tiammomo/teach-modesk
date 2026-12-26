//go:build !windows && !linux

package main

import "errors"

func collectNetwork() (Network, []Seen, error) {
	return Network{}, []Seen{}, errors.New("本机网络采集仅支持 Windows 和 Linux")
}
