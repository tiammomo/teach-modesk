import { useEffect, useRef, useState } from 'react'
import { Layers, Play, Square, RotateCw, X, ArrowRight } from 'lucide-react'
import { api, notify } from '../../packages/shared/client'
import { states, verbs } from './docker.mjs'
import './compose-actions.css'

type Plan = {
  ticket: string
  expires: number
  skipped: number
  items: { id: string; name: string; service: string; state: string }[]
}
const modes = [
  ['start', Play],
  ['stop', Square],
  ['restart', RotateCw],
] as const

export default function ComposeActions({
  project,
  service,
  disabled,
  refresh,
  lock,
}: {
  project: string
  service: string
  disabled: boolean
  refresh: () => Promise<void>
  lock: (state: boolean) => void
}) {
  const modal = useRef<HTMLDialogElement>(null)
  const request = useRef<AbortController>(null)
  const [action, pick] = useState('start')
  const [plan, show] = useState<Plan>(null)
  const [name, type] = useState('')
  const [error, fail] = useState('')
  const [busy, pending] = useState(false)
  const [saving, save] = useState(false)
  function clear() {
    request.current?.abort()
    show(null)
    type('')
    fail('')
    pending(false)
  }
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (!plan) return
    const timer = setTimeout(
      () => {
        show(null)
        type('')
        fail('预览已过期，请重新核对容器。')
      },
      Math.max(0, plan.expires - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [plan])
  async function preview() {
    if (busy || saving || disabled) return
    clear()
    const controller = new AbortController()
    request.current = controller
    pending(true)
    try {
      const result = await api<Plan>(
        '/api/docker/compose/preview',
        { action, project, service: service || '' },
        { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) },
      )
      if (!controller.signal.aborted) show(result)
    } catch (e) {
      if (!controller.signal.aborted)
        fail(e.name === 'TimeoutError' ? '获取容器列表超时，请刷新。' : e.message)
    } finally {
      if (!controller.signal.aborted) pending(false)
    }
  }
  async function apply() {
    if (!plan || saving || disabled || name !== project) return
    save(true)
    lock(true)
    fail('')
    const ticket = plan.ticket
    show(null)
    type('')
    try {
      const response = await api(
        '/api/docker/compose/apply',
        { ticket, project: name, confirm: true },
        { signal: AbortSignal.timeout(43000) },
      )
      modal.current?.close()
      notify('已' + verbs[action] + ' ' + response.count + ' 个容器')
    } catch (e) {
      fail(e.name === 'TimeoutError' ? '操作超时，请核对实际状态。' : e.message)
    } finally {
      try {
        await refresh()
      } finally {
        lock(false)
        save(false)
      }
    }
  }
  return (
    <>
      <button
        disabled={disabled}
        className="btn sm compose-open"
        onClick={() => {
          clear()
          pick('start')
          modal.current.showModal()
        }}
      >
        <Layers size={14} />
        批量管理
      </button>
      <dialog
        className="modal compose-dialog"
        aria-labelledby="compose-title"
        ref={modal}
        onCancel={(e) => {
          if (saving) e.preventDefault()
        }}
        onClose={clear}
      >
        <div className="compose-title">
          <h2 id="compose-title">管理 Compose 容器</h2>
          <button
            aria-label="关闭批量管理"
            className="icon-btn"
            disabled={saving}
            onClick={() => modal.current.close()}
          >
            <X size={17} />
          </button>
        </div>
        <div className="compose-scope">
          <Layers size={16} />
          <strong>{project}</strong>
          <ArrowRight size={14} />
          {service || '全部服务'}
        </div>
        <p>
          按上方范围核对现有容器，忽略关键词和状态筛选。跳过一次性任务及状态不适用的容器。批量变更可能部分成功。
        </p>
        <div className="compose-choices">
          {modes.map(([key, Icon]) => (
            <button
              key={key}
              type="button"
              disabled={saving}
              aria-pressed={action === key}
              onClick={() => {
                clear()
                pick(key)
              }}
            >
              <Icon size={15} />
              {verbs[key]}
            </button>
          ))}
        </div>
        {plan && (
          <>
            <div className="compose-title">
              <strong>
                即将{verbs[action]} {plan.items.length} 个容器
              </strong>
              <small>跳过 {plan.skipped} 个</small>
            </div>
            <div className="compose-members" tabIndex={0}>
              {plan.items.map((row) => (
                <div key={row.id}>
                  <span>
                    {row.name}
                    <small>
                      {row.service} · {row.id.slice(0, 12)}
                    </small>
                  </span>
                  <b>{states[row.state] || row.state}</b>
                </div>
              ))}
            </div>
            <label>
              输入项目名 <b>{project}</b> 确认
              <input
                className="input"
                autoComplete="off"
                spellCheck={false}
                value={name}
                onChange={(e) => type(e.target.value)}
              />
            </label>
          </>
        )}
        {error && <div role="alert">{error}</div>}
        <footer>
          <button className="btn" disabled={saving} onClick={() => modal.current.close()}>
            取消
          </button>
          {plan ? (
            <button className="btn primary" disabled={disabled || saving || name !== project} onClick={apply}>
              确认{verbs[action]}
            </button>
          ) : (
            <button className="btn primary" disabled={disabled || busy || saving} onClick={preview}>
              {saving ? '正在执行…' : busy ? '正在核对…' : '预览受影响容器'}
            </button>
          )}
        </footer>
      </dialog>
    </>
  )
}
