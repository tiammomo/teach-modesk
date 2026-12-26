<script setup>
import { computed, ref } from 'vue'
import { Clock3, Copy, CalendarDays, CircleAlert } from '@lucide/vue'
import { cronPreview } from './cron.mjs'
import { notify } from './client.js'

const presets = [
  ['每 15 分钟','*/15 * * * *'],
  ['每天零点','0 0 * * *'],
  ['周一至周五 09:00','0 9 * * 1-5'],
  ['每月 1 日','0 8 1 * *'],
  ['每 30 秒','*/30 * * * * *']
]
const zones = [...new Set(['Asia/Shanghai','UTC',Intl.DateTimeFormat().resolvedOptions().timeZone,
  'Asia/Tokyo','Europe/London','America/New_York','America/Los_Angeles',...(Intl.supportedValuesOf?.('timeZone') || [])])]
const expression = ref(presets[2][1])
const timezone = ref('Asia/Shanghai')
const stamp = () => new Date().toISOString().slice(0,19)
const reference = ref(stamp())
const count = ref(5)
const result = computed(()=>{
  try {
    return cronPreview(expression.value,timezone.value,reference.value+'Z',count.value)
  } catch(e) {
    return {error:e.message}
  }
})
async function copy(list) {
  const content = list ? result.value.runs.map(r=>[r.local,timezone.value,r.utc+' UTC'].join('\t')).join('\n') : expression.value.trim()
  try {
    await navigator.clipboard.writeText(content)
    notify(list?'已复制时间表':'已复制表达式')
  } catch { notify('请手动复制。','error') }
}
</script>
<template>
  <section class="cron-tool" aria-label="Cron 解析">
    <div class="dev-bar">
      <button v-for="[label,pattern] of presets" :key="pattern" class="btn sm" :class="{primary:expression===pattern}" :aria-pressed="expression===pattern" @click="expression=pattern">{{label}}</button>
    </div>
    <div class="cron-split">
      <div class="cron-settings">
        <label for="cron-expr">Cron 表达式</label>
        <div class="input-row">
          <input class="input mono expr" id="cron-expr" v-model="expression" maxlength="160" autocomplete="off" spellcheck="false">
          <button class="icon-btn" title="复制表达式" aria-label="复制表达式" @click="copy(false)" :disabled="!!result.error"><Copy :size="15"/></button>
        </div>
        <div v-if="result.error" class="dev-error" role="alert"><CircleAlert :size="17"/>{{result.error}}</div>
        <div v-else class="cron-parts">
          <div v-for="part in result.parts" :key="part.label">
            <span>{{part.label}}</span>
            <code>{{part.value}}</code>
            <small>{{part.range}}</small>
          </div>
        </div>
        <p class="muted">5 段从分钟开始，默认在 0 秒执行。6 段从秒开始。星期日可写 0 或 7，周一至周五为 1-5。</p>
        <p v-if="result.either" class="either">日和星期同时指定时，满足其中一项即可。</p>
        <label for="cron-zone">执行时区</label>
        <select id="cron-zone" class="input" v-model="timezone">
          <option v-for="zone in zones" :key="zone">{{zone}}</option>
        </select>
        <label for="cron-start">参考时间（UTC）</label>
        <div class="input-row">
          <input class="input" type="datetime-local" step="1" id="cron-start" v-model="reference">
          <button class="icon-btn" title="设为当前时间" aria-label="设为当前时间" @click="reference=stamp()"><Clock3 :size="16"/></button>
        </div>
        <p class="muted">只计算参考时间之后的执行计划。调整时区可对照同一表达式在各地的执行时间。不会创建任务。</p>
      </div>
      <section class="cron-results">
        <div class="cron-heading">
          <CalendarDays :size="16"/>
          <h2>下次执行</h2>
          <select class="input" v-model="count" aria-label="执行次数">
            <option v-for="n in [5,10,20]" :key="n" :value="n">{{n}} 次</option>
          </select>
          <div class="spacer"></div>
          <button class="btn sm" @click="copy(true)" :disabled="!result.runs"><Copy :size="14"/>复制时间表</button>
        </div>
        <ol v-if="result.runs">
          <li v-for="(row,index) in result.runs" :key="row.utc">
            <span>{{String(index+1).padStart(2,'0')}}</span>
            <div>
              <p><code>{{row.local}}</code> {{row.weekday}}</p>
              <small>{{row.utc}} UTC</small>
            </div>
          </li>
        </ol>
        <p v-else class="muted">修正输入后自动更新预览。</p>
      </section>
    </div>
  </section>
</template>
<style scoped>
.cron-tool { height:100%; overflow:auto; container-type:inline-size; }
.cron-split { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); min-height:calc(100% - 54px); }
.cron-settings,.cron-results { padding:22px; display:flex; flex-direction:column; gap:12px; min-width:0; }
.cron-settings label,.cron-heading h2 { font-size:1.05rem; font-weight:600; }
.cron-settings label:not(:first-child) { margin-top:12px; }
.input-row,.cron-heading,li { display:flex; align-items:center; gap:10px; }
.input-row input { flex:1; width:100%; }
.input-row .expr { font-size:1.18rem; height:42px; }
.cron-parts { display:grid; grid-template-columns:repeat(6,minmax(0,1fr)); border:1px solid var(--line); border-radius:8px; }
.cron-parts div { display:grid; gap:4px; text-align:center; align-content:space-between; padding:10px 5px; }
.cron-parts div + div { border-left:1px solid var(--line); }
.cron-parts code { color:var(--accent); font-weight:600; overflow-wrap:anywhere; }
.muted,small { line-height:1.8; color:var(--muted); font-size:12px; }
.either { color:var(--orange); }
.cron-results { background:var(--panel); border-left:1px solid var(--line); }
.cron-heading { flex-wrap:wrap; }
.cron-heading select { height:28px; }
ol { margin:0; padding:0; list-style:none; }
li { border-bottom:1px solid var(--line); padding:14px 0; }
li > span { font:12px var(--mono); color:var(--muted); }
li code { font-size:1.08rem; font-weight:550; }
li:first-child code { color:var(--accent); }
.dev-error { margin:0; }
@container (max-width:760px) {
  .cron-split { grid-template-columns:minmax(0,1fr); }
  .cron-settings,.cron-results { padding:14px; }
  .cron-results { border:0; border-top:1px solid var(--line); }
  .cron-parts div { padding:8px 1px; }
  li code { font-size:1rem; }
}
</style>
