# ShellDesk 本机服务

> [ShellDesk 使用说明](../README.md) · [MoDesk 安装与启动](../../README.md) · [架构与运行方式](../../docs/architecture.md)

在 MoDesk 根目录使用 Node.js 22.18+、npm 和 Go 1.27+ 构建。首次安装及启动运行以下命令。

```sh
npm run setup:full
npm run start:full
```

在完整版 MoDesk「工作台」的「系统工程」中找到 ShellDesk，点击「启动并打开」，再点击「确认打开」。修改代码后先退出服务，再执行 `npm run build:full` 和 `npm run start:full`。Vite 输出的 `dist-full` 由 [Go 入口](../main.go)嵌入程序。

若需单独运行，请先在工作台停止该工具，避免端口冲突。运行 `./bin/teach-shelldesk`，Windows 使用 `bin\teach-shelldesk.exe`。默认地址为 `http://127.0.0.1:4313/`，加 `-port 0` 可自动分配临时端口。浏览器按地址与端口保存主机指纹。换端口后重新核对指纹。

## 连接与退出

- [回环网关](../../internal/gateway/gateway.go)校验浏览器来源、会话 Cookie 和页面令牌。[WebSocket 服务](../../internal/shell/service.go)为每个终端单独创建连接。每个本机服务进程最多同时保留 32 个连接，握手中的连接也计入。关闭页面、断开会话或停止程序时会取消相关工作。
- [SSH 客户端](../../internal/shell/terminal.go)在发送认证请求之前校验主机公钥。首次连接需在握手时通过可信渠道核对 SHA-256 指纹。已保存的指纹不匹配时停止认证。可通过标准 SSH 跳板机建立单跳连接。跳板机和目标主机各自校验指纹，任一环节失败时都会结束连接。密码认证时可在浏览器中单独加密保存目标机配置。
- [文件面板](../../internal/shell/files.go)按操作申请独立 SFTP 通道。目录最多展示 500 项，预览最多 64 KiB，读取超时 20 秒。[上传和下载](../../internal/shell/transfer.go)单文件上限为 1 GiB，最长 2 小时，60 秒无进度时中止。上传按 32 KiB 分块写入。下载每次合并至多 256 KiB，收到浏览器已接收的偏移量后再读取下一块。旧版无分块确认的流式客户端仍限 8 MiB。上传使用独占临时文件和 OpenSSH 硬链接扩展发布新文件，禁止覆盖。跟随日志每次读取文件末尾，不能保证读取期间的所有变化都被保留。
- 连接和文件传输复用启动时的 `shell.connect` 权限。启用持久化审计后，连接、上传和下载分别以 `shell.connect`、`shell.upload`、`shell.download` 记录开始与执行结果。记录不含输入、文件路径、文件内容或凭据。下载结果代表服务端传输状态，文件最终保存是否成功以浏览器反馈为准。
- 重启后请在底栏重新验证本地服务，再主动连接目标。停止本机服务后，远程命令仍有可能继续运行。请先核实状态，避免重复执行。

## 本机验证

在仓库内运行 `go test ./internal/shell` 可单独检查主机指纹、认证、终端数据与文件读取。支持竞态检测的平台可加 `-race`。完整流程见[操作指南](guide.md)和[网页测试](web.md)。测试使用回环地址、临时密钥和本地模拟服务器。
