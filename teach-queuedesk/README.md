# QueueDesk · 消息服务诊断

## 连接只读管理接口

完整版 MoDesk 打开 `/queue/`，选择「连接消息服务」。只填写主机名或 IP 和对应管理接口的端口。仅使用下列固定 GET 路径，支持可选 HTTP Basic 认证。访问回环地址之外的服务并携带凭证时必须启用 HTTPS，证书由系统信任库校验。请使用只读账号。

| 适配器 | 默认端口 | 使用范围 |
| --- | ---: | --- |
| [RabbitMQ Management](https://www.rabbitmq.com/docs/http-api-reference) | 15672 | 按虚拟主机分页读取 `/api/queues`，查看待消费、未确认、消费者、节点及队列状态。统计不可用时标为「—」。 |
| [Confluent Kafka REST Proxy v2](https://docs.confluent.io/platform/current/kafka-rest/api.html) | 8082 | 从 `/topics` 和主题分区接口读取名称、Leader、同步副本数。需要 REST Proxy，不能直接填写 Kafka Broker 协议端口。 |
| [RocketMQ Dashboard 2.x](https://github.com/apache/rocketmq-dashboard/blob/rocketmq-dashboard-2.0.0/src/main/java/org/apache/rocketmq/dashboard/controller/TopicController.java) | 8080 | 从 `/topic/list.query` 和 `/topic/route.query` 读取主题、Broker 和读写队列数量。需有访问权限的接口或 Basic 认证网关，暂不支持网页表单登录。 |

可以通过「加密保存」存储配置。解锁后需手动点击「连接并读取」。结果每页最多 60 项，Kafka 和 RocketMQ 的名称筛选在本机对完整名称列表执行，分区和路由详情最多展示 250 行。单次读取上限 8 秒、1 MiB，不跟随重定向。点击「刷新」再次读取，点击「断开并清空」清除表单与快照。已保存的加密配置可在「连接配置」中移除。

真实服务模式不拉取消息正文，不发布、确认、删除或重放消息。仅在下方本地模拟模式提供这些操作。

## 本地模拟

用订单通知、库存同步和账单事件三条独立队列，观察发布、投递、确认和失败恢复的全过程。所有数据和操作只在当前页面内存中模拟。无需安装消息中间件或提供访问凭据。

## 定位与恢复异常消息

在「本地模拟」的「异常消息」中跨队列定位死信和待重试消息。窄屏可用「定位异常消息」直接打开首条异常。通过投递轨迹核对错误原因，故障恢复后重新入队，模拟消费成功后点击「确认 ACK」。重新入队保留消息 ID 和历史轨迹，死信会开启新一轮投递。

重置示例会清除三条队列中的本页修改并恢复初始故障。

## 发布与重试

切换到 **库存同步**，点击 **发布消息**。事件名填 `stock.reserved`，可使用以下消息体。

```json
{
  "orderId": "MO20261208108",
  "sku": "KB-21",
  "quantity": 2
}
```

点击 **模拟消费** 后选择 **拒绝 NACK**，查看待重试数量。再执行 **重新入队**、**模拟消费** 和 **拒绝 NACK** 两轮，检查第三次失败后的状态。切换队列或用空格分隔的多个关键词搜索，核对消息是否仍在正确的队列中。

| 状态 | 含义和下一步 |
| --- | --- |
| 待消费 | 已入队，选择一条记录手动投递 |
| 待确认 | 本轮模拟处理成功，可确认 ACK 或拒绝 NACK |
| 待重试 | 失败但未达到投递上限，重新入队保留本轮次数 |
| 死信 | 本轮三次投递都失败，排障后重新入队开启新一轮 |
| 已确认 | 本条消息处理完成，保留记录用于回看 |

沙箱采用选中消息手动投递、手动重试、显式确认和每轮最多三次投递的规则。虚拟时间随操作推进。故障开关只影响订单通知后续的消费请求。消息列表按最近动作倒序展示，允许选择任意消息，不保证 FIFO。这里不模拟真实代理的持久化、路由拓扑、自动退避、消费者并发或精确一次交付。

## 源码与验证

- [model.mjs](model.mjs) 定义合法状态变化、样例、计数、搜索和跨队列异常排序。每页最多 150 条消息，每条保留最近 32 项轨迹。消息体需为 8 KiB 以内的 JSON 对象，最多嵌套 16 层。请使用虚构数据，并将长编号表示为字符串。
- [App.tsx](App.tsx) 通过同一组状态驱动流转图、列表、详情和异常消息列表。
- 在 MoDesk 根目录运行以下命令。浏览器测试使用 Chromium，可通过 `CHROMIUM_EXECUTABLE_PATH` 指定已安装的浏览器。

```bash
node --test teach-queuedesk/test/*.test.mjs
CLASS_DEV=1 npx playwright test teach-queuedesk/e2e
```
