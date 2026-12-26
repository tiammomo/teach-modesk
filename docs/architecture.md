# 维护 MoDesk

[moyuan-teach/teach-modesk](https://github.com/moyuan-teach/teach-modesk) 由原 teach-projects 更名，保留提交、标签和历史附件。[迁移基线](../sources.json)记录七个独立仓合入时的最后提交，后续改动集中在主仓。部分目录、运行时名称及协议字段沿用旧标识，以保持已部署脚本和书签可用。

## 修改入口

| 变更 | 位置 |
| --- | --- |
| 工具目录、搜索、收藏、最近打开 | [目录](../classroom/catalog.mjs)、[工作台](../classroom/) |
| 内置组合与工具顺序 | [三个 JSON](../suites/)、[组合校验](../classroom/suites.mjs) |
| React 入口、状态和通用样式 | [packages/web](../packages/web/) |
| 工作区、命令面板、对比和查看器 | [packages/core](../packages/core/)、[packages/dev](../packages/dev/) |
| 连接状态和客户端 | [packages/shared](../packages/shared/) |
| Go 网关、协议与本机服务 | [internal](../internal/)、各工具目录的 main.go |
| 离线示例与 Web 隔离 | [classroom.mjs](../classroom.mjs)、[runtime](../runtime/) |
| 缓存、队列和运维 | [服务查询](../internal/broker/)、[容器和日志](../internal/observe/)、[操作页面](../classroom/Ops.tsx)、[共享快照](../cmd/modesk/team.go) |
| 进程、端口、诊断 | [cmd/modesk](../cmd/modesk/)、[端口清单](../runtime/ports.mjs) |
| CPU 和 CUDA | [计算调度](../runtime/compute.mjs)、[工作进程](../accelerator/worker.py)、各计算工具的 engine.py |

前端使用 React、TypeScript、Vite 和一份 npm 工作区锁文件。Go 统一使用一个模块。离线版和本机服务共享各工具的界面源码，构建模式决定可用功能。六个工具的离线构建输出到各自的 `dist/`，本机服务用 `dist-full/` 内嵌静态文件。LanDesk 单独生成静态演示与同源客户端。离线服务器只加载示例 HTTP 和内存 SQL 所需的服务端模块。

内置组合必须覆盖目录中的全部工具，每项只出现一次。自定义组合最多 40 组，每组可以自由选择和排序，存储键为 `modesk.suites.v1`。导入上限 16 KiB。导出示例如下。

```json
{"format":"modesk-suite-1","name":"订单排查","list":["api","data","log"]}
```

## 启动与偏好

`npm start` 优先运行已构建的 MoDesk 启动器，找不到程序时回退到离线入口。`npm run start:full` 强制使用启动器，`npm run start:offline` 只启用内嵌工具。开发连接在确认后启动独立页面，初次打开不发送接口请求，也不连接数据库或 SSH。端到端测试使用独立端口和临时目录。

收藏、最近使用、主题由[偏好读写模块](../classroom/progress.mjs)校验，保存在 `modesk.preferences.v1`。首次加载可读取 `moyuan.classroom.v1` 中相应的字段，不覆盖旧记录。升级时同名组合会保留 ID 和工具列表。

## 联查面板

[联查入口](../classroom/Bench.tsx)读取 `/bench/?tools=api,data,log`。参数只接受 2 至 4 个不同的工具 ID。页面用 [bench.mjs](../classroom/bench.mjs) 分离面板的挂载顺序、显示位置和焦点。拖动、换栏和切换标签时保留已挂载的面板，按需加载尚未使用的工具。窄屏和专注模式只加载当前工具。手动释放后台面板需先确认，保留工具入口，销毁对应页面。

只有白名单内的 `/panel/<id>/` 子页面和静态 LanDesk 演示允许同源嵌入。主页、独立工具页与联查入口均禁止嵌入。跨端口工具仍由外层页面校验来源与就绪消息，联查链接不会启动开发服务。完整版用户明确确认后，可把当前面板换成真实接口、数据库或终端。启动器将实际主页端口传给这三种子服务，嵌入权限仅授给对应的工作台来源。页面间共享收藏、主题和最近使用。敏感输入和连接信息不写入联查链接。

开发连接页在可见时定期刷新，确认窗口打开时暂停自动刷新。批量停止只操作勾选的服务，在操作前重新读取状态，核对控制会话、服务 ID、端口和运行状态。遇到部分失败时保留结果并提示用户检查，避免自动重放。

## 运行边界

- 离线入口是 `node classroom.mjs`。仅监听 IPv4 回环，独立来源隔离各演示工具。ApiDesk 只能请求当前演示服务，DataDesk 使用内存示例库。离线版没有本机启动凭证。计算任务按需创建短期 Python 进程。可选模型、转写服务需另行配置。
- 完整入口是 `bin/MoDesk`，Windows 使用 `bin/MoDesk.exe`。启动器优先使用包内 Node，首页运行后才可确认启动或停止工具。浏览器不能提供程序路径、命令行、端口或任意跳转地址。私有控制通道使用进程级凭证，浏览器操作另需同源会话。服务必须由启动器创建并报告实际监听地址。
- 主页默认 4310。ApiDesk、DataDesk、ShellDesk、LanDesk、GitDesk、DockDesk、DevDesk 依次使用 4311–4317。默认端口不可用时按顺序尝试加 30000、40000、50000。请以终端显示的主页地址和确认框显示的工具端口为准。存档按来源隔离，换端口前请导出。工具启动后发生端口争用时需重新启动工作台。
- `bin/MoDesk -doctor` 检查运行环境、程序和端口。用 `-port 0` 请求临时主页端口，`-no-open` 关闭自动打开浏览器。按 Ctrl+C 回收该实例的子进程。不要把本机代理开放到公网或用来共享登录会话。
- 统一入口默认禁用真实 Git 暂存和 Docker 控制。启动器可分别通过 `MODESK_GIT_STAGE=1` 和 `MODESK_DOCKER_CONTROL=1` 按工具开启，不会原样继承子服务写开关。LanDesk 只读打开现有台账，不自动探测局域网。SSH 等开发连接仍需独立核对目标身份与资源权限。
- LogDesk 支持导入本地日志，CacheDesk 和 QueueDesk 同时提供本地模拟和只读服务查询。完整版的查询经过工作台会话和控制器两次验证，每个控制器最多同时处理 8 个查询，单次请求正文上限 32 KiB。详见[连接与运维](operations.md)。智能计算组合提供浏览器处理及本机计算，外部服务和设备驱动按需准备。详见[计算指南](compute.md)。

## 构建与回归

在根目录执行，首次安装依赖需要网络。每次调整 Go 嵌入的页面后请重新执行完整构建。

```sh
npm run setup:full
npm run setup:compute
npx playwright install chromium
npm run review:full
npm run review:compute
npm run test:policy
go test -race ./...
```

- 仅改离线入口时可用 `npm run build:hub`。普通离线构建和回归用 `npm run review`。
- [团队策略与审计](access.md)由 Go 控制器和各工具的本机网关校验。策略、审计目录与 Git 远程授权项仅传给需要的工具，浏览器不能指定角色、日志路径或远程仓库地址。
- 完整回归包含[性能检查](performance.md)、TypeScript、两种 Web 构建、Go 测试与 vet、Node 单测、浏览器回归、服务启停和三工具联查。单独运行联查用 `npm run tour`。仅检查一个工作区可以运行 `npm test -w teach-apidesk` 或 `npm run test:ui -w teach-apidesk`。
- 可设置 `CHROMIUM_EXECUTABLE_PATH` 指定浏览器。用 `DESK_CPU_ONLY=1` 固定 CPU，兼容的 NVIDIA 机器可用 `DESK_TEST_CUDA=1 npm run test:compute` 要求执行 CUDA 测试。
- 浏览器验收使用示例和临时本机服务。真实数据库和第三方环境按各工作台的说明单独验收，不要将生产凭据写进测试文件。

## 打包

使用 Python 3.10+，先从干净工作区构建并完成回归。完整包以单个平台为单位。下面以 Linux x64 为例，另有 `windows-amd64` 和 `darwin-arm64` 便携环境。

```sh
python3 scripts/prepare-runtimes.py linux-amd64
npm run packaging:full -- --target linux-amd64 --runtime bin/runtimes/linux-amd64
python3 scripts/package-full.py --verify release/MoDesk-3.5.0-linux-amd64.zip
```

- 便携包在 `release/`。分发 ZIP 与同名 SHA-256 文件。内置依赖的来源与校验见[便携运行时](runtimes.md)。省略 `--runtime` 时依赖目标机器上的 Node 和 Python，适合已有统一环境的设备。可用 `--output` 选择文件名。
- 解压后用 `MODESK_ROOT=/path/to/MoDesk node scripts/check-live.mjs` 在同平台执行真实启停测试。增加 `MODESK_TEST_FALLBACK=1` 验证默认工具端口已被占用的情况。浏览器测试依赖由源码工作区提供。
- `npm run packaging` 生成带源码和预构建页面的 `releases/MoDesk-3.5.0-offline.zip`。打包范围由 Git 索引确定，不含已编译的独立服务。使用 Node.js 22.18+ 执行 `node classroom.mjs` 即可启动。
