import React, { useState, useRef, useEffect } from 'react'
import { ArrowLeft, Download, Search, RefreshCw, Square, Activity } from 'lucide-react'
import { queryLocal } from './queryLocal'
import ProfilePicker from '../packages/web/ProfilePicker'

type Target = {
  host: string
  port: number
  tls: boolean
  token: string
  namespace: string
  label: string
  value: string
  minutes: number
}
type Snapshot = {
  more: boolean
  pods?: { name: string; status: string; ready: string; restarts: number; containers: string[] }[]
  entries?: { at: string; source: string; text: string }[]
}
const dt = (date: string) =>
  isNaN(Date.parse(date)) ? date : new Date(date).toLocaleString('zh-CN', { hour12: false })
function download(entries: Snapshot['entries']) {
  const blob = new Blob(
    entries.map((r) => JSON.stringify({ timestamp: r.at, service: r.source, message: r.text }) + '\n'),
    { type: 'application/x-ndjson' },
  )
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = 'modesk-logs-' + Date.now() + '.jsonl'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}
export default function Observe({ kind, ask }: { kind: 'kube' | 'loki'; ask: (text: string) => void }) {
  const kube = kind === 'kube'
  const [target, setTarget] = useState<Target>({
    host: '127.0.0.1',
    port: kube ? 8001 : 3100,
    tls: false,
    namespace: 'default',
    token: '',
    label: 'app',
    value: '',
    minutes: 15,
  })
  const [error, fail] = useState('')
  const [data, show] = useState<Snapshot>()
  const [filter, search] = useState('')
  const [time, at] = useState('')
  const [pod, choose] = useState<{ pod: string; container: string }>()
  const [poll, follow] = useState(false)
  const [busy, loading] = useState(false)
  const [visible, mark] = useState(!document.hidden)
  const active = useRef<AbortController>(null)
  function stop() {
    active.current?.abort()
    active.current = null
    loading(false)
    follow(false)
  }
  function change(values: Partial<Target>) {
    stop()
    show(undefined)
    choose(undefined)
    fail('')
    at('')
    search('')
    const edited = !('token' in values) && ('host' in values || 'port' in values || 'tls' in values)
    setTarget((prev) => ({ ...prev, ...values, ...(edited ? { token: '' } : {}) }))
  }
  async function load(selection?: typeof pod) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    loading(true)
    fail('')
    const { host, port, tls, token, namespace, label, value, minutes } = target
    const payload = {
      host,
      port,
      tls,
      token,
      ...(kube ? { namespace, ...selection } : { label, value, minutes }),
    }
    try {
      const result = await queryLocal<Snapshot>(kind, payload, controller.signal)
      if (controller.signal.aborted) return
      choose(selection)
      show(result)
      at(new Date().toLocaleTimeString('zh-CN', { hour12: false }))
    } catch (e) {
      if (!controller.signal.aborted) {
        fail(e.message || '无法读取服务。')
        follow(false)
      }
    } finally {
      if (active.current === controller) {
        active.current = null
        loading(false)
      }
    }
  }
  useEffect(() => {
    const update = () => mark(!document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => {
      document.removeEventListener('visibilitychange', update)
      active.current?.abort()
    }
  }, [])
  useEffect(() => {
    if (!poll || !visible || busy) return
    const timer = window.setTimeout(() => void load(pod), 10000)
    return () => window.clearTimeout(timer)
  }, [poll, visible, busy, data])
  const viewLogs = !kube || !!pod
  const needle = filter.trim().toLowerCase()
  const list = (data?.entries ?? [])
    .filter((r) => (r.source + ' ' + r.text).toLowerCase().includes(needle))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  const pods = (data?.pods ?? []).filter((p) => (p.name + ' ' + p.status).toLowerCase().includes(needle))
  const abnormal = list.filter((r) => /\b(error|fatal|panic|exception)\b|异常|失败/i.test(r.text)).length
  return (
    <div className="ops-layout">
      <form
        className="ops-card ops-form"
        onSubmit={(e) => {
          e.preventDefault()
          search('')
          follow(false)
          void load()
        }}
        autoComplete="off"
      >
        <h3>
          连接参数 <small>只读</small>
        </h3>
        <p>
          {kube
            ? '使用 Kubernetes API 地址，或本机已启动的 kubectl proxy。'
            : '使用 Loki 查询接口，按标签精确匹配日志流。'}
        </p>
        <div className="ops-pair">
          <label>
            主机
            <input
              required
              value={target.host}
              maxLength={253}
              onChange={(e) => change({ host: e.target.value.trim() })}
            />
          </label>
          <label>
            端口
            <input
              type="number"
              required
              min={1}
              max={65535}
              value={target.port || ''}
              onChange={(e) => change({ port: Number(e.target.value) })}
            />
          </label>
        </div>
        <label className="ops-check">
          <input
            type="checkbox"
            checked={target.tls}
            onChange={(e) => change({ tls: e.target.checked })}
          />{' '}
          HTTPS · 非回环地址必选
        </label>
        <label>
          Bearer Token
          <input
            type="password"
            autoComplete="new-password"
            value={target.token}
            maxLength={4096}
            placeholder="可选，只读令牌"
            onChange={(e) => change({ token: e.target.value })}
          />
        </label>
        {kube ? (
          <label>
            命名空间
            <input
              required
              value={target.namespace}
              onChange={(e) => change({ namespace: e.target.value })}
            />
          </label>
        ) : (
          <>
            <div className="ops-pair even">
              <label>
                标签名
                <input
                  required
                  value={target.label}
                  onChange={(e) => change({ label: e.target.value })}
                />
              </label>
              <label>
                标签值
                <input
                  required
                  placeholder="例如 orders"
                  value={target.value}
                  onChange={(e) => change({ value: e.target.value })}
                />
              </label>
            </div>
            <label>
              查询时间
              <select
                value={target.minutes}
                onChange={(e) => change({ minutes: Number(e.target.value) })}
              >
                {[5, 15, 60].map((n) => (
                  <option key={n} value={n}>
                    最近 {n} 分钟
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <ProfilePicker kind={kind} value={target} onLoad={change} />
        {busy ? (
          <button className="md-light" type="button" onClick={stop}>
            <Square size={14} />
            停止读取
          </button>
        ) : (
          <button className="md-primary" type="submit">
            <Search size={15} />
            {kube ? '查询 Pod' : '查询日志'}
          </button>
        )}
      </form>
      <section className="ops-card ops-results">
        <div className="ops-flex">
          <h3>{pod ? pod.pod + ' / ' + pod.container : kube ? 'Pod 运行状态' : '日志快照'}</h3>
          {data && (
            <>
              <span>{time} 更新</span>
              <button className="md-light" disabled={busy} onClick={() => load(pod)}>
                <RefreshCw size={14} />
                刷新
              </button>
            </>
          )}
        </div>
        {error && (
          <div role="alert">
            {error}
            {data && ' 当前显示上次成功读取的快照。'}
          </div>
        )}
        {!data ? (
          <div className="ops-empty">
            <Activity size={34} />
            <h3>{busy ? '正在查询…' : '等待手动查询'}</h3>
            <p>
              {kube
                ? '最多读取 100 个 Pod。选择容器可查看最近 200 行日志。'
                : '读取最近 200 条匹配记录。支持筛选与导出，可在 LogDesk 中继续分析。'}
            </p>
          </div>
        ) : (
          <>
            <div className="ops-counts">
              {(viewLogs
                ? [
                    ['匹配日志', list.length],
                    ['来源', new Set(list.map((r) => r.source)).size],
                    ['异常关键词', abnormal],
                  ]
                : [
                    ['匹配 Pod', pods.length],
                    ['运行中', pods.filter((p) => p.status === 'Running').length],
                    ['重启次数', pods.reduce((n, p) => n + p.restarts, 0)],
                  ]
              ).map(([title, n]) => (
                <div key={title}>
                  <span>{title}</span>
                  <b>{n}</b>
                </div>
              ))}
            </div>
            <div className="ops-flex">
              {pod && (
                <button
                  className="md-light"
                  disabled={busy}
                  onClick={() => {
                    follow(false)
                    search('')
                    void load()
                  }}
                >
                  <ArrowLeft size={14} />
                  Pod 列表
                </button>
              )}
              <label className="ops-check">
                <input type="checkbox" checked={poll} onChange={(e) => follow(e.target.checked)} />每 10
                秒刷新
              </label>
              {viewLogs && (
                <button className="md-light" disabled={!list.length} onClick={() => download(list)}>
                  <Download size={14} />
                  导出 JSONL
                </button>
              )}
            </div>
            <input
              type="search"
              aria-label="筛选快照"
              placeholder={viewLogs ? '筛选日志内容、来源或请求 ID' : '筛选 Pod 名称或状态'}
              value={filter}
              onChange={(e) => search(e.target.value)}
            />
            {data.more && <p>已达查询上限，快照可能不完整。</p>}
            {viewLogs && abnormal > 0 && (
              <strong role="status" className="ops-alarm">
                关键词命中 {abnormal} 条异常
              </strong>
            )}
            {viewLogs
              ? list.map((r, i) => (
                  <div className="ops-row" key={i}>
                    <div className="ops-flex">
                      <span>
                        {dt(r.at)} · {r.source}
                      </span>
                      <button onClick={() => ask(r.text.slice(0, 380))}>排障分析</button>
                    </div>
                    <pre>{r.text}</pre>
                  </div>
                ))
              : pods.map((p, i) => (
                  <div className="ops-row" key={i}>
                    <h4>{p.name}</h4>
                    <p>
                      {p.status}　就绪 {p.ready}　重启 {p.restarts} 次
                    </p>
                    <div className="ops-flex">
                      {p.containers?.map((c) => (
                        <button
                          key={c}
                          disabled={busy}
                          onClick={() => {
                            follow(false)
                            search('')
                            void load({ pod: p.name, container: c })
                          }}
                        >
                          查看日志 · {c}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
            {!(viewLogs ? list : pods).length && <p>没有匹配的记录。请检查筛选条件或查询范围。</p>}
          </>
        )}
      </section>
    </div>
  )
}
