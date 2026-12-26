import { start } from './core.mjs'
import * as tool from './tool.mjs'
import { access } from 'node:fs/promises'

const port = Number(process.env.PORT || 4313)
try {
  await access(new URL('../dist/index.html', import.meta.url))
} catch {
  console.error('请先执行 npm run build。')
  process.exit(1)
}
try {
  const service = await start({ port, tool, suite: process.env.DESK_SUITE === '1' && port === 4313 })
  console.log('ShellDesk  ' + service.origin)
  for (const signal of ['SIGINT', 'SIGTERM', 'disconnect']) {
    process.once(signal, async () => {
      await service.close()
      process.exit(0)
    })
  }
} catch (err) {
  console.error(err.code === 'EADDRINUSE' ? '本地端口已被占用，请指定其他 PORT。' : '本地服务启动失败，请检查端口或系统权限。')
  process.exit(1)
}
