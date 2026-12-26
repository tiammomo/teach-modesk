// Command MoDesk runs one loopback classroom hub and a private controller.
// The seven development tools are separate processes started on demand.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"net"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"
)

func nodePath(root string) (string, error) {
	node := filepath.Join(root, "runtime", executable("node"))
	if _, err := os.Lstat(node); !os.IsNotExist(err) {
		if !programExists(node) {
			return "", errors.New("内置 Node.js 不可执行，请检查安装包。")
		}
		return node, nil
	}
	path, err := exec.LookPath("node")
	if err != nil {
		return "", errors.New("找不到 Node.js，请安装 22.18 或更新版本。")
	}
	return filepath.Abs(path)
}

func doctor(root string, hub selection) error {
	fmt.Printf("MoDesk · %s/%s\n", runtime.GOOS, runtime.GOARCH)
	ok := true
	node, err := nodePath(root)
	if err == nil {
		ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
		defer cancel()
		cmd := exec.CommandContext(ctx, node, "-p", "process.versions.node")
		cmd.Env = childEnv(false)
		out, runErr := cmd.Output()
		var major, minor int
		fmt.Sscanf(strings.TrimSpace(string(out)), "%d.%d", &major, &minor)
		if runErr != nil || major < 22 || major == 22 && minor < 18 {
			err = errors.New("需要 Node.js 22.18 或更高版本。")
		} else {
			fmt.Printf("Node.js %d.%d · 可用\n", major, minor)
		}
	}
	if err != nil {
		fmt.Println(err)
		ok = false
	}
	for _, file := range []string{"classroom.mjs", "dist/index.html", "teach-landesk/web/workspace.js"} {
		if info, err := os.Stat(filepath.Join(root, file)); err != nil || !info.Mode().IsRegular() {
			fmt.Printf("缺少 %s，请检查解压或构建结果。\n", file)
			ok = false
		}
	}
	for _, item := range append([]selection{hub}, toolPorts(hub.Port, 0, available)...) {
		state := "可用"
		if item.blocked {
			state = item.problem()
			ok = false
		} else if item.ID != "hub" && !programExists(item.binary(root)) {
			state = "缺少程序或无执行权限"
			ok = false
		}
		fmt.Printf("%s · %s · %s\n", item.title, item.location(), state)
	}
	for _, cli := range []string{"git", "docker"} {
		if _, err := exec.LookPath(cli); err != nil {
			fmt.Printf("未找到 %s 命令，仍可使用离线工具。\n", cli)
		}
	}
	if !ok {
		return errors.New("请检查以上提示。")
	}
	return nil
}

func showBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command(filepath.Join(os.Getenv("SystemRoot"), "System32", "rundll32.exe"), "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("/usr/bin/open", url)
	default:
		if os.Getenv("DISPLAY") == "" && os.Getenv("WAYLAND_DISPLAY") == "" {
			return
		}
		cmd = exec.Command("xdg-open", url)
	}
	if cmd.Start() == nil {
		go cmd.Wait()
	}
}

func run(parent context.Context, root string, home selection, open bool) error {
	if home.blocked {
		return errors.New(home.problem())
	}
	node, err := nodePath(root)
	if err != nil {
		return err
	}
	listener, err := net.Listen("tcp4", address(0))
	// A manually selected home port may be inside the ephemeral range.
	if err == nil && listener.Addr().(*net.TCPAddr).Port == home.Port {
		first := listener
		listener, err = net.Listen("tcp4", address(0))
		first.Close()
	}
	if err != nil {
		return errors.New("无法创建本机控制通道。")
	}
	defer listener.Close()
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	c := newControl(ctx, listener.Addr().String())
	if home.Port != home.preferred {
		fmt.Printf("MoDesk · %s\n", home.location())
	}
	hub, err := launch(ctx, home.spec, func(ctx context.Context) *exec.Cmd {
		cmd := exec.CommandContext(ctx, node, "classroom.mjs")
		cmd.Dir = root
		cmd.Env = append(childEnv(true), "PORT="+strconv.Itoa(home.Port), "MODESK_CONTROL=http://"+c.host, "MODESK_SECRET="+c.secret)
		cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
		return cmd
	})
	if err != nil {
		return errors.New("无法启动 MoDesk，请检查 Node.js 和解压目录。")
	}
	defer hub.stop()
	if !hub.waitReady(ctx, 20*time.Second) {
		if parent.Err() != nil {
			return nil
		}
		return errors.New("首页启动失败，请运行 MoDesk -doctor 检查。")
	}
	choices := toolPorts(hub.output.port, listener.Addr().(*net.TCPAddr).Port, available)
	for _, item := range choices {
		if item.blocked {
			fmt.Fprintln(os.Stderr, item.problem())
		} else if item.Port != item.preferred {
			fmt.Printf("%s · %s\n", item.title, item.location())
		}
	}
	c.hubPort = hub.output.port
	c.configure(root, choices)
	server := c.server()
	exited := make(chan error, 1)
	go func() { exited <- server.Serve(listener) }()
	defer func() {
		cancel()
		server.Close()
		c.stopAll()
	}()
	if open {
		showBrowser(hub.output.url)
	}
	select {
	case <-ctx.Done():
		return nil
	case <-hub.done:
		if hub.err != nil && ctx.Err() == nil {
			return errors.New("MoDesk 首页进程已退出。")
		}
		return nil
	case <-exited:
		return errors.New("本机控制通道已关闭。")
	}
}

func start() error {
	port := flag.Int("port", defaultPort, "主页端口，0 自动分配，省略时允许使用备用端口")
	noOpen := flag.Bool("no-open", false, "只显示本机地址，不打开浏览器")
	diagnose := flag.Bool("doctor", false, "检查启动环境、程序和端口后退出")
	flag.Parse()
	if flag.NArg() != 0 || *port < 0 || *port > 65535 {
		return errors.New("请输入 0 到 65535 的主页端口。")
	}
	exe, err := os.Executable()
	if err != nil {
		return errors.New("无法定位 MoDesk。")
	}
	root := filepath.Dir(filepath.Dir(exe))
	automatic := true
	flag.Visit(func(f *flag.Flag) {
		if f.Name == "port" {
			automatic = false
		}
	})
	home := choose(spec{"hub", *port, "MoDesk"}, automatic, available)
	if *diagnose {
		return doctor(root, home)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	return run(ctx, root, home, !*noOpen)
}

func main() {
	if err := start(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
