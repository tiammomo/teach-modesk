# DataDesk · 只读数据库工作台

> 学员请从[实训室](../README.md)启动课堂示例。下文介绍本工具独立运行时的功能，开发命令在本目录执行。

浏览数据库结构，编辑 SQL，按列排序、筛选和导出结果。首次打开会在内存中的 SQLite 商店数据库执行一条订单查询。

[操作指南与练习](docs/guide.md) · [工作区与快捷键](docs/web.md) · [深色模式](docs/dark.png) · [窄屏预览](docs/mobile.png) · [墨圆基础工具联合启动](https://github.com/moyuan-teach/teach-workspace/blob/main/docs/desks.md)

![DataDesk 桌面工作区](docs/workspace.png)

**0.4.0 网页端**　[表关系图](docs/relations.png) · [数据查看器](docs/viewer.png) · [执行计划与列统计](docs/plan.png) · [内容对比](docs/compare.png) · [示例订单联查](docs/order.png)

打开「订单明细.sql」的「关系图」。点选从 orders 指向 customers 的连线，核对两端高亮字段。点击「生成 JOIN 草稿」会在新页签中打开 SQL，确认后再运行。复合外键会生成多项连接条件。

先切到查询结果，再点「查看」和「取当前内容」，可检查已读取结果中通过筛选的行和可见列。没有展示结果时取用当前 SQL。查看器支持搜索、排序、隐藏列和导出，也可以将筛选结果放入「对比」。

选择「商品销量.sql」并点击「执行计划」。搜索 `PRIMARY KEY`，查看节点与属性。切回「订单明细.sql」点击[列统计](docs/stats.png)，查看不同状态、空值和占比，按值筛选。统计覆盖当前筛选后的全部已读页，超出读取上限的行不参与计算。

## 快速开始

需要 Node.js 22.18 或更新版本和 npm。在仓库根目录执行以下命令。

```bash
npm ci --ignore-scripts
npm run dev
```

打开 [http://127.0.0.1:4312](http://127.0.0.1:4312/)。`npm run dev` 完成一次构建并启动本机服务。下次可直接执行 `npm start`。更改前端后请重新构建，用环境变量 `PORT` 可切换端口。按 Ctrl+C 停止。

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

安装依赖和 Chromium 后，执行 `npm run review` 可完成构建、Node 测试和网页回归。整套课堂的验证见[根目录说明](../README.md)。

前端使用 Vue 3、Vite 和本地字体。入口为 [App.vue](src/App.vue)，[Shell.vue](src/Shell.vue) 提供导航、窄屏抽屉和偏好设置。[本机服务](server/core.mjs) 提供静态资源和会话校验。[查询编辑器](src/dbEditor.vue) 与[结果表格](src/dbGrid.vue) 独立呈现。[列筛选面板](src/dbColumnFilter.vue) 管理尚未应用的条件，[结果处理模块](src/dbResults.js) 负责搜索、按列匹配、计数和排序。[连接服务](server/tool.mjs) 处理会话和任务限制。[查询进程](server/db-worker.mjs) 负责不同引擎的元数据、只读控制和结果限制。

```bash
npm test
npm run build
npx playwright install chromium
npm run test:ui
```

[Node 测试](test/) 和 [Playwright 测试](e2e/) 使用本地示例与临时服务。已有 Chromium 时可设置 `CHROMIUM_EXECUTABLE_PATH`，跳过浏览器下载。无需真实账户或生产网络。
