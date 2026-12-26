export function parseReadings(value: string) {
  const raw = value.trim()
  if (!raw || raw.length > 262144) throw Error('请粘贴不超过 256 KiB 的快照')
  if (raw.startsWith('[')) {
    const rows = JSON.parse(raw)
    if (!Array.isArray(rows)) throw Error('请选择数组形式的快照')
    return rows
  }
  const lines = raw
    .replaceAll('\r', '')
    .split('\n')
    .filter((s) => s.trim())
  const columns = lines
    .shift()!
    .split('\t')
    .map((s) => s.trim())
  const names = new Map(
    Object.entries({
      名称: 'name',
      设备名称: 'name',
      MAC: 'mac',
      MAC地址: 'mac',
      IP: 'ip',
      IP地址: 'ip',
      节点: 'node',
      接入节点: 'node',
      连接: 'link',
      接入方式: 'link',
      在线: 'online',
      状态: 'online',
      下载Mbps: 'downMbps',
      上传Mbps: 'upMbps',
    }),
  )
  const keys = columns.map((k) => names.get(k) || k)
  if (
    !keys.includes('mac') ||
    new Set(keys).size !== keys.length ||
    keys.some((k) => !['name', 'ip', 'mac', 'online', 'link', 'node', 'downMbps', 'upMbps'].includes(k))
  )
    throw Error('请按照下方列名使用制表符分隔，或使用 JSON 数组')
  return lines.map((line, i) => {
    const parts = line.split('\t')
    if (parts.length > keys.length) throw Error(`第 ${i + 2} 行比表头多出字段`)
    return Object.fromEntries(
      keys.map((k, j) => {
        const v = parts[j]?.trim() || ''
        if (['downMbps', 'upMbps'].includes(k)) {
          if (!v || v === '—') return [k, null]
          else if (!/^\d+(?:\.\d+)?$/.test(v)) throw Error(`第 ${i + 2} 行的速率须为非负数字，单位 Mbps`)
          else return [k, Number(v)]
        }
        if (k === 'online') {
          const t = new Map([
            ['在线', true],
            ['离线', false],
            ['true', true],
            ['false', false],
            ['1', true],
            ['0', false],
            ['', null],
            ['未知', null],
          ])
          if (!t.has(v)) throw Error('在线状态只接受 在线、离线、未知 或留空')
          return [k, t.get(v)]
        }
        if (k === 'link')
          return [
            k,
            new Map([
              ['有线', 'wired'],
              ['无线', 'wifi'],
              ['Wi-Fi', 'wifi'],
            ]).get(v) || v,
          ]
        return [k, v]
      }),
    )
  })
}
