import type { Device, Entry } from './types'
export function exportList(rows: Device[], demo: boolean) {
  const quote = (x: unknown) => {
    let s = String(x || '')
    if (/^[\s\u200b\ufeff]*[=+@\-＝＋＠－]/.test(s)) s = "'" + s
    return `"${s.replaceAll('"', '""')}"`
  }
  const csv = [
    '名称,MAC,IP,归属人,分组,备注',
    ...rows.map((d) => [d.name, d.mac, d.ip, d.owner, d.group, d.note].map(quote).join(',')),
  ].join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }))
  a.download = `LanDesk-${demo ? '示例' : '设备'}-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
export function auditExport(events: Entry[]) {
  const b = new Blob([JSON.stringify({ format: 'LanDesk-events-1', events: events }, null, 2)], {
    type: 'application/json',
  })
  const ref = URL.createObjectURL(b)
  const a = document.createElement('a')
  a.href = ref
  a.download = `LanDesk-events-${Date.now()}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(ref), 1000)
}
