// One in-memory broker per page. The simulated clock advances only on operations.
export const queues = [
  { id: 'notify.order', name: '订单通知', worker: 'notify-worker', event: 'order.paid', dependency: '邮件服务' },
  { id: 'inventory.sync', name: '库存同步', worker: 'stock-worker', event: 'stock.reserved', dependency: '仓储服务' },
  { id: 'billing.events', name: '账单事件', worker: 'billing-worker', event: 'receipt.created', dependency: '账单服务' },
]
export const stages = {
  ready: '待消费', pending: '待确认', acked: '已确认', retry: '待重试', dead: '死信',
}
export const incident = 'QD-0108'
export const maxAttempts = 3
export const maxMessages = 150
const maxEvents = 32

export function prettyTime(seconds) {
  const days = Math.floor(seconds / 86400)
  const clock = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
  return (days ? '+' + days + 'd ' : '') + clock.map(n => String(n).padStart(2, '0')).join(':')
}

export function parseBody(text) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > 8192) throw Error('消息体最多 8 KiB。')
  let body
  try { body = JSON.parse(text) }
  catch { throw Error('JSON 语法有误，请检查双引号、逗号和括号。') }
  if (!body || Array.isArray(body) || typeof body !== 'object') throw Error('消息体需要一个 JSON 对象。')
  function inspect(value, depth) {
    if (depth > 16) throw Error('消息嵌套超过 16 层，请简化内容。')
    if (typeof value === 'number' && (!Number.isFinite(value) ||
      (Number.isInteger(value) && !Number.isSafeInteger(value)))) {
      throw Error('数字超出安全范围，请用字符串保存长编号。')
    }
    if (value && typeof value === 'object') {
      for (const child of Object.values(value)) inspect(child, depth + 1)
    }
  }
  inspect(body, 0)
  return body
}

function record(lab, message, stage, title, note, failure = false) {
  message.stage = stage
  message.time = ++lab.clock
  message.events.push({ time: message.time, stage, title, note, failure })
  if (message.events.length > maxEvents) message.events.shift()
}

export function publish(lab, queue, name, text) {
  if (!queues.some(q => q.id === queue)) throw Error('请选择有效的队列。')
  if (typeof name !== 'string' || !/^[\p{L}\p{N}._-]{1,48}$/u.test(name.trim())) {
    throw Error('事件名需为 1 至 48 位，可用文字、数字、点、下划线和短横线。')
  }
  if (lab.messages.length >= maxMessages) throw Error('沙箱消息已达上限，请重置示例。')
  const body = parseBody(text)
  const message = {
    id: 'QD-' + String(++lab.ids).padStart(4, '0'), queue, name: name.trim(), body,
    attempts: 0, rounds: 0, events: []
  }
  record(lab, message, 'ready', '已发布', '路由到 ' + queue)
  lab.messages.push(message)
  return message
}

function failed(lab, message, reason) {
  const exhausted = message.attempts >= maxAttempts
  record(lab, message, exhausted ? 'dead' : 'retry',
    exhausted ? '进入死信队列' : '等待重试',
    reason + (exhausted ? '，本轮已达投递上限' : '，可手动重新入队'), true)
}

// Delivery and ACK are separate. A simulated outage applies at delivery time
// only, so it never retroactively changes a successful consumer result.
export function act(lab, id, action) {
  const message = lab.messages.find(m => m.id === id)
  if (!message) throw Error('该消息不存在。')
  if (action === 'deliver' && message.stage === 'ready') {
    const worker = queues.find(queue => queue.id === message.queue).worker
    message.attempts++
    record(lab, message, 'pending', '第 ' + message.attempts + ' 次投递', worker + ' 已领取')
    if (message.queue === 'notify.order' && lab.mailDown) {
      failed(lab, message, '邮件服务 HTTP 503')
    } else {
      record(lab, message, 'pending', '处理成功', 'HTTP 200，等待手动确认')
    }
  } else if (action === 'ack' && message.stage === 'pending') {
    record(lab, message, 'acked', '确认 ACK', '处理完成，保留在演示记录中')
  } else if (action === 'nack' && message.stage === 'pending') {
    failed(lab, message, '手动拒绝 NACK')
  } else if (action === 'requeue' && ['retry', 'dead'].includes(message.stage)) {
    const replay = message.stage === 'dead'
    if (replay) {
      message.rounds++
      message.attempts = 0
    }
    record(lab, message, 'ready', replay ? '死信重新入队' : '重试入队',
      replay ? '新一轮投递，沿用原消息 ID' : '保留本轮投递次数')
  } else throw Error('当前状态不能执行此操作。')
  return message
}

export function makeLab() {
  const lab = { messages: [], clock: 14*3600 + 12*60, ids: 100, mailDown: false }
  const seed = (queue, number, extra, name) => publish(lab, queue.id, name ?? queue.event,
    JSON.stringify({ orderId:'MO20261208' + number, ...extra, traceId:'tr-order-' + number }))
  for (let i = 1; i <= 12; i++) {
    const message = seed(queues[0], 100 + i, { amount: i === 8 ? 599 : 99 + i*60, channel:'email' },
      ['order.paid', 'order.created', 'order.shipped'][i%3])
    if (i <= 6) {
      act(lab, message.id, 'deliver')
      if (i < 5) act(lab, message.id, 'ack')
      if (i === 5) act(lab, message.id, 'nack')
    }
  }
  for (let i = 1; i <= 9; i++) {
    const queue = i % 2 ? queues[1] : queues[2]
    const message = seed(queue, 100 + i, i % 2 ? { sku:'KB-21', quantity:i } : { amount:99 + i*60 })
    if (i <= 4) act(lab, message.id, 'deliver')
    if (i <= 2) act(lab, message.id, 'ack')
  }
  lab.mailDown = true
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (attempt > 1) act(lab, incident, 'requeue')
    act(lab, incident, 'deliver')
  }
  return lab
}

export function counts(messages) {
  const sizes = Object.fromEntries(Object.keys(stages).map(stage => [stage, 0]))
  for (const message of messages) sizes[message.stage]++
  return sizes
}

export function filterMessages(messages, stage, search) {
  const terms = search.trim().toLowerCase().split(/\s+/)
  return messages.filter(m => {
    if (stage && m.stage !== stage) return false
    if (!terms[0]) return true
    const text = [m.id, m.name, JSON.stringify(m.body)].join(' ').toLowerCase()
    return terms.every(term => text.includes(term))
  }).sort((a,b) => b.time - a.time)
}

// Most recent dead letters first, then retryable messages. Scan all queues.
export function exceptions(messages) {
  return messages.filter(m => m.stage === 'dead' || m.stage === 'retry')
    .sort((a,b) => a.stage === b.stage ? b.time-a.time : a.stage === 'dead' ? -1 : 1)
}
