<script setup>
import { computed, onMounted, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { Activity, Play, Pause, RotateCcw, ZoomIn, ZoomOut, Orbit, ArrowRight } from '@lucide/vue'
import Lab from '../accelerator/Lab.vue'
import { useLab } from '../accelerator/lab.js'
import { layout, paint, unpack } from './sky.mjs'

const lab = useLab('orbit')
const scenes = {merger:'双星团', disk:'旋转盘', collapse:'坍缩云'}
const form = reactive({scene:'merger', count:1024, dt:.024, steps:96, spin:.86, epsilon:.06})
const counts = [256,512,1024,2048,4096,8192,16384]
const limit = computed(() => lab.device === 'cuda' ? 16384 : 2048)
watch(limit, value => { form.count = Math.min(form.count, value) })
const view = ref(null)
const result = shallowRef(null)
const history = ref([])
const playing = ref(false)
const speed = ref(1)
const zoom = ref(1)
const tilt = ref(32)
const trails = ref(true)
const index = ref(0)
const active = computed(() => result.value || form)
const modified = computed(() => result.value &&
  (result.value.device !== lab.device || Object.keys(form).some(k=>form[k]!==result.value[k])))
const frames = computed(() => result.value?.frames.map(f => f.points) || [layout(form.scene, form.count)])
const current = computed(() => result.value?.frames[Math.round(index.value)])
const drift = computed(() => current.value && current.value.energy - result.value.frames[0].energy)
const countText = n => n.toLocaleString('en-US')
const time = ms => ms.toFixed(ms >= 100 ? 1 : 3)
const energy = computed(() => {
  if (!result.value) return null
  const e = result.value.frames.map(f=>f.energy)
  const lo = Math.min(...e), hi = Math.max(...e)
  const point = i => [100*i/(e.length-1), 27 - 24*(e[i]-lo)/Math.max(1e-12,hi-lo)]
  const [x,y] = point(Math.round(index.value))
  return {x, y, points:e.map((_,i)=>point(i).join(',')).join(' '), lo, hi}
})
let observer, request, lastTick
function draw(){
  if (view.value) paint(view.value, {scene:active.value.scene, frames:frames.value, index:index.value,
    zoom:zoom.value, tilt:tilt.value, trails:trails.value})
}
function stop(){
  playing.value = false
  cancelAnimationFrame(request)
}
function tick(now){
  if (!playing.value) return
  index.value = Math.min(frames.value.length-1, index.value + Math.min(100, now-lastTick)*.015*speed.value)
  lastTick = now
  if (index.value >= frames.value.length-1) stop()
  else request = requestAnimationFrame(tick)
}
function toggle(){
  if (playing.value) return stop()
  if (index.value >= frames.value.length-1) index.value = 0
  playing.value = true
  lastTick = performance.now()
  request = requestAnimationFrame(tick)
}
function reset(){
  stop()
  index.value = 0
}

async function run(){
  stop()
  const data = await lab.run({...form})
  if (!data) return
  for (const f of data.frames) {
    f.points = unpack(f)
    delete f.positions
  }
  const {frames:_, ...summary} = data
  history.value = [summary, ...history.value.slice(0, 5)]
  index.value = 0
  zoom.value = 1
  result.value = data
  if(view.value?.getBoundingClientRect().top > window.innerHeight / 2){
    view.value.scrollIntoView({block:'start'})
  }
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) toggle()
  if (history.value.some(h=>h.count !== data.count && h.device === data.device)) lab.finish()
}
watch([index,frames,zoom,tilt,trails], draw, {flush:'post'})
onMounted(() => {
  observer = new ResizeObserver(draw)
  observer.observe(view.value)
  draw()
})
onBeforeUnmount(() => { stop(); observer?.disconnect() })
</script>

<template>
  <Lab :lab="lab" title="星团引力模拟" subtitle="调整星团初态和积分步长，对比每轮引力计算的耗时与轨道稳定性。">
    <div class="lab-grid os">
      <section class="lab-panel">
        <h2><Orbit :size="17"/> 初始条件</h2>
        <form class="lab-fields" @submit.prevent="run">
          <label class="lab-field">星团布局
            <select v-model="form.scene"><option v-for="(label,k) in scenes" :key="k" :value="k">{{label}}</option></select>
          </label>
          <label class="lab-field">粒子数
            <select v-model.number="form.count"><option v-for="n in counts" :key="n" :value="n" :disabled="n>limit">{{countText(n)}} {{n>limit?'· 需 CUDA':''}}</option></select>
          </label>
          <div class="lab-tip pair">有向相互作用 / 轮 <b>{{countText(form.count*(form.count-1))}}</b></div>
          <label class="lab-field">积分步数
            <select v-model.number="form.steps"><option v-for="n in [48,96,192]" :key="n" :value="n">{{n}} 步</option></select>
          </label>
          <label class="lab-field"><span>时间步长 Δt <output>{{form.dt.toFixed(3)}}</output></span>
            <input type="range" min=".005" max=".05" step=".001" v-model.number="form.dt"/>
          </label>
          <label class="lab-field"><span>旋转系数 <output>{{form.spin.toFixed(2)}}</output></span>
            <input type="range" min="0" max="1.5" step=".01" v-model.number="form.spin"/>
          </label>
          <label class="lab-field"><span>软化长度 ε <output>{{form.epsilon.toFixed(2)}}</output></span>
            <input type="range" min=".02" max=".2" step=".01" v-model.number="form.epsilon"/>
          </label>
          <button class="lab-button primary" :disabled="lab.busy"><Play :size="15"/>{{lab.busy?'正在计算…':'运行模拟'}}</button>
          <p class="lab-tip" v-if="modified">参数已调整。再次运行后，回放将使用新参数。</p>
          <p class="lab-tip">总质量和引力常数均设为 1。增大软化长度，可减弱近距离相遇时的加速度峰值。</p>
        </form>
      </section>
      <div class="right">
        <section class="scope">
          <div class="sky">
            <canvas ref="view" role="img" :aria-label="scenes[active.scene]+'三维投影，'+active.count+' 个粒子'"/>
            <div class="overlay">
              <span>{{scenes[active.scene]}} · {{countText(active.count)}} 粒子</span>
              <span>{{result? result.device.toUpperCase()+' 回放':'布局预览'}}</span>
            </div>
            <div class="zooms">
              <button aria-label="缩小" :disabled="zoom<=.4" @click="zoom=Math.max(.4,zoom-.2)"><ZoomOut :size="16"/></button>
              <button aria-label="放大" :disabled="zoom>=3" @click="zoom=Math.min(3,zoom+.2)"><ZoomIn :size="16"/></button>
            </div>
            <div class="legend" v-if="active.scene==='merger'"><i/>星团 A <i/>星团 B</div>
          </div>
          <div class="playback">
            <button :aria-label="playing?'暂停':'播放'" class="start" :disabled="!result" @click="toggle"><component :is="playing?Pause:Play" :size="16"/></button>
            <button aria-label="回到起点" @click="reset" :disabled="!result"><RotateCcw :size="16"/></button>
            <input aria-label="回放进度" type="range" min="0" :max="Math.max(frames.length-1,1)" step="1" v-model.number="index" :disabled="!result" @input="stop"/>
            <code>{{current?.step??0}} / {{active.steps}}</code>
            <select aria-label="播放速度" v-model.number="speed"><option v-for="s in [.5,1,2]" :value="s" :key="s">{{s}}×</option></select>
          </div>
          <div class="lab-row axes">
            <label>俯仰 {{tilt}}°<input aria-label="俯仰角" type="range" min="0" max="82" v-model.number="tilt"/></label>
            <label><input type="checkbox" v-model="trails"/> 轨迹</label>
            <span class="lab-tip">t = {{((current?.step??0)*active.dt).toFixed(3)}}</span>
          </div>
        </section>
        <section class="lab-panel" v-if="result">
          <h3><Activity :size="17"/> 演化记录</h3>
          <div class="readings">
            <div>总能量 E<b>{{current.energy.toFixed(6)}}</b></div>
            <div>能量变化 ΔE<b>{{drift.toExponential(2)}}</b></div>
            <div>均方根半径<b>{{current.rms.toFixed(3)}}</b></div>
          </div>
          <div class="trace">
            <svg viewBox="0 0 100 30" preserveAspectRatio="none" role="img" aria-label="总能量随积分步数变化">
              <polyline :points="energy.points" fill="none" stroke="var(--accent)" stroke-width="1.6" vector-effect="non-scaling-stroke"/>
              <line :x1="energy.x" :x2="energy.x" y1="0" y2="30" stroke="var(--orange)" stroke-width="2" vector-effect="non-scaling-stroke"/>
            </svg>
            <code>{{energy.hi.toFixed(6)}}<span>{{energy.lo.toFixed(6)}}</span></code>
          </div>
          <p class="lab-tip">积分与回放数据生成共 {{time(result.simulationMs)}} ms。曲线纵轴按本次总能量范围缩放，ΔE 相对第 0 步计算。</p>
        </section>
        <div v-else class="lab-panel introduction">
          <h3>速度 Verlet 积分</h3>
          <div>半步加速 <ArrowRight :size="16"/> 更新位置 <ArrowRight :size="16"/> 重算引力 <ArrowRight :size="16"/> 半步加速</div>
          <p class="lab-tip">当前仅展示初始布局示意。运行模拟后可逐帧观察全部粒子的轨道，并核对能量变化。</p>
        </div>
      </div>
    </div>
    <section v-if="history.length" class="lab-panel records">
      <h3>初始力场 · 每轮耗时</h3>
      <div class="table"><table>
        <thead><tr><th>场景</th><th>粒子数</th><th>有向相互作用</th><th>CPU</th><th>CUDA</th><th>加速度相对误差</th></tr></thead>
        <tbody><tr v-for="(r,i) in history" :key="i">
          <td>{{scenes[r.scene]}}</td><td>{{countText(r.count)}}</td><td>{{countText(r.directedPairs)}}</td>
          <td>{{time(r.cpuMs)}} ms</td><td>{{r.gpuMs?time(r.gpuMs)+' ms':'未运行'}}</td><td>{{r.relativeError?.toExponential(2)??'—'}}</td>
        </tr></tbody>
      </table></div>
      <p class="lab-tip">同一初态，CPU 使用分块 NumPy，4,096 粒子及以下取 3 次中位数，更大规模测 1 次。CUDA 取 5 次中位数，计入上传坐标和取回加速度与势能的耗时。相对误差按 L2 范数计算。</p>
    </section>
  </Lab>
</template>

<style scoped>
.os{align-items:start}
h2,h3{font-size:15px;display:flex;align-items:center;gap:8px;margin-bottom:15px}
h2 svg,h3 svg,.introduction svg{color:var(--accent)}
output{float:right;font:600 13px var(--mono);color:var(--accent)}
.pair{display:flex;justify-content:space-between;gap:5px;margin-top:-6px}
.pair b{font:500 12px var(--mono);color:var(--text)}
.right{min-width:0;display:grid;gap:16px}
.scope{border-radius:14px;border:1px solid var(--line);overflow:hidden;background:var(--surface)}
.sky{position:relative;height:clamp(310px,43vh,510px);background:radial-gradient(ellipse at 40% 50%,#112a48,#0a1529 58%,#070d20);color:#e1edff}
canvas{width:100%;height:100%;display:block}
.overlay,.legend,.zooms{position:absolute;display:flex;align-items:center;font-size:12px}
.overlay{top:16px;left:18px;right:18px;justify-content:space-between;gap:8px;text-shadow:0 1px 5px #071428}
.overlay span:last-child{color:#a9c4eb}
.legend{left:17px;top:43px;gap:6px;color:#bfd0e8}
.legend i{height:7px;width:7px;border-radius:50%;background:#60cbff}
.legend i+i{background:#ffa363;margin-left:6px}
.zooms{bottom:13px;right:15px;gap:4px}
.zooms button,.playback button{height:31px;width:31px;display:grid;place-items:center;border-radius:7px}
.zooms button{background:#213551;border:1px solid #374b64}
.playback{display:flex;align-items:center;gap:12px;padding:14px 16px 10px}
.playback button{flex:none}
.playback button:hover{background:var(--soft)}
.playback button.start{background:var(--brand);color:white}
.playback input{flex:1;min-width:20px}
.playback code{font-size:12px;white-space:nowrap}
.playback select{font-size:13px}
.axes{padding:0 16px 13px;font-size:12px;color:var(--muted);justify-content:space-between}
.axes label{display:flex;align-items:center;gap:6px}
.axes input[type=range]{width:90px}
input[type=range]{accent-color:var(--brand);cursor:pointer;width:100%}
.introduction>div{display:flex;align-items:center;flex-wrap:wrap;gap:8px;font-size:13px;margin:0 0 10px}
.records{margin-top:16px;min-width:0}
.table{overflow:auto;margin-bottom:10px}
table{border-collapse:collapse;white-space:nowrap;width:100%;text-align:left;font-size:13px}
td,th{padding:9px 15px 9px 0;border-bottom:1px solid var(--line)}
th{font-weight:500;color:var(--muted)}
td:not(:first-child){font-family:var(--mono)}
.readings{display:flex;gap:12px;justify-content:space-between;flex-wrap:wrap;color:var(--muted);font-size:12px}
.readings b{display:block;margin-top:4px;font:600 16px var(--mono);color:var(--text)}
.trace{display:flex;gap:10px;margin:14px 0;align-items:stretch}
.trace svg{flex:1;min-width:0;height:70px;background:var(--panel);border-radius:6px}
.trace code{display:flex;flex-direction:column;justify-content:space-between;font-size:11px;color:var(--muted)}
@media(max-width:600px){
 .playback{gap:6px;padding:12px 9px}
 .axes{padding:0 9px 12px}.axes input[type=range]{width:65px}
 .readings b{font-size:13px}.sky{height:290px}
}
</style>
