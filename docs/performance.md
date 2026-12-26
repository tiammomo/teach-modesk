# MoDesk 性能复测

从主仓根目录执行。首次运行需准备 Node.js 22.18+、npm 依赖和 Chromium。运行 `npm run setup` 后执行 `npx playwright install chromium`，也可用 `CHROMIUM_EXECUTABLE_PATH` 指向已有浏览器。使用本机示例，无需生产凭证。

## 网页

```sh
npm run test:performance
MODESK_PERF_RUNS=5 CLASSROOM_DIRECTORY=/path/to/old/MoDesk npm run test:performance -- --report
MODESK_PERF_RUNS=5 CLASSROOM_DIRECTORY=/path/to/new/MoDesk npm run test:performance
```

默认每个场景跑 3 轮，输出各列中位数。每轮用独立浏览器上下文首次打开，再在同一上下文离开并重新进入。桌面视口为 1440 × 900，手机为 390 × 900。主页以标题出现为准，联查要求 ApiDesk 返回 200，双栏还需等到 DataDesk 出现示例查询结果。等待页面字体就绪后记录时间。测量包含浏览器和本机回环通信，不包含启动服务、外部数据库或远端 HTTP 请求。

`requests` 只计实际产生传输的脚本、样式和字体请求。每个页面框架独立读取 Resource Timing，按 `encodedBodySize` 汇总这些文件的响应体字节数。HTML、会话、接口、图标和响应头不计入该列。热访问的零字节表示这些静态文件命中了浏览器缓存。

| 场景 | 首次打开资源上限 | 页面框架数（含顶层） |
| --- | ---: | ---: |
| 首页 | 600,000 B | 1 |
| 桌面联查 | 2,200,000 B | 5 |
| 手机联查 | 1,200,000 B | 3 |

完整回归 `npm run review:full` 会执行上述检查。再次访问时 JS、CSS 不应重复传输，字体允许最多 100,000 B，以容纳内容变化。跨机器的负载和字体配置有差异，计时用于同机对比。复测历史版本时可用 `--report` 仅输出测量结果。

## 3.3.0 工作台回归

Linux x64 本地 Chromium，离线版构建，3 轮中位数。并行测试会影响时间。开发连接的启动和用户目标服务的响应时间另计。

| 页面 | 首次打开 | 再次打开 | 首次传输 | 再次传输 |
| --- | ---: | ---: | ---: | ---: |
| 首页 | 120 ms | 48 ms | 431,922 B | 0 B |
| 桌面联查 | 344 ms | 224 ms | 1,421,862 B | 49,628 B |
| 手机联查 | 224 ms | 107 ms | 854,844 B | 0 B |

再次打开桌面联查只传输了字体，三个场景均未再次传输 JS 和 CSS。完整启动模式另用 `node scripts/check-live.mjs` 检查空白请求、集合选择、数据库表单和 SSH 主机列表，避免打开页面就提交请求或建立会话。

## 3.2.0 与 3.1.0 同机对比

Linux x64 本地 Chromium，5 轮中位数。旧版使用 3.1.0 构建目录，新版使用解压后的 Linux 便携包。两个版本都由同一版本的 Node.js 调用各自的离线入口。结果只描述这次测量环境。

| 页面 | 3.1.0 耗时 | 3.2.0 耗时 | 3.1.0 资源 | 3.2.0 资源 |
| --- | ---: | ---: | ---: | ---: |
| 首页首次打开 | 418 ms | 119 ms | 1,250,452 B | 431,094 B |
| 首页再次打开 | 364 ms | 49 ms | 1,250,452 B | 0 B |
| 桌面联查首次打开 | 962 ms | 357 ms | 5,943,558 B | 1,412,699 B |
| 桌面联查再次打开 | 822 ms | 229 ms | 2,506,301 B | 49,628 B |
| 手机联查首次打开 | 869 ms | 209 ms | 4,247,816 B | 849,062 B |
| 手机联查再次打开 | 751 ms | 100 ms | 2,133,797 B | 0 B |

- ApiDesk 的 1,550 条 JSON 示例在响应区原先创建 4,529 个元素，分页后为 660 个。回归覆盖全文尾部、跨页查找与原文下载。
- DataDesk 的 500 行、80 列示例设置每页 100 行，第二页原先错误地显示了剩余 400 行。修复后只渲染 100 行，含行号共 8,100 个单元格，原先为 32,400 个。
- 在同一 Python 3.12.16 与 NumPy 2.5.5 环境，CPU 示例 11 次请求中位数从 248 ms 降至 60 ms。4 项同时提交的 5 轮总耗时中位数从 1,002 ms 降至 273 ms。首次探测分别为 266 ms 和 224 ms，单次测量受磁盘和进程启动影响。运行方法及计时口径见[计算指南](compute.md#复测-cpu-调度性能)，可单独运行 `npm run benchmark:compute`。

## 构建与兼容性

- 构建时为达到 4 KiB 的带指纹 JS 和 CSS 写入 gzip 副本。服务按请求选择压缩版或原文，未命中时回退原文。保留两份文件会增加安装包体积，但服务进程无需在请求到达时压缩。页面文档、控制接口和数据响应继续禁用缓存。
- 在系统中文字体不可用时，优先加载 [MoDesk Han](../packages/web/fonts/)，缺字由 Noto Sans SC 完整字库按需补齐。子集由项目依赖中采用 SIL OFL 1.1 的 Noto Sans SC 字体生成，保留原字重变化，附带[许可证](../packages/web/fonts/LICENSE)。
- 一般开发无需生成字体。新增常用界面字时可更新 [characters.txt](../packages/web/fonts/characters.txt)，在单独的 Python 环境安装 `fonttools[woff]==4.69.1` 和 `brotli==1.2.1`，执行 `python3 scripts/subset-font.py`，再重新构建并检查中英文、特殊字符与不同字重。请只收录界面和内置示例使用的字符。
- LanDesk 的独立页面使用单独的中文界面字体，执行 `python3 scripts/subset-font.py --lan` 从界面源码和同一套授权字库生成。更新后需要重新构建 LanDesk 和 Go 程序。
