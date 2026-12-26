import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowDown,
  ArrowUp,
  CloudDownload,
  CloudUpload,
  Cloud,
  FastForward,
  GitBranch,
  ArrowRight,
  Monitor,
  RefreshCw,
  X,
} from 'lucide-react'
import { api, notify } from '../../packages/shared/client'
import './RemoteActions.css'

type Props = {
  repo: string
  head: string
  branch: string
  disabled: boolean
  refresh: () => Promise<boolean>
}
type Snapshot = {
  head: string
  branch: string
  destination: string
  tracking: string
  ahead: number
  behind: number
}
type Operation = 'ff' | 'push' | 'fetch'
type Plan = Snapshot & {
  remote: string
  token: string
  files?: { path: string; status: 'A' | 'M' | 'D' }[]
}
const actions = {
  fetch: {
    icon: CloudDownload,
    label: '获取',
    hint: '更新跟踪分支',
    detail: '获取远端提交并更新本机跟踪分支。当前分支和工作文件保持不变。',
  },
  ff: {
    icon: FastForward,
    label: '快进',
    hint: '更新工作区',
    detail: '将本机分支快进到远端提交，更新工作文件。需要干净的工作区。',
  },
  push: {
    icon: CloudUpload,
    label: '推送',
    hint: '发布本地提交',
    detail: '将列出的版本之间的全部提交历史发送至远端，包括期间删除的内容。请核对敏感信息。',
  },
}
const short = (hash: string) => (hash ? hash.slice(0, 10) : '未获取')

export default function RemoteActions(props: Props) {
  const [opened, open] = useState(false)
  return (
    <>
      <button
        className="btn git-remote-open"
        type="button"
        aria-label="远程协作"
        title="远程协作"
        disabled={props.disabled}
        onClick={() => open(true)}
      >
        <Cloud size={16} />
        <span>远程协作</span>
      </button>
      {opened && createPortal(<RemoteDialog {...props} close={() => open(false)} />, document.body)}
    </>
  )
}

function RemoteDialog({ repo, head, branch, close, refresh }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const active = useRef<AbortController>(null)
  const [snap, status] = useState<Snapshot>(null)
  const [plan, preview] = useState<Plan>(null)
  const [op, choose] = useState<Operation>('fetch')
  const [typed, input] = useState('')
  const [busy, pending] = useState('')
  const [error, fail] = useState('')
  const [success, finish] = useState('')
  const pinned = { repo, branch, head }
  const reset = () => {
    input('')
    preview(null)
    fail('')
    finish('')
  }
  const read = (signal: AbortSignal) => api<Snapshot>('/api/git/remote', pinned, { signal })
  useEffect(() => {
    const el = dialog.current
    el.showModal()
    const c = new AbortController()
    active.current = c
    pending('读取本机引用…')
    read(c.signal)
      .then((data) => {
        if (!c.signal.aborted) status(data)
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message)
      })
      .finally(() => {
        if (!c.signal.aborted) {
          active.current = null
          pending('')
        }
      })
    return () => {
      active.current?.abort()
      el.close()
    }
  }, [])
  async function run(operation: Operation) {
    if (active.current || !snap) return
    const task = new AbortController()
    active.current = task
    const { signal } = task
    choose(operation)
    fail('')
    finish('')
    pending(plan ? '正在' + actions[operation].label + '…' : '核对远端分支…')
    try {
      const body = { ...pinned, operation, tracking: snap.tracking }
      if (!plan) {
        const result = await api<Plan>('/api/git/prepare-remote', body, { signal })
        if (!signal.aborted) preview(result)
        return
      }
      await api(
        '/api/git/apply-remote',
        { ...body, confirm: true, token: plan.token, confirmBranch: operation === 'push' ? typed : branch },
        { signal },
      )
      if (signal.aborted) return
      reset()
      if (operation === 'fetch') {
        status(null)
        finish('跟踪分支已更新')
        const result = await read(signal)
        if (signal.aborted) return
        status(result)
        await refresh()
      } else {
        close()
        const loaded = await refresh()
        notify(
          loaded
            ? actions[operation].label + '完成 · ' + short(operation === 'ff' ? plan.remote : head)
            : '操作已完成，请刷新并核对实际状态。',
          loaded ? 'success' : 'info',
        )
      }
    } catch (e) {
      if (!signal.aborted) {
        preview(null)
        input('')
        fail(e.message + (plan ? ' 重试前请刷新并核对实际状态。' : ''))
      }
    } finally {
      if (!signal.aborted) {
        active.current = null
        pending('')
      }
    }
  }
  const divergent = snap?.ahead > 0 && snap?.behind > 0
  const enabled = { fetch: true, ff: snap?.behind > 0 && !divergent, push: snap?.ahead > 0 && !divergent }
  const from = op === 'ff' ? head : snap?.tracking
  const to = op === 'push' ? head : plan?.remote
  const action = actions[op]
  return (
    <dialog
      className="modal git-remote"
      aria-labelledby="git-remote-title"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <header>
        <Cloud size={20} color="var(--accent)" />
        <h2 id="git-remote-title">{plan ? '确认' + action.label : '远程协作'}</h2>
        <button
          className="icon-btn"
          aria-label="关闭远程协作"
          type="button"
          onClick={close}
          disabled={!!busy}
        >
          <X size={17} />
        </button>
      </header>
      <div className="remote-current">
        <GitBranch size={15} />
        <b>{branch}</b>
        <span>{repo}</span>
      </div>
      {snap && (
        <>
          <div className="remote-address">
            <Cloud size={15} />
            <b>origin</b>
            <span>{snap.destination}</span>
          </div>
          {plan ? (
            <>
              <div className="remote-target">
                <strong>{op === 'ff' ? branch : 'origin/' + branch}</strong>
                <div>
                  <code title={from}>{short(from)}</code>
                  <ArrowRight size={15} />
                  <code title={to}>{short(to)}</code>
                </div>
              </div>
              <p>{action.detail} 确认在 90 秒内有效。</p>
              {plan.files && (
                <>
                  <h3>
                    {op === 'ff' ? plan.behind : plan.ahead} 个提交 · {plan.files.length} 个文件有净变化
                  </h3>
                  {plan.files.length > 0 && (
                    <ul tabIndex={0} aria-label="文件净变化">
                      {plan.files.map((item) => (
                        <li key={item.path}>
                          <b data-change={item.status}>{{ A: '新增', M: '修改', D: '删除' }[item.status]}</b>
                          <code>{item.path}</code>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
              {op === 'push' && (
                <label>
                  输入当前分支名 <b>{branch}</b> 确认发布
                  <input
                    className="input mono"
                    value={typed}
                    spellCheck="false"
                    aria-label="确认推送分支名"
                    autoComplete="off"
                    readOnly={!!busy}
                    onChange={(e) => input(e.target.value)}
                  />
                </label>
              )}
            </>
          ) : (
            <>
              <div className="remote-refs">
                <section>
                  <strong>
                    <Monitor size={15} />
                    本地
                  </strong>
                  <code>{short(head)}</code>
                  <small>
                    <ArrowUp size={13} />
                    领先 {snap.tracking ? snap.ahead : '—'}
                  </small>
                </section>
                <section>
                  <strong>
                    <Cloud size={15} />
                    本机跟踪
                  </strong>
                  <code>{short(snap.tracking)}</code>
                  <small>
                    <ArrowDown size={13} />
                    落后 {snap.tracking ? snap.behind : '—'}
                  </small>
                </section>
              </div>
              <p>
                {divergent
                  ? '两端历史已分叉，请在终端核对并处理。'
                  : '以上为本机记录。点击预览会访问已授权的远端同名分支，确认后才写入。'}
              </p>
              <div className="remote-choices">
                {(Object.keys(actions) as Operation[]).map((key) => {
                  const { icon: Icon, label, hint } = actions[key]
                  return (
                    <button
                      key={key}
                      disabled={!!busy || !enabled[key]}
                      onClick={() => run(key)}
                      type="button"
                      aria-label={'预览' + label}
                    >
                      <Icon size={18} />
                      <b>预览{label}</b>
                      <small>{hint}</small>
                    </button>
                  )
                })}
              </div>
            </>
          )}
        </>
      )}
      {busy && (
        <p role="status">
          <RefreshCw size={13} /> {busy}
        </p>
      )}
      {!busy && success && <p role="status">{success}</p>}
      {error && <p role="alert">{error}</p>}
      {plan && (
        <footer>
          <button className="btn" type="button" disabled={!!busy} onClick={reset}>
            取消
          </button>
          <button
            className="btn primary"
            type="button"
            disabled={!!busy || (op === 'push' && typed !== branch)}
            onClick={() => run(op)}
          >
            确认{action.label}
          </button>
        </footer>
      )}
    </dialog>
  )
}
