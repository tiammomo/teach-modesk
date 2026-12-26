export const exercises = [
  {
    "id": "trace",
    "label": "定位告警",
    "title": "订单接口成功，通知为什么延迟？",
    "step": "在 orders-api 日志里搜索 notify，再查看停止的 notify-worker 退出前的错误。",
    "options": [
      "数据库拒绝连接",
      "邮件服务不可用，通知重试耗尽",
      "订单接口返回 404"
    ],
    "correct": 1,
    "explain": "查询和异步通知是两步，前一步成功不能证明通知已发送。",
    "hint": "在通知容器中找 SMTP 和 retries。"
  },
  {
    "id": "compose",
    "label": "核对服务",
    "title": "默认示例中，哪个项目有容器停止？",
    "step": "打开 Compose，比较运行中的容器数和各项目容器总数。",
    "options": [
      "moyuan-store",
      "observability",
      "两个项目全部停止"
    ],
    "correct": 0,
    "explain": "订单项目里有一个停止的通知服务，监控项目独立运行。",
    "hint": "查看 notify-worker 所在的项目。"
  },
  {
    "id": "recovery",
    "label": "验证恢复",
    "title": "哪个新信号能说明模拟队列已清空？",
    "step": "只在演示页操作。假定邮件服务已经恢复，启动 notify-worker，查看最新日志。",
    "options": [
      "容器没有删除",
      "接口曾经返回 200",
      "出现 delivery queue drained 和 pending=0"
    ],
    "correct": 2,
    "explain": "启动只说明进程运行，消费结果还要从业务日志核实。",
    "hint": "检查启动后的新日志，关注待处理数。"
  }
]
