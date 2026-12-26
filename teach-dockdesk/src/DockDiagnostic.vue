<script setup>
import { computed, ref, watch } from 'vue'
import { Activity, ArrowUpRight, CircleAlert, CircleCheck, Download, HardDrive, Info, Network, RefreshCw, X } from '@lucide/vue'
import { api } from './client'
import { demoDiagnostic } from './demo.mjs'
import { states } from './docker.mjs'
import { diagnose, healthLabels, policies, redactedReport, scopes } from './diagnostic.mjs'
import { usePoll } from './poll'

const props = defineProps({ container:Object, local:Boolean, revision:Number })
const emit = defineEmits(['resource'])
const snapshot = ref(null)
const captured = ref(null)
const canceled = ref(false)
const alerts = computed(()=>snapshot.value ? diagnose(snapshot.value) : [])
const { pending, failure, refresh, cancel } = usePoll(
  signal=>props.local ? api('/api/docker/diagnostic',{id:props.container.id},{signal}) : demoDiagnostic(props.container),
  result=>{
    if (result.id !== props.container.id) throw Error('容器已切换，请刷新列表重试。')
    snapshot.value = result
    captured.value = new Date()
    canceled.value = false
  }
)
function reload() {
  canceled.value = false
  refresh()
}
function abort() {
  cancel()
  canceled.value = true
}
watch([()=>props.revision,()=>props.container.state],reload)
function download() {
  const report = redactedReport(snapshot.value,!props.local,captured.value)
  const url = URL.createObjectURL(new Blob([JSON.stringify(report,null,2)+'\n'], {type:'application/json'}))
  const link = document.createElement('a')
  link.href = url
  link.download = 'dockdesk-diagnostic.json'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
</script>

<template>
  <section class="diagnostic" aria-label="容器诊断" tabindex="0">
    <header>
      <span v-if="pending" role="status">正在读取诊断…</span>
      <span v-else>{{local?'本机':'演示'}}{{captured ? ' · '+captured.toLocaleTimeString('zh-CN',{hour12:false}) : ''}}</span>
      <div class="spacer"></div>
      <button v-if="pending" class="btn sm" @click="abort"><X :size="14"/>取消读取</button>
      <button v-else class="icon-btn" title="重新诊断" aria-label="重新诊断" @click="reload"><RefreshCw :size="14"/></button>
      <button class="btn sm" :disabled="!snapshot || pending || !!failure || canceled" @click="download">
        <Download :size="14"/>导出脱敏报告
      </button>
    </header>
    <p v-if="canceled || failure" role="alert" class="alert">{{canceled?'已取消读取。':failure}} {{snapshot?'保留上次快照，重新诊断后可导出。':''}}</p>
    <template v-if="snapshot">
      <div class="fields">
        <div>运行状态<strong>{{states[snapshot.state]}}</strong></div>
        <div>健康检查<strong>{{healthLabels[snapshot.health]}}<small v-if="snapshot.health!=='none'"> · 连续失败 {{snapshot.failures}} 次</small></strong></div>
        <div>退出码<strong>{{snapshot.exit??'—'}}{{snapshot.oom?' · OOM':''}}</strong></div>
        <div>自动重启<strong>{{snapshot.restarts}} 次 · {{policies[snapshot.policy]}}<small v-if="snapshot.policy==='on-failure'"> · {{snapshot.retries?'最多 '+snapshot.retries+' 次':'不限次数'}}</small></strong></div>
      </div>
      <div class="findings">
        <p v-if="container.state!==snapshot.state" class="warn"><CircleAlert :size="15"/>列表状态已变化，请刷新列表再操作。</p>
        <p v-for="item of alerts" :key="item.message" :class="item.level">
          <component :is="item.level==='ok'?CircleCheck:item.level==='info'?Info:CircleAlert" :size="15"/>{{item.message}}
        </p>
      </div>
      <div class="connections">
        <div><h3><Activity :size="15"/>端口映射</h3>
          <p v-if="!snapshot.ports.length">当前无端口记录</p>
          <p v-for="(port,i) of snapshot.ports" :key="i">
            <code>{{port.published?port.published+' → ':''}}{{port.target}}</code> · {{scopes[port.scope]}}
          </p>
        </div>
        <div><h3><Network :size="15"/>网络</h3>
          <p v-if="!snapshot.networks.length">当前无关联网络</p>
          <p v-for="(name,i) of snapshot.networks" :key="i">
            <button v-if="name" class="link" @click="emit('resource','networks',name)">{{name}}<ArrowUpRight :size="13"/></button>
            <span v-else>名称已隐藏</span>
          </p>
        </div>
        <div><h3><HardDrive :size="15"/>挂载</h3>
          <p v-if="!snapshot.mounts.length">当前无挂载</p>
          <p v-for="(mount,i) of snapshot.mounts" :key="i">
            <button v-if="mount.name" class="link" @click="emit('resource','volumes',mount.name)">{{mount.name}}<ArrowUpRight :size="13"/></button>
            <span v-else>{{mount.type==='bind'?'绑定挂载':mount.type}}</span> · {{mount.writable?'可写':'只读'}}
          </p>
        </div>
      </div>
      <p class="notice">报告只保留采样时间、状态、计数与诊断提示。资源名称、标识、地址、路径和端口号均不导出。</p>
    </template>
  </section>
</template>

<style scoped>
.diagnostic { overflow:auto; flex:1; min-height:180px; padding:0 18px 14px; font-size:12px; color:var(--subtle); }
.diagnostic header,.diagnostic h3,.findings p { display:flex; align-items:center; gap:7px; }
.diagnostic header { min-height:43px; position:sticky; z-index:1; top:0; background:var(--surface); color:var(--muted); }
.fields,.connections { display:grid; grid-template-columns:1fr 1.7fr 1fr 2fr; gap:12px; }
.fields { border:1px solid var(--line); padding:10px 14px; border-radius:8px; background:var(--panel); color:var(--muted); }
.fields strong { display:block; font-size:13px; font-weight:600; margin-top:4px; color:var(--text); }
.fields small { font-size:11px; font-weight:400; }
.findings { margin:10px 0; }
.findings p { margin:5px 0; }
.findings .warn { color:var(--orange); }
.findings .error { color:var(--red); }
.findings .ok { color:var(--green); }
.connections { grid-template-columns:repeat(3,minmax(0,1fr)); border-top:1px solid var(--line); padding:10px 0; }
.connections h3 { font-size:12px; color:var(--text); font-weight:600; margin-bottom:4px; }
.connections p { line-height:1.9; overflow-wrap:anywhere; }
.link { color:var(--accent); text-align:left; white-space:normal; overflow-wrap:anywhere; max-width:100%; scroll-margin-block-start:50px; }
.link:hover { text-decoration:underline; }
.notice { font-size:11px; color:var(--muted); }
@container resources (max-width:720px) {
  .diagnostic { padding:0 12px 12px; }
  .fields { grid-template-columns:1fr 1.6fr; padding:8px; gap:8px; }
  .connections { grid-template-columns:1fr; }
}
@container resources (max-width:355px) {
  .diagnostic header { gap:3px; font-size:11px; flex-wrap:wrap; }
  .diagnostic header .btn { padding:0 5px; }
}
</style>
