# LanDesk · 网络设备台账

## 课堂练习

按[学员指南](../README.md)启动课堂，选择 LanDesk。也可以直接访问本机课堂下的 `/lan/?lesson=1`。

[演示数据](web/demo.js)使用虚构设备、事件和状态。先记录待确认数，模拟新增投影仪，填写设备名称和归属后保存，最后核对变化。还可以比较历史快照，参考[设备核对练习](docs/guide.md)与[会议卡顿案例](docs/lab.md)。课堂只分发静态教学版本，页面禁止网络请求。

## 本机台账

MoDesk 使用 `--modesk --no-open --port 4314` 启动只读服务，仅监听 `127.0.0.1`，查看已保存的台账。启动时不会主动探测局域网。默认端口不可用时由启动器选择备用端口。由启动器管理时，关闭启动器也会停止本服务。

独立入口沿用原 LanDesk 用户数据目录。Windows 使用 `%LOCALAPPDATA%\LanDesk`，Linux 和 macOS 使用 `$XDG_DATA_HOME/landesk`，未配置时使用 `~/.local/share/landesk`。使用 `--readonly` 可只读打开，使用 `--demo` 可独立启动虚构数据练习。两种模式分别启动。

## 构建与验证

首次在仓库根目录安装工作区依赖，之后在同一目录执行以下命令。

```sh
npm run build -w teach-landesk
go build -o bin/teach-landesk ./teach-landesk
npm test -w teach-landesk
go test ./teach-landesk
npm run test:ui -w teach-landesk
```

两种构建共用 [React 入口](src/main.tsx)。`build:classroom` 使用 Vite 的 `classroom` 模式生成静态练习脚本 `web/workspace.js`，`build:web` 生成同源本机客户端 `dist/workspace.js`。Go 构建前需要生成两份脚本。浏览器测试使用 Playwright 和 Chromium。
