# DataDesk · 数据库工作台

默认只读连接 SQLite、PostgreSQL 或 MySQL，查看表结构与执行计划，筛选和导出查询结果。可单独授权[从 CSV 新建 SQLite 表](docs/guide.md#从-csv-新建-sqlite-表)。

[安装与启动](../README.md) · [操作指南](docs/guide.md) · [工作区与快捷键](docs/web.md) · [本机服务](docs/go.md) · [深色模式](docs/dark.png) · [窄屏预览](docs/mobile.png)

## 从 MoDesk 打开

在完整版 MoDesk「工作台」的「开发工具」中找到 DataDesk，点击「启动并打开」，再点击「确认打开」。打开后从「新建连接」开始。选择数据库类型，填写本机文件路径或远程连接参数。连接成功后先检查表结构，再运行查询。

[查看首次打开的页面](docs/start.png)

源码部署时，在仓库根目录运行 `npm run setup:full`，再执行 `npm run start:full`。使用便携包时按[安装说明](../README.md)启动。

## 工作区预览

以下截图使用示例数据。可在首页工具卡片选择「示例环境」。示例环境使用内存中的 SQLite 商店库，无法访问本机文件或外部数据库。

![DataDesk 桌面工作区](docs/workspace.png)

**网页端**　[组合条件](docs/conditions.png) · [表关系图](docs/relations.png) · [数据查看器](docs/viewer.png) · [执行计划与列统计](docs/plan.png) · [内容对比](docs/compare.png) · [示例订单联查](docs/order.png)

打开「订单明细.sql」的「关系图」。点选从 orders 指向 customers 的连线，核对两端高亮字段。点击「生成 JOIN 草稿」会在新页签中打开 SQL，确认后再运行。复合外键会生成多项连接条件。

在查询结果里打开「按列筛选 → 组合条件」。为 `amount` 设置 200 至 600 的数值区间，为 `status` 设置「不包含 已退款」。切换全部或任意条件，核对匹配行数后应用，后续统计、对比和导出使用同一批结果。

先切到查询结果，再点「查看」和「取当前内容」，可检查已读取结果中通过筛选的行和可见列。没有展示结果时取用当前 SQL。查看器支持搜索、排序、隐藏列和导出，也可以将筛选结果放入「对比」。

选择「商品销量.sql」并点击「执行计划」。搜索 `PRIMARY KEY`，查看节点与属性。切回「订单明细.sql」点击[列统计](docs/stats.png)，查看不同状态、空值和占比，按值筛选。统计覆盖当前筛选后的全部已读页，超出读取上限的行不参与计算。

## 常用操作

- 按 **Ctrl / ⌘ + O** 在新标签中打开 UTF-8 SQL 文件。用 **Ctrl / ⌘ + S** 下载脚本。
- 拖动列边界或双击自适应，点击行号查看详情。CSV 和 JSON 均导出全部匹配页的可见列，JSON 可区分空值与空字符串。
- 连接已有的 SQLite 文件、PostgreSQL 或 MySQL。远程连接默认使用 TLS，支持提供 PEM 格式的 CA 证书。
- 搜索表、视图和字段，点击表名预览数据。使用 CodeMirror 编辑与格式化 SQL，支持多标签、选区运行、会话内收藏和历史。
- 结果支持全列搜索、按列多选、组合筛选和匹配行数预览。排序与 CSV 导出覆盖所有匹配页。双击单元格可查看和复制完整内容。每次最多读取 500 行、128 列和约 2 MiB 数据。

按 **Ctrl / ⌘ + Shift + P** 搜索操作和标签，用图钉固定常用操作。点击侧栏「对比」核对两份文本或 JSON。支持跟随系统、浅色和深色外观。拖动侧栏右边缘调整宽度，双击还原。顶部「界面设置」提供强调色、基础字号和侧栏间距。使用 F1 查看快捷键。

## 连接与数据

SQL 编辑器仅接受单条 SELECT 或 WITH 查询，并使用 SQLite 只读控制或数据库只读事务。外部数据库仍需专用的最小权限账号，限制文件访问和有副作用的函数。本机服务空闲 15 分钟后释放连接参数。主动选择「加密保存」后，连接信息加密保存在当前浏览器，项目名和环境可见。导入授权不保存。

仅在可信的单用户设备上运行。服务限定监听 `127.0.0.1`，校验 Host、Origin、会话 Cookie 和页面令牌。不要对外转发服务。其他本机进程也能访问回环地址。真实数据、凭据和导出文件请保留在仓库之外。

## 开发与测试

[页面逻辑](src/App.tsx)复用[工作区与快捷操作](../packages/core/Shell.tsx)和[连接状态面板](../packages/shared/ServiceStatus.tsx)。[示例服务清单](../runtime/tools.mjs)限定演示能力。[本机入口](main.go)加载 [Go 服务](../internal/data/service.go)。

以下命令均在 MoDesk 根目录执行。完成依赖安装后，使用 `npm test -w teach-datadesk` 检查模块逻辑。修改网页或 Go 服务后先运行 `npm run build:full`，准备好 Chromium 后运行 `npm run test:ui -w teach-datadesk` 验证本机程序。完整回归见[根目录说明](../README.md)。
