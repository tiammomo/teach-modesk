# DockDesk 本机服务

> [DockDesk 使用说明](../README.md) · [MoDesk 安装与启动](../../README.md) · [架构与运行方式](../../docs/architecture.md)

在 MoDesk 根目录使用 Node.js 22.18+、npm 和 Go 1.27+ 构建。首次安装及启动运行以下命令。

```sh
npm run setup:full
npm run start:full
```

在首页进入「开发连接」，选择 DockDesk 并确认启动。修改代码后先退出服务，再执行 `npm run build:full` 和 `npm run start:full`。Vite 输出的 `dist-full` 由 [Go 入口](../main.go)嵌入程序。

若需单独运行，请先在首页停止该工具，避免端口冲突。可直接运行 `./bin/teach-dockdesk`，Windows 文件名带 `.exe`。默认入口为 `http://127.0.0.1:4316`。附加 `-port 0` 可临时分配空闲端口，按终端输出的地址访问。演示使用内置数据，查看真实容器需要 Docker CLI 和本机引擎的访问权限。

## 本机 Docker 的访问范围

- `internal/dock` 只在用户请求真实数据时调用 Docker CLI，明确指定 Unix 的 `/var/run/docker.sock` 或 Windows 的 `docker_engine` 命名管道。调用时移除 `DOCKER_*` 环境变量。
- 可读取容器与镜像列表、网络、卷、资源快照、诊断和最近 50、200 或 500 行日志。诊断模板仅返回允许的字段，详见 [诊断说明](diagnostic.md)。应用日志可能包含业务信息，分享前请自行检查。
- 服务最多并行处理 4 个 Docker 请求。单次读取命令限时 12 秒，容器启停命令限时 25 秒。标准输出和标准错误共用 2 MiB 限额。
- 默认只读。从统一入口启动前设置 `MODESK_DOCKER_CONTROL=1`，独立程序则设置 `DOCKDESK_ALLOW_CONTROL=1`，可操作单个容器或[批量管理现有 Compose 容器](../README.md#批量管理-compose-容器)。每次执行前重新核实容器完整 ID、名称和状态，同一容器只允许一个控制操作。超时或取消后请刷新列表核对实际状态。

## 本机验证

`go test ./internal/dock` 使用模拟结果与本机命令替身检查参数、诊断字段、日志合并、并发上限和状态复核，无需连接真实 Docker 引擎。支持竞态检测的平台还可执行 `go test -race ./internal/dock`。完成构建并准备 Chromium 后，运行 `npm run test:ui -w teach-dockdesk` 检查网页与实际 Go 程序的交互。
