<script setup>
import { computed, nextTick, ref, shallowRef } from 'vue'
import {
  ArrowDown, ArrowLeftRight, ArrowUp, Braces, Check, ClipboardCopy, Columns2, FileInput,
  Table2, FileText, GitCompareArrows, ListFilter, Pencil, Plus, RotateCcw, ShieldCheck, X
} from '@lucide/vue'
import { checkText, compare, fileText } from './compare.mjs'

const props = defineProps({ read: Function, captureLabel:String, fromViewer:Function })
const emit = defineEmits(['draft'])
const dialog = ref(null)
const page = ref(null)
const shown = ref(false)
const inputs = ref(['',''])
const labels = ref(['',''])
const json = ref(false)
const trim = ref(false)
const fold = ref(false)
const changedOnly = ref(false)
const error = ref('')
const result = shallowRef(null)
const current = ref(0)
const pending = ref(false)
let inFlight=0
const generation = [0,0]
const picker = ref()
const slot = ref(0)
const titles = ['基准内容','新内容']
const rows = computed(() => result.value?.rows.filter(r => !changedOnly.value || r.kind !== 'same'))
const sizes = computed(() => inputs.value.map(text=>Array.from(text).length.toLocaleString('en-US')))
const hasText = computed(() => inputs.value.some(Boolean))

async function open(fromTable=false) {
  if (fromTable) edit()
  error.value=''
  shown.value=true
  await nextTick()
  if (!dialog.value.open) dialog.value.showModal()
  if (result.value) {
    page.value?.focus({preventScroll:true})
    go(current.value)
  } else dialog.value.querySelector('textarea')?.focus()
}
defineExpose({open})

function close() {
  shown.value=false
  pending.value=false
  generation[0]++
  generation[1]++
}
function replace(i,text,label) {
  generation[i]++
  inputs.value[i]=text
  labels.value[i]=label
  error.value=''
  emit('draft',hasText.value)
}
function setText(i,value,label='') {
  try { replace(i,checkText(value),label) }
  catch (err) { error.value=titles[i]+' · '+err.message }
}
function capture(i) {
  try {
    const value=props.read()
    setText(i,value.text,value.label)
  } catch (err) { error.value=err.message }
}
function captureTable(i) {
  try {
    const {text,label}=props.fromViewer()
    const value=checkText(text)
    if (!hasText.value) json.value=true
    replace(i,value,label)
  } catch (err) { error.value=err.message }
}
function swap() {
  const [left,right]=inputs.value
  const [l,r]=labels.value
  replace(0,right,r)
  replace(1,left,l)
}
function loadFile(i) {
  slot.value=i
  picker.value.value=''
  picker.value.click()
}
function dropped(event,i) {
  if (!event.dataTransfer?.types.includes('Files')) return
  event.preventDefault()
  const files=event.dataTransfer.files
  if (files.length!==1) {
    error.value='每侧一次只能导入一个 UTF-8 文本文件。'
    return
  }
  picked(files[0],i)
}
async function picked(file,i) {
  if (!file || pending.value) return
  const operation=++inFlight
  const token=++generation[i]
  pending.value=true
  try {
    const text=await fileText(file)
    if (token===generation[i]) replace(i,text,file.name)
  } catch (err) {
    if (token===generation[i]) error.value=err.message
  } finally { if (inFlight===operation) pending.value=false }
}
function paste(e,i) {
  const text=e.clipboardData?.getData('text/plain')
  if (!text) return
  const node=e.target
  const original=inputs.value[i]
  const before=original.slice(0,node.selectionStart)
  const after=original.slice(node.selectionEnd)
  try { checkText(before+text+after) }
  catch (err) { e.preventDefault(); error.value=err.message }
}
function resume() {
  edit()
  nextTick(()=>dialog.value.querySelector('textarea')?.focus())
}
function edit() {
  result.value=null
  error.value=''
  changedOnly.value=false
}
function reset() {
  edit()
  replace(0,'','')
  replace(1,'','')
  json.value=trim.value=fold.value=false
  nextTick(()=>dialog.value.querySelector('textarea')?.focus())
}
function advance() {
  edit()
  replace(0,inputs.value[1],labels.value[1])
  replace(1,'','')
  nextTick(()=>dialog.value.querySelectorAll('textarea')[1]?.focus())
}
async function go(index) {
  const count=result.value?.blocks.length
  if (!count) return
  current.value=(index+count)%count
  await nextTick()
  const row=page.value?.querySelector('[data-row="'+result.value?.blocks[current.value]+'"]')
  if (!row) return
  // On a wrapped log line the changed character may be many screens down.
  const mark=Array.from(row.querySelectorAll('mark')).find(el=>el.textContent && el.getClientRects().length)
  const target=mark || row
  const box=target.getBoundingClientRect()
  const viewport=page.value.getBoundingClientRect()
  page.value.scrollTop+=box.top-viewport.top-Math.max(8,(viewport.height-box.height)/2)
}
function run() {
  try {
    error.value=''
    const report=compare(...inputs.value,{json:json.value,trim:trim.value,fold:fold.value})
    result.value=report
    current.value=0
    nextTick(()=>{ page.value?.focus({preventScroll:true}); go(0) })
  } catch (err) { error.value=err.message }
}
function keydown(e) {
  if (e.isComposing || pending.value) return
  if (!result.value && (e.ctrlKey || e.metaKey) && e.key==='Enter' && hasText.value) run()
  else if (result.value && e.key==='F3') go(current.value+(e.shiftKey?-1:1))
  else return
  e.preventDefault()
  e.stopPropagation()
}
</script>
<template>
  <dialog class="comparison" aria-label="内容对比" ref="dialog" @close="close" @keydown="keydown">
    <template v-if="shown">
      <header>
        <span class="symbol"><GitCompareArrows :size="19"/></span>
        <h2>内容对比</h2>
        <span class="spacer"></span>
        <button class="btn sm ghost clear" :disabled="!hasText && !error" @click="reset"><RotateCcw :size="14"/>清空对比</button>
        <button class="icon-btn" aria-label="关闭内容对比" @click="dialog.close()"><X :size="17"/></button>
      </header>
      <template v-if="!result">
        <div class="options">
          <div class="modes" role="group" aria-label="对比模式">
            <button :aria-pressed="!json" @click="json=false; error=''"><FileText :size="14"/>文本</button>
            <button :aria-pressed="json" @click="json=true; error=''"><Braces :size="14"/>JSON</button>
          </div>
          <span v-if="json" class="muted">整理对象键顺序，保留数组顺序及数字原文</span>
          <template v-else>
            <label><input type="checkbox" v-model="trim">忽略行首尾空白</label>
            <label><input type="checkbox" v-model="fold">忽略大小写</label>
          </template>
          <span class="spacer"></span>
          <button class="icon-btn" title="交换两侧内容" :disabled="!hasText || pending" @click="swap"><ArrowLeftRight :size="16"/></button>
        </div>
        <div class="drafts">
          <section v-for="(name,i) of titles" :key="name" :aria-label="name+'编辑区'"
            @dragover="$event.dataTransfer.types.includes('Files') && $event.preventDefault()" @drop="dropped($event,i)">
            <div class="bar">
              <b>{{name}}</b>
              <span class="spacer"></span>
              <button v-if="fromViewer" class="btn sm from-table" :disabled="pending" @click="captureTable(i)"
                title="取查看器中的匹配行和可见列" :aria-label="'取查看器数据为'+name"><Table2 :size="14"/>取表格</button>
              <button v-if="read" class="btn sm" :disabled="pending" @click="capture(i)" :title="captureLabel">
                <ClipboardCopy :size="14"/>{{captureLabel}}
              </button>
              <button class="icon-btn" :disabled="pending" :aria-label="'从文件导入'+name" title="导入 UTF-8 文本文件" @click="loadFile(i)"><FileInput :size="16"/></button>
            </div>
            <textarea :value="inputs[i]" :aria-label="name" class="mono" spellcheck="false" autocomplete="off" autocapitalize="off"
              :placeholder="i ? '粘贴更新后的内容，或从当前标签取用…' : '粘贴原始内容，或拖入 UTF-8 文件…'"
              @input="setText(i,$event.target.value); $event.target.value=inputs[i]" @paste="paste($event,i)"></textarea>
            <div class="meta muted">
              <span class="truncate">{{labels[i]|| (inputs[i] ? '手动输入' : '每侧最多 256 KiB · 2,000 行')}}</span>
              <span class="spacer"></span>
              <span class="mono">{{sizes[i]}} 字符</span>
            </div>
          </section>
          <input type="file" ref="picker" aria-label="导入文本文件" hidden @change="picked($event.target.files[0],slot)">
        </div>
      </template>
      <template v-else>
        <div class="options summary">
          <span class="count changed">修改 {{result.totals.changed}}</span>
          <span class="count added">新增 {{result.totals.added}}</span>
          <span class="count removed">删除 {{result.totals.removed}}</span>
          <span class="spacer"></span>
          <button class="btn sm" :disabled="!result.blocks.length" :aria-pressed="changedOnly" @click="changedOnly=!changedOnly; go(current)">
            <ListFilter :size="14"/>只看差异
          </button>
          <div v-if="result.blocks.length" class="nav">
            <button class="icon-btn" title="上一处差异 (Shift + F3)" @click="go(current-1)"><ArrowUp :size="15"/></button>
            <span role="status">{{current+1}} / {{result.blocks.length}} 处</span>
            <button class="icon-btn" title="下一处差异 (F3)" @click="go(current+1)"><ArrowDown :size="15"/></button>
          </div>
          <span v-else class="same-hint" role="status"><Check :size="15"/>按当前规则内容一致</span>
        </div>
        <div class="report">
          <div class="headings"><b v-for="(name,i) of titles" :key="name">{{name}} <span class="muted">{{labels[i]}}</span></b></div>
          <div class="diff mono" ref="page" role="region" aria-label="逐行差异" tabindex="0">
            <div v-for="row of rows" :key="row.id" :class="['change',row.kind,{selected:row.block===current}]" :data-row="row.id">
              <div v-for="(side,i) of ['left','right']" :key="side" :class="['cell',side,{absent:!row[side]}]">
                <template v-if="row[side]">
                  <span class="num">{{row[side]}}</span>
                  <span class="sign">{{row.kind==='same'?'':i?'+':'−'}}</span>
                  <span class="line"><template v-for="(part,k) of (i ? row.after : row.before)" :key="k"><mark v-if="k===1">{{part}}</mark><template v-else>{{part}}</template></template></span>
                </template>
              </div>
            </div>
          </div>
        </div>
      </template>
      <div v-if="error" role="alert" class="error">{{error}}</div>
      <footer>
        <span class="muted note" v-if="!result"><ShieldCheck :size="15"/>仅在本页保留。关闭窗口可继续编辑，刷新后清空。</span>
        <span class="muted note" v-else><Columns2 :size="15"/>{{json?'JSON · 整理键顺序':'文本'+(trim?' · 忽略行首尾空白':'')+(fold?' · 忽略大小写':'')}}</span>
        <span class="spacer"></span>
        <template v-if="result">
          <button class="btn" @click="resume"><Pencil :size="14"/>继续编辑</button>
          <button class="btn primary" @click="advance"><Plus :size="15"/>以新内容为基准</button>
        </template>
        <button v-else class="btn primary" :disabled="!hasText || pending" @click="run"><GitCompareArrows :size="15"/>开始对比</button>
      </footer>
    </template>
  </dialog>
</template>
<style scoped>
.comparison { width:min(1080px,94vw); max-width:none; height:min(740px,88dvh); max-height:none; color:var(--text); background:var(--surface); border:1px solid var(--line); padding:0; border-radius:16px; box-shadow:0 30px 110px #0b153d42; overflow:hidden; }
.comparison[open] { display:flex; flex-direction:column; }
.comparison::backdrop { background:#10182d69; backdrop-filter:blur(2px); }
header,footer,.bar,.meta,.options,.modes,.nav,.note,.same-hint,label { display:flex; align-items:center; gap:9px; }
header,footer { padding:14px 20px; flex:none; }
header { border-bottom:1px solid var(--line); }
h2 { font-size:16px; font-weight:650; }
.symbol { width:31px; height:31px; border-radius:9px; display:grid; place-items:center; color:var(--accent); background:var(--tint); }
.clear { color:var(--muted); }
.options { flex:none; padding:12px 20px; gap:16px; flex-wrap:wrap; font-size:12px; }
label { gap:6px; color:var(--subtle); }
.modes { gap:2px; background:var(--soft); padding:3px; border-radius:8px; }
.modes button { padding:4px 11px; gap:5px; color:var(--muted); }
[aria-pressed=true] { background:var(--tint); color:var(--accent); }
.modes button[aria-pressed=true] { color:var(--accent); background:var(--surface); box-shadow:0 1px 4px #0d214919; }
.drafts,.headings,.change { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); }
.drafts,.report { flex:1; min-height:0; margin:0 20px; }
.drafts { gap:12px; }
section,.report { display:flex; flex-direction:column; min-height:0; border:1px solid var(--input-border); border-radius:10px; overflow:hidden; }
section:focus-within { border-color:var(--accent); box-shadow:0 0 0 2px var(--tint); }
.bar,.headings { padding:8px 10px 8px 14px; border-bottom:1px solid var(--line); background:var(--panel); flex:none; }
b { font-size:13px; font-weight:600; }
textarea { padding:14px; flex:1; min-height:0; width:100%; resize:none; outline:none; line-height:1.7; overflow:auto; white-space:pre; }
.meta { padding:6px 12px; font-size:11px; border-top:1px solid var(--line); }
.meta .mono { white-space:nowrap; }
.error { padding:10px 20px 0; color:var(--red); }
.note { font-size:12px; gap:6px; }
.count { font-size:12px; font-weight:550; border-radius:6px; padding:5px 9px; }
.count.changed { color:var(--orange); background:color-mix(in srgb,var(--orange) 10%,transparent); }
.count.added { color:var(--green); background:color-mix(in srgb,var(--green) 10%,transparent); }
.count.removed { color:var(--red); background:color-mix(in srgb,var(--red) 9%,transparent); }
.nav { font-variant-numeric:tabular-nums; gap:6px; }
.same-hint { color:var(--green); }
.headings { padding:0; }
.headings b { min-width:0; padding:11px 14px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.headings .muted { margin-left:6px; font-size:11px; font-weight:400; }
.diff { min-height:0; flex:1; overflow:auto; line-height:1.75; font-size:13px; padding:6px 0 36px; outline-offset:-2px; }
.cell { display:flex; align-items:baseline; padding:1px 9px 1px 0; min-height:24px; }
.cell.right,.headings b+b { border-left:1px solid var(--line); }
.cell.absent { background:var(--soft); }
.num,.sign { color:var(--faint); flex:none; user-select:none; font-size:11px; }
.num { width:40px; text-align:right; }
.sign { width:22px; text-align:center; font-weight:600; }
.line { white-space:pre-wrap; overflow-wrap:anywhere; min-width:0; }
.change:not(.same) .cell:not(.absent) { --shade:var(--green); background:color-mix(in srgb,var(--shade) 9%,var(--surface)); }
.change:not(.same) .cell.left:not(.absent) { --shade:var(--red); }
.change:not(.same) :is(.num,.sign) { color:var(--shade); }
.change.selected { box-shadow:inset 3px 0 var(--accent); }
mark { background:color-mix(in srgb,var(--shade) 22%,transparent); color:var(--text); border-radius:2px; }
@media (min-width:721px) and (max-width:920px) {
  .bar { gap:4px; padding-inline:8px; }
  .bar .btn { padding-inline:6px; }
}
@media(max-width:720px) {
  .comparison { height:96dvh; width:96vw; border-radius:12px; }
  header,footer,.options { padding:9px 11px; gap:7px; }
  .drafts,.report { margin:0 10px; }
  .drafts { grid-template-columns:1fr; grid-template-rows:repeat(2,minmax(0,1fr)); gap:8px; }
  .bar { padding:4px 7px; gap:4px; }
  .bar .btn { padding-inline:5px; font-size:11px; gap:4px; }
  .bar b { font-size:12px; }
  .bar .btn svg { display:none; }
  .meta { padding:4px 8px; }
  .modes button { padding:4px 6px; }
  .options { font-size:11px; }
  .options .muted { max-width:45%; }
  .options .spacer { display:none; }
  .count { padding:3px 6px; }
  textarea { padding:8px; font-size:12px; }
  .note { font-size:11px; }
  .error { font-size:12px; padding:6px 12px 0; }
  .headings { display:none; }
  .change { display:block; }
  .cell.right { border-left:none; }
  .absent,.same .right { display:none; }
  .num { width:34px; }
  .diff { font-size:12px; }
  footer { flex-wrap:wrap; }
  footer .note { flex:1 0 40%; }
  footer .btn { padding:0 8px; font-size:12px; }
  footer .spacer { display:none; }
}
@media(max-height:550px) {
  .comparison[open] { overflow:auto; height:98dvh; }
  .drafts { min-height:340px; }
  .report { min-height:178px; }
}
</style>
