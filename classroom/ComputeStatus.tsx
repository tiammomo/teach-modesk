import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Download, MonitorCheck, RefreshCw, Activity } from 'lucide-react'
import { byId } from './catalog.mjs'
import { checkCompute } from './suite-runtime'
import { duration } from './compute-status.mjs'

type Snapshot = Awaited<ReturnType<typeof checkCompute>>
const names = { done: '完成', cancelled: '已取消', error: '失败' }
const gib = (n) => (n / 1073741824).toFixed(1)

function download(rows: Snapshot['history']) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify({ format: 'modesk-timings-1', tasks: rows }, null, 2)], {
      type: 'application/json',
    }),
  )
  const link = document.createElement('a')
  link.download = 'modesk-timings.json'
  link.href = url
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export default function ComputeStatus() {
  const [data, show] = useState<Snapshot | null>(null)
  const previous = useRef<AbortController | null>(null)
  const [busy, wait] = useState(false)
  const [watch, monitor] = useState(false)
  const [error, fail] = useState(false)
  const refresh = useCallback(async (manual = true) => {
    if (previous.current && !manual) return
    previous.current?.abort()
    const request = new AbortController()
    previous.current = request
    if (manual) wait(true)
    try {
      const snapshot = await checkCompute(request.signal, manual)
      if (!request.signal.aborted) {
        show(snapshot)
        fail(false)
      }
    } catch {
      if (!request.signal.aborted) {
        fail(true)
        monitor(false)
        show(null)
      }
    } finally {
      if (!request.signal.aborted) wait(false)
      if (previous.current === request) previous.current = null
    }
  }, [])
  useEffect(() => () => previous.current?.abort(), [])
  useEffect(() => {
    if (!watch) return
    const check = () => {
      if (!document.hidden) void refresh(false)
    }
    const timer = setInterval(check, 3000)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [watch, refresh])
  const message = busy
    ? '正在检测本机环境…'
    : error
      ? '尚未检测到计算服务。请确认已启动本机实训室。'
      : !data
        ? ''
        : !data.ready
          ? '当前缺少 Python 或 NumPy。请按实训指南执行 npm run setup:compute，重启后再检测。'
          : data.cuda
            ? 'Python、NumPy 和 CUDA 可用，可在实验里切换 CPU 与 GPU。'
            : 'Python 与 NumPy 可用。当前使用 CPU，基础实验无需独立显卡。'
  const jobs = data?.history ?? []
  return (
    <section className="md-environment md-compute" aria-label="计算环境">
      <MonitorCheck size={19} />
      <div>
        <strong>本机计算环境</strong>
        <p>图像和视频基础实验可在浏览器内运行。其余五项需要 Python 与 NumPy，支持 CPU 模式。</p>
        <p role="status">{message}</p>
      </div>
      <button className="md-light" disabled={busy} onClick={() => refresh()}>
        <RefreshCw size={14} />
        {data || error ? '重新检测' : '检测计算环境'}
      </button>
      {data && (
        <div className="md-monitor">
          <div className="md-meters">
            <div>
              处理器<strong>{data.threads ? data.threads + ' 线程' : '未检测到'}</strong>
            </div>
            <div>
              可用内存
              <strong>
                {data.ram ? gib(data.ram.free) + ' / ' + gib(data.ram.total) + ' GiB' : '未知'}
              </strong>
            </div>
            <div>
              Python / NumPy
              <strong>
                {data.python || '—'} / {data.numpy || '—'}
              </strong>
            </div>
            <div>
              计算设备<strong>{data.ready ? (data.cuda ? 'CPU · CUDA' : 'CPU') : '浏览器'}</strong>
            </div>
          </div>
          <div className="md-slots">
            <Activity size={16} />
            {data.active
              ? byId[data.active.id].name + ' · ' + data.active.device.toUpperCase() + ' 执行中'
              : '计算槽空闲'}
            <span>{data.waiting} 项排队</span>
            <label>
              <input type="checkbox" checked={watch} onChange={(e) => monitor(e.target.checked)} />每 3
              秒刷新
            </label>
          </div>
          {jobs.length > 0 && (
            <details>
              <summary>本次启动的最近任务 · {jobs.length} 项</summary>
              <div className="md-timings">
                <table aria-label="计算任务耗时">
                  <thead>
                    <tr>
                      {['工具', '时间', '设备', '排队', '执行', '状态'].map((label) => (
                        <th key={label}>{label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {jobs.map((job, i) => (
                      <tr key={job.at + '-' + i}>
                        <td>
                          <a href={'/' + job.id + '/'}>{byId[job.id].name}</a>
                        </td>
                        <td>{new Date(job.at).toLocaleTimeString('zh-CN', { hour12: false })}</td>
                        <td>{job.device.toUpperCase()}</td>
                        <td>{duration(job.waitMs)}</td>
                        <td>{duration(job.ms)}</td>
                        <td>{names[job.state]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="md-slots">
                <p>最多保留 20 项，只导出任务类型、设备类型、状态与耗时记录。</p>
                <button className="md-light" onClick={() => download(jobs)}>
                  <Download size={15} />
                  导出耗时
                </button>
              </div>
            </details>
          )}
        </div>
      )}
    </section>
  )
}
