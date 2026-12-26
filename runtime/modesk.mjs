// The public listener never forwards a browser URL, header or command line to
// the launcher. The random launcher capability exists only in this closure.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

import {endpoints as ports, validPort} from './ports.mjs'

const endpoints = new Map(Object.entries(ports))
const states = new Set(['stopped','ready','starting','unavailable'])
const idPattern = /^[0-9a-f]{32}$/
const tokenPattern = /^[0-9a-f]{64}$/

export function takeControl(env = process.env) {
  const {MODESK_CONTROL: address, MODESK_SECRET: secret} = env
  delete env.MODESK_CONTROL
  delete env.MODESK_SECRET
  if(!address && !secret) return null
  if(!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(address) ||
     Number(address.split(':').at(-1)) > 65535 || !tokenPattern.test(secret))
    throw Error('MoDesk 本机启动参数不完整。请重新运行启动器。')
  const assigned=new Map()
  return async (action, id, signal) => {
    const response = await fetch(address+'/'+action, {
      method: id ? 'POST':'GET',
      signal, redirect:'error', cache:'no-store',
      headers: {Authorization:'Bearer '+secret,'Content-Type':'application/json'},
      body: id ? JSON.stringify({id}):undefined
    })
    if(!response.ok) throw Error('服务尚未就绪')
    const data=await response.json()
    if(action==='status') {
      if(!Array.isArray(data.services)) throw Error('无效状态')
      return { services:Array.from(endpoints,([id,port])=>{
        const service=data.services.find(item=>item?.id===id && validPort(id,item.port))
        const state=service?.state
        // A running launcher assigns each port exactly once, before the first status request.
        if(!states.has(state) || (assigned.has(id) && assigned.get(id)!==service.port))
          return {id,port,state:'unavailable'}
        assigned.set(id,service.port)
        return {id,port:service.port,state}
      }) }
    }
    if(action==='stop' && data.stopped===true) return {stopped:true}
    if(action==='open' && assigned.has(id) && data.url==='http://127.0.0.1:'+assigned.get(id)+'/') return {url:data.url}
    throw Error('服务返回的地址不正确')
  }
}

export function createDeskRouter(control) {
  const key=randomBytes(32)
  const sign=value=>createHmac('sha256',key).update(value).digest('hex')
  return async function desk(req,res,origin) {
    const send=(status,body)=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin',
        'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"})
      res.end(JSON.stringify(body))
    }
    const denied=()=>send(403,{error:'请从当前工作台发起操作。'})
    if(req.headers['sec-fetch-site'] && req.headers['sec-fetch-site']!=='same-origin') return denied()
    const status=req.url==='/api/modesk/status' && req.method==='GET'
    if(!control) return status?send(200,{mode:'classroom',services:[]}):denied()
    const cookie='modesk_'+new URL(origin).port
    const field=req.headers.cookie?.split(';').map(v=>v.trim()).find(v=>v.startsWith(cookie+'='))
    let session=field?.slice(cookie.length+1)
    const abort=new AbortController()
    const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(12500)])
    res.once('close',()=>abort.abort())
    try {
      if(status){
        const {services}=await control('status',undefined,signal)
        if(!idPattern.test(session)) session=randomBytes(16).toString('hex')
        res.setHeader('Set-Cookie',cookie+'='+session+'; HttpOnly; SameSite=Strict; Path=/api/modesk/')
        return send(200,{mode:'full',token:sign(session),services})
      }
      const action=req.url==='/api/modesk/open'?'open':req.url==='/api/modesk/stop'?'stop':null
      if(!action || req.method!=='POST') return send(404,{error:'没有这个操作。'})
      const proof=req.headers['x-modesk-token']
      if(req.headers.origin!==origin || !idPattern.test(session) || !tokenPattern.test(proof) ||
        !timingSafeEqual(Buffer.from(proof),Buffer.from(sign(session)))) return denied()
      if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']||''))
        return send(415,{error:'请使用 JSON。'})
      const chunks=[]
      let size=0
      for await(const part of req.iterator({destroyOnReturn:false})){
        size+=part.length
        if(size>512) return send(413,{error:'请求过长。'})
        chunks.push(part)
      }
      let body
      try{body=JSON.parse(Buffer.concat(chunks))}catch{}
      if(!endpoints.has(body?.id) || Object.keys(body).length!==1)
        return send(400,{error:'请选择一个支持本机连接的工具。'})
      return send(200,await control(action,body.id,signal))
    }catch{
      if(!res.destroyed) return send(503,{error:'无法操作本机服务。请检查程序和端口占用，或运行 MoDesk -doctor。'})
    }
  }
}
