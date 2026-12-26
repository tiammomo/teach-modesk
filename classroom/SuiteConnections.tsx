import React, { useEffect, useLayoutEffect, useState, useRef } from 'react'
import { ArrowUpRight, RefreshCw, Power, X, ShieldCheck, MonitorCheck } from 'lucide-react'
import { checkCompute, localHints, operate, type Operation, type LocalService } from './suite-runtime'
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
  finish: (message?: string) => void
}
export function ServiceDialog({ service, action, status, close, finish }: Confirmation) {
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

export function ComputeStatus() {
  const controller = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [info, show] = useState('')
  useEffect(() => () => controller.current?.abort(), [])
  async function detect() {
    if (busy) return
    const request = new AbortController()
    controller.current = request
    setBusy(true)
    try {
      const { ready, cuda } = await checkCompute(request.signal)
      show(
        !ready
          ? '当前缺少 Python 或 NumPy。请按实训指南执行 npm run setup:compute，重启后再检测。'
          : cuda
            ? 'Python、NumPy 和 CUDA 可用，可在实验里切换 CPU 与 GPU。'
            : 'Python 与 NumPy 可用。当前使用 CPU，基础实验无需独立显卡。',
      )
    } catch {
      if (!request.signal.aborted) show('尚未检测到计算服务。请确认已启动本机实训室。')
    } finally {
      if (!request.signal.aborted) setBusy(false)
    }
  }
  return (
    <section className="md-environment" aria-label="计算环境">
      <MonitorCheck size={19} />
      <div>
        <strong>本机计算环境</strong>
        <p>图像和视频基础实验可在浏览器内运行。其余五项需要 Python 与 NumPy，支持 CPU 模式。</p>
        <p role="status">{busy ? '正在检测本机环境…' : info}</p>
      </div>
      <button className="md-light" disabled={busy} onClick={detect}>
        <RefreshCw size={14} />
        {info ? '重新检测' : '检测计算环境'}
      </button>
    </section>
  )
}
