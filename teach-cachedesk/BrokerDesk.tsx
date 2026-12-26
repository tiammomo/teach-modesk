import React, { useEffect, useRef, useState } from 'react'
import {
  Database,
  ChevronRight,
  ArrowLeft,
  Layers3,
  LockKeyhole,
  RefreshCw,
  Search,
  Unplug,
  FlaskConical,
  Radio,
  ShieldCheck,
} from 'lucide-react'
import { hasLocal, queryLocal } from '../classroom/queryLocal'
import ProfilePicker from '../packages/web/ProfilePicker'
import './broker.css'

type Kind = 'cache' | 'queue'
const engines = {
  redis: {
    name: 'Redis',
    port: 6379,
    api: 'Redis · RESP2',
    hint: '逐批扫描键名，查看剩余有效期和内容预览。',
  },
  rabbitmq: {
    name: 'RabbitMQ',
    port: 15672,
    api: 'Management HTTP API',
    hint: '查看队列积压、未确认消息和消费者数量。',
  },
  kafka: {
    name: 'Kafka',
    port: 8082,
    api: 'Confluent REST Proxy v2',
    hint: '查看主题、分区、Leader 和副本同步状态。',
  },
  rocketmq: {
    name: 'RocketMQ',
    port: 8080,
    api: 'Dashboard 2.x',
    hint: '查看主题路由和各 Broker 的读写队列数量。',
  },
}
type Engine = keyof typeof engines
type Connection = {
  engine: Engine
  host: string
  port: number
  user: string
  password: string
  tls: boolean
  db?: number
  vhost?: string
}
type Snapshot = {
  items?: { name: string; hint?: string }[]
  cursor?: string
  total?: number
  metrics?: { label: string; value: string }[]
  columns?: string[]
  rows?: string[][]
  note?: string
  elapsedMs: number
  at: string
}

function defaults(engine: Engine): Connection {
  return {
    engine,
    host: '127.0.0.1',
    port: engines[engine].port,
    user: '',
    password: '',
    tls: false,
    ...(engine === 'redis' ? { db: 0 } : engine === 'rabbitmq' ? { vhost: '/' } : {}),
  }
}

export default function BrokerDesk({ kind, children }: { kind: Kind; children: React.ReactNode }) {
  const cache = kind === 'cache'
  const [full, setFull] = useState<boolean | null>(null)
  const [local, simulate] = useState<boolean | null>(null)
  const [visited, visit] = useState(false)
  useEffect(() => {
    const abort = new AbortController()
    void hasLocal(abort.signal).then((ok) => {
      if (abort.signal.aborted) return
      setFull(ok)
      if (!ok) visit(true)
      simulate((prev) => prev ?? !ok)
    })
    return () => abort.abort()
  }, [])
  return (
    <div className="br-desk">
      <div className="br-switch" role="group" aria-label="数据来源">
        <button aria-pressed={local === false} onClick={() => simulate(false)}>
          <Radio size={15} />
          {cache ? '连接 Redis' : '连接消息服务'}
        </button>
        <button
          aria-pressed={local === true}
          onClick={() => {
            visit(true)
            simulate(true)
          }}
        >
          <FlaskConical size={15} />
          本地模拟
        </button>
        {local === false && full && (
          <span>
            <ShieldCheck size={15} />
            只读
          </span>
        )}
      </div>
      {full === null ? (
        <p className="br-offline" role="status">
          正在检查本机服务…
        </p>
      ) : (
        <>
          {local === false &&
            (full ? (
              <Explorer kind={kind} />
            ) : (
              <div className="br-offline">
                <Unplug size={28} />
                <h2>需要完整版 MoDesk</h2>
                <p>
                  当前为离线模式。请从完整版启动器打开工作台，再访问自己的
                  {cache ? ' Redis 实例' : '消息管理服务'}。
                </p>
              </div>
            ))}
          {visited && (
            <div className="br-simulation" hidden={!local}>
              {children}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function Explorer({ kind }: { kind: Kind }) {
  const cache = kind === 'cache'
  const [form, change] = useState<Connection>(() => defaults(cache ? 'redis' : 'rabbitmq'))
  const engine = engines[form.engine]
  const subject = cache ? '键' : form.engine === 'rabbitmq' ? '队列' : '主题'
  const [listing, list] = useState<Snapshot | null>(null)
  const [selected, select] = useState('')
  const [detail, show] = useState<Snapshot | null>(null)
  const [filter, search] = useState('')
  const [pages, remember] = useState({ match: '', cursors: [''] })
  const [error, fail] = useState('')
  const [waiting, busy] = useState(false)
  const active = useRef<AbortController | null>(null)
  const container = useRef<HTMLDivElement>(null)
  useEffect(() => () => active.current?.abort(), [])
  function cancel() {
    active.current?.abort()
    active.current = null
    busy(false)
  }
  function reset(next: Connection) {
    cancel()
    list(null)
    select('')
    show(null)
    search('')
    remember({ match: '', cursors: [''] })
    fail('')
    change(next)
  }
  function patch(values: Partial<Connection>) {
    fail('')
    const different = 'host' in values || 'port' in values || 'tls' in values || 'user' in values
    change({ ...form, ...values, ...(different ? { password: '' } : {}) })
  }
  function load(saved: Connection) {
    if (
      !Object.hasOwn(engines, saved.engine) ||
      (saved.engine === 'redis') !== cache ||
      typeof saved.host !== 'string' ||
      typeof saved.tls !== 'boolean' ||
      typeof saved.port !== 'number' ||
      typeof saved.user !== 'string' ||
      typeof saved.password !== 'string'
    )
      return fail('连接配置无效，请重新填写。')
    reset({
      ...defaults(saved.engine),
      host: saved.host,
      port: saved.port,
      tls: saved.tls,
      user: saved.user,
      password: saved.password,
      ...(saved.engine === 'redis'
        ? { db: Number(saved.db) || 0 }
        : saved.engine === 'rabbitmq'
          ? { vhost: String(saved.vhost ?? '/') }
          : {}),
    })
  }
  async function read(key = '', match = '', cursors = ['']) {
    cancel()
    const request = new AbortController()
    active.current = request
    busy(true)
    fail('')
    try {
      const args = key ? { action: 'detail', key } : { action: 'list', match, cursor: cursors.at(-1) }
      const data = await queryLocal<Snapshot>(kind, { ...form, ...args }, request.signal)
      if (request.signal.aborted) return
      data.at = new Date().toLocaleTimeString('zh-CN', { hour12: false })
      if (key) {
        select(key)
        show(data)
      } else {
        select('')
        show(null)
        list(data)
        remember({ match, cursors })
      }
      container.current?.scrollTo(0, 0)
    } catch (e) {
      if (!request.signal.aborted)
        fail(e.name === 'TimeoutError' ? '读取超时，请检查网络和目标服务。' : e.message)
    } finally {
      if (active.current === request) {
        active.current = null
        busy(false)
      }
    }
  }
  const goBack = () => {
    cancel()
    select('')
    show(null)
    fail('')
  }
  const warning = error && (
    <p className="br-error" role="alert">
      {error}
      {listing && ' 当前仍显示上次成功读取的快照。'}
    </p>
  )
  const stop = waiting && (
    <button className="br-plain" type="button" onClick={cancel}>
      取消读取
    </button>
  )
  if (!listing)
    return (
      <div className="br-connect">
        <section>
          <div className="br-heading">
            <span>{cache ? <Database /> : <Layers3 />}</span>
            <div>
              <h2>{cache ? '连接 Redis' : '连接消息服务'}</h2>
              <p>{engine.hint}</p>
            </div>
          </div>
          <form
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault()
              if (!waiting) void read('', filter)
            }}
          >
            <fieldset disabled={waiting}>
              {!cache && (
                <div className="br-engines" role="group" aria-label="消息服务类型">
                  {(['rabbitmq', 'kafka', 'rocketmq'] as const).map((id) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={form.engine === id}
                      onClick={() => reset(defaults(id))}
                    >
                      {engines[id].name}
                    </button>
                  ))}
                </div>
              )}
              <div className="br-pair br-address">
                <label>
                  主机
                  <input
                    required
                    maxLength={253}
                    spellCheck={false}
                    placeholder="主机名或 IP，不含协议"
                    value={form.host}
                    onChange={(e) => patch({ host: e.target.value.trim() })}
                  />
                </label>
                <label>
                  端口
                  <input
                    required
                    type="number"
                    min="1"
                    max="65535"
                    value={form.port || ''}
                    onChange={(e) => patch({ port: Number(e.target.value) })}
                  />
                </label>
              </div>
              <div className="br-protocol">
                <span>{engine.api}</span>
                <label>
                  <input
                    type="checkbox"
                    checked={form.tls}
                    onChange={(e) => patch({ tls: e.target.checked })}
                  />
                  {cache ? '使用 TLS' : '使用 HTTPS'}
                </label>
              </div>
              <div className="br-pair">
                <label>
                  用户名
                  <input
                    maxLength={256}
                    spellCheck={false}
                    autoComplete="off"
                    value={form.user}
                    placeholder={cache ? '默认用户可留空' : 'HTTP Basic，可选'}
                    onChange={(e) => patch({ user: e.target.value })}
                  />
                </label>
                <label>
                  密码
                  <input
                    type="password"
                    maxLength={4096}
                    autoComplete="new-password"
                    value={form.password}
                    onChange={(e) => patch({ password: e.target.value })}
                  />
                </label>
              </div>
              {cache && (
                <div className="br-pair br-address">
                  <label>
                    匹配模式
                    <input
                      placeholder="如 order:*，留空扫描全部"
                      maxLength={256}
                      value={filter}
                      onChange={(e) => search(e.target.value)}
                    />
                  </label>
                  <label>
                    数据库编号
                    <input
                      type="number"
                      min="0"
                      max="65535"
                      required
                      value={Number.isNaN(form.db) ? '' : form.db}
                      onChange={(e) => patch({ db: e.target.valueAsNumber })}
                    />
                  </label>
                </div>
              )}
              {form.engine === 'rabbitmq' && (
                <label>
                  虚拟主机
                  <input
                    maxLength={255}
                    value={form.vhost}
                    placeholder="/"
                    onChange={(e) => patch({ vhost: e.target.value })}
                  />
                </label>
              )}
              <p className="br-tip">
                <LockKeyhole size={15} />
                仅在点击读取时访问目标。使用远程凭证请开启 TLS。
                {!cache && '填写管理接口端口，仅读取元数据。'}
              </p>
              <ProfilePicker kind={kind} value={form} onLoad={load} />
            </fieldset>
            {warning}
            <div className="br-actions">
              {stop}
              <button className="br-primary" disabled={waiting}>
                {waiting ? '正在读取…' : '连接并读取'} <ChevronRight size={15} />
              </button>
            </div>
          </form>
        </section>
      </div>
    )
  const items = listing.items ?? []
  const group = pages.cursors.length
  return (
    <div className="br-browser" ref={container}>
      <header>
        <div className="br-ident">
          <strong>{engine.name}</strong>
          <code>
            {form.host.includes(':') ? '[' + form.host + ']' : form.host}:{form.port}
            {cache ? ' / DB ' + form.db : form.engine === 'rabbitmq' ? ' / ' + (form.vhost || '/') : ''}
          </code>
        </div>
        <div className="br-actions">
          {stop}
          <button
            disabled={waiting}
            className="br-plain"
            onClick={() => void read(selected, pages.match, pages.cursors)}
          >
            <RefreshCw size={14} />
            刷新{selected ? '详情' : '列表'}
          </button>
          <button className="br-plain" onClick={() => reset(defaults(form.engine))}>
            <Unplug size={14} />
            断开并清空
          </button>
        </div>
      </header>
      {warning}
      <div className="br-body" data-detail={!!detail}>
        <section className="br-list" aria-label={subject + '列表'}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!waiting) void read('', filter)
            }}
          >
            <input
              type="search"
              aria-label={cache ? '匹配模式' : '名称筛选'}
              maxLength={256}
              value={filter}
              placeholder={cache ? '按模式筛选，如 order:*' : '按名称筛选'}
              onChange={(e) => search(e.target.value)}
            />
            <button className="br-primary" disabled={waiting} aria-label="应用筛选">
              <Search size={16} />
            </button>
          </form>
          <div className="br-count">
            {listing.total == null
              ? '本批 ' + items.length + ' 个键'
              : '匹配 ' + listing.total + ' 个' + subject}{' '}
            · {listing.at} · {listing.elapsedMs} ms
          </div>
          {pages.match && <p className="br-count">已应用 {pages.match}</p>}
          <div className="br-items">
            {items.map(({ name, hint }, i) => (
              <button
                disabled={waiting}
                key={i}
                aria-pressed={selected === name}
                onClick={() => void read(name)}
              >
                <span>
                  <code>{name}</code>
                  {hint && <small>{hint}</small>}
                </span>
                <ChevronRight size={14} />
              </button>
            ))}
            {!items.length && (
              <p>
                本批没有匹配{subject}。{listing.cursor && '请继续读取下一批。'}
              </p>
            )}
            {listing.note && <p>{listing.note}</p>}
          </div>
          <footer>
            <button
              className="br-plain"
              disabled={group === 1 || waiting}
              onClick={() => void read('', pages.match, pages.cursors.slice(0, -1))}
            >
              上一批
            </button>
            <span>第 {group} 批</span>
            <button
              className="br-plain"
              disabled={!listing.cursor || waiting}
              onClick={() => void read('', pages.match, [...pages.cursors, listing.cursor])}
            >
              下一批
            </button>
          </footer>
        </section>
        <section className="br-inspect" aria-label={subject + '详情'}>
          {detail ? (
            <>
              <button className="br-plain br-back" onClick={goBack}>
                <ArrowLeft size={14} />
                返回列表
              </button>
              <h2>
                <code>{selected}</code>
              </h2>
              <p>
                只读快照 · {detail.at} · {detail.elapsedMs} ms
              </p>
              <dl>
                {detail.metrics?.map(({ label, value }) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              {detail.columns && (
                <div className="br-table">
                  <table>
                    <thead>
                      <tr>
                        {detail.columns.map((name) => (
                          <th key={name}>{name}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {detail.rows?.map((row, i) => (
                        <tr key={i}>
                          {row.map((value, j) => (
                            <td key={j}>{value}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {detail.note && <p>{detail.note}</p>}
            </>
          ) : (
            <div className="br-empty">
              <Database size={32} />
              <h2>选择{subject}查看详情</h2>
              <p>{engine.hint}</p>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
