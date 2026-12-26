import { readonly, ref } from 'vue'

const meta = name => document.querySelector('meta[name="' + name + '"]')
export const appName = meta('desk-app').content
export const suite = meta('desk-suite').content === 'on'
// A fixed local lesson only. Never pass URL data to a request, query or session.
export const orderExample = suite && location.hash === '#example-order'
let token = meta('desk-token').content

const state = ref('checking')
const lastCheck = ref('')
export const serviceState = readonly(state)
export const checkedAt = readonly(lastCheck)

function record(next) {
  state.value = next
  lastCheck.value = new Date().toLocaleTimeString('zh-CN', { hour12: false })
}

export async function api(path, data = {}, { signal } = {}) {
  const proof = token
  let res, result
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Desk-Token': proof },
      body: JSON.stringify(data),
      mode: 'same-origin', redirect: 'error', signal
    })
    result = await res.json()
  } catch (error) {
    if (signal?.aborted) throw error
    if (proof === token) record('offline')
    throw new Error('无法访问本地工作台。请确认服务已启动，在底栏检查连接。')
  }
  if (proof === token) {
    if (res.status === 403) record('expired')
    else if (path === '/api/desk/status') record(res.ok && result?.app === appName ? 'online' : 'offline')
    else if (res.ok) record('online')
  }
  if (!res.ok) throw Object.assign(new Error(result.error || '本地服务暂不可用。'), { status: res.status })
  return result
}

let pending
export function checkService(renew = false) {
  if (pending) return pending
  pending = probe(renew).finally(() => { pending = undefined })
  return pending
}

async function probe(renew) {
  const signal = AbortSignal.timeout(4000)
  try {
    // Renew only on an explicit click. Do not replay a request or replace the editor.
    if (renew) {
      const res = await fetch('/', { mode:'same-origin', cache:'no-store', redirect:'error', signal })
      const html = await res.text()
      const app = html.match(/<meta name="desk-app" content="([a-zA-Z]+)">/)?.[1]
      const value = html.match(/<meta name="desk-token" content="([a-f0-9]{64})">/)?.[1]
      if (!res.ok || app !== appName || !value) throw new Error()
      token = value
      meta('desk-token').content = value
    }
    await api('/api/desk/status', {}, { signal })
  } catch (err) {
    if (err.status !== 403) record('offline')
  }
  return state.value
}

export function socket(path) {
  const ws = new WebSocket('ws://' + location.host + path, 'desk.' + token)
  ws.addEventListener('error', () => checkService(), { once: true })
  return ws
}

export function notify(message, type = 'success') {
  window.dispatchEvent(new CustomEvent('desk-notice', { detail: { message, type } }))
}

export function closeSidebar() {
  window.dispatchEvent(new Event('desk-dismiss-sidebar'))
}
