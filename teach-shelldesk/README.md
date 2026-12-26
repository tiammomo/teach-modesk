# ShellDesk · 多会话 SSH 终端

> 学员请从[实训室](../README.md)启动课堂示例。下文介绍本工具独立运行时的功能，开发命令在本目录执行。

使用 xterm.js 和 SSH 交互式终端管理直连会话。首次打开是带有命令解释器的本地演示，输入不会交给系统或远程主机。

[操作指南与练习](docs/guide.md) · [工作区与快捷键](docs/web.md) · [深色模式](docs/dark.png) · [窄屏预览](docs/mobile.png) · [墨圆基础工具联合启动](https://github.com/moyuan-teach/teach-workspace/blob/main/docs/desks.md)

![ShellDesk 桌面工作区](docs/workspace.png)

**0.4.0 网页端**　[日志阅读器](docs/logs.png) · [数据查看器](docs/viewer.png) · [只读 SFTP 文件浏览](docs/files.png) · [内容对比](docs/compare.png) · [示例订单联查](docs/order.png)

在演示会话点击「文件」，打开 `logs/orders.log`，选择「日志阅读」。搜索 `MO20261208111`，查看通知失败和重试成功的先后顺序。可按级别筛选，再用 Enter 和 Shift + Enter 前后跳转。

先选中终端文本，再点「查看」和「取当前选区」。也可以在日志阅读器筛选后点「数据查看器」，暂停跟随并带入匹配行。查看器支持搜索、排序、隐藏列和导出，也可以将筛选结果放入「对比」。

点击会话中的「文件」，在本地演示中打开 `logs/access.log`。连接真实主机时，文件浏览器沿用已验证的 SSH 会话，支持目录筛选与排序、UTF-8 预览和下载。最多检查 500 项，预览前 64 KiB，普通文件下载上限 2 MiB。

## 快速开始

需要 Node.js 22.18 或更新版本和 npm。在仓库根目录执行以下命令。

```bash
npm ci --ignore-scripts
npm run dev
```

打开 [http://127.0.0.1:4313](http://127.0.0.1:4313/)。`npm run dev` 完成一次构建并启动本机服务。下次可直接执行 `npm start`。更改前端后请重新构建，用环境变量 `PORT` 可切换端口。按 Ctrl+C 停止。

## 常用操作

- 在标签栏右侧选择左右或上下分屏。高亮窗格接收输入，拖动分隔线调整大小。
- 点击星标收藏主机，拖动标签调整顺序。终端偏好可单独设置配色、字号、光标和回滚行数。
- 按分组保存主机信息，使用密码或私钥连接，首次访问前核对 SHA256 主机指纹。
- 在多个会话间切换，调整字号，按大小写或全字搜索滚动输出，全屏显示，断开后重新连接。
- 添加单行快捷命令，点击插入终端，核对后按回车执行。
- 在 `web-01` 选择「日志练习」，从进入目录到读懂访问日志，找出返回 404 的请求。也可输入 `help` 自由探索。

按 **Ctrl / ⌘ + Shift + P** 搜索操作和标签，用图钉固定常用操作。点击侧栏「对比」核对两份文本或 JSON。支持跟随系统、浅色和深色外观。拖动侧栏右边缘调整宽度，双击还原。顶部「界面设置」提供强调色、基础字号和侧栏间距。使用 F1 查看快捷键，终端输入区会优先接收按键。

## 连接与数据

首次连接请通过可信渠道核实指纹。已记录的指纹变化时会阻止认证。真实 SSH 以远程账号权限执行命令。连接密码、私钥和口令不写入应用存储。主机资料、指纹和自定义命令可在浏览器本地保留，请勿把凭据写入快捷命令。

仅在可信的单用户设备上运行。服务限定监听 `127.0.0.1`，校验 Host、Origin、会话 Cookie 和页面令牌。不要对外转发服务。其他本机进程也能访问回环地址。真实数据、凭据和导出文件请保留在仓库之外。

## 开发与验收

安装依赖和 Chromium 后，执行 `npm run review` 可完成构建、Node 测试和网页回归。整套课堂的验证见[根目录说明](../README.md)。

前端使用 Vue 3、Vite 和本地字体。入口为 [App.vue](src/App.vue)，[Shell.vue](src/Shell.vue) 提供导航、窄屏抽屉和偏好设置。[本机服务](server/core.mjs) 提供静态资源和会话校验。[终端组件](src/ssh-terminal.vue) 负责键盘输入、显示与尺寸同步。[演示会话](src/ssh-demo.js) 仅在浏览器中运行。[SSH 服务](server/tool.mjs) 校验主机公钥，并为每个 WebSocket 连接创建独立的 SSH 客户端和 PTY。

```bash
npm test
npm run build
npx playwright install chromium
npm run test:ui
```

[Node 测试](test/) 和 [Playwright 测试](e2e/) 使用本地示例与临时服务。已有 Chromium 时可设置 `CHROMIUM_EXECUTABLE_PATH`，跳过浏览器下载。无需真实账户或生产网络。
