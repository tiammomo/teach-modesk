import { currentServices } from './suite-runtime'

export async function hasLocal(signal?: AbortSignal) {
  try {
    return !!(await currentServices(signal ?? AbortSignal.timeout(6500)))
  } catch {
    return false
  }
}

export type QueryKind = 'cache' | 'queue' | 'kube' | 'loki' | 'events' | 'team' | 'access'
export async function queryLocal<T = any>(
  kind: QueryKind,
  payload: object,
  signal?: AbortSignal,
): Promise<T> {
  const timeout = AbortSignal.timeout(16000)
  const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout
  const state = await currentServices(deadline).catch(() => null)
  deadline.throwIfAborted()
  if (!state) throw new Error('请从 MoDesk 完整版打开，检查本机启动器是否正在运行。')
  const result = await fetch('/api/modesk/query/' + kind, {
    method: 'POST',
    mode: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-MoDesk-Token': state.token },
    body: JSON.stringify(payload),
    signal: deadline,
  })
  const data = await result.json()
  if (!result.ok) throw new Error(data?.error || '本机服务暂时不可用。')
  return data
}
