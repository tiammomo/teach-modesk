import type { Device } from './types'
export const time = (t: number, date = true) =>
  t
    ? new Date(t * 1000).toLocaleString('zh-CN', {
        ...(date ? { month: '2-digit', day: '2-digit' } : {}),
        hour: '2-digit',
        minute: '2-digit',
        ...(!date ? { second: '2-digit' } : {}),
        hour12: false,
      })
    : '—'
export const label = (d: Device) => d.name || `设备 ${d.mac.slice(-5)}`
export const statusNames = {
  self: '本机',
  reachable: '近期可达',
  stale: '缓存记录',
  record: '历史记录',
}
export const paths = {
  home: '网络概览',
  devices: '设备管理',
  topology: '网络拓扑',
  quality: '网络诊断',
  events: '事件记录',
  advisor: '诊断助手',
}
export function deviceIcon(d: Device) {
  const n = d.name || ''
  if (d.status === 'self') return ['laptop', 'teal']
  if (/手机|平板|phone|ipad|android/i.test(n)) return ['phone', 'blue']
  if (/打印|printer/i.test(n)) return ['print', 'teal']
  if (/电视|显示|电脑|笔记本|pc|tv|macbook/i.test(n)) return ['screen', 'blue']
  if (/NAS|服务|存储/i.test(n)) return ['server', 'teal']
  if (d.group === '智能家居') return ['wifi', 'rose']
  return ['box', d.known ? '' : 'amber']
}
export function graphPath(values: number[][]) {
  if (!values.length) return ''
  let line = `M${values[0][0]} ${values[0][1]}`
  for (let i = 1; i < values.length; i++) {
    const [x, y] = values[i],
      [x0, y0] = values[i - 1]
    const h = (x - x0) * 0.4
    line += ` C${x0 + h} ${y0} ${x - h} ${y} ${x} ${y}`
  }
  return line
}
export function elide(s: string, max: number) {
  let total = 0,
    text = ''
  for (const ch of String(s)) {
    total += ch.codePointAt(0)! > 255 ? 1.9 : 1
    if (total > max - 1) return text + '…'
    text += ch
  }
  return text
}
export const logKinds: Record<string, string> = {
  all: '全部事件',
  new: '新设备',
  edit: '资料变动',
  change: 'IP 变化',
  online: '上线',
  offline: '离线',
  node: '节点变化',
  alert: '带宽提醒',
  site: '工作区',
  import: '导入',
  test: '诊断',
}
export function age(t: number) {
  if (!t) return '—'
  const v = Math.max(0, nowSeconds() - t)
  if (v < 60) return '刚刚'
  if (v < 3600) return Math.floor(v / 60) + ' 分钟前'
  if (v < 86400) return Math.floor(v / 3600) + ' 小时前'
  return time(t)
}
export const pref = (k: string) => {
  try {
    return localStorage.getItem('ld8-' + k) || ''
  } catch {
    return ''
  }
}
export function setPref(k: string, v: string) {
  try {
    localStorage.setItem('ld8-' + k, v)
  } catch {}
}
export const kind = (v?: string) =>
  (
    ({
      wired: '有线',
      wifi: '无线',
      '2.4G': '2.4 GHz',
      '5G': '5 GHz',
      '6G': '6 GHz',
    }) as Record<string, string>
  )[v ?? ''] || '链路未知'
export const speedText = (x?: number | null) => (x != null && Number.isFinite(x) ? x.toFixed(2) : '—')
export const nowSeconds = () => Math.floor(Date.now() / 1000)
