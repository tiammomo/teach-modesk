<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { CircleCheck, Clipboard, ClipboardCheck, GitFork, Lightbulb, X } from '@lucide/vue'
import { TRACE } from './model.mjs'

const props = defineProps({
  row:{type:Object,required:true}, chain:{type:Array,required:true},
  demo:Boolean, found:Boolean, complete:Boolean
})
const emit = defineEmits(['close','trace','select'])
const tab = ref('chain'), copied = ref(''), body = ref(null)
const active = computed(() => props.chain.length && tab.value==='chain' ? 'chain' : 'fields')
const current = computed(() => props.chain.indexOf(props.row))
const data = computed(() => Object.entries(props.row.data).filter(([,value]) => value !== undefined))
const first = computed(() => props.chain[0]?.time)
const windowSize = 40
const page = ref(0)
const offset = computed(() => page.value*windowSize)
const visible = computed(() => props.chain.slice(offset.value,offset.value+windowSize))
function delta(time) {
  if (time===null || first.value===null) return '—'
  const ms=time-first.value
  return ms<1000 ? '+'+ms+' ms' : '+'+(ms/1000).toLocaleString('zh-CN',{maximumFractionDigits:3})+' s'
}
async function copy() {
  const row = props.row
  try {
    await navigator.clipboard.writeText(JSON.stringify(row.data,null,2))
    if (props.row===row) copied.value='已复制字段'
  } catch {
    if (props.row===row) copied.value='请手动选择并复制字段'
  }
}
watch(() => props.row, () => {
  copied.value=''
  page.value=Math.max(0,Math.floor(current.value/windowSize))
  nextTick(() => {
    if (active.value==='chain') {
      const element = body.value?.querySelector('.active')
      if (!element) return
      const box = body.value.getBoundingClientRect()
      const row = element.getBoundingClientRect()
      if (row.top < box.top || row.bottom > box.bottom) body.value.scrollTop += row.top - box.top - 20
    }
    else if (body.value) body.value.scrollTop=0
  })
}, {immediate:true})
</script>

<template>
  <aside class="inspector" aria-label="事件详情">
    <header>
      <h2>事件详情</h2>
      <span class="index">#{{ row.id }}</span>
      <span class="filler"/>
      <button class="icon" title="复制已处理的字段" aria-label="复制已处理的字段" @click="copy"><component :is="copied==='已复制字段'? ClipboardCheck:Clipboard" :size="16"/></button>
      <button class="icon" aria-label="关闭详情" @click="emit('close')"><X :size="17"/></button>
    </header>
    <div v-if="copied" role="status" class="copy-note">{{ copied }}</div>
    <div class="summary">
      <div class="summary-head">
        <span class="level" :class="row.level">{{ row.level }}</span>
        <time>{{ row.stamp }}</time>
      </div>
      <strong>{{ row.service }}</strong>
      <p>{{ row.message }}</p>
    </div>
    <section v-if="demo && row.traceId===TRACE" class="exercise" :class="{done:complete}">
      <component :is="complete?CircleCheck:Lightbulb" :size="17"/>
      <span v-if="complete">已核对通知重试结果。首次请求返回 503，重试返回 200。</span>
      <span v-else-if="found">已找到 503。沿同一链路选择重试成功的日志，确认邮件服务是否恢复。</span>
      <span v-else>订单已创建，通知为什么延迟？选择链路中返回 503 的日志。</span>
    </section>
    <div class="tabs">
      <button :disabled="!chain.length" :aria-pressed="active==='chain'" @click="tab='chain'">请求链路 <b>{{ chain.length }}</b></button>
      <button :aria-pressed="active==='fields'" @click="tab='fields'">全部字段 <b>{{ data.length }}</b></button>
    </div>
    <div ref="body" class="body">
      <template v-if="active==='chain'">
        <div class="trace-head">
          <span>Trace ID</span>
          <button @click="emit('trace',row.traceId)"><GitFork :size="14"/>仅看此链路</button>
        </div>
        <code>{{ row.traceId }}</code>
        <ol aria-label="按时间排列的同链路事件">
          <li v-for="event in visible" :key="event.id">
            <span class="node" :class="event.level"/>
            <button :class="{active:event===row}" :aria-current="event===row?'step':undefined" @click="emit('select',event)">
              <span class="event"><strong>{{ event.service }}</strong><small>{{ delta(event.time) }}</small></span>
              <span class="text">{{ event.message }}</span>
            </button>
          </li>
        </ol>
        <div v-if="chain.length>windowSize" class="trace-head">
          <button :disabled="!offset" @click="page--;body.scrollTop=0">上一组</button>
          <span>{{ offset+1 }} – {{ offset+visible.length }} / {{ chain.length }}</span>
          <button :disabled="offset+windowSize>=chain.length" @click="page++;body.scrollTop=0">下一组</button>
        </div>
      </template>
      <template v-else>
        <dl v-for="[name,value] in data" :key="name">
          <dt>{{ name }}</dt>
          <dd>{{ typeof value==='string'?value:JSON.stringify(value,null,2) }}</dd>
        </dl>
      </template>
    </div>
  </aside>
</template>

<style scoped>
.inspector { display:flex; flex-direction:column; flex:0 0 clamp(342px,30vw,480px); min-width:0; min-height:0; height:100%; background:var(--surface); border-left:1px solid var(--line); color:var(--text); font-size:13px; overflow:auto; }
header,.summary-head,.exercise,.tabs,.tabs button,.trace-head,.event,.trace-head button { display:flex; align-items:center; gap:9px; }
header { flex:none; height:50px; padding:0 16px 0 20px; border-bottom:1px solid var(--line); }
h2 { font-size:14px; font-weight:650; }
.filler { flex:1; }
.index,time,.trace-head,dt,.event small,.text { color:var(--muted); font-size:12px; }
.index,time,dt,dd,.event small { font-family:var(--mono); }
.icon { display:grid; place-items:center; width:28px; height:28px; border-radius:6px; color:var(--muted); }
.icon:hover { background:var(--soft); color:var(--text); }
.copy-note { padding:4px 20px; font-size:12px; color:var(--accent); }
.summary { padding:18px 20px 14px; flex:none; overflow-wrap:anywhere; }
.summary strong { display:block; margin:10px 0 4px; color:var(--accent); font:600 13px var(--mono); }
.summary p,.summary strong { max-height:4.6em; overflow:auto; white-space:pre-wrap; }
.exercise { margin:0 18px 8px; padding:11px 12px; background:var(--tint); font-size:12px; color:var(--accent); border-radius:8px; align-items:flex-start; }
.exercise.done { background:color-mix(in srgb,var(--green) 9%,var(--surface)); color:var(--green); }
.tabs { flex:none; border-bottom:1px solid var(--line); gap:24px; padding:0 20px; }
.tabs button { color:var(--muted); font-weight:550; min-height:43px; gap:6px; border-bottom:2px solid transparent; }
.tabs button[aria-pressed=true] { color:var(--accent); border-color:currentColor; }
.tabs b { font-size:11px; font-weight:500; padding:1px 6px; border-radius:5px; background:var(--soft); }
.body { flex:1; min-height:225px; overflow:auto; padding:13px 16px 20px 20px; }
.trace-head { justify-content:space-between; }
.trace-head button { color:var(--accent); gap:4px; border-radius:4px; padding:4px; }
.trace-head button:hover { background:var(--tint); }
code { font-size:13px; overflow-wrap:anywhere; display:block; max-height:4.6em; overflow:auto; }
ol { list-style:none; margin:12px 0 0; padding:0; }
li { position:relative; padding:0 0 2px 21px; }
li:not(:last-child)::before { content:""; width:1px; position:absolute; left:6px; top:16px; bottom:-17px; background:var(--line); }
.node { position:absolute; top:13px; left:2px; width:9px; height:9px; border-radius:50%; background:var(--bar); box-shadow:0 0 0 3px var(--surface); }
li button { display:block; width:100%; padding:8px 10px; text-align:left; border:1px solid transparent; border-radius:8px; }
li button:hover { background:var(--panel); }
li button.active { background:var(--tint); border-color:color-mix(in srgb,var(--accent) 30%, transparent); }
.event { justify-content:space-between; }
.event strong { font-family:var(--mono); font-size:12px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.event small { flex:none; font-size:11px; }
.text { display:block; margin-top:2px; line-height:1.55; max-height:3.1em; overflow:hidden; overflow-wrap:anywhere; }
dl { margin:0; border-bottom:1px solid var(--line); padding:10px 0; overflow-wrap:anywhere; }
dd { margin:4px 0 0; white-space:pre-wrap; }
@media(max-height:800px) {
  header { height:43px; }
  .summary { padding:11px 20px; }
  .summary strong { margin:6px 0 2px; }
  .tabs button { min-height:37px; }
  .exercise { padding:8px 10px; margin-bottom:4px; }
  .body { padding-block:7px 10px; }
  ol { margin-top:6px; }
  li button { padding-block:5px; }
  .node { top:10px; }
}
@media(max-width:1000px){.inspector{border:0}.body{padding-inline:14px}.summary{padding:14px}.exercise{margin-inline:14px}}
</style>
