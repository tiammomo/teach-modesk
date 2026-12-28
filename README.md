# MoDesk · 旧版合集与项目迁移索引

> 新功能、修复和版本发布已迁移到下列独立仓库。这里保留原版合集，供既有课程、离线包和历史链接使用。

## 独立开源项目

17 个工具已分别迁移到 tiammomo 的个人公开仓库，代码采用 Apache-2.0。每个项目独立安装、测试和发布。请在对应的仓库提交 Issue 和 Pull Request。

| 项目 | 用途 | 用户使用指南 | HTTPS 克隆命令 |
| --- | --- | --- | --- |
| [ReqTide](https://github.com/tiammomo/reqtide) | HTTP 接口调试 | [阅读指南](https://github.com/tiammomo/reqtide/blob/main/docs/USER_GUIDE.md) | `git clone https://github.com/tiammomo/reqtide.git` |
| [RowVista](https://github.com/tiammomo/rowvista) | 数据库工作台 | [阅读指南](https://github.com/tiammomo/rowvista/blob/main/docs/USER_GUIDE.md) | `git clone https://github.com/tiammomo/rowvista.git` |
| [CodeWeft](https://github.com/tiammomo/codeweft) | 开发者工具箱 | [阅读指南](https://github.com/tiammomo/codeweft/blob/main/docs/USER_GUIDE.md) | `git clone https://github.com/tiammomo/codeweft.git` |
| [BranchScope](https://github.com/tiammomo/branchscope) | Git 版本管理 | [阅读指南](https://github.com/tiammomo/branchscope/blob/main/docs/USER_GUIDE.md) | `git clone https://github.com/tiammomo/branchscope.git` |
| [Termway](https://github.com/tiammomo/termway) | SSH 终端 | [阅读指南](https://github.com/tiammomo/termway/blob/main/docs/USER_GUIDE.md) | `git clone https://github.com/tiammomo/termway.git` |
| [StackQuay](https://github.com/tiammomo/stackquay) | 容器管理 | [阅读指南](https://github.com/tiammomo/stackquay/blob/main/docs/USER_GUIDE.md) | `git clone https://github.com/tiammomo/stackquay.git` |
| [LanAtlas](https://github.com/tiammomo/lanatlas) | 网络设备台账 | [阅读指南](https://github.com/tiammomo/lanatlas/blob/main/docs/USER_GUIDE.md) | `git clone https://github.com/tiammomo/lanatlas.git` |
| [LogLoom](https://github.com/tiammomo/logloom) | 日志与请求追踪 | [阅读指南](https://github.com/tiammomo/logloom/blob/main/docs/USER_GUIDE.md) | `git clone https://github.com/tiammomo/logloom.git` |
| [KeyTempo](https://github.com/tiammomo/keytempo) | 缓存与过期时间 | [阅读指南](https://github.com/tiammomo/keytempo/blob/main/docs/USER_GUIDE.md) | `git clone https://github.com/tiammomo/keytempo.git` |
| [QueuePath](https://github.com/tiammomo/queuepath) | 消息队列诊断 | [阅读指南](https://github.com/tiammomo/queuepath/blob/main/docs/USER_GUIDE.md) | `git clone https://github.com/tiammomo/queuepath.git` |
| [KernelGauge](https://github.com/tiammomo/kernelgauge) | 计算设备基准测试 | [阅读指南](https://github.com/tiammomo/kernelgauge/blob/main/docs/USER_GUIDE.md) | `git clone https://github.com/tiammomo/kernelgauge.git` |
| [VectorTrail](https://github.com/tiammomo/vectortrail) | 向量相似检索 | [阅读指南](https://github.com/tiammomo/vectortrail/blob/main/docs/USER_GUIDE.md) | `git clone https://github.com/tiammomo/vectortrail.git` |
| [TuneCanvas](https://github.com/tiammomo/tunecanvas) | 图像分类训练 | [阅读指南](https://github.com/tiammomo/tunecanvas/blob/main/docs/USER_GUIDE.md) | `git clone https://github.com/tiammomo/tunecanvas.git` |
| [TokenGrove](https://github.com/tiammomo/tokengrove) | 语言模型推理实验 | [阅读指南](https://github.com/tiammomo/tokengrove/blob/main/docs/USER_GUIDE.md) | `git clone https://github.com/tiammomo/tokengrove.git` |
| [PixelWeave](https://github.com/tiammomo/pixelweave) | 图像处理 | [阅读指南](https://github.com/tiammomo/pixelweave/blob/main/docs/USER_GUIDE.md) | `git clone https://github.com/tiammomo/pixelweave.git` |
| [FrameTrace](https://github.com/tiammomo/frametrace) | 视频分析 | [阅读指南](https://github.com/tiammomo/frametrace/blob/main/docs/USER_GUIDE.md) | `git clone https://github.com/tiammomo/frametrace.git` |
| [OrbitForge](https://github.com/tiammomo/orbitforge) | 引力模拟 | [阅读指南](https://github.com/tiammomo/orbitforge/blob/main/docs/USER_GUIDE.md) | `git clone https://github.com/tiammomo/orbitforge.git` |

克隆后进入对应目录，按该项目的 README 准备依赖。在项目根目录运行 `npm ci` 和 `npm start`。计算类项目首次启动前还要运行 `npm run setup:compute`，需要本机服务的项目请先安装 Go。每个仓库均提供 `npm run check`。

## 旧版合集说明

从一个网页入口调试接口、查询数据库、连接 SSH、分析日志和处理文件。17 个工具可以按项目组合，常用工具能收藏，也能从「最近打开」直接返回。

[连接与运维](docs/operations.md) · [团队权限与审计](docs/access.md) · [常用工作流](docs/workflows.md) · [智能计算](docs/compute.md) · [源码与验收](docs/architecture.md) · [性能复测](docs/performance.md) · [深色模式](docs/dark.png) · [手机预览](docs/modesk-mobile.png)

![MoDesk 开发工具工作台](docs/modesk.png)

## 复现旧版合集

以下命令仅用于运行旧版合集。使用 Git 通过 HTTPS 克隆，无需登录 GitHub。准备 Node.js 22.18 或更高版本和 npm，首次构建需要联网。

```sh
git clone https://github.com/tiammomo/teach-modesk.git
cd teach-modesk
npm run setup
npm run start:offline
```

打开终端显示的本机地址，选择需要的工具。按 Ctrl+C 停止服务。各项目的代码位于仓库根目录下的 `teach-…desk` 文件夹，例如 [ApiDesk](teach-apidesk/) 和 [DataDesk](teach-datadesk/)。切换工具只需打开对应页面。要连接自己的数据库、终端或本机服务，请使用[完整版](#从源码运行)。

## 打开工作台

1. 将 MoDesk 3.5.0 便携包完整解压。Windows x64 双击 `start.cmd`，macOS Apple 芯片运行 `start.command`，Linux x64 运行 `./start.sh`。包内已包含 Node.js、Python 和 NumPy。
2. 打开[本机工作台](http://127.0.0.1:4310/)。端口被占用时，以终端显示的地址为准。按 **Ctrl / ⌘ + K** 搜索工具，输入 `SQL`、`SSH` 或 `JSON` 就能找到对应入口。
3. 在工具卡上点「启动并打开」，核对提示后确认。ApiDesk 首次打开为空白请求，DataDesk 和 ShellDesk 打开连接表单。输入自己的地址后再发送或连接。DevDesk 的格式转换可以直接在浏览器里使用。
4. 在[开发连接](docs/connections.png)里查看和停止本机服务。关闭标签页后服务仍可用。退出前保存工作，再在启动终端按 **Ctrl+C**。

| 组合 | 用途 | 工具 |
| --- | --- | --- |
| [开发工具](suites/start.json) | 请求接口、查询数据、转换格式、比较提交 | ApiDesk、DataDesk、DevDesk、GitDesk |
| [系统工程](suites/systems.json) | 连接服务器、检查容器、日志、设备、Redis 和消息队列 | ShellDesk、DockDesk、LogDesk、LanDesk、CacheDesk、QueueDesk |
| [智能计算](suites/compute.json) | 测量性能、向量检索、模型训练与推理、媒体处理、引力模拟 | GPUDesk、VectorDesk、TrainDesk、LLMDesk、VisionDesk、VideoDesk、OrbitDesk |

在[自定义组合](docs/suite-editor.png)里勾选工具、调整顺序、命名保存。例如，把 ApiDesk、DataDesk、LogDesk 组成「接口排障」。导出的 JSON 只含格式标识、组合名称和工具顺序。收藏、最近打开和主题留在当前浏览器。

## 使用自己的数据

- **本机服务**按需启动。ApiDesk、DataDesk 和 ShellDesk 可在独立页使用，也可在并排联查中按面板确认切换。打开联查链接默认进入示例，真实连接需手动操作。日常 SQL 只读，SQLite 可按连接授权从 CSV 新建表，或在现有表预览并提交批量增删改。SSH 支持多会话、指定分屏、一台跳板机和最高 1 GiB 的 SFTP 文件传输，命令与上传会作用于真实主机。
- **服务诊断**支持 [Redis](teach-cachedesk/README.md) 只读直连，以及 [RabbitMQ、Kafka、RocketMQ](teach-queuedesk/README.md) 的指定管理接口。缓存编辑和消息投递仍只用于本地模拟。在「运维与协作」可查询 Kubernetes、Loki，调用已配置的本机模型分析脱敏片段，或共享工具组合。
- **写入权限**默认关闭 Git 与 Docker 控制。授权后可在真实仓库暂存、提交和创建本地分支，也可单独授权指定仓库的获取、快进和推送。容器控制支持按 Compose 项目与服务分组操作。LanDesk 从统一入口只读查看已有台账。使用前请阅读[权限、配置保存和操作范围](docs/operations.md)。
- **团队管控**支持按系统账号指定只读、开发、运维、审计和管理角色，按日保存受管操作记录。在「运维与协作 → 权限与审计」核对角色和查询记录。
- **智能计算**支持浏览器处理和本机 CPU 计算。CUDA 需要兼容的显卡和驱动，外部模型和语音转写需要自行配置服务。详见[运行条件与数据范围](docs/compute.md)。

## 从源码运行

准备 Node.js 22.18+ 和 Go 1.27。首次安装依赖需要网络。

```sh
npm run setup:full
npm start
```

需要本机 Python 计算时执行 `npm run setup:compute`。仅使用离线版时可执行 `npm run setup` 和 `npm run start:offline`。便携包提供对应平台的 `offline` 脚本。已解压 `MoDesk-3.5.0-offline.zip` 的用户可用 Node.js 22.18+ 执行 `node classroom.mjs`。离线版不启动独立开发服务。

启动异常时运行便携包里的 `doctor` 脚本，源码版可在完整构建后执行 `npm run doctor`。请保留本机回环监听，不要把服务转发到公网。构建、测试和分发方式见[维护指南](docs/architecture.md)与[便携运行时](docs/runtimes.md)。
