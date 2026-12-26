import { joinPath } from './ssh-files.js'

export const accessLog = [
  { route: '/demo/v1/health', status: 200, ms: 2 },
  { route: '/demo/v1/orders/MO20261208108', status: 200, ms: 12 },
  { route: '/demo/v1/orders/unknown', status: 404, ms: 3 },
]

const home = '/home/demo'
const files = {
  '/': ['home'],
  '/home': ['demo'],
  [home]: ['apps', 'backups', 'logs', 'README.md', '.profile'],
  [home + '/apps']: ['web', 'api'],
  [home + '/apps/web']: [],
  [home + '/apps/api']: [],
  [home + '/backups']: [],
  [home + '/logs']: ['access.log', 'orders.log', 'health.log'],
  [home + '/README.md']: '# ShellDesk\n\n欢迎来到演示环境。\n打开 logs/access.log，查找返回 404 的订单请求。\n在 orders.log 中按订单编号核对处理结果。\n',
  [home + '/.profile']: '# ShellDesk · 本地模拟环境\nLANG=zh_CN.UTF-8\n',
  [home + '/logs/access.log']: accessLog.map(({ route, status, ms }) =>
    'GET ' + route + ' ' + status + ' ' + ms + 'ms\n').join(''),
  [home + '/logs/orders.log']: [
    '09:21:04  INFO   查询订单 MO20261208108',
    '09:21:04  OK     命中 1 条记录 · 12 ms',
    '09:21:18  INFO   查询订单 unknown',
    '09:21:18  WARN   未找到订单 · HTTP 404',
  ].join('\n') + '\n',
  [home + '/logs/health.log']: '09:20:01  GET /demo/v1/health 200 2ms\n',
}

export function demoFiles({ action, path }) {
  if (path === '.') path = home
  const item = files[path]
  if (action === 'list' && Array.isArray(item)) {
    const entries = item.map((name, i) => {
      const content = files[joinPath(path, name)]
      const dir = Array.isArray(content)
      return { name, kind: dir ? 'dir' : 'file', size: dir ? null : new Blob([content]).size,
        modified: new Date(2026, 11, 8, 9, 21 - i, 18).getTime() / 1000 }
    })
    return { path, entries }
  }
  if (action === 'list' || typeof item !== 'string') return { error: '演示目录中未找到此路径。' }
  const bytes = new TextEncoder().encode(item)
  if (action === 'download') return { data: btoa(String.fromCharCode(...bytes)) }
  return { text: item, size: bytes.byteLength }
}
