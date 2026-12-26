# MoDesk · 墨圆工作台

**一次解压，一个入口，17 个网页工具。** 选一套工具开始练习，也可以按项目或课程重新组合。完整版从同一页面打开本机开发连接，按需启动独立服务。

[教师手册](docs/teaching.md) · [计算实验](docs/compute.md) · [源码与验收](docs/architecture.md) · [便携包制作](docs/runtimes.md) · [手机预览](docs/modesk-mobile.png)

![MoDesk 开发基础](docs/modesk.png)

| 组合 | 适合的任务 | 工作台 |
| --- | --- | --- |
| [MoDesk Start · 开发基础](suites/start.json) | 调试订单接口，核对数据库，处理 JSON，查看代码改动 | ApiDesk、DataDesk、DevDesk、GitDesk |
| [MoDesk Systems · 系统工程](suites/systems.json) | 读终端与容器日志，定位缓存、消息和网络问题 | ShellDesk、DockDesk、LogDesk、CacheDesk、QueueDesk、LanDesk |
| [MoDesk Compute · 智能计算](suites/compute.json) | 测量 CPU 与 GPU，训练分类器，验证图像、视频和模拟效果 | GPUDesk、VectorDesk、TrainDesk、LLMDesk、VisionDesk、VideoDesk、OrbitDesk |

## 打开工作台

1. 完整解压对应平台的 MoDesk 3.2.0 便携包。Windows x64 双击 `start.cmd`，macOS Apple 芯片运行 `start.command`，Linux x64 运行 `./start.sh`。内含 Node.js、Python 和 NumPy。保留终端窗口，按 **Ctrl+C** 关闭服务。
2. 访问[本机工作台](http://127.0.0.1:4310/)。端口冲突时按终端显示的地址打开。初次使用可点 ApiDesk 的「练习」，选择查询订单并检查业务断言，再去 DataDesk 查同一笔订单。用 **Ctrl / ⌘ + K** 搜索所有工具。原来的五条路线、练习记录和收藏保留在[课程与进度](http://127.0.0.1:4310/courses/)。
3. 在[自定义组合](docs/suite-editor.png)里勾选工具、调整顺序、命名保存。比如把 ApiDesk、DataDesk、LogDesk 组成「订单排查」。导出的 JSON 只含格式标识、组合名和有序的工具 ID，可以发给同组同学导入。学习记录需另行导出。
4. 需要访问自己的资源时切换「开发连接」，选择工具，确认后在独立页面操作。关闭标签页不会停止服务，可从首页停止。服务退出前请保存工作。请只连接获准使用的系统。Docker、Git、数据库、SSH 服务器和外部模型等按实际任务准备。
5. 进入「计算实验」可查看本机环境，先用 CPU 体验。CUDA 需要兼容的 NVIDIA 显卡与驱动。部分任务需自行运行本地模型或转写服务，详见[计算实验指南](docs/compute.md)。

**仅需课堂演示**时，在便携包运行同平台的 `classroom` 脚本，或解压 `teach-projects-3.2.0.zip`，使用 Node.js 22.18+ 运行 `node classroom.mjs`。课堂包也支持 Windows 的 `start.bat` 和 macOS / Linux 的 `sh start.command`。课堂不启用本机开发连接。课堂包使用系统 Python，按需安装计算依赖。两种入口共用同一默认端口，请选择其中一种启动。

[旧班级 v1.1.0 学员包](https://github.com/moyuan-teach/teach-modesk/releases/download/v1.1.0/teach-projects-1.1.0.zip) · [原 SHA-256](https://github.com/moyuan-teach/teach-modesk/releases/download/v1.1.0/teach-projects-1.1.0.zip.sha256)。历史附件保持原文件名。GitHub 的 Source code 压缩包需先构建。

## 3.2 工作流

- **按需打开和释放面板**。手机首次只打开当前工具。切换后会保留已打开面板的草稿。需要回收内存时点击工具栏的「释放后台面板」，核对名称并确认。已释放面板的未保存内容会丢失，工具入口保留。
- **浏览大型响应**。ApiDesk 允许输入页码跳转，按 Ctrl / ⌘ + F 查找全文，Enter 和 Shift + Enter 在匹配项之间跨页移动。
- **浏览宽表**。DataDesk 的方向键支持跨页，PageUp / PageDown 翻页，Ctrl / ⌘ 加 Home 或 End 跳到首尾。
- **运行连续实验**。计算服务在同一次启动内复用 Python 模块字节码，每个任务仍在独立进程中执行。可手动重新检测环境，详见[计算指南](docs/compute.md)和[性能复测](docs/performance.md)。

**从首页点击「并排联查」**，按顺序选 2 至 4 个课堂或计算工具。比如把 ApiDesk、DataDesk 和 LogDesk 放在一起，用订单号 `MO20261208108` 对照接口结果、查询行与日志。桌面端前两个工具同屏打开。点击顶部工具名选择当前栏，再点击另一个工具名替换当前栏。切回已打开的工具时，原来的查询、请求和面板仍在。

![联查中的请求和 SQL 查询结果](docs/bench.png)

- 拖动中间分隔线调整宽度，双击等分。键盘聚焦分隔线后用左右键微调，Home、End 选择极限位置，Enter 等分。手机自动切为单栏标签。可[预览深色模式](docs/bench-dark.png)。
- 点击「调整工具」重新选择。移除已加载的工作台、刷新或退出联查前，请先保存草稿。联查地址只记录工具顺序，不含查询内容或登录信息。真实开发连接单独打开。
- 在当前组合按已收藏、最近使用或待练习筛选。搜索会从全部工具查找，清空搜索后回到当前组合。切换组合会恢复「全部」。
- 「开发连接」支持查看运行中的服务。批量停止前逐项勾选并确认。终端和其他标签页也会断开，请先保存工作。服务端口或工作台会话发生变更时，关闭窗口后重新核对。
- 「计算实验」可按需检测设备、查看排队情况、导出最近 20 项任务的耗时。监视期间可启用每 3 秒刷新。

| 工具 | 常用操作 |
| --- | --- |
| [ApiDesk](teach-apidesk/docs/guide.md) | 在集合运行计划里从已通过的响应取值，传给后续同源 GET 查询参数。参数可能写入目标服务日志，避免传入敏感内容。 |
| [DataDesk](teach-datadesk/docs/guide.md) | 在结果表添加最多 8 条组合条件，按全部或任一匹配筛选，并导出命中行。 |
| [ShellDesk](teach-shelldesk/docs/guide.md) | 在只读日志中按行号跳转，显示命中行上下文，给重点行加临时书签并导出。 |
| [LogDesk](teach-logdesk/) | 拖选时间柱或输入毫秒级区间，与关键词、服务及日志级别交叉筛选。 |
| [GitDesk](teach-gitdesk/docs/guide.md) | 按作者、引用、提交类型与日期筛选，标记基准后与另一提交比较。 |
| [DevDesk](teach-devdesk/) | 离线转换 JSONL、NDJSON 和 JSON 数组，查看错误行、重复键并保留长整数原文。 |

## 三条基础路线

| 学习路线 | 工作台和源码 | 学会判断什么 |
| --- | --- | --- |
| 订单数据核对 · 19 分钟 | [ApiDesk](teach-apidesk/) → [DataDesk](teach-datadesk/) → [DevDesk](teach-devdesk/) | HTTP 状态和字段预期是否一致，数据库和商品合计能否对上 |
| 服务故障排查 · 29 分钟 | [ShellDesk](teach-shelldesk/) → [DockDesk](teach-dockdesk/) → [LogDesk](teach-logdesk/) → [QueueDesk](teach-queuedesk/) | 根据日志判断失败与恢复，解释重试、死信和确认的区别 |
| 工程基础练习 · 20 分钟 | [GitDesk](teach-gitdesk/) → [CacheDesk](teach-cachedesk/) → [LanDesk](teach-landesk/) | 识别缺失的回归测试，验证缓存到期，为新设备补齐归属 |

每个任务都提供阅读源码的相对路径。七个基础工具配有自测题。LogDesk、CacheDesk 和 QueueDesk 会根据操作结果自动记录完成状态。可以从进度面板回到任何一站。

[查看接口任务](docs/api.png) · [日志追踪](docs/logging.png) · [缓存实验](docs/cache.png) · [消息队列](docs/queue.png)

## 两条进阶路线

七个进阶工作台的启动、设备要求、可选本机模型与课堂验收见[GPU 与机器学习实训指南](docs/compute.md)。沿用旧课程的班级可下载[基础课学员包 v1.0.1（10 个工作台）](https://github.com/moyuan-teach/teach-modesk/releases/tag/v1.0.1)。

- **GPU 与机器学习**　[GPUDesk](teach-gpudesk/) → [VectorDesk](teach-vectordesk/) → [TrainDesk](teach-traindesk/) → [LLMDesk](teach-llmdesk/)
- **图像与物理模拟**　[VisionDesk](teach-visiondesk/) → [VideoDesk](teach-videodesk/) → [OrbitDesk](teach-orbitdesk/)

图像、视频基础实验可直接在浏览器运行。使用源码版或课堂包运行 Python 实验时请在项目根目录执行 `npm run setup:compute`，再运行 `npm start`。无独立显卡的学员可切换到 CPU。可以把 TrainDesk 导出的分类模型拿到 VisionDesk 实测。

## 记录与故障处理

- 进度、最近使用、收藏和界面选择保存在当前浏览器。导出的学习记录只含完成项和收藏。切换浏览器、地址或端口前先导出。若保存失败，可在页面底部直接下载进度。
- 编辑内容和练习数据不随学习记录迁移。页面内存中的修改会随刷新丢失。各工具单独保存的内容由该工具管理。公用电脑建议使用临时浏览器配置，并在关闭前导出记录。
- 课堂默认使用 `4310` 和 `14311–14316`。课堂内嵌工具端口被占用时会自动改用备用端口，原端口的本地存档仍在原处。若入口 4310 被占用，可关闭旧实例，或在启动前更换 `PORT`。macOS / Linux 用 `PORT=4320 node classroom.mjs`，Windows PowerShell 先运行 `$env:PORT=4320`。使用终端显示的新地址。
- 若子页面加载失败，确认完整解压、课堂服务仍在运行，使用 `127.0.0.1` 打开主页并允许本机页面使用 Cookie，随后点击「重新加载」。
- 不要把课堂服务暴露到公网。课堂版只接受本机地址，连接能力受限。请勿导入生产日志、客户资料或账号凭据。

## 从源码开发

在仓库根目录使用 Node.js 22.18+、npm 和 Go 1.27+。计算环境配置见[实训指南](docs/compute.md)。

```sh
npm run setup:full
npm run doctor
npm run start:full
```

- 日常修改用 `npm run build:full`。只开发课堂可用 `npm run setup` 和 `npm start`，不需要 Go。首页开发预览用 `npm run dev`。
- 首次验收执行 `npx playwright install chromium` 和 `npm run setup:compute`，再运行 `npm run review:full` 与 `npm run review:compute`。
- 仓库已从 `teach-projects` 更名。原克隆可执行 `git remote set-url origin git@github.com:moyuan-teach/teach-modesk.git`。七个工具的源码和测试在此统一维护，合并时的原提交见 [sources.json](sources.json)。
- [架构、端口和分发流程](docs/architecture.md)涵盖构建、离线包制作与验收。
