# LanDesk · 网络设备台账

按[学员指南](../README.md)启动课堂，在「工程基础练习」选择 LanDesk。也可以直接访问本机课堂下的 `/lan/?lesson=1`。

演示环境使用虚构设备、事件和状态。先记录待确认数，模拟新增投影仪，填写设备名称和归属后保存，最后核对变化。还可以比较历史快照，参考[设备核对练习](docs/guide.md)与[会议卡顿案例](docs/lab.md)。

课堂构建入口位于 [src/main.tsx](src/main.tsx)。Vite 以 `classroom` 模式生成 `web/workspace.js`，React 默认打开设备管理页。首次在实训室根目录执行 `npm run setup`，后续修改后执行 `npm run build`。

示例数据和操作由 [web/demo.js](web/demo.js) 提供。课堂只分发静态教学版本，页面禁止网络请求。独立工具手册中涉及真实设备或后端的内容不属于本课。
