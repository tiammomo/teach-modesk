<script setup>
import { computed, ref, watch } from 'vue'
import { Pause, Play, RefreshCw, Cpu, MemoryStick, Network, HardDrive } from '@lucide/vue'
import { api } from './client'
import { usePoll } from './poll'
import { demoStat, traces } from './metrics.mjs'

const props = defineProps({ container:Object, local:Boolean, revision:Number })
const samples = ref([])
const latest = computed(() => samples.value.at(-1))
const chartData = [
  { title:'CPU', icon:Cpu, key:'cpu', series:['cpu'] },
  { title:'内存用量 / 限额', icon:MemoryStick, key:'memory', series:['memory'] },
  { title:'网络累计', icon:Network, key:'network', series:['received','sent'], labels:['接收','发送'] },
  { title:'磁盘累计', icon:HardDrive, key:'disk', series:['read','written'], labels:['读取','写入'] }
]
const charts = computed(() => chartData.map(chart => ({...chart, paths:traces(samples.value, chart.series)})))
let step = 0
if (!props.local) {
  for (;step<14;step++) samples.value.push(demoStat(props.container.id,step))
}
const { pending, failure, following, refresh, time } = usePoll(
  signal => props.local
    ? api('/api/docker/stats', { id:props.container.id }, {signal})
    : demoStat(props.container.id, step++),
  sample => {
    if (sample.id !== props.container.id) throw Error('容器已切换，请重新采样。')
    samples.value = [...samples.value.slice(-29), sample]
  },
  {auto:!props.local}
)
watch(() => props.revision,refresh)
</script>

<template>
  <section class="stats" aria-label="资源监控" tabindex="0">
    <div class="stats-head">
      <span class="muted">{{local?'本机':'演示'}} · {{samples.length}} 次采样</span>
      <span class="optional muted" v-if="latest">PID 数 {{latest.pids}} · {{time}}</span>
      <span v-if="pending" class="muted optional">正在采样…</span>
      <div class="spacer"></div>
      <button class="btn sm" :aria-pressed="following" @click="following=!following">
        <component :is="following?Pause:Play" :size="13"/>{{following?'暂停采样':'自动采样'}} · 5s
      </button>
      <button class="icon-btn" title="立即采样" aria-label="立即采样" :disabled="pending" @click="refresh">
        <RefreshCw :size="15" />
      </button>
    </div>
    <p v-if="failure" class="alert" role="alert">{{failure}} {{latest?'保留上次快照。':''}}</p>
    <div v-if="latest" class="stats-grid">
      <div v-for="chart in charts" :key="chart.key" class="chart">
        <div>
          <strong><component :is="chart.icon" :size="15"/>{{chart.title}}</strong>
          <span v-if="chart.labels" class="legend"><i/>{{chart.labels[0]}} <i/>{{chart.labels[1]}}</span>
          <span v-if="chart.key==='memory'" class="muted">{{latest.percent}}</span>
        </div>
        <b class="mono">{{latest[chart.key]}}</b>
        <svg v-if="samples.length>1 && chart.paths.length" viewBox="0 0 300 40" preserveAspectRatio="none" role="img" :aria-label="chart.title+' 最近 '+samples.length+' 个采样点的趋势'">
          <path v-for="(path,i) in chart.paths" :key="i" :d="path" fill="none" vector-effect="non-scaling-stroke" stroke-width="1.8" :stroke="i?'var(--orange)':'var(--accent)'" />
        </svg>
        <span v-else class="plot-empty">{{chart.paths.length?'再采样一次查看趋势':'此引擎未提供该项数据'}}</span>
      </div>
    </div>
    <p v-else-if="pending" class="empty">正在读取容器资源…</p>
    <p class="stats-caption">保留当前视图最近 30 次采样。图线按采样顺序排列，纵轴随数值范围变化。</p>
  </section>
</template>

<style scoped>
.stats { flex:1; overflow:auto; min-height:168px; padding:0 18px 10px; font-size:12px; }
.stats-head,.chart>div,.chart strong,.legend { display:flex; gap:8px; align-items:center; }
.stats-head { min-height:44px; position:sticky; top:0; z-index:1; background:var(--surface); }
.stats-head [aria-pressed=true] { color:var(--accent); background:var(--tint); }
.stats-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:12px; }
.chart { padding:12px; border:1px solid var(--line); border-radius:8px; background:var(--panel); }
.chart strong { font-weight:500; color:var(--subtle); gap:5px; }
.chart>div { justify-content:space-between; }
.legend { font-size:11px; gap:4px; color:var(--muted); }
.legend i { width:10px; height:2px; background:var(--accent); }
.legend i:nth-child(2) { background:var(--orange); margin-left:3px; }
.chart b { display:block; margin:7px 0; font-size:clamp(12px,1.45cqw,16px); font-weight:550; overflow-wrap:anywhere; }
.chart>svg, .plot-empty { display:block; width:100%; height:58px; background:repeating-linear-gradient(0deg,var(--line) 0 1px,transparent 1px 19px); }
.plot-empty { display:grid; place-items:center; color:var(--muted); background:none; }
.stats-caption { padding-top:10px; color:var(--muted); font-size:11px; }
@container resources (max-width:940px) {
  .stats-grid { grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
  .chart>svg,.plot-empty { height:38px; }
  .chart { padding:8px; }
}
@container resources (max-width:560px) {
  .stats { padding:0 10px 8px; }
  .stats-head .optional { display:none; }
  .stats-grid { grid-template-columns:1fr; }
}
</style>
