<script setup>
import {computed, onBeforeUnmount, onMounted, reactive, ref, watch} from 'vue'
import {Cpu,Gpu,Activity,MemoryStick,Thermometer,Zap,Play,Pause,Download,ChartNoAxesColumn,Settings2,CheckCircle2} from '@lucide/vue'
import Lab from '../accelerator/Lab.vue'
import {useLab} from '../accelerator/lab.js'
const lab=useLab('gpu')
const status=computed(()=>lab.status)
const card=computed(()=>status.value?.gpu)
const config=reactive({size:1048576,steps:32,seconds:0})
const paused=ref(false),samples=ref([]),trials=ref([]),tab=ref('bench')
const metric=ref('util')
const last=computed(()=>trials.value[0])
const clock=t=>new Date(t).toLocaleTimeString('zh-CN',{hour12:false})
const sizes=[262144,1048576,4194304]
const names={train:'TrainDesk',gpu:'GPUDesk',video:'VideoDesk 转写',vector:'VectorDesk',llm:'LLMDesk',orbit:'OrbitDesk'}
const states={done:'完成',cancelled:'取消',error:'失败'}
const fmt=(x,d=0)=>Number.isFinite(x)?x.toFixed(d):'—'
const mib=bytes=>bytes/1048576
function values(s) {
  return {at:s.at,util:s.gpu?.util,mem:s.gpu?.total ? s.gpu.used/s.gpu.total*100 : null,
          host:(1-s.cpu.free/s.cpu.total)*100,power:s.gpu?.power,temperature:s.gpu?.temperature}
}
const measures=computed(()=>{
  const m=status.value ? values(status.value) : {}
  const list=[
    {id:'util',name:'GPU 利用率',icon:Activity,unit:'%',max:100},
    {id:'mem',name:'显存占用',icon:MemoryStick,unit:'%',max:100},
    {id:'power',name:'整卡功耗',icon:Zap,unit:'W',max:card.value?.limit||400},
    {id:'temperature',name:'核心温度',icon:Thermometer,unit:'°C',max:100},
    {id:'host',name:'系统内存占用',icon:Cpu,unit:'%',max:100}
  ]
  return list.filter(d=>Number.isFinite(m[d.id])).map(d=>({...d,value:m[d.id]}))
})
const selected=computed(()=>measures.value.find(m=>m.id===metric.value)||measures.value[0])
let timer
function poll() {
  if (!document.hidden && !paused.value) lab.refresh()
}
onMounted(()=>{
  timer=setInterval(poll,1100)
  document.addEventListener('visibilitychange',poll)
})
onBeforeUnmount(()=>{
  clearInterval(timer)
  document.removeEventListener('visibilitychange',poll)
})
watch(status,s=>{
  if(!s || paused.value) return
  samples.value=[...samples.value.slice(-59),values(s)]
})
const points=computed(()=>{
  if(!selected.value)return []
  const {id,max}=selected.value
  const history=samples.value
  return history.flatMap((s,i)=>Number.isFinite(s[id])?[{
    x:Math.round(800*(1-(history.length-1-i)/Math.max(9,history.length-1))),
    y:136-Math.round(Math.min(s[id]/max,1)*132),value:s[id]
  }]:[])
})
const path=computed(()=>points.value.map((p,i)=>(i?'L':'M')+p.x+' '+p.y).join(' '))
const peak=computed(()=>points.value.length?Math.max(...points.value.map(p=>p.value)):null)
const timings=computed(()=>{
  const r=last.value
  if (!r) return []
  return [{name:'CPU',ms:r.cpuMs},{name:'CUDA 含传输',ms:r.gpuMs},{name:'显存驻留',ms:r.residentMs}]
    .filter(item=>item.ms!=null).map(item=>({...item,ratio:item.ms/Math.max(r.cpuMs,r.gpuMs||0,r.residentMs||0)}))
})
const achieved=computed(()=>trials.value.some((x,i,all)=>all.some(y=>x.device===y.device&&x.size===y.size&&x.steps!==y.steps)))
async function run(){
  const output=await lab.run({...config})
  if (!output)return
  tab.value='bench'
  trials.value=[{...output,at:Date.now(),wallMs:lab.last.ms},...trials.value.slice(0,19)]
  if (achieved.value) lab.finish()
}
function save(){
  const link=document.createElement('a')
  const data={name:card.value?.name||status.value?.cpu.name,driver:card.value?.driver,samples:samples.value,results:trials.value}
  link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  link.download='gpudesk-'+Date.now()+'.json'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
</script>
<template>
  <Lab :lab="lab" title="设备与性能" subtitle="观察本机资源变化，找出数据传输和计算各自花了多少时间。">
    <div class="lab-grid">
      <form class="lab-panel lab-fields" @submit.prevent="run">
        <h2 class="lab-row"><Settings2 :size="17"/>基准测试</h2>
        <label class="lab-field">数组长度
          <select v-model="config.size" :disabled="lab.busy">
            <option v-for="n in sizes" :key="n" :value="n">{{n.toLocaleString('en-US')}} 个浮点数</option>
          </select>
        </label>
        <div>
          <span class="small">每个元素的迭代次数</span>
          <div class="choices" role="group" aria-label="每个元素的迭代次数">
            <button v-for="n in [1,32,128]" :key="n" type="button" :disabled="lab.busy" :aria-pressed="n===config.steps" @click="config.steps=n">{{n}} 次</button>
          </div>
        </div>
        <label class="lab-field">附加连续负载
          <select v-model="config.seconds" :disabled="lab.busy"><option :value="0">仅测延迟</option><option :value="2">持续 2 秒</option><option :value="5">持续 5 秒</option></select>
        </label>
        <div class="formula">
          <code>x ← 0.984375 x + 0.0078125</code>
          <span>FP32 · 输入和输出共 {{mib(config.size*8)}} MiB</span>
        </div>
        <button class="lab-button primary" type="submit" :disabled="!status?.ready||lab.busy||!lab.online">
          <Play :size="15" fill="currentColor"/>{{lab.busy?'实验进行中…':'运行基准测试'}}
        </button>
        <p class="lab-tip">{{config.seconds?'连续负载会提高设备功耗。CUDA 模式下会重复计算显存中的同一数组。':'预热后取多次运行的中位数。CUDA 模式同时执行 CPU 对照。'}}</p>
        <hr>
        <div v-if="achieved" class="lab-row pass"><CheckCircle2 :size="16"/>已比较两种迭代次数</div>
        <p v-else class="lab-tip">{{last?'保持数组长度和设备不变，换一种迭代次数再测一次。':'先运行一次，记录结果，再改变迭代次数。'}}</p>
      </form>
      <div class="lab-fields">
        <section class="lab-panel monitor" aria-label="设备监控">
          <div class="lab-row">
            <div class="mark"><component :is="card?Gpu:Cpu" :size="23"/></div>
            <div class="heading">
              <h2>{{card?.name||status?.name||status?.cpu?.name||'正在检测设备'}}</h2>
              <p v-if="card" class="lab-tip">驱动 {{card.driver}} · {{fmt(card.free/1024,1)}} / {{fmt(card.total/1024,1)}} GiB 显存可用<span v-if="status.capability"> · 计算能力 {{status.capability}}</span></p>
              <p v-else-if="status" class="lab-tip">系统内存 {{fmt(status.cpu.total/2**30,1)}} GiB · {{status.cpu.threads}} 个逻辑处理器 · 无整卡监测数据</p>
            </div>
            <button class="lab-button" @click="paused=!paused;poll()"><component :is="paused?Play:Pause" :size="14"/>{{paused?'继续采样':'暂停采样'}}</button>
          </div>
          <div class="metrics" aria-label="监测指标">
            <button v-for="m in measures" :key="m.id" :aria-pressed="m.id===selected.id" @click="metric=m.id">
              <span><component :is="m.icon" :size="14"/>{{m.name}}</span>
              <b>{{fmt(m.value,m.unit==='%'?0:1)}}<small>{{m.unit}}</small></b>
            </button>
          </div>
          <div v-if="selected" class="chart">
            <div class="legend">
              <b>{{selected.name}}</b>
              <span>峰值 {{fmt(peak,1)}} {{selected.unit}}</span>
              <span class="push">{{paused?'已暂停':lab.online?'实时采样':'连接中断'}} · {{samples.length}} 个样本</span>
            </div>
            <div class="plot">
              <div class="scale"><span v-for="n in [4,3,2,1,0]" :key="n">{{fmt(n*selected.max/4)}}</span></div>
              <svg viewBox="0 0 800 140" preserveAspectRatio="none" role="img" :aria-label="selected.name+'变化曲线'">
                <defs><linearGradient id="curve-fill" x1="0" x2="0" y1="0" y2="1"><stop stop-color="currentColor" stop-opacity=".28"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/></linearGradient></defs>
                <path v-for="n in [0,1,2,3,4]" :key="n" :d="'M0 '+(4+33*n)+'H800'" stroke="var(--line)" stroke-dasharray="4,5"/>
                <template v-if="points.length">
                  <path :d="path+'V136 H'+points[0].x+' Z'" fill="url(#curve-fill)"/>
                  <path :d="path" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
                  <circle :cx="points.at(-1).x" :cy="points.at(-1).y" r="4" fill="currentColor"/>
                </template>
              </svg>
            </div>
            <div class="axis"><span>{{samples.length?clock(samples[0].at):''}}</span><span>最近 60 次采样 · 包含其他程序</span><span>{{samples.length?clock(samples.at(-1).at):''}}</span></div>
          </div>
        </section>
        <section class="lab-panel">
          <div class="lab-row tabs">
            <button :aria-pressed="tab==='bench'" @click="tab='bench'">测试记录 <span>{{trials.length}}</span></button>
            <button :aria-pressed="tab==='jobs'" @click="tab='jobs'">计算队列 <span>{{(status?.waiting||0)+(status?.active?1:0)}}</span></button>
            <button v-if="tab==='bench'" class="lab-button push" :disabled="!trials.length" @click="save"><Download :size="14"/>导出</button>
          </div>
          <template v-if="tab==='bench'">
            <div v-if="!last" class="empty"><ChartNoAxesColumn :size="28"/><strong>等待第一次测试</strong><p>运行后可在这里比较各阶段耗时和校验误差。</p></div>
            <template v-else>
              <div class="times" v-for="t in timings" :key="t.name"><span>{{t.name}}</span><i><b :style="{width:t.ratio*100+'%'}"/></i><code>{{fmt(t.ms,3)}} ms</code></div>
              <p class="summary" role="status">最大绝对误差 {{last.maxError.toExponential(2)}}<span v-if="last.gpuMs"> · 含传输比值 CPU / CUDA 为 {{fmt(last.cpuMs/last.gpuMs,2)}}</span><span v-if="last.iterations"> · 连续运行 {{last.iterations}} 轮，每秒处理 {{fmt(last.elementsPerSecond/1e6,1)}} 百万元素</span></p>
              <div class="scroll">
                <table><thead><tr><th>时间</th><th>输入 + 输出</th><th>迭代</th><th>CPU</th><th>CUDA 含传输</th><th>显存驻留</th></tr></thead>
                  <tbody><tr v-for="r of trials" :key="r.at"><td>{{clock(r.at)}}</td><td>{{mib(r.bytes)}} MiB</td><td>{{r.steps}}</td><td>{{fmt(r.cpuMs,3)}}</td><td>{{fmt(r.gpuMs,3)}}</td><td>{{fmt(r.residentMs,3)}}</td></tr></tbody>
                </table>
              </div>
              <p class="lab-tip">表内耗时单位为毫秒。显存驻留含内核提交和同步。CPU 使用 NumPy 分步乘加，CUDA 使用融合乘加，数字代表两种实现的实测差异。</p>
            </template>
          </template>
          <template v-else>
            <div class="summary">{{status?.active?names[status.active.id]+' 正在计算':'当前计算槽空闲'}} · {{status?.waiting||0}} 项等待</div>
            <p class="lab-tip">记录此课堂进程最近 20 次 Python 任务。每次运行一个任务，浏览器内的图像和视频处理独立运行。</p>
            <div class="scroll" v-if="status?.history.length">
              <table><thead><tr><th>开始</th><th>工作台</th><th>设备</th><th>等待</th><th>进程用时</th><th>状态</th></tr></thead>
              <tbody><tr v-for="job in status.history" :key="job.at"><td>{{clock(job.at)}}</td><td>{{names[job.id]}}</td><td>{{job.device.toUpperCase()}}</td><td>{{job.waitMs}} ms</td><td>{{job.ms}} ms</td><td>{{states[job.state]}}</td></tr></tbody></table>
            </div>
          </template>
        </section>
      </div>
    </div>
  </Lab>
</template>
<style scoped>
form.lab-fields{gap:18px}
h2 svg,.pass{color:var(--accent)}
.small{font-size:13px;font-weight:520}
.choices{display:flex;gap:6px;margin-top:7px}
.choices button{flex:1;min-height:36px;border:1px solid var(--line);border-radius:7px;font:500 12px var(--mono)}
.choices button[aria-pressed=true],.metrics button[aria-pressed=true]{color:var(--accent);background:var(--tint);border-color:color-mix(in srgb,var(--accent) 35%,var(--line))}
.formula{display:grid;gap:6px;background:var(--panel);font-size:12px;padding:12px;color:var(--muted);border-radius:9px}.formula code{color:var(--text);font-size:12px}
.lab-button.primary{min-height:41px}hr{margin:0;border:0;border-top:1px solid var(--line)}
.monitor .lab-row{gap:12px}.heading{flex:1;min-width:160px}.mark{display:grid;place-items:center;color:var(--accent);background:var(--tint);width:42px;height:42px;border-radius:10px}
.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(126px,1fr));gap:10px;margin:20px 0}
.metrics button{padding:12px 14px;border-radius:10px;border:1px solid var(--line);text-align:left;display:grid;gap:5px;transition:background .15s}
.metrics button:hover{background:var(--panel)}.metrics span{display:flex;align-items:center;gap:7px;font-size:12px;color:var(--muted)}
.metrics b{font:600 23px var(--mono)}.metrics small{font:500 13px var(--sans);margin-left:5px}
.legend,.axis,.scale{display:flex;align-items:center;gap:12px;font-size:12px;color:var(--muted)}
.legend b{color:var(--text);font-weight:600}.push{margin-left:auto}.plot{display:flex;align-items:stretch;margin:14px 4px 6px 0;height:143px}
.scale,.axis{justify-content:space-between;font-size:10px;font-family:var(--mono)}.scale{flex-direction:column;align-items:flex-end;width:26px;margin-right:11px}
.plot svg{color:var(--accent);flex:1;min-width:0;overflow:visible}.axis{margin-left:37px}
.tabs{gap:20px;margin-bottom:14px}.tabs button:not(.lab-button){font-weight:600;color:var(--muted);font-size:14px;min-height:36px;border-bottom:2px solid transparent}
.tabs button[aria-pressed=true]{color:var(--accent);border-color:var(--accent)}.tabs span{font-size:11px;padding:2px 6px;border-radius:10px;background:var(--panel);margin-left:2px}
.empty{display:grid;justify-items:center;gap:6px;color:var(--muted);padding:17px 0;font-size:12px;text-align:center}
.empty strong{font-size:14px;color:var(--text);font-weight:550}.empty svg{margin-bottom:2px;color:var(--accent)}
.times{display:grid;grid-template-columns:98px 1fr 110px;font-size:12px;align-items:center;margin:9px 0}.times code{text-align:right}
.times i{height:8px;border-radius:6px;background:var(--soft)}.times b{display:block;height:100%;min-width:2px;background:var(--accent);border-radius:6px}
.summary{background:var(--panel);font-size:12px;padding:10px 13px;border-radius:8px;margin:15px 0}
.scroll{overflow:auto;max-height:290px;margin:12px 0}
table{border-collapse:collapse;font-size:12px;width:100%;white-space:nowrap}
th,td{padding:9px 10px;border-bottom:1px solid var(--line);text-align:right;font-variant-numeric:tabular-nums}
th{text-align:right;color:var(--muted);font-weight:500;position:sticky;top:0;background:var(--surface)}td:first-child,th:first-child{text-align:left}
@container (max-width:850px){form.lab-fields{grid-template-columns:repeat(2,minmax(0,1fr));align-items:center}form h2,form hr{grid-column:1/-1}form hr{display:none}.metrics{grid-template-columns:repeat(3,1fr)}}
@container (max-width:550px){form.lab-fields{grid-template-columns:1fr;gap:13px}.metrics{grid-template-columns:repeat(2,1fr)}.metrics button:last-child:nth-child(odd){grid-column:1/-1;display:flex;justify-content:space-between;align-items:center}.legend,.tabs{gap:8px}.tabs .lab-button{padding:7px}.axis span:nth-child(2){display:none}.mark{display:none}.times{grid-template-columns:82px 1fr 91px}.lab-panel{padding:14px}.heading h2{font-size:14px}.metrics button{padding:11px}}
</style>
