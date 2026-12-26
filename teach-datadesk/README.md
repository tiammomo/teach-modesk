# DataDesk · 只读数据库工作台

> DataDesk 已合入 [MoDesk](../README.md)，在「开发基础」组合中打开。在内存示例库运行订单查询。请用示例表练习筛选、关系图和执行计划。课堂禁止连接本机文件或外部数据库。
>
> [统一安装与启动](../README.md) · [架构与运行方式](../docs/architecture.md) · [本机服务](docs/go.md)

浏览数据库结构，编辑 SQL，按列排序、筛选和导出结果。首次打开会在内存中的 SQLite 商店数据库执行一条订单查询。

[操作指南与练习](docs/guide.md) · [工作区与快捷键](docs/web.md) · [深色模式](docs/dark.png) · [窄屏预览](docs/mobile.png)

![DataDesk 桌面工作区](docs/workspace.png)

**网页端**　[组合条件](docs/conditions.png) · [表关系图](docs/relations.png) · [数据查看器](docs/viewer.png) · [执行计划与列统计](docs/plan.png) · [内容对比](docs/compare.png) · [示例订单联查](docs/order.png)

打开「订单明细.sql」的「关系图」。点选从 orders 指向 customers 的连线，核对两端高亮字段。点击「生成 JOIN 草稿」会在新页签中打开 SQL，确认后再运行。复合外键会生成多项连接条件。

在查询结果里打开「按列筛选 → 组合条件」。为 `amount` 设置 200 至 600 的数值区间，为 `status` 设置「不包含 已退款」。切换全部或任意条件，核对匹配行数后应用，后续统计、对比和导出使用同一批结果。

先切到查询结果，再点「查看」和「取当前内容」，可检查已读取结果中通过筛选的行和可见列。没有展示结果时取用当前 SQL。查看器支持搜索、排序、隐藏列和导出，也可以将筛选结果放入「对比」。

选择「商品销量.sql」并点击「执行计划」。搜索 `PRIMARY KEY`，查看节点与属性。切回「订单明细.sql」点击[列统计](docs/stats.png)，查看不同状态、空值和占比，按值筛选。统计覆盖当前筛选后的全部已读页，超出读取上限的行不参与计算。

## 从 MoDesk 打开

- **课堂演示** 在仓库根目录首次运行 `npm run setup`，然后运行 `npm start`。从首页选择「开发基础」中的 DataDesk，也可以到 `/courses/` 选择练习。
- **开发连接** 源码部署首次运行 `npm run setup:full`，再运行 `npm run start:full`。在首页选择「开发连接」，确认启动 DataDesk 后在新标签页访问本机端口 `4312`。打开后仍从内存示例库开始。要访问 SQLite 文件、PostgreSQL 或 MySQL，请主动添加只读连接。

使用已构建的便携包时，按[根目录说明](../README.md)启动即可。课堂和开发连接分别保存浏览器数据。

## 常用操作

- 按 **Ctrl / ⌘ + O** 在新标签中打开 UTF-8 SQL 文件。用 **Ctrl / ⌘ + S** 下载脚本。
- 拖动列边界或双击自适应，点击行号查看详情。CSV 和 JSON 均导出全部匹配页的可见列，JSON 可区分空值与空字符串。
- 连接已有的 SQLite 文件、PostgreSQL 或 MySQL。远程连接默认使用 TLS，支持提供 PEM 格式的 CA 证书。
- 搜索表、视图和字段，点击表名预览数据。使用 CodeMirror 编辑与格式化 SQL，支持多标签、选区运行、会话内收藏和历史。
- 结果支持全列搜索、按列多选、组合筛选和匹配行数预览。排序与 CSV 导出覆盖所有匹配页。双击单元格可查看和复制完整内容。每次最多读取 500 行、128 列和约 2 MiB 数据。
- 试试将 `o.amount >= 100` 改为 `o.amount >= 500`，按 Ctrl / ⌘ + Enter 重新执行。

按 **Ctrl / ⌘ + Shift + P** 搜索操作和标签，用图钉固定常用操作。点击侧栏「对比」核对两份文本或 JSON。支持跟随系统、浅色和深色外观。拖动侧栏右边缘调整宽度，双击还原。顶部「界面设置」提供强调色、基础字号和侧栏间距。使用 F1 查看快捷键。

## 连接与数据

仅接受单条 SELECT 或 WITH 查询，并使用 SQLite 只读控制或数据库只读事务。外部数据库仍需专用的最小权限账号，限制文件访问和有副作用的函数。连接参数仅保留在本机进程内存中，空闲 15 分钟过期。

仅在可信的单用户设备上运行。服务限定监听 `127.0.0.1`，校验 Host、Origin、会话 Cookie 和页面令牌。不要对外转发服务。其他本机进程也能访问回环地址。真实数据、凭据和导出文件请保留在仓库之外。

## 开发与验收

[页面逻辑](src/App.tsx)复用[工作区与快捷操作](../packages/core/Shell.tsx)和[连接状态面板](../packages/shared/ServiceStatus.tsx)。[课堂服务清单](../runtime/tools.mjs)限定演示能力。[本机入口](main.go)加载 [Go 服务](../internal/data/service.go)。

以下命令均在 MoDesk 根目录执行。完成依赖安装后，使用 `npm test -w teach-datadesk` 检查模块逻辑。修改网页或 Go 服务后先运行 `npm run build:full`，准备好 Chromium 后运行 `npm run test:ui -w teach-datadesk` 验证本机程序。完整回归见[根目录说明](../README.md)。
