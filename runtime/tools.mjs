import * as api from '../teach-apidesk/server/tool.mjs'
import * as data from '../teach-datadesk/server/tool.mjs'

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
        blocked('课堂版仅允许内置示例。请切回「本地示例」并使用 {{baseUrl}}/v1/orders。')
      }
      return api.handle(ctx)
    }
  }
  if (id === 'data') return {
    handle(ctx) {
      if (ctx.path === '/api/connect' && ctx.body.engine !== 'demo') blocked('课堂版仅连接内存示例库。')
      return data.handle(ctx)
    },
    dispose:data.dispose
  }
  return {handle(){ blocked('课堂版仅开放内置演示。') }}
}
