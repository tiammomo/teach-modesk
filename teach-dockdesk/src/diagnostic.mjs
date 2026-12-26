import { states } from './docker.mjs'

export const healthLabels = { none:'未配置', starting:'检查中', healthy:'健康', unhealthy:'不健康' }
export const policies = { no:'不重启', always:'始终重启', 'unless-stopped':'除非手动停止', 'on-failure':'失败时重启' }
export const scopes = { all:'所有接口', loopback:'本机回环', specific:'指定地址', internal:'未发布' }

export function diagnose(d) {
  const findings = []
  const add = (level, message) => findings.push({level,message})
  if (d.oom) {
    add('error','引擎记录了内存不足终止。请核对内存限额与进程峰值。')
  }
  if (d.exit !== null && d.exit !== 0) {
    if (d.exit === 137 && !d.oom) {
      add('error','退出码 137 可能来自强制终止。引擎未标记内存不足，请核对停止超时和外部操作。')
    } else {
      add('error','进程以非零状态退出。请检查退出前的业务错误与依赖服务。')
    }
  } else if (d.state==='exited') {
    add('info','进程正常退出。若应持续提供服务，请核对启动方式与重启策略。')
  }
  if (d.state==='restarting') add('warn','容器正在重启。稍后重新读取，观察重启计数是否继续增加。')
  if (d.state==='dead') add('error','容器已失效，请核对 Docker 引擎状态。')
  if (d.state==='paused') add('info','进程已暂停，服务请求可能无法及时返回。')
  if (d.state==='created') add('info','容器已创建但尚未启动。')
  if (d.state==='removing') add('info','容器正在移除。请刷新列表确认状态。')
  if (d.state==='running') {
    if (d.health==='unhealthy') add('error','进程在运行，但健康检查未通过。请核对就绪条件和下游服务。')
    if (d.health==='starting') add('info','健康检查仍在启动阶段，请稍后再核对。')
    if (d.health==='none') add('info','未配置健康检查。请另行验证业务是否可用。')
    if (d.health==='healthy' && d.failures>0) add('warn','健康状态尚未切换，但近期检查有失败，请跟踪连续失败次数。')
  }
  if (d.restarts>0 && d.state==='exited' && d.exit!==0 && d.policy==='on-failure' && d.retries>0 && d.restarts>=d.retries) {
    add('warn','失败重启计数已达策略上限，容器仍停止。排除故障后再恢复。')
  } else if (d.restarts>=3) {
    add('warn','已有多次自动重启记录。请比较两次采样并核对服务稳定性。')
  }
  if (d.ports.some(p=>p.scope==='all')) add('warn','端口绑定所有接口。请核对预期监听范围与防火墙规则。')
  if (d.mounts.some(m=>m.type==='bind' && m.writable)) add('warn','存在可写绑定挂载。请确认服务确实需要修改宿主文件。')
  if (!findings.length) add('ok','本次快照未命中异常规则，仍需独立验证业务可用性。')
  return findings
}

// Construct a separate, closed schema. No identifiers, names, port numbers,
// paths, free text, or raw diagnostic objects belong in the downloaded report.
function known(name, dictionary) {
  return typeof name === 'string' && Object.hasOwn(dictionary,name) ? name : 'unknown'
}
const numeric = n=>Number.isSafeInteger(n) ? n : null
export function redactedReport(d, demo, takenAt) {
  const count = (rows,key,value)=>rows.filter(row=>row[key]===value).length
  const state = known(d.state,states)
  const health = known(d.health,healthLabels)
  const policy = known(d.policy,policies)
  return {
    format:'dockdesk-diagnostic/v1',
    source:demo ? 'demo' : 'local',
    capturedAt:new Date(takenAt).toISOString(),
    state, exit:numeric(d.exit), oom:d.oom===true, health, failures:numeric(d.failures),
    restart:{ policy, count:numeric(d.restarts), maximumRetries:policy==='on-failure' ? numeric(d.retries) : null },
    portBindings:Object.fromEntries(Object.keys(scopes).map(key=>[key,count(d.ports,'scope',key)])),
    networkCount:d.networks.length,
    mounts:{
      total:d.mounts.length, writable:count(d.mounts,'writable',true),
      volumes:count(d.mounts,'type','volume'), binds:count(d.mounts,'type','bind'),
      writableBinds:d.mounts.filter(m=>m.type==='bind' && m.writable).length
    },
    findings:diagnose(d)
  }
}
