// A deliberately small Redis-like interpreter. No transport, scripting, or
// wall-clock dependencies. Map keys and hash fields are treated as user data.
export const orderKey = 'order:MO20261208108'
export const types = ['string', 'hash', 'list', 'set']
export const maxTTL = 604800
export const maxItems = 256
export const maxKeys = 200
const encoder = new TextEncoder()
export const bytes = text => encoder.encode(text).byteLength

export function createLab() {
  const state = { keys: new Map(), now: 0, completed: false }
  const examples = [
    [orderKey, 'hash', [
      ['order_no', 'MO20261208108'], ['customer', '林知夏'], ['city', '杭州'],
      ['amount', '599'], ['status', 'completed'], ['channel', '微信小程序']
    ]],
    ['order:MO20261208109', 'hash', [['order_no', 'MO20261208109'], ['amount', '1299'], ['status', 'shipping']], 300],
    ['cart:1001', 'hash', [['P101', '2'], ['P102', '1']], 900],
    ['customer:1001', 'hash', [['name', '林知夏'], ['city', '杭州'], ['tier', 'gold']]],
    ['flash:inventory', 'string', '96', 120],
    ['notice:home', 'string', '今天 16:00 开放预约', 60],
    ['orders:pending', 'list', ['MO20261208110', 'MO20261208111']],
    ['queue:notify', 'list', ['MO20261208108', 'MO20261208109', 'MO20261208110']],
    ['recent:products:1001', 'list', ['P102', 'P101'], 600],
    ['shop:cities', 'set', ['杭州', '上海', '广州', '深圳', '北京']],
    ['stats:orders', 'string', '108'],
    ['tags:1001', 'set', ['新客', '键盘', '咖啡']]
  ]
  for (const [key, type, value, ttl] of examples) {
    writeValue(state, key, type, value)
    if (ttl) expire(state, key, ttl, false)
  }
  return state
}

function requireCondition(test, message) {
  if (!test) throw new Error(message)
}

function integer(token) {
  const value = Number(token)
  requireCondition(/^(0|-?[1-9]\d*)$/.test(String(token)) && Number.isSafeInteger(value), '需要有效的整数。')
  return value
}

export function asJSON(entry) {
  return entry.type === 'hash' ? Object.fromEntries(entry.value) : entry.value
}

// New values are validated before replacing the entry. GUI edits preserve TTL.
// SET is the exception: it rewrites the whole key and removes the old deadline.
export function writeValue(state, key, type, value, { createOnly = false, overwrite = false } = {}) {
  requireCondition(typeof key === 'string' && key.trim() && bytes(key) <= 128 &&
    !/[\x00-\x1f\x7f]/.test(key), '请输入有效键名，最多 128 字节，不含控制字符。')
  requireCondition(types.includes(type), '不支持的数据类型。')
  const previous = state.keys.get(key)
  requireCondition(!createOnly || !previous, '键名已存在，请更换键名。')
  requireCondition(previous || state.keys.size < maxKeys, '最多保存 200 个键，请先删除一些键。')
  if (type === 'string') {
    requireCondition(typeof value === 'string', '请输入字符串。')
  } else {
    requireCondition(Array.isArray(value) && value.length >= 1 && value.length <= maxItems, '请保留 1 至 256 项。')
    if (type === 'hash') {
      requireCondition(value.every(row => Array.isArray(row) && row.length === 2 &&
        row.every(cell => typeof cell === 'string')), '每个字段需要一组名称和值。')
      requireCondition(new Map(value).size === value.length, '字段名不能重复。')
    } else {
      requireCondition(value.every(v => typeof v === 'string'), '元素必须是字符串。')
      if (type === 'set') requireCondition(new Set(value).size === value.length, '集合成员不能重复。')
    }
  }
  const size = bytes(JSON.stringify(value))
  requireCondition(size <= 65536, '单个值的序列化大小不能超过 64 KiB。')
  const timing = previous && !overwrite
    ? { expiresAt:previous.expiresAt, lifetime:previous.lifetime, practice:previous.practice }
    : { expiresAt:null, lifetime:null, practice:false }
  state.keys.set(key, { type, value, size, ...timing })
}

export function remaining(state, key) {
  const entry = state.keys.get(key)
  if (!entry) return -2
  return entry.expiresAt === null ? -1 : entry.expiresAt - state.now
}

function positiveTTL(value) {
  const seconds = integer(value)
  requireCondition(seconds >= 1 && seconds <= maxTTL, '有效期为 1 至 604800 秒。')
  return seconds
}

export function expire(state, key, duration, practice = true) {
  const seconds = positiveTTL(duration)
  const entry = state.keys.get(key)
  if (!entry) return 0
  entry.expiresAt = state.now + seconds
  entry.lifetime = seconds
  entry.practice = practice
  return 1
}

export function persist(state, key) {
  const entry = state.keys.get(key)
  if (!entry || entry.expiresAt === null) return 0
  entry.expiresAt = null
  entry.lifetime = null
  entry.practice = false
  return 1
}

export function advance(state, step) {
  const seconds = positiveTTL(step)
  state.now += seconds
  const expired = []
  for (const [key, entry] of state.keys) {
    if (entry.expiresAt === null || entry.expiresAt > state.now) continue
    expired.push(key)
    if (entry.practice) state.completed = true
    state.keys.delete(key)
  }
  return expired
}

export function quote(value) {
  return /^[^\s"'\\\x00-\x1f\x7f]+$/.test(value) ? value : JSON.stringify(value)
}

function tokenize(source) {
  requireCondition(typeof source === 'string' && source.length <= 8192, '每条命令最多 8192 个字符。')
  const tokens = []
  let i = 0
  while (i < source.length) {
    if (/\s/.test(source[i])) { i++; continue }
    const delimiter = source[i] === '"' || source[i] === "'" ? source[i++] : ''
    let word = ''
    for (; i < source.length; i++) {
      const ch = source[i]
      if (delimiter ? ch === delimiter : /\s/.test(ch)) break
      requireCondition(delimiter || !/["']/.test(ch), '带引号的参数请整体加引号。')
      if (ch !== '\\') { word += ch; continue }
      const next = source[++i]
      requireCondition(next !== undefined, '转义字符未完成。')
      if (next === 'u') {
        const hex = source.slice(i+1,i+5)
        requireCondition(/^[0-9a-f]{4}$/i.test(hex), 'Unicode 转义需要四位十六进制数字。')
        word += String.fromCharCode(parseInt(hex,16))
        i += 4
      } else {
        word += ({ n:'\n',r:'\r',t:'\t',b:'\b',f:'\f' })[next] ?? next
      }
    }
    if (delimiter) {
      requireCondition(source[i++] === delimiter, '请补全参数的引号。')
      requireCondition(i === source.length || /\s/.test(source[i]), '参数之间需要空格。')
    }
    tokens.push(word)
  }
  requireCondition(tokens.length, '请输入命令。')
  return tokens
}

export const reference = [
  ['通用', 'DBSIZE', '键的总数'],
  ['通用', 'TYPE key', '数据类型，缺失时为 none'],
  ['通用', 'EXISTS key [key …]', '存在的键数'],
  ['通用', 'DEL key [key …]', '删除键，返回删除数量'],
  ['时效', 'TTL key', '剩余秒数，永久为 -1，缺失为 -2'],
  ['时效', 'EXPIRE key seconds', '设置过期时间，非正数立即删除'],
  ['时效', 'PERSIST key', '移除过期时间'],
  ['字符串', 'GET key', '读取字符串'],
  ['字符串', 'SET key value [EX seconds]', '替换键值并重设有效期'],
  ['字符串', 'INCR key', '整数加一，缺失视为 0'],
  ['哈希', 'HGET key field', '读取单个字段'],
  ['哈希', 'HGETALL key', '读取全部字段和值'],
  ['哈希', 'HSET key field value [field value …]', '写入字段，返回新增字段数'],
  ['列表', 'LRANGE key start stop', '读取闭区间，0 -1 表示全部'],
  ['列表', 'LPUSH key value [value …]', '依次从左插入'],
  ['列表', 'RPUSH key value [value …]', '依次从右插入'],
  ['列表', 'LPOP key', '弹出左侧一项'],
  ['列表', 'RPOP key', '弹出右侧一项'],
  ['列表', 'LLEN key', '列表长度'],
  ['集合', 'SADD key member [member …]', '添加并去重，返回新增数量'],
  ['集合', 'SREM key member [member …]', '移除指定成员，返回移除数量'],
  ['集合', 'SCARD key', '集合大小'],
  ['集合', 'SMEMBERS key', '列出全部成员']
]

const usages = new Map(reference.map(([,syntax]) => [syntax.split(' ')[0], syntax]))
export function execute(state, source) {
  const [verb, ...args] = tokenize(source)
  const command = verb.toUpperCase()
  requireCondition(usages.has(command), '不支持此命令。请选择「命令速查」查看可用命令。')
  const [key, ...values] = args
  const entry = state.keys.get(key)
  const result = data => ({ command, key, data })
  function check(count, type) {
    requireCondition(count, '用法  ' + usages.get(command))
    if (entry && type && entry.type !== type) throw new Error('WRONGTYPE · 该键为 ' + entry.type + '，需要 ' + type + '。')
  }
  switch (command) {
    case 'DBSIZE':
      check(args.length === 0)
      return result(state.keys.size)
    case 'TYPE': case 'TTL': case 'PERSIST':
      check(args.length === 1)
      if (command === 'TYPE') return result(entry?.type ?? 'none')
      return result(command === 'TTL' ? remaining(state,key) : persist(state,key))
    case 'EXPIRE': {
      check(args.length === 2)
      const seconds = integer(values[0])
      return result(seconds <= 0 ? Number(state.keys.delete(key)) : expire(state,key,seconds))
    }
    case 'DEL': case 'EXISTS':
      check(args.length >= 1)
      return result(args.filter(k => command === 'DEL' ? state.keys.delete(k) : state.keys.has(k)).length)
    case 'SET': {
      check(args.length === 2 || (args.length === 4 && values[1].toUpperCase() === 'EX'))
      const seconds = values.length === 3 ? positiveTTL(values[2]) : 0
      writeValue(state, key, 'string', values[0], { overwrite:true })
      if (seconds) expire(state,key,seconds)
      return result('OK')
    }
    case 'GET': case 'INCR': {
      check(args.length === 1, 'string')
      if (command === 'GET') return result(entry?.value ?? null)
      const value = entry?.value ?? '0'
      requireCondition(/^(0|-?[1-9]\d{0,18})$/.test(value), '需要十进制整数。')
      const current = BigInt(value)
      requireCondition(current >= -(2n ** 63n) && current < (2n ** 63n) - 1n, '数值超出 64 位有符号整数范围。')
      const next = String(current + 1n)
      writeValue(state,key,'string',next)
      return result(next)
    }
    case 'HGET': case 'HGETALL': case 'HSET': {
      check(command === 'HGET' ? args.length === 2 :
        command === 'HGETALL' ? args.length === 1 : values.length >= 2 && values.length % 2 === 0, 'hash')
      const pairs = new Map(entry?.value)
      if (command === 'HGET') return result(pairs.get(values[0]) ?? null)
      if (command === 'HGETALL') return result([...pairs].flat())
      const before = pairs.size
      for (let i=0; i<values.length; i+=2) pairs.set(values[i], values[i+1])
      writeValue(state,key,'hash',[...pairs])
      return result(pairs.size-before)
    }
    case 'LRANGE': case 'LPUSH': case 'RPUSH': case 'LPOP': case 'RPOP': case 'LLEN': {
      check(command === 'LRANGE' ? args.length === 3 :
        command.endsWith('PUSH') ? args.length > 1 : args.length === 1, 'list')
      const list = [...(entry?.value || [])]
      if (command === 'LLEN') return result(list.length)
      if (command === 'LRANGE') {
        const [start, stop] = values.map(integer).map(v => v < 0 ? list.length + v : v)
        return result(stop < 0 ? [] : list.slice(Math.max(0,start), stop + 1))
      }
      if (command.endsWith('POP')) {
        if (!list.length) return result(null)
        const data = command === 'LPOP' ? list.shift() : list.pop()
        if (!list.length) state.keys.delete(key)
        else writeValue(state,key,'list',list)
        return result(data)
      }
      if (command === 'LPUSH') list.unshift(...values.reverse())
      else list.push(...values)
      writeValue(state,key,'list',list)
      return result(list.length)
    }
    case 'SADD': case 'SREM': case 'SCARD': case 'SMEMBERS': {
      check(command === 'SADD' || command === 'SREM' ? args.length > 1 : args.length === 1, 'set')
      const members = new Set(entry?.value)
      const before = members.size
      if (command === 'SCARD') return result(before)
      if (command === 'SMEMBERS') return result([...members])
      for (const item of values) {
        if (command === 'SADD') members.add(item)
        else members.delete(item)
      }
      if (members.size) writeValue(state,key,'set',[...members])
      else state.keys.delete(key)
      return result(Math.abs(before - members.size))
    }
  }
}

export function clockLabel(seconds) {
  return [Math.floor(seconds/3600), Math.floor(seconds/60)%60, seconds%60]
    .map(value => String(value).padStart(2,'0')).join(':')
}
