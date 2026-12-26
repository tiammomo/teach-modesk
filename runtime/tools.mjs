import * as api from '../teach-apidesk/server/tool.mjs'
import { createDataTool } from '../teach-datadesk/server/tool.mjs'

export const tools = { api:'ApiDesk', data:'DataDesk', shell:'ShellDesk', git:'GitDesk', dock:'DockDesk', dev:'DevDesk' }

function blocked(message) {
  throw Object.assign(new Error(message), {status:400})
}

// Only the demo HTTP service and the in-memory SQL engine need a server.
// No Docker socket, SSH gateway, Git command or LAN device adapter is loaded.
export function classroomTool(id) {
  if (id === 'api') return {
    demo:api.demo,
    handle(ctx) {
      if (ctx.path !== '/api/send') return
      if (!URL.canParse(ctx.body.url)) blocked('请检查请求地址。')
      const url = new URL(ctx.body.url)
      if (url.origin !== ctx.origin || !url.pathname.startsWith('/demo/')) {
        blocked('示例环境只允许访问内置接口。发送外部请求请在完整版工作台打开本机 ApiDesk。')
      }
      return api.handle(ctx)
    }
  }
  if (id === 'data') {
    const data = createDataTool()
    return {
      handle(ctx) {
        if (ctx.path === '/api/connect' && ctx.body.engine !== 'demo') blocked('示例环境只连接内存数据库。')
        return data.handle(ctx)
      },
      dispose: data.dispose,
    }
  }
  return {handle(){ blocked('请从完整版工作台启动本机服务。') }}
}
