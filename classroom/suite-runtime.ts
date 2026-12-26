import { computeSnapshot } from './compute-status.mjs'
import { useCallback, useEffect, useRef, useState } from 'react'

import { endpoints, validPort } from '../runtime/ports.mjs'
export type LocalId = keyof typeof endpoints
export type Operation = 'open' | 'stop'
export type ServiceState = 'ready' | 'stopped' | 'starting' | 'unavailable'
export type LocalService = { id: LocalId; port: number; state: ServiceState }
type Status = { token: string; services: LocalService[] }
export function isLocal(id: string): id is LocalId {
  return Object.hasOwn(endpoints, id)
}
export const targets = Object.keys(endpoints).filter(isLocal)
export const localHints: Record<LocalId, string> = {
  api: '调试真实 HTTP 请求。核对地址和认证信息后再发送。',
  data: '使用只读账户访问数据库。只向可信的数据库提供登录信息。',
  shell: '连接 SSH 主机前请独立核对主机指纹。关闭服务会中断现有会话。',
  lan: '仅管理获得授权的局域网和设备。请先核对设备及网络范围。',
  git: '打开本机 Git 仓库并核对提交、分支和工作区状态。',
  dock: '读取本机 Docker 容器和日志。请核实使用的 Docker 环境。',
  dev: '在本机浏览器运行开发工具。请先检查要导入和导出的内容。',
}
const options: RequestInit = { mode: 'same-origin', redirect: 'error', cache: 'no-store' }
const states: ServiceState[] = ['ready', 'stopped', 'starting', 'unavailable']

function parseStatus(data: any): Status | null {
  if (
    data?.mode !== 'full' ||
    typeof data.token !== 'string' ||
    !data.token ||
    !Array.isArray(data.services)
  )
    return null
  const services: LocalService[] = targets.map((id) => {
    const item = data.services.find(
      (s) => s?.id === id && validPort(id, s.port) && states.includes(s.state),
    )
    return { id, port: item?.port ?? endpoints[id], state: item?.state ?? 'unavailable' }
  })
  return { token: data.token, services }
}

export async function currentServices(signal: AbortSignal) {
  const response = await fetch('/api/modesk/status', {
    ...options,
    signal: AbortSignal.any([signal, AbortSignal.timeout(6500)]),
  })
  if (!response.ok) throw Error()
  return parseStatus(await response.json())
}

export function useLocalServices() {
  const [status, update] = useState<Status | null>(null)
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(false)
  const previous = useRef<AbortController | null>(null)
  const refresh = useCallback(async () => {
    previous.current?.abort()
    const request = new AbortController()
    previous.current = request
    setLoading(true)
    try {
      const data = await currentServices(request.signal)
      if (request.signal.aborted) return
      setFailed(false)
      update(data)
    } catch {
      if (request.signal.aborted) return
      // Lose all launch authority when a new status check fails.
      update(null)
      setFailed(true)
    } finally {
      if (!request.signal.aborted) setLoading(false)
    }
  }, [])
  useEffect(() => {
    // A classroom accessed remotely must never offer links to the student's own localhost.
    if (location.hostname !== '127.0.0.1' && location.hostname !== 'localhost') return
    void refresh()
    return () => previous.current?.abort()
  }, [refresh])
  return { status, refresh, failed, loading }
}

export async function operate(status: Status, id: LocalId, action: Operation, signal?: AbortSignal) {
  const service = status?.services.find((s) => s.id === id)
  if (!service || !isLocal(id) || service.state === 'unavailable' || service.state === 'starting')
    throw Error('请刷新本机服务状态。')
  const response = await fetch('/api/modesk/' + action, {
    ...options,
    method: 'POST',
    signal: signal ? AbortSignal.any([signal,AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
    headers: { 'Content-Type': 'application/json', 'X-MoDesk-Token': status.token },
    body: JSON.stringify({ id }),
  })
  const payload = await response.json()
  if (!response.ok)
    throw Error(
      typeof payload?.error === 'string' ? payload.error : '本机服务未能完成操作，请检查启动窗口。',
    )
  if (action === 'stop') {
    if (payload?.stopped !== true) throw Error('暂未确认服务已关闭，请刷新状态。')
    return null
  }
  // Only an exact origin from this build is ever used for navigation. Never
  // follow arbitrary URLs or extra paths, credentials, search or hash data.
  if (!validPort(id, service.port)) throw Error('本机端口无效，请刷新状态。')
  const target = 'http://127.0.0.1:' + service.port
  if (payload?.url !== target && payload?.url !== target + '/')
    throw Error('服务地址与预期不符，未打开页面。')
  return target + '/'
}

export async function checkCompute(signal: AbortSignal, recheck = false) {
  const response = await fetch('/accelerator/status', {
    ...options,
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    headers: { 'X-Desk-Lab': '1', ...(recheck ? { 'X-Desk-Recheck': '1' } : {}) },
  })
  if (!response.ok) throw Error()
  const data = await response.json()
  return computeSnapshot(data)
}
