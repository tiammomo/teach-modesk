package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
)

// Use the .NET Ping API so the result is independent of the language of
// ping.exe. Only the fixed IPv4 literals from collectLatency are supplied.
const latencyScript = `
$ErrorActionPreference = 'Stop'
$ip = [System.Net.IPAddress]::Parse('%s')
$count = %d
$ping = [System.Net.NetworkInformation.Ping]::new()
try {
    for ($i = 0; $i -lt $count; $i++) {
        $timer = [System.Diagnostics.Stopwatch]::StartNew()
        $ms = -1
        try {
            $reply = $ping.Send($ip, 1000)
            if ($reply.Status -eq [System.Net.NetworkInformation.IPStatus]::Success) {
                $ms = $reply.RoundtripTime
            }
        } catch [System.Net.NetworkInformation.PingException] {
            $ms = -1
        }
        [Console]::WriteLine($ms)
        $delay = 1000 - $timer.ElapsedMilliseconds
        if ($delay -gt 0 -and ($i + 1) -lt $count) {
            [System.Threading.Thread]::Sleep([int]$delay)
        }
    }
} finally {
    $ping.Dispose()
}
`

func measureLatency(ctx context.Context, target string) ([]int, error) {
	exe := filepath.Join(os.Getenv("SystemRoot"), "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
	cmd := exec.CommandContext(ctx, exe, "-NoLogo", "-NoProfile", "-NonInteractive",
		"-Command", fmt.Sprintf(latencyScript, target, latencyAttempts))
	const createNoWindow = 0x08000000
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: createNoWindow}
	cmd.WaitDelay = 250 * time.Millisecond
	data, err := cmd.Output()
	samples, parseErr := parseLatencySamples(string(data))
	if err != nil {
		if ctx.Err() != nil {
			return samples, errors.New("延迟检测超过时间限制")
		}
		return samples, errors.New("无法运行 Windows 延迟检测")
	}
	return samples, parseErr
}
