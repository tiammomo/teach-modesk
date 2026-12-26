# DataDesk 本机服务

> [DataDesk 使用说明](../README.md) · [MoDesk 安装与启动](../../README.md) · [架构与运行方式](../../docs/architecture.md)

在 MoDesk 根目录使用 Node.js 22.18+、npm 和 Go 1.27+ 构建。首次安装及启动运行以下命令。

```sh
npm run setup:full
npm run start:full
```

在完整版 MoDesk「工作台」的「开发工具」中找到 DataDesk，点击「启动并打开」，再点击「确认打开」。修改代码后先退出服务，再执行 `npm run build:full` 和 `npm run start:full`。Vite 输出的 `dist-full` 由 [Go 入口](../main.go)嵌入程序。

若需单独运行，请先在工作台停止该工具，避免端口冲突。可直接运行 `./bin/teach-datadesk`（Windows 文件名带 `.exe`），默认访问 `http://127.0.0.1:4312`。也可传入 `-port 0` 自动分配空闲端口，按终端输出的地址打开网页。关闭服务后会话失效。

## 查询生命周期

- 浏览器会话各自持有不透明的连接编号。连接信息保存在本机服务进程内存中，断开、空闲 15 分钟或退出服务时释放。每个任务单独打开数据库，结束时关闭。
- SQLite 通过 `go-sqlite3` 在进程内运行，示例每次用内存重建，本机数据库以只读模式打开。PostgreSQL 使用 pgx 的单语句扩展协议，MySQL 使用 go-sql-driver/mysql。两个远程引擎均启用只读事务，默认校验 TLS 证书。连接真实数据库前，请使用仅授予必要读取权限的账户，限制可访问的表和可调用的函数。
- 在编辑器中输入一条只读 `SELECT` 或 `WITH` 查询。执行计划由服务按引擎生成，不使用 `ANALYZE`。结果预览最多 500 行、128 列，按 2 MiB 预算截断。超出浏览器安全整数范围的整数及远程精确小数以文本保留。
- 单服务最多保留 64 个连接配置，并发执行 4 个任务，单任务超时 12 秒。点击停止、断开连接或退出服务会取消相应任务。字段、索引、外键目录各最多读取 5,000 条。外键缺列或目标表不可见时，关系图忽略该约束并提示元数据不完整。

## 本机验证

`go test ./internal/data` 可直接运行，覆盖示例、只读限制、跨会话隔离、取消、元数据与结果边界。支持竞态检测的平台还可运行 `go test -race ./internal/data`。完成构建并准备 Chromium 后，运行 `npm run test:ui -w teach-datadesk` 检查网页。

若已准备两个独立的本机回环测试库，按 [数据库指南](guide.md) 通过标准输入给 `node teach-datadesk/test/loopback-tls.mjs --relations` 提供测试配置。该脚本在临时端口运行已构建的 Go 服务，验证真实驱动的 TLS、十进制文本、执行计划、索引和复合外键。请只使用合成数据，勿将凭证、证书或数据库提交到仓库。
