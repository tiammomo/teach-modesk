package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"syscall"
	"time"
)

const version = "3.3.1"

type options struct {
	Port     int
	Idle     int
	Demo     bool
	Readonly bool
	Headless bool
	Info     bool
	MoDesk   bool
}

func parseOptions(args []string) (options, error) {
	var c options
	f := flag.NewFlagSet("landesk", flag.ContinueOnError)
	idle := 10
	if runtime.GOOS == "linux" {
		idle = 0
	}
	f.IntVar(&c.Port, "port", 4314, "回环端口，范围 1024 到 65535")
	f.IntVar(&c.Idle, "idle", idle, "无页面访问后退出的分钟数，0 表示保持运行")
	f.BoolVar(&c.Demo, "demo", false, "只提供离线示例页面，不访问本机台账或网卡")
	f.BoolVar(&c.Headless, "no-open", false, "只输出地址，不打开默认浏览器")
	f.BoolVar(&c.Readonly, "readonly", false, "只读查看已保存的台账")
	f.BoolVar(&c.MoDesk, "modesk", false, "由墨圆工作台管理，只读查看已保存的台账")
	f.BoolVar(&c.Info, "version", false, "显示版本和编译平台")
	if err := f.Parse(args); err != nil {
		if err == flag.ErrHelp {
			c.Info = true
			return c, nil
		}
		return c, err
	}
	if c.Info {
		fmt.Printf("LanDesk %s (%s/%s)\n", version, runtime.GOOS, runtime.GOARCH)
		return c, nil
	}
	if c.Port < 1024 || c.Port > 65535 || c.Idle < 0 || c.Idle > 525600 || f.NArg() != 0 {
		return c, errors.New("启动参数不正确，请查看 --help")
	}
	if c.MoDesk {
		c.Readonly = true
		c.Headless = true
		c.Idle = 0
	}
	if c.Demo && c.Readonly {
		return c, errors.New("示例模式与只读模式请单独启动")
	}
	return c, nil
}

// Linux processes using different data homes can share a loopback port.
// A matching version cannot identify the user's ledger. Do not even probe it.
func listenFailure(platform string, c options, err error, reuse func(options) bool) error {
	if platform == "windows" {
		if !c.MoDesk && !c.Demo && reuse(c) {
			return nil
		}
		return fmt.Errorf("端口 %d 正在使用，请退出旧版或使用 --port 14314", c.Port)
	}
	if errors.Is(err, syscall.EADDRINUSE) {
		return fmt.Errorf("端口 %d 已被占用，未打开已有实例。请先关闭占用该端口的程序，或使用 --port 指定其他空闲端口", c.Port)
	}
	return fmt.Errorf("无法监听本机端口 %d，%w", c.Port, err)
}

func appDir() (string, error) {
	if runtime.GOOS == "windows" {
		base := os.Getenv("LOCALAPPDATA")
		if !filepath.IsAbs(base) {
			return "", errors.New("未找到 Windows 用户数据目录")
		}
		return filepath.Join(base, "LanDesk"), nil
	}
	if base := os.Getenv("XDG_DATA_HOME"); filepath.IsAbs(base) {
		return filepath.Join(base, "landesk"), nil
	}
	user, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(user, ".local", "share", "landesk"), nil
}
func launch(c options) {
	if c.MoDesk {
		fmt.Printf("LanDesk  %s\n", home)
		return
	}
	fmt.Println("LanDesk", version, home+"/")
	if c.Headless {
		return
	}
	var cmd *exec.Cmd
	if runtime.GOOS == "windows" {
		cmd = exec.Command(filepath.Join(os.Getenv("SystemRoot"), "System32", "rundll32.exe"), "url.dll,FileProtocolHandler", home+"/")
	} else {
		if os.Getenv("DISPLAY") == "" && os.Getenv("WAYLAND_DISPLAY") == "" {
			return
		}
		cmd = exec.Command("xdg-open", home+"/")
	}
	if err := cmd.Start(); err == nil {
		_ = cmd.Wait()
	}
}

// Serving the teaching build never initializes a network collector or local storage.
func demoHandler(last chan<- struct{}) http.Handler {
	assets := map[string]string{"/": "text/html; charset=utf-8", "/index.html": "text/html; charset=utf-8", "/style.css": "text/css", "/desk.css": "text/css", "/mark.svg": "image/svg+xml"}
	for _, s := range []string{"demo", "workspace", "advisor"} {
		assets["/"+s+".js"] = "text/javascript; charset=utf-8"
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path := r.URL.Path
		if r.Method != "GET" || r.Host != address || assets[path] == "" {
			http.NotFound(w, r)
			return
		}
		select {
		case last <- struct{}{}:
		default:
		}
		w.Header().Set("Content-Security-Policy", "default-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", assets[path])
		if path == "/" {
			path = "/index.html"
		}
		b, e := files.ReadFile("web" + path)
		if e != nil {
			http.NotFound(w, r)
			return
		}
		_, _ = w.Write(b)
	})
}

func serveDemo(c options, ln net.Listener) error {
	last := make(chan struct{}, 1)
	srv := http.Server{Handler: demoHandler(last), ReadHeaderTimeout: 4 * time.Second, WriteTimeout: 15 * time.Second}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		var deadline <-chan time.Time
		t := time.NewTimer(time.Minute)
		defer t.Stop()
		if c.Idle > 0 {
			t.Reset(time.Duration(c.Idle) * time.Minute)
			deadline = t.C
		}
		for {
			select {
			case <-ctx.Done():
				_ = srv.Close()
				return
			case <-deadline:
				_ = srv.Close()
				return
			case <-last:
				if c.Idle > 0 {
					t.Reset(time.Duration(c.Idle) * time.Minute)
				}
			}
		}
	}()
	go launch(c)
	err := srv.Serve(ln)
	if err == http.ErrServerClosed {
		return nil
	}
	return err
}
