// The classroom server owns the only HTTP listener. Each experiment runs in a
// disposable process, with one compute slot shared by the six Python desks.
import {execFile} from 'node:child_process'
import {createInterface} from 'node:readline'
import {existsSync} from 'node:fs'
import {cpus, freemem, totalmem} from 'node:os'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'

const exec = promisify(execFile)
const worker = fileURLToPath(new URL('../accelerator/worker.py',import.meta.url))
const windows = process.platform === 'win32'
const local = fileURLToPath(new URL(windows ? '../.venv/Scripts/python.exe' : '../.venv/bin/python',import.meta.url))
const bundled = fileURLToPath(new URL(windows ? './python/python.exe' : './python/bin/python3',import.meta.url))
export const interpreter = () => process.env.DESK_PYTHON || (existsSync(bundled) ? bundled : existsSync(local) ? local : windows ? 'python' : 'python3')
const env = () => ({...process.env, OPENBLAS_NUM_THREADS:'4', MKL_NUM_THREADS:'4', OMP_NUM_THREADS:'4'})
const engines = new Set(['gpu','vector','train','llm','orbit','video'])
const bodyLimit = 8 * 1024 ** 2
const setup = '请在项目目录执行 npm run setup:compute，完成后重新检测环境。'
const fields = 'name,driver_version,memory.total,memory.used,memory.free,utilization.gpu,power.draw,power.limit,temperature.gpu,clocks.current.graphics'
const cpu = {name:cpus()[0]?.model?.trim() || 'CPU', threads:cpus().length}
const numeric = text => Number.isFinite(parseFloat(text)) ? parseFloat(text) : null

export function parseMetrics(row) {
  const [name,driver,...values]=row.trim().split(/,\s*/)
  if (!name || !driver || values.length!==8) return null
  const [total,used,free,util,power,limit,temperature,clock]=values.map(numeric)
  return {name,driver,total,used,free,util,power,limit,temperature,clock}
}
async function metrics() {
  if(process.env.DESK_CPU_ONLY==='1') return null
  try {
    const {stdout} = await exec('nvidia-smi',['-i','0','--query-gpu='+fields,'--format=csv,noheader,nounits'],
      {windowsHide:true,timeout:3000,maxBuffer:4096})
    return parseMetrics(stdout)
  } catch { return null }
}
async function environment() {
  try {
    const {stdout}=await exec(interpreter(),['-I','-B',worker,'--status'],
      {env:env(),windowsHide:true,timeout:10000,maxBuffer:4096})
    return JSON.parse(stdout)
  } catch { return {python:null,numpy:null,cuda:false} }
}
function cached(fn,ms) {
  let pending, expires=0
  return () => {
    if (!pending || Date.now()>expires) {
      expires=Infinity
      pending=fn().finally(()=>{expires=Date.now()+ms})
    }
    return pending
  }
}

function send(res, status, data) {
  if (res.destroyed || res.writableEnded) return
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin',
    'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"})
  res.end(JSON.stringify(data))
}

function execute(job, callback) {
  const child=execFile(interpreter(),['-I','-B',worker],
    {windowsHide:true,env:{...env(),DESK_REPORT_PROGRESS:job.id==='train'?'1':'0'},timeout:90000,killSignal:'SIGKILL',maxBuffer:16*1024**2},
    (err,stdout,stderr)=>{
      if (process.env.DESK_DEBUG==='1' && stderr) console.error(stderr.slice(-1500))
      if (err) return callback(err.code==='ENOENT' ? 503 : err.killed ? 504 : 500, {
        error:err.code==='ENOENT' ? setup : err.killed ? '计算超时或结果过大，请缩小规模重试。' : '计算进程退出，请检查本机环境。'
      })
      try {
        const out=JSON.parse(stdout)
        callback(out.error ? 400 : 200,out)
      } catch { callback(500,{error:'计算结果无法读取，请重新运行。'}) }
    })
  if (job.id==='train' && job.token) {
    const updates=createInterface({input:child.stderr})
    updates.on('line',line=>{
      if (!line.startsWith('desk-progress ') || line.length>4096) return
      try {
        const {history,epochs}=JSON.parse(line.slice('desk-progress '.length))
        if (Array.isArray(history) && history.length<=25 && Number.isInteger(epochs)) {
          job.progress={history,epochs}
        }
      } catch { /* Diagnostics and incomplete lines are never sent to the page. */ }
    })
  }
  child.stdin.on('error',()=>{}) // execFile reports process startup/exit failure.
  child.stdin.end(job.body)
  return child
}

export function createCompute() {
  const readGPU=cached(metrics,500)
  const readEnv=cached(environment,5000)
  let running=null, closed=false
  const queue=[], history=[]
  function record(job,state) {
    const now=Date.now()
    const started=job.start ?? now
    history.unshift({id:job.id,device:job.device,at:started,ms:Math.max(0,now-started),
      waitMs:Math.max(0,started-job.created),state})
    if(history.length>20) history.pop()
  }
  function next() {
    if (running || closed) return
    const job=queue.shift()
    if (!job) return
    if (job.res.destroyed) return next()
    running=job
    job.start=Date.now()
    const waitMs=job.start-job.created
    job.child=execute(job,(status,out)=>{
      const ms=Date.now()-job.start
      record(job,job.cancelled?'cancelled':status===200?'done':'error')
      running=null
      if (!job.cancelled) send(job.res,status,{...out,ms,waitMs})
      next()
    })
  }
  async function handle(req,res,origin) {
    const fail=(code,error)=>send(res,code,{error})
    if (closed) return fail(503,'计算服务已停止。')
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin) || req.headers.host!==new URL(origin).host ||
        req.socket.remoteAddress!=='127.0.0.1' || (req.headers.origin && req.headers.origin!==origin) ||
        req.headers['x-desk-lab']!=='1') return fail(403,'请从本机实训室进入。')
    if (req.url==='/accelerator/status') {
      if (req.method!=='GET') return fail(405,'只支持读取设备信息。')
      const [info,gpu]=await Promise.all([readEnv(),readGPU()])
      const active=running && {id:running.id,device:running.device,ms:Date.now()-running.start}
      const token=req.headers['x-desk-job']
      const position=token ? queue.findIndex(job=>job.token===token) : -1
      const mine=position>=0 ? {state:'waiting',position:position+1,ms:Math.max(0,Date.now()-queue[position].created)}
        : token && token===running?.token ? {state:'running',ms:active.ms} : null
      if (mine?.state==='running') active.progress=running.progress
      return send(res,200,{...info,mine,ready:!!info.numpy,asr:!!(process.env.DESK_ASR_PORT && process.env.DESK_ASR_MODEL),gpu,
        cpu:{...cpu,free:freemem(),total:totalmem()},at:Date.now(),active,waiting:queue.length,history})
    }
    if (req.url!=='/accelerator/run') return fail(404,'没有这个实验接口。')
    if (req.method!=='POST') return fail(405,'请提交实验参数。')
    if (req.headers.origin!==origin) return fail(403,'只允许本机页面提交实验。')
    if (req.headers['content-type']?.split(';')[0]!=='application/json') return fail(415,'需要 JSON 参数。')
    if (Number(req.headers['content-length'])>bodyLimit) return fail(413,'请求超过 8 MiB。')
    const chunks=[]
    let bytes=0
    for await (const chunk of req.iterator({destroyOnReturn:false})) {
      bytes+=chunk.length
      if (bytes>bodyLimit) return fail(413,'请求超过 8 MiB。')
      chunks.push(chunk)
    }
    const body=Buffer.concat(chunks)
    let input
    try { input=JSON.parse(body) } catch { return fail(400,'JSON 格式有误。') }
    if (!engines.has(input?.id) || !['cpu','cuda'].includes(input.device) ||
        !input.params || typeof input.params!=='object' || Array.isArray(input.params))
      return fail(400,'请检查工作台和设备选择。')
    const info=await readEnv()
    if (!info.numpy) return fail(503,setup)
    if (input.device==='cuda' && !info.cuda) return fail(400,'当前无法使用 CUDA，请选择 CPU。')
    if (res.destroyed || closed) return
    if (queue.length>=3) return fail(429,'实验队列已满，请稍后重试。')
    const token=req.headers['x-desk-job']
    if(token && (running?.token===token || queue.some(job=>job.token===token)))
      return fail(409,'任务编号已在使用，请勿重复提交。')
    const job={res,body,token,id:input.id,device:input.device,created:Date.now()}
    res.once('close',()=>{
      if (res.writableEnded) return
      if (running===job) {
        job.cancelled=true
        job.child.kill('SIGKILL')
      } else {
        const index=queue.indexOf(job)
        if(index>=0) {
          queue.splice(index,1)
          record(job,'cancelled')
        }
      }
    })
    queue.push(job)
    next()
  }
  function close() {
    closed=true
    for(const job of queue.splice(0)) send(job.res,503,{error:'计算服务已停止。'})
    if(running) {
      running.cancelled=true
      send(running.res,503,{error:'计算已停止。'})
      running.child.kill('SIGKILL')
    }
  }
  return {handle,close}
}

export function labDevServer() {
  return {name:'desk-lab-local',configureServer(server){
    const compute=createCompute()
    server.httpServer?.once('close',compute.close)
    server.middlewares.use((req,res,next)=>{
      if(req.url==='/api/modesk/status' && req.method==='GET')
        return send(res,200,{mode:'classroom',services:[]})
      if(req.url.startsWith('/api/modesk/'))
        return send(res,403,{error:'开发预览仅提供课堂演示。'})
      if(!['/accelerator/status','/accelerator/run'].includes(req.url)) return next()
      const origin='http://127.0.0.1:'+req.socket.localPort
      compute.handle(req,res,origin).catch(()=>send(res,500,{error:'本地计算请求中断。'}))
    })
  }}
}
