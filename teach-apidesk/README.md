# ApiDesk · 接口调试

> 学员请从[实训室](../README.md)启动课堂示例。下文介绍本工具独立运行时的功能，开发命令在本目录执行。

发送 HTTP(S) 请求，在同一个窗口比较参数、请求头、正文和返回结果。首次打开会自动向本机的示例服务查询订单。

[操作指南与练习](docs/guide.md) · [工作区与快捷键](docs/web.md) · [深色模式](docs/dark.png) · [窄屏预览](docs/mobile.png) · [墨圆基础工具联合启动](https://github.com/moyuan-teach/teach-workspace/blob/main/docs/desks.md)

![ApiDesk 桌面工作区](docs/workspace.png)

**0.4.0 网页端**　[导入接口文档](docs/documents.png) · [数据查看器](docs/viewer.png) · [集合运行器](docs/runner.png) · [内容对比](docs/compare.png) · [示例订单联查](docs/order.png)

打开「集合」里的「导入接口文档」，试用 Postman 示例或拖入本地 JSON。按方法和关键词筛选，在右侧核对参数、正文和转换提示。可以直接打开至多 12 个草稿，也可以把至多 100 项放入临时集合，再用集合运行器逐条调试。

打开一次有响应正文的请求，点「查看」和「取当前响应」。查看器支持搜索、排序、隐藏列和导出，也可以将筛选结果放入「对比」。

点击「运行集合」，选择内置示例、已保存请求或打开的标签。先核对环境和顺序，再逐项发送，最多 30 项。外部目标和非 GET 请求分别确认。报告可导出 JSON，不含名称、地址、请求或响应正文。

## 快速开始

需要 Node.js 22.18 或更新版本和 npm。在仓库根目录执行以下命令。

```bash
npm ci --ignore-scripts
npm run dev
```

打开 [http://127.0.0.1:4311](http://127.0.0.1:4311/)。`npm run dev` 完成一次构建并启动本机服务。下次可直接执行 `npm start`。更改前端后请重新构建，用环境变量 `PORT` 可切换端口。按 Ctrl+C 停止。

## 常用操作

- 点击「导入 cURL」预览目标来源、参数和请求头数量、正文类型。确认后会新建草稿，需手动发送。
- 用 **Ctrl / ⌘ + F** 搜索响应预览，切换大小写匹配。环境模板只记住名称和变量名，重新打开需补齐变量值。
- 用集合与标签管理请求，在 URL 和参数表之间双向编辑，支持重复参数和临时禁用。
- 为不同环境设置变量，发送 JSON、URL 编码表单或文本，使用 Bearer Token、Basic Auth 或自定义请求头。
- 查看状态、耗时、响应大小和响应头，切换格式化与原文，下载正文或复制 cURL。
- 打开响应区的「校验」，按 HTTP 状态码和 JSON 字段核对返回结果。规则只在当前标签页生效。
- 试试把订单列表的 `status` 改为 `shipping`，按 Ctrl / ⌘ + Enter 发送。

按 **Ctrl / ⌘ + Shift + P** 搜索操作和标签，用图钉固定常用操作。点击侧栏「对比」核对两份文本或 JSON。支持跟随系统、浅色和深色外观。拖动侧栏右边缘调整宽度，双击还原。顶部「界面设置」提供强调色、基础字号和侧栏间距。使用 F1 查看快捷键。

## 连接与数据

代理由 Node 发起请求，可以访问本机可达的服务。发送前核对环境和目标。历史默认不保留自定义请求内容。保存请求时，认证面板和常用凭证头会被清除，正文和参数仍可能含有明文。cURL 导出包含实际凭据。

仅在可信的单用户设备上运行。服务限定监听 `127.0.0.1`，校验 Host、Origin、会话 Cookie 和页面令牌。不要对外转发服务。其他本机进程也能访问回环地址。真实数据、凭据和导出文件请保留在仓库之外。

## 开发与验收

安装依赖和 Chromium 后，执行 `npm run review` 可完成构建、Node 测试和网页回归。整套课堂的验证见[根目录说明](../README.md)。

前端使用 Vue 3、Vite 和本地字体。入口为 [App.vue](src/App.vue)，[Shell.vue](src/Shell.vue) 提供导航、窄屏抽屉和偏好设置。[本机服务](server/core.mjs) 提供静态资源和会话校验。[请求模型](src/api-model.mjs) 负责变量展开、参数同步和 cURL 序列化。[HTTP 服务](server/tool.mjs) 负责校验请求、限制解压后响应体、取消请求和处理本地示例。

[校验面板](src/api-Checks.vue) 根据当前响应解析一次正文，[校验模块](src/response-checks.mjs) 独立完成状态码匹配、字段定位和类型比较。编辑规则时可直接重新计算，修改请求或环境后必须重新发送才能查看新的校验结论。

```bash
npm test
npm run build
npx playwright install chromium
npm run test:ui
```

[Node 测试](test/) 和 [Playwright 测试](e2e/) 使用本地示例与临时服务。已有 Chromium 时可设置 `CHROMIUM_EXECUTABLE_PATH`，跳过浏览器下载。无需真实账户或生产网络。
