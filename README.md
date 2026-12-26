# 墨圆 Desk 实训室 · teach-projects

围绕一笔订单，练习调试接口、查询数据、读日志和恢复消息。每个工作台都能独立使用，附操作任务、验收方式、源码和示例。课堂数据相互独立，相同的订单号便于对照。

[旧版学员包 v1.1.0](https://github.com/moyuan-teach/teach-projects/releases/download/v1.1.0/teach-projects-1.1.0.zip) · [SHA-256 校验文件](https://github.com/moyuan-teach/teach-projects/releases/download/v1.1.0/teach-projects-1.1.0.zip.sha256) · [教师手册](docs/teaching.md) · [深色界面](docs/dark.png) · [手机界面](docs/mobile.png)

**当前源码为 2.0.0。** 17 个工作台均使用 React 19 和 TypeScript。教师可从源码构建新包。上面的 v1.1.0 链接仍供原班级使用，包含旧版前端。

![实训室首页](docs/workspace.png)

## 学员从这里开始

1. 从老师处领取完整的 `teach-projects-2.0.0.zip`，或使用有权限的 GitHub 账号下载上方附件。请先解压。GitHub 自动生成的 Source code 只含源码。
2. 电脑上需要 Node.js 22.18 或更新版本。进入包含 `classroom.mjs` 的目录，Windows 可以双击 `start.bat`，macOS 和 Linux 可以运行 `sh start.command`。各平台也可以直接运行下面的命令。

   ```sh
   node classroom.mjs
   ```

3. 保留终端窗口，打开 [本机实训室](http://127.0.0.1:4310/)，点击「开始实训」。先试试把订单状态改成 `shipping`。请求成功后，为什么仍有一条校验失败？
4. 卡片标题直接打开工具，卡片右下角可同时打开任务。手机上用「收起任务」回到工具区。按 **Ctrl / ⌘ + K** 搜索，用星标收藏常用工具。
5. 结束前在「学习记录」中导出 JSON，换电脑后可以合并。按 **Ctrl + C** 停止服务。

学员包已包含网页、字体和示例。基础课启动无需 npm 安装、网络、数据库、Docker、SSH 密钥或外部账号。只在本机运行，使用合成数据练习。每个工作台下的 README 还描述了该工具的独立开发模式，学员使用本页的启动方式即可。

## 三条基础路线

| 学习路线 | 工作台和源码 | 学会判断什么 |
| --- | --- | --- |
| 订单数据核对 · 19 分钟 | [ApiDesk](teach-apidesk/) → [DataDesk](teach-datadesk/) → [DevDesk](teach-devdesk/) | HTTP 状态和字段预期是否一致，数据库和商品合计能否对上 |
| 服务故障排查 · 29 分钟 | [ShellDesk](teach-shelldesk/) → [DockDesk](teach-dockdesk/) → [LogDesk](teach-logdesk/) → [QueueDesk](teach-queuedesk/) | 根据日志判断失败与恢复，解释重试、死信和确认的区别 |
| 工程基础练习 · 20 分钟 | [GitDesk](teach-gitdesk/) → [CacheDesk](teach-cachedesk/) → [LanDesk](teach-landesk/) | 识别缺失的回归测试，验证缓存到期，为新设备补齐归属 |

每个任务都提供阅读源码的相对路径。七个基础工具配有自测题。LogDesk、CacheDesk 和 QueueDesk 会根据操作结果自动记录完成状态。可以从进度面板回到任何一站。

[查看接口任务](docs/api.png) · [日志追踪](docs/logging.png) · [缓存实验](docs/cache.png) · [消息队列](docs/queue.png)

## 两条进阶路线

v1.1.0 学员包和源码版均包含 17 个工作台。七个进阶工作台的启动、设备要求、可选本机模型与课堂验收见[GPU 与机器学习实训指南](docs/compute.md)。沿用旧课程的班级可下载[基础课学员包 v1.0.1（10 个工作台）](https://github.com/moyuan-teach/teach-projects/releases/tag/v1.0.1)。

- **GPU 与机器学习**　[GPUDesk](teach-gpudesk/) → [VectorDesk](teach-vectordesk/) → [TrainDesk](teach-traindesk/) → [LLMDesk](teach-llmdesk/)
- **图像与物理模拟**　[VisionDesk](teach-visiondesk/) → [VideoDesk](teach-videodesk/) → [OrbitDesk](teach-orbitdesk/)

图像、视频基础实验可直接在浏览器运行。其余五个工作台首次使用时请在项目根目录执行 `npm run setup:compute`，再运行 `npm start`。无独立显卡的学员可切换到 CPU。可以把 TrainDesk 导出的分类模型拿到 VisionDesk 实测。

## 记录与故障处理

- 进度、最近使用、收藏和界面选择保存在当前浏览器。导出的学习记录只含完成项和收藏。切换浏览器、地址或端口前先导出。若保存失败，可在页面底部直接下载进度。
- 编辑内容和练习数据不随学习记录迁移。页面内存中的修改会随刷新丢失。各工具单独保存的内容由该工具管理。公用电脑建议使用临时浏览器配置，并在关闭前导出记录。
- 本机默认使用 `4310` 和 `14311–14316`。工具端口被占用时会自动改用备用端口，原端口的本地存档仍在原处。若入口 4310 被占用，可关闭旧实例，或在启动前更换 `PORT`。macOS / Linux 用 `PORT=4320 node classroom.mjs`，Windows PowerShell 先运行 `$env:PORT=4320`。使用终端显示的新地址。
- 若子页面加载失败，确认完整解压、课堂服务仍在运行，使用 `127.0.0.1` 打开主页并允许本机页面使用 Cookie，随后点击「重新加载」。
- 不要把课堂服务暴露到公网。课堂版只接受本机地址，连接能力受限。请勿导入生产日志、客户资料或账号凭据。

## 从源码开发

在仓库根目录运行。首次安装需要 npm 包来源，此后可反复构建。

```sh
npm run setup
npm start
```

- `npm run setup` 根据锁文件安装根目录及七个独立项目的依赖，构建课堂页面。日常修改后执行 `npm run build`。若只改统一入口和内嵌 React 组件，可执行 `npm run build:hub`。
- `npm run dev` 启动首页和 React 组件的开发预览。检查独立工具和课堂服务时使用完整构建与 `npm start`。
- `npm test` 检查课程、进度、课堂服务和练习逻辑，需已有构建。`npm run test:tools` 运行六个独立项目的单元测试。
- 首次运行浏览器测试先执行 `npx playwright install chromium`，也可设置 `CHROMIUM_EXECUTABLE_PATH`。`npm run test:ui` 启动独立的本机课堂进行测试。`npm run review` 先执行 `npm run typecheck`，再重建并运行以上检查。
- 发布前检查待提交文件，完成构建后在干净的 Git 工作区运行 `npm run packaging`。打包使用 Python 3，输出在 `releases/`。分发 ZIP 和同名 SHA-256 文件，保留包中的依赖声明。

[sources.json](sources.json) 记录独立仓库的源版本，课堂目录是可直接阅读的源码快照，包含课堂模式适配。DevDesk 沿用早期 DdevDesk 的源码并统一名称。LanDesk 只包含离线教学界面和练习。统一入口、内嵌工作台与打包脚本在本仓库维护。


## 开发版的运行边界

- 首页、任务侧栏和十个内嵌练习从 [classroom/main.tsx](classroom/main.tsx) 启动。收藏、最近使用、完成记录和导入导出沿用原数据格式。
- 六个工具的网页由实训室提供独立的本机地址。[课堂能力清单](runtime/tools.mjs) 只开放站内演示接口和内存示例库。SSH、Git、Docker 与 LanDesk 使用合成数据。课堂不启动独立版 Go 进程。
- DataDesk 按连接复用只读示例数据库。最多同时运行 4 个查询进程，单次限 12 秒，空闲 30 秒回收进程。取消、断开、出错会释放对应进程。连接空闲 15 分钟后失效。
- 七个进阶工具共用[任务客户端](accelerator/lab.ts)。可选 Python 计算环境和 CPU 路线见[实训指南](docs/compute.md)。LanDesk 独立编译静态演示，课堂不加载设备适配器。
- 维护共享组件请参阅 [Desk 组件与验收](https://github.com/moyuan-teach/teach-workspace/tree/main/desk-kit)。连接真实服务的验收在各独立仓库进行。
