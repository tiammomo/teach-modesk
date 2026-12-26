# LanDesk · 网络设备台账

在完整版 MoDesk「工作台」的「系统工程」中找到 LanDesk，点击「启动并打开」，再点击「确认打开」。默认以只读方式查看本机已保存的设备台账、历史快照和事件。未保存过台账时清单可能为空。

[核对设备和在线状态](docs/guide.md) · [排查会议卡顿](docs/lab.md) · [可选的终端同步扩展](extension/README.md)

侧栏「示例环境」提供独立的[虚构设备与事件](web/demo.js)，可模拟新增设备、离线和高负载。示例不会读取或更新本机台账。

## 本机台账

MoDesk 使用 `--modesk --no-open --port 4314` 启动只读服务，仅监听 `127.0.0.1`，查看已保存的台账。启动时不会主动探测局域网。默认端口不可用时由启动器选择备用端口。由启动器管理时，关闭启动器也会停止本服务。

独立入口沿用原 LanDesk 用户数据目录。Windows 使用 `%LOCALAPPDATA%\LanDesk`，Linux 和 macOS 使用 `$XDG_DATA_HOME/landesk`，未配置时使用 `~/.local/share/landesk`。使用 `--readonly` 可只读打开，使用 `--demo` 可独立启动示例环境。两种模式分别启动。

## 构建与验证

首次在仓库根目录安装工作区依赖，之后在同一目录执行以下命令。

```sh
npm run build -w teach-landesk
go build -o bin/teach-landesk ./teach-landesk
npm test -w teach-landesk
go test ./teach-landesk
npm run test:ui -w teach-landesk
```

两种构建共用 [React 入口](src/main.tsx)。`build:classroom` 使用 Vite 的 `classroom` 模式生成静态示例脚本 `web/workspace.js`，`build:web` 生成同源本机客户端 `dist/workspace.js`。Go 构建前需要生成两份脚本。浏览器测试使用 Playwright 和 Chromium。
