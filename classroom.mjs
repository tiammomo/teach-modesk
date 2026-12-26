import { createFileServer } from './runtime/assets.mjs'
import {offsets, endpoints} from './runtime/ports.mjs'
import {takeControl,createDeskRouter} from './runtime/modesk.mjs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { access } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createCompute } from './runtime/compute.mjs'
import { startFrame } from './runtime/frame.mjs'
import { tools, classroomTool } from './runtime/tools.mjs'

const types = {js:'text/javascript',css:'text/css',svg:'image/svg+xml',woff2:'font/woff2',html:'text/html',png:'image/png',webp:'image/webp'}
const toolIds=[...Object.keys(tools),'log','queue','cache','lan','gpu','vector','train','llm','vision','video','orbit']
const panels=new Set(toolIds.map(id=>'/panel/'+id+'/'))
const pages = new Set(['/', '/index.html', '/courses', '/courses/', '/bench/', '/ops/', ...panels,
  ...toolIds.flatMap(slug=>['/'+slug,'/'+slug+'/'])])
const classroom = new URL('./dist/',import.meta.url)
const frameDir = id => new URL('./teach-'+id+'desk/dist/',import.meta.url)
const lan = new URL('./teach-landesk/web/',import.meta.url)

export async function startClassroom(port=4310, control=null) {
  const desk=createDeskRouter(control)
  const managed=control?['api','data','shell'].flatMap(id=>offsets.map(offset=>'http://127.0.0.1:'+(endpoints[id]+offset))):[]
  const serveFile=createFileServer()
  if (!Number.isInteger(port) || port<0 || port>65535) throw new Error('端口应为 0 到 65535 的整数。')
  const ids=Object.keys(tools)
  for (const dir of [classroom,lan,...ids.map(frameDir)]) {
    try { await access(new URL('index.html',dir)) }
    catch { throw new Error('找不到工作台页面。源码版请先按 README 安装并构建，离线包请完整解压。') }
  }
  const server=createServer({requestTimeout:10000})
  const compute=createCompute()
  const frames={}
  let ready=false
  async function close() {
    ready=false
    compute.close()
    server.close()
    server.closeAllConnections()
    await Promise.all(Object.values(frames).map(f=>f.close()))
  }
  let origin,host,origins,listingBody
  async function route(req,res) {
    const fail=status=>{res.writeHead(status);res.end()}
    if (!ready) return fail(503)
    if (req.headers.host!==host || (req.headers.origin && req.headers.origin!==origin)) return fail(403)
    if (req.url.startsWith('/api/modesk/')) return desk(req,res,origin)
    if (req.url.startsWith('/accelerator/')) return compute.handle(req,res,origin)
    if (!['GET','HEAD'].includes(req.method)) return fail(405)
    if (!/^\/(?!\/)/.test(req.url)||req.url.includes('\\')) return fail(400)
    const path=new URL(req.url,origin).pathname
    const listing=path==='/classroom.json'
    const isLan=path.startsWith('/lan-demo/')
    const file=pages.has(path)?'index.html':isLan?path.slice(10):path.slice(1)
    const ext=file.split('.').pop()
    if (!listing && (!Object.hasOwn(types,ext) ||
        !(isLan ? /^[\w-]+\.(?:html|js|css|svg|woff2)$/.test(file) : /^(?:index\.html|icon\.svg|assets\/[\w.-]+)$/.test(file)))) return fail(404)
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Security-Policy',[
      "default-src 'self'","object-src 'none'","base-uri 'none'","form-action 'none'",
      (isLan||panels.has(path))?"frame-ancestors 'self'":"frame-ancestors 'none'",
      "frame-src 'self' "+Object.values(origins).concat(path==='/bench/'?managed:[]).join(' '),
      "style-src 'self' 'unsafe-inline'","img-src 'self' data: blob:","font-src 'self' data:","media-src 'self' blob: data:",
      isLan?"connect-src 'none'":"connect-src 'self'"
    ].join('; '))
    if (listing) {
      res.setHeader('Content-Type','application/json')
      return res.end(listingBody)
    }
    const mime=types[ext]+(['html','js','css'].includes(ext)?'; charset=utf-8':'')
    return serveFile(req,res,new URL(file,isLan?lan:classroom),mime)
  }
  server.on('request',(req,res)=>route(req,res).catch(e=>{
    if(!res.headersSent) res.writeHead(e.code==='ENOENT'?404:500)
    res.end()
  }))
  server.listen(port,'127.0.0.1')
  await once(server,'listening')
  host='127.0.0.1:'+server.address().port
  origin='http://'+host
  try {
    // A stable origin per desk keeps local examples and saved requests available after restart.
    // Port 0 is reserved for ephemeral test instances.
    const firstPort = 14311 + (((port - 4310) % 2000 + 2000) % 2000) * 8
    for (const [index,id] of ids.entries()) {
      frames[id]=await startFrame({app:tools[id],tool:classroomTool(id),parent:origin,
        dist:frameDir(id),serveFile,port:port===0 ? 0 : firstPort+index})
    }
    origins=Object.fromEntries(ids.map(id=>[id,frames[id].origin]))
    listingBody=JSON.stringify(origins)
    ready=true
    return {origin,close}
  } catch (error) { await close(); throw error }
}

if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [major,minor]=process.versions.node.split('.').map(Number)
    if(major<22 || (major===22 && minor<18)) throw Error('需要 Node.js 22.18 或更新版本。')
    const control=takeControl()
    const candidates=process.env.PORT ? [Number(process.env.PORT)] : [...offsets.map(n=>4310+n),0]
    let app
    for(const port of candidates){
      try {
        app=await startClassroom(port,control)
        break
      } catch(error) {
        if(!port || process.env.PORT || !['EADDRINUSE','EACCES'].includes(error.code) || error.port!==port)
          throw error
        console.warn('端口 '+port+' 不可用。将切换本机地址，原地址的浏览器存档保留在原处。')
      }
    }
    console.log('MoDesk  ' + app.origin + '/')
    console.log('请用浏览器打开上面的地址。退出前请保存工作。按 Ctrl+C 停止服务。')
    let closing=false
    const finish=()=>{
      if(closing) return
      closing=true
      if(control) process.stdin.destroy()
      void app.close()
    }
    if(control){
      process.stdin.once('end',finish)
      process.stdin.resume()
    }
    for(const signal of ['SIGINT','SIGTERM']) process.once(signal,finish)
  } catch(e) {
    console.error(e.code==='EADDRINUSE'?'端口 '+e.port+' 正在使用。请关闭旧实例或通过 PORT 环境变量更换端口。':e.message)
    process.exitCode=1
  }
}
