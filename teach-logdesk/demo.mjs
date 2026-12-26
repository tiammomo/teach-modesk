import { TRACE, readLogs } from './model.mjs'

const order = 'MO20261208108'
const requests = [
  ['INFO','api-gateway','GET /demo/v1/orders · 200'],
  ['INFO','product-api','已读取产品列表 · 12 项'],
  ['DEBUG','order-api','缓存命中 · product:list'],
  ['INFO','order-api','订单详情查询成功 · 200'],
  ['INFO','api-gateway','GET /demo/v1/health · 200'],
  ['INFO','order-api','库存预留完成'],
  ['WARN','notify-worker','处理延迟超过 500 ms'],
  ['INFO','notify-worker','通知已送达'],
  ['INFO','product-api','同步库存快照'],
  ['ERROR','api-gateway','GET /demo/v1/orders/unknown · 404'],
  ['INFO','order-api','订单状态更新成功'],
  ['DEBUG','product-api','调价任务检查完成'],
]

export function sampleLogs() {
  const lines = []
  function push(time, level, service, message, traceId, fields = {}) {
    lines.push(JSON.stringify({
      timestamp:new Date(time).toISOString(), level, service, traceId, message, ...fields
    }))
  }
  // Stable fixtures make the classroom troubleshooting steps reproducible.
  const at = Date.parse('2026-12-08T16:42:18+08:00')
  for (let minute = 0; minute < 59; minute++) {
    const count = 2 + (minute*13)%5 + (minute%12 <= 5 ? minute%6 : 5-minute%6) + (minute === 36 ? 6 : 0)
    for (let i = 0; i < count; i++) {
      const position = lines.length
      const request = requests[(i*7 + minute*5) % requests.length]
      const time = at - 18000 - (59-minute)*60000 + i*3407 + minute*31
      push(time, ...request, 'tr-sample-' + (1000 + Math.floor(position/2)), {durationMs:(position*17)%40+4})
    }
  }
  const events = [
    [0,    'INFO',  'api-gateway',   'POST /demo/v1/orders · 接收创建请求', {method:'POST'}],
    [18,   'INFO',  'order-api',     '订单写入成功 · ¥599.00', {amount:599, city:'杭州'}],
    [38,   'INFO',  'api-gateway',   '创建订单 · HTTP 201', {status:201, durationMs:38}],
    [145,  'ERROR', 'notify-worker', '邮件服务暂不可用 · HTTP 503', {status:503, dependency:'mail', attempt:1}],
    [164,  'WARN',  'notify-worker', '通知进入重试队列 · 等待 2 秒', {delayMs:2000}],
    [2229, 'INFO',  'notify-worker', '重试投递成功 · HTTP 200', {status:200, dependency:'mail', attempt:2}],
  ]
  for (const [ms, level, service, message, fields] of events) {
    push(at + ms, level, service, message, TRACE, {order, ...fields})
  }
  return readLogs(lines.join('\n')).rows
}
