package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/netip"
	"os"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// Restrict both the in-process and system implementations to collectLatency's
// fixed IPv4 addresses. There is no hostname lookup or configurable command.
func linuxLatencyAddress(target string) (netip.Addr, error) {
	switch target {
	case "192.168.31.1", "223.5.5.5", "1.1.1.1":
		return netip.MustParseAddr(target), nil
	}
	return netip.Addr{}, errors.New("不支持的延迟检测目标")
}

// Linux ping sockets are datagrams, not raw sockets. The kernel manages the
// identifier and checksum. Non-blocking mode lets os.File enforce deadlines.
func openLinuxEcho(ip netip.Addr) (*os.File, error) {
	fd, err := syscall.Socket(syscall.AF_INET, syscall.SOCK_DGRAM|syscall.SOCK_NONBLOCK|syscall.SOCK_CLOEXEC, syscall.IPPROTO_ICMP)
	if err != nil {
		return nil, err
	}
	if err := syscall.Connect(fd, &syscall.SockaddrInet4{Addr: ip.As4()}); err != nil {
		_ = syscall.Close(fd)
		return nil, err
	}
	return os.NewFile(uintptr(fd), "icmp"), nil
}

type echoDatagram interface {
	io.ReadWriter
	SetDeadline(time.Time) error
}

func linuxEcho(conn echoDatagram, sequence byte) (int, error) {
	request := []byte{8, 0, 0, 0, 0, 0, 0, sequence, 'L', 'a', 'n', 'D', 'e', 's', 'k'}
	start := time.Now()
	if err := conn.SetDeadline(start.Add(time.Second)); err != nil {
		return 0, err
	}
	if n, err := conn.Write(request); err != nil {
		return 0, err
	} else if n != len(request) {
		return 0, io.ErrShortWrite
	}
	var reply [64]byte
	for {
		n, err := conn.Read(reply[:])
		if errors.Is(err, os.ErrDeadlineExceeded) {
			return -1, nil
		}
		if err != nil {
			return 0, err
		}
		// Ignore late replies from preceding samples without moving the deadline.
		if n == len(request) && reply[0] == 0 && reply[1] == 0 && bytes.Equal(reply[6:n], request[6:]) {
			return int(time.Since(start).Milliseconds()), nil
		}
	}
}

func pingDenied(err error) bool {
	return errors.Is(err, syscall.EPERM) || errors.Is(err, syscall.EACCES)
}

func linuxPingPath(stat func(string) (os.FileInfo, error)) (string, error) {
	denied := false
	for _, path := range []string{"/usr/bin/ping", "/bin/ping"} {
		f, err := stat(path)
		if err == nil && f.Mode().IsRegular() && f.Mode().Perm()&0111 != 0 {
			return path, nil
		}
		denied = denied || pingDenied(err) || err == nil
	}
	if denied {
		return "", errors.New("系统 ping 无执行权限，已跳过延迟检测")
	}
	return "", errors.New("未找到系统 ping（iputils-ping），已跳过延迟检测")
}

var linuxPingTime = regexp.MustCompile(`\btime\s*([=<])\s*(\d+(?:\.\d+)?)\s*ms\b`)
var linuxPingLost = regexp.MustCompile(`\b1 packets? transmitted,\s*0 (?:packets? )?received\b`)

// iputils and BusyBox both support one numeric probe. A nonzero exit alone
// does not establish packet loss (the binary may have been denied permission).
func parseLinuxPing(out string, code int) (int, error) {
	if code == 0 {
		m := linuxPingTime.FindStringSubmatch(out)
		if m == nil {
			return 0, errors.New("无法识别系统 ping 的响应时间")
		}
		v, err := strconv.ParseFloat(m[2], 64)
		if err != nil || v > 60000 {
			return 0, errors.New("系统 ping 返回了异常的响应时间")
		}
		if m[1] == "<" && v > 0 && v == float64(int(v)) {
			return int(v) - 1, nil
		}
		return int(v), nil
	}
	if strings.Contains(out, "Operation not permitted") || strings.Contains(out, "Permission denied") {
		return 0, errors.New("当前环境不允许普通用户执行 ICMP 延迟检测")
	}
	if code == 1 && linuxPingLost.MatchString(out) {
		return -1, nil
	}
	return 0, errors.New("系统 ping 未完成检测，请检查网络连接和 iputils-ping 支持")
}

func systemLinuxEcho(ctx context.Context, path string, ip netip.Addr) (int, error) {
	probe, cancel := context.WithTimeout(ctx, 1250*time.Millisecond)
	defer cancel()
	cmd := exec.CommandContext(probe, path, "-n", "-c", "1", "-W", "1", ip.String())
	cmd.Env = []string{"LC_ALL=C", "LANG=C"}
	cmd.WaitDelay = 100 * time.Millisecond
	out, err := cmd.CombinedOutput()
	if probe.Err() != nil {
		return 0, errors.New("系统 ping 进程超过时间限制")
	}
	if err != nil && cmd.ProcessState == nil {
		if pingDenied(err) {
			return 0, errors.New("当前环境不允许执行系统 ping")
		}
		return 0, errors.New("无法启动系统 ping")
	}
	return parseLinuxPing(string(out), cmd.ProcessState.ExitCode())
}

func measureLatency(ctx context.Context, target string) ([]int, error) {
	ip, err := linuxLatencyAddress(target)
	if err != nil {
		return nil, err
	}
	if ctx.Err() != nil {
		return nil, errors.New("延迟检测已取消")
	}
	f, err := openLinuxEcho(ip)
	var path string
	if err == nil {
		defer f.Close()
		stop := context.AfterFunc(ctx, func() { _ = f.Close() })
		defer stop()
	} else {
		if !pingDenied(err) && !errors.Is(err, syscall.EPROTONOSUPPORT) && !errors.Is(err, syscall.EAFNOSUPPORT) {
			return nil, fmt.Errorf("无法建立本机 ICMP 连接，请检查路由（%w）", err)
		}
		path, err = linuxPingPath(os.Stat)
		if err != nil {
			return nil, fmt.Errorf("普通用户 ICMP 套接字不可用，%w", err)
		}
	}
	samples := make([]int, 0, latencyAttempts)
	for attempt := 1; attempt <= latencyAttempts; attempt++ {
		if ctx.Err() != nil {
			return samples, errors.New("延迟检测已取消或超时")
		}
		started := time.Now()
		var ms int
		if f != nil {
			ms, err = linuxEcho(f, byte(attempt))
		} else {
			ms, err = systemLinuxEcho(ctx, path, ip)
		}
		if ctx.Err() != nil {
			return samples, errors.New("延迟检测已取消或超时")
		}
		if err != nil {
			return samples, fmt.Errorf("延迟检测中断（%w）", err)
		}
		samples = append(samples, ms)
		if attempt < latencyAttempts {
			select {
			case <-ctx.Done():
				return samples, errors.New("延迟检测已取消或超时")
			case <-time.After(time.Second - time.Since(started)):
			}
		}
	}
	return samples, nil
}
