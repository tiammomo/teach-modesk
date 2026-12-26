# DataDesk · 只读数据库工作台

> 从[实训室](../README.md)进入课堂。在内存示例库运行订单查询。请用示例表练习筛选、关系图和执行计划。课堂禁止连接本机文件或外部数据库。
>
> 本目录是课堂快照。文中涉及真实系统、连接参数、可写选项和独立运行的说明适用于[独立版](https://github.com/moyuan-teach/teach-datadesk)。

浏览数据库结构，编辑 SQL，按列排序、筛选和导出结果。首次打开会在内存中的 SQLite 商店数据库执行一条订单查询。

[操作指南与练习](docs/guide.md) · [工作区与快捷键](docs/web.md) · [深色模式](docs/dark.png) · [窄屏预览](docs/mobile.png) · [墨圆基础工具联合启动](https://github.com/moyuan-teach/teach-workspace/blob/main/docs/desks.md)

![DataDesk 桌面工作区](docs/workspace.png)

**网页端**　[表关系图](docs/relations.png) · [数据查看器](docs/viewer.png) · [执行计划与列统计](docs/plan.png) · [内容对比](docs/compare.png) · [示例订单联查](docs/order.png)

打开「订单明细.sql」的「关系图」。点选从 orders 指向 customers 的连线，核对两端高亮字段。点击「生成 JOIN 草稿」会在新页签中打开 SQL，确认后再运行。复合外键会生成多项连接条件。

先切到查询结果，再点「查看」和「取当前内容」，可检查已读取结果中通过筛选的行和可见列。没有展示结果时取用当前 SQL。查看器支持搜索、排序、隐藏列和导出，也可以将筛选结果放入「对比」。

选择「商品销量.sql」并点击「执行计划」。搜索 `PRIMARY KEY`，查看节点与属性。切回「订单明细.sql」点击[列统计](docs/stats.png)，查看不同状态、空值和占比，按值筛选。统计覆盖当前筛选后的全部已读页，超出读取上限的行不参与计算。

## 课堂启动

从实训室根目录运行 `npm run setup` 和 `npm start`。学员包已包含构建结果，解压后只需运行 `node classroom.mjs`。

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

从 [App.tsx](src/App.tsx) 查看页面逻辑。[Shell.tsx](src/Shell.tsx) 提供通用工作区和快捷操作。[连接状态面板](src/ServiceStatus.tsx) 支持重新检查、手动验证和复制诊断信息。

在实训室根目录执行 `npm run typecheck` 和 `npm run review`。课堂运行能力由[演示清单](../runtime/tools.mjs)限制。独立 Go 程序的构建、浏览器回归和真实连接测试见[独立版仓库](https://github.com/moyuan-teach/teach-datadesk)。
