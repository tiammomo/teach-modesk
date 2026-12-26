# ApiDesk 本机服务

> [ApiDesk 使用说明](../README.md) · [MoDesk 安装与启动](../../README.md) · [架构与运行方式](../../docs/architecture.md)

在 MoDesk 根目录使用 Node.js 22.18+、npm 和 Go 1.27+ 构建。首次安装及启动运行以下命令。

```sh
npm run setup:full
npm run start:full
```

在完整版 MoDesk「工作台」的「开发工具」中找到 ApiDesk，点击「启动并打开」，再点击「确认打开」。修改代码后先退出服务，再执行 `npm run build:full` 和 `npm run start:full`。Vite 输出的 `dist-full` 由 [Go 入口](../main.go)嵌入程序。

若需单独运行，请先在工作台停止该工具，避免端口冲突。可直接运行 `./bin/teach-apidesk`，Windows 文件名带 `.exe`。默认入口为 `http://127.0.0.1:4311`。附加 `-port 0` 可临时分配空闲端口，按终端输出的地址访问。程序重启后需要在页面中重新验证本机会话。

## 一次请求如何处理

1. 浏览器把编辑器中的请求发送到同源的 `/api/send`。本机网关先验证请求来源和当前会话。服务只转交本次请求指定的凭证，浏览器的本机会话 Cookie 留在网关。
2. `internal/api` 校验目标、方法、请求头和正文。只支持 HTTP 与 HTTPS，拒绝带用户名或密码的 URL。请求最多 80 个头，正文最多 512 KiB。调试本机示例时使用当前工作台的 `/demo/` 路径，示例服务会过滤认证与 Cookie 等敏感头，订单变更仅作模拟。
3. Go HTTP 客户端直接请求目标，保留重定向响应，分别展示多条 Set-Cookie。连接池在当前工具进程内复用。服务不会继承系统 HTTP 代理或跨请求保留 Cookie。
4. 超时默认为 15 秒，可设为 1 至 60 秒，覆盖接收响应体的过程。支持 gzip、deflate 和 Brotli。解压后的响应上限为 2 MiB。遇到未知或无法解码的字符集时，按二进制保留原始内容。转码预览会同时保留原始字节供下载。

发送真实请求前请核实目标与权限。取消接收响应后，目标服务可能已经处理了请求。

## 本机验证

`go test ./internal/api` 用本机临时服务验证示例、表单、精确数字、超时和取消、重定向、压缩上限及字符集解码。支持竞态检测的平台还可执行 `go test -race ./internal/api`。完成构建并准备 Chromium 后，运行 `npm run test:ui -w teach-apidesk` 检查网页与实际 Go 程序的交互。
