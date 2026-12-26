import React, { useLayoutEffect, useState, useRef } from 'react'
import { ArrowUpRight, Power, X, ShieldCheck } from 'lucide-react'
import { localHints, currentServices, operate, type Operation, type LocalService } from './suite-runtime'
import { byId } from './catalog.mjs'

const stateNames = { ready: '运行中', stopped: '未启动', starting: '启动中', unavailable: '当前不可用' }

export function ServiceControls({
  service,
  request,
}: {
  service: LocalService
  request: (action: Operation) => void
}) {
  const { id, state } = service
  const name = byId[id].name
  return (
    <div className="md-foot">
      <span className={'md-state ' + state}>{stateNames[state]}</span>
      {state === 'ready' && (
        <button className="md-stop" onClick={() => request('stop')} aria-label={'停止 ' + name}>
          <Power size={14} />
          停止
        </button>
      )}
      <button
        className="md-open"
        disabled={state === 'unavailable' || state === 'starting'}
        onClick={() => request('open')}
        aria-label={'打开本机 ' + name}
      >
        {state === 'ready' ? '进入工具' : '启动并打开'}
        <ArrowUpRight size={15} />
      </button>
    </div>
  )
}
interface Confirmation {
  action: Operation
  service: LocalService
  status: Parameters<typeof operate>[0]
  close: () => void
  opened: () => void
  finish: (message?: string) => void
}
export function ServiceDialog({ service, action, status, close, finish, opened }: Confirmation) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const [manual, setManual] = useState('')
  const { id, port } = service
  const stop = action === 'stop'
  const name = byId[id].name
  useLayoutEffect(() => {
    const modal = dialog.current
    modal.showModal()
    return () => modal.close()
  }, [])
  async function confirm() {
    if (busy || error || manual) return
    setBusy(true)
    let tab: Window | null = null
    if (!stop) {
      try {
        tab = window.open('about:blank', '_blank')
        if (tab) tab.opener = null
      } catch {
        // Some embedded browsers throw instead of returning null when they
        // block popups. Keep the explicit, validated link available below.
        tab = null
      }
    }
    try {
      const url = await operate(status, id, action)
      if (!url) return finish(name + ' 已停止')
      opened()
      if (!tab || tab.closed) {
        setManual(url)
        return
      }
      tab.location.replace(url)
      finish()
    } catch (e) {
      tab?.close()
      fail(
        e instanceof TypeError || e instanceof SyntaxError || e instanceof DOMException
          ? '无法确认操作结果，请关闭对话框并检查本机状态。'
          : e.message,
      )
    } finally {
      setBusy(false)
    }
  }
  function dismiss() {
    if (!busy) error || manual ? finish() : close()
  }
  return (
    <dialog
      ref={dialog}
      className="md-confirm"
      aria-labelledby="service-title"
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
    >
      <div className="md-modal-title">
        <h2 id="service-title">
          {stop ? '停止' : '打开'}本机 {name}
        </h2>
        <button aria-label="关闭确认窗口" className="md-square" disabled={busy} onClick={dismiss}>
          <X size={19} />
        </button>
      </div>
      <div className="md-confirm-body">
        <div>
          <ShieldCheck size={17} />
          独立服务 · 127.0.0.1:{port}
        </div>
        <p>
          {stop
            ? '停止服务会中断使用这个工具的其他标签页。请先保存工作。'
            : '将进入本机开发环境，可以使用真实数据。' + localHints[id]}
        </p>
        {manual && <p role="status">新标签页未打开，请手动进入已启动的本机服务。</p>}
        {error && (
          <p role="alert" className="md-error">
            {error}
          </p>
        )}
      </div>
      <div className="md-dialog-actions">
        <button className="md-light" disabled={busy} onClick={dismiss}>
          {error || manual ? '关闭' : '取消'}
        </button>
        {manual ? (
          <a
            className="md-primary"
            href={manual}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => finish()}
          >
            打开 {name}
            <ArrowUpRight size={15} />
          </a>
        ) : (
          !error && (
            <button className="md-primary" disabled={busy} onClick={confirm}>
              {busy ? '处理中…' : stop ? '确认停止' : '确认打开'}
            </button>
          )
        )}
      </div>
    </dialog>
  )
}

export function StopSelection({
  services,
  status,
  close,
  finish,
}: Omit<Confirmation, 'action' | 'service' | 'opened'> & { services: LocalService[] }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [checked, select] = useState<string[]>([])
  const [busy, wait] = useState(false)
  const [warning, report] = useState('')
  useLayoutEffect(() => {
    const modal = dialog.current
    modal.showModal()
    return () => modal.close()
  }, [])
  async function stop() {
    if (!checked.length || busy || warning) return
    wait(true)
    try {
      const fresh = await currentServices(AbortSignal.timeout(7000))
      const chosen = services.filter((s) => checked.includes(s.id))
      if (
        !fresh ||
        fresh.token !== status.token ||
        !chosen.every((s) =>
          fresh.services.some((item) => item.id === s.id && item.port === s.port && item.state === 'ready'),
        )
      ) {
        report('所选服务或启动会话已经改变。本次没有发出停止请求，请关闭后重新选择。')
        return
      }
      const result = await Promise.allSettled(chosen.map((s) => operate(fresh, s.id, 'stop')))
      const failed = chosen.filter((_, i) => result[i].status === 'rejected')
      if (failed.length)
        report(
          '已确认停止 ' +
            (chosen.length - failed.length) +
            ' 项。以下服务未能确认停止，请关闭后检查状态。' +
            failed.map((s) => byId[s.id].name).join('、'),
        )
      else finish('已停止 ' + chosen.length + ' 个本机服务')
    } catch {
      report('暂时无法核对启动会话，没有发出停止请求。')
    } finally {
      wait(false)
    }
  }
  function dismiss() {
    if (!busy) warning ? finish() : close()
  }
  return (
    <dialog
      className="md-confirm"
      ref={dialog}
      aria-labelledby="stop-selection"
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
    >
      <div className="md-modal-title">
        <h2 id="stop-selection">选择要停止的服务</h2>
        <button className="md-square" aria-label="关闭确认窗口" onClick={dismiss} disabled={busy}>
          <X size={18} />
        </button>
      </div>
      <div className="md-confirm-body">
        <strong>正在运行的全部服务</strong>
        <p>停止服务会断开相关标签页和终端会话。请先保存工作，再勾选要停止的工具。</p>
        {services.map((s) => (
          <label key={s.id} className="md-running">
            <input
              type="checkbox"
              aria-label={byId[s.id].name}
              disabled={busy || !!warning}
              checked={checked.includes(s.id)}
              onChange={(e) =>
                select(e.target.checked ? [...checked, s.id] : checked.filter((id) => id !== s.id))
              }
            />
            {byId[s.id].name}
            <code>127.0.0.1:{s.port}</code>
          </label>
        ))}
        {warning && (
          <p className="md-error" role="alert">
            {warning}
          </p>
        )}
      </div>
      <div className="md-dialog-actions">
        <button className="md-light" onClick={dismiss} disabled={busy}>
          {warning ? '关闭' : '取消'}
        </button>
        {!warning && (
          <button className="md-primary" disabled={busy || checked.length === 0} onClick={stop}>
            {busy ? '处理中…' : '确认停止 ' + checked.length + ' 项'}
          </button>
        )}
      </div>
    </dialog>
  )
}
