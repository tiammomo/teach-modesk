<script setup>
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import {
  ArrowDown, ArrowUp, ArrowUpDown, ArrowRight, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight,
  Braces, ClipboardCopy, Columns3, Copy, Download, FileInput, FileSpreadsheet, Filter, FolderTree,
  GitCompareArrows, PanelRight, Pencil, RotateCcw, Search, ShieldCheck, Table2, X,
} from '@lucide/vue'
import { checked,readFile,formats,parseSource,table,matches,cellPath,cellText,kind,convert } from './inspect.mjs'

const props=defineProps({read:Function,captureLabel:String})
const emit=defineEmits(['draft','ready','compare'])
const dialog=ref(),input=ref(),picker=ref(),filter=ref(),grid=ref(),pathInput=ref()
const source=ref(''),label=ref(''),format=ref('auto'),pathDraft=ref('')
const shown=ref(false),busy=ref(false),error=ref(''),notice=ref(''),incoming=shallowRef(null)
const size=computed(()=>Math.ceil(new TextEncoder().encode(source.value).length/1024).toLocaleString('en-US')+' KiB')
const doc=shallowRef(null),data=shallowRef(null)
const query=ref(''),hidden=ref(new Set()),sort=ref(-1),desc=ref(false),page=ref(1)
const picked=ref(null),panel=ref(''),perPage=40
const compact=()=>window.innerWidth<820
const visible=computed(()=>data.value?.columns.map((_,i)=>i).filter(i=>!hidden.value.has(i))||[])
const filtered=computed(()=>data.value?matches(data.value,visible.value,query.value,sort.value,desc.value):[])
const pages=computed(()=>Math.max(1,Math.ceil(filtered.value.length/perPage)))
const rows=computed(()=>filtered.value.slice((page.value-1)*perPage,page.value*perPage))
const position=computed(()=>picked.value===null?-1:filtered.value.indexOf(picked.value))
const type=computed(()=>formats.find(([k])=>k===doc.value?.format)?.[1])
const pathPending=computed(()=>!!data.value && data.value.path!==pathDraft.value)
const blocked=computed(()=>!!incoming.value || pathPending.value || busy.value)
const manualPath=ref('')
const canNavigate=computed(()=>doc.value && !doc.value.grid)
const sample='{"data":[\n  {"order_no":"MO20261208108","city":"杭州","amount":599,"status":"已完成"},\n  {"order_no":"MO20261208107","city":"南京","amount":268.5,"status":"待发货"},\n  {"order_no":"MO20261208106","city":"成都","amount":129,"status":"运输中"}\n]}'
let job=0
watch(source,()=>emit('draft',!!source.value))
watch(data,()=>emit('ready',!!data.value))
watch(rows,async list=>{
  if (!list.includes(picked.value)) picked.value=list[0]??null
  await nextTick()
  if (grid.value) grid.value.scrollTop=0
})
watch(query,()=>{page.value=1})
function feedback() {error.value='';notice.value=''}
function focusFirst() {
  nextTick(()=> (data.value?filter:input).value?.focus({preventScroll:true}))
}
async function open(proposal) {
  shown.value=true
  feedback()
  await nextTick()
  if (!dialog.value.open) dialog.value.showModal()
  if (proposal) propose(proposal)
  focusFirst()
}
function snapshot() {
  if (!data.value) throw new Error('请先在数据查看器中打开表格。')
  if (blocked.value) throw new Error('请先在数据查看器中确认数据和路径。')
  const text=convert(data.value,visible.value,filtered.value,'json')
  return {text,label:'查看器 · '+filtered.value.length+' 行 · '+visible.value.length+' 列'}
}
function compareRows() {
  if (blocked.value) return
  dialog.value.close()
  emit('compare')
}
defineExpose({open,snapshot})
function close() {
  job++
  shown.value=false
  incoming.value=null
  busy.value=false
}
function resetView() {
  page.value=1
  picked.value=null
  query.value=''
  if (grid.value) grid.value.scrollLeft=0
  hidden.value=new Set()
  sort.value=-1
  desc.value=false
  panel.value=compact()?'':'detail'
  feedback()
}
function edit() {
  doc.value=null
  data.value=null
  pathDraft.value=''
  resetView()
  focusFirst()
}
function clear() {
  job++
  busy.value=false
  incoming.value=null
  source.value=label.value=''
  format.value='auto'
  manualPath.value=''
  edit()
}
function setGrid(next,path) {
  data.value=next
  pathDraft.value=path
  resetView()
  focusFirst()
}
function preview() {
  feedback()
  try {
    const parsed=parseSource(source.value,format.value)
    let t,warning
    try {
      t=table(parsed,parsed.grid?undefined:manualPath.value||parsed.path)
    } catch(e) {
      if (!parsed.path || manualPath.value) throw e
      t=table(parsed,'')
      warning='建议路径的内容超过表格上限，已打开根节点。可输入其他路径。'
    }
    doc.value=parsed
    setGrid(t,t.path)
    if (warning) error.value=warning
  } catch (e) {error.value=e.message}
}
function drill(pointer) {
  try {setGrid(table(doc.value,pointer),pointer)}
  catch (e) {error.value=e.message;notice.value='';pathInput.value?.focus()}
}
function use(proposal) {
  incoming.value=null
  edit()
  manualPath.value=''
  source.value=proposal.text
  format.value=proposal.format||'auto'
  label.value=proposal.label
  preview()
}
function propose(proposal) {
  feedback()
  try {
    const text=checked(proposal.text)
    const next={text,label:proposal.label,format:proposal.format}
    if (source.value && source.value!==text) incoming.value=next
    else use(next)
  } catch (e) {error.value=e.message}
}
function capture() {
  try {propose(props.read())} catch (e) {error.value=e.message}
}
function change(event) {
  job++
  busy.value=false
  try {source.value=checked(event.target.value);label.value='';incoming.value=null;feedback()}
  catch(e) {error.value=e.message;event.target.value=source.value}
}
async function load(files) {
  if (!files.length || busy.value) return
  if (files.length!==1) {error.value='请一次选择一个文件。';return}
  const id=++job,file=files[0]
  busy.value=true
  try {
    const text=await readFile(file)
    const ext=file.name.split('.').at(-1).toLowerCase()
    const hint=new Map([['json','json'],['csv','csv'],['tsv','tsv'],['jsonl','ndjson'],['ndjson','ndjson'],['log','lines']])
    if (job===id) propose({text,label:file.name,format:hint.get(ext)})
  } catch(e) {if (job===id) error.value=e.message}
  finally {if (job===id) busy.value=false}
}
function drop(event) {
  if (!event.dataTransfer.types.includes('Files')) return
  event.preventDefault()
  load(event.dataTransfer.files)
}
function order(i) {
  if (sort.value!==i) {sort.value=i;desc.value=false}
  else if (!desc.value) desc.value=true
  else {sort.value=-1;desc.value=false}
  page.value=1
}
function toggle(i) {
  if (hidden.value.has(i)) hidden.value.delete(i)
  else if (visible.value.length>1) {
    hidden.value.add(i)
    if (i===sort.value) sort.value=-1
  }
  page.value=1
}
function switchRecord(delta) {
  const next=position.value+delta
  if (next<0 || next>=filtered.value.length) return
  picked.value=filtered.value[next]
  page.value=Math.floor(next/perPage)+1
  nextTick(()=>grid.value?.querySelector('.current')?.scrollIntoView({block:'nearest'}))
}
function select(i) {
  picked.value=i
  panel.value='detail'
}
function fieldPath(c) {
  if (!data.value || picked.value===null) return null
  return cellPath(data.value,picked.value,c)
}
function display(v) {
  if (v===undefined) return '未提供'
  if (v===null) return 'null'
  return v===''?'""':cellText(v)
}
function cell(i,c) {return data.value.rows[i][c]}
async function copy(text) {
  feedback()
  try {
    await navigator.clipboard.writeText(text)
    notice.value='已复制到剪贴板'
  } catch {error.value='浏览器未允许复制，请选中文字手动复制。'}
}
function save(fmt) {
  if (blocked.value) return
  feedback()
  try {
    const output=convert(data.value,visible.value,filtered.value,fmt)
    const mime=fmt==='csv'?'text/csv':'application/json'
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([output],{type:mime+';charset=utf-8'}))
    link.download='desk-data.'+fmt
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),1500)
    notice.value='已导出 '+filtered.value.length+' 行 · '+visible.value.length+' 列'
  } catch(e) {error.value=e.message}
}
function keys(e) {
  if (e.isComposing || e.defaultPrevented) return
  if (e.key==='Escape' && incoming.value) incoming.value=null
  else if (e.key==='Escape' && panel.value && data.value && compact()) {panel.value='';focusFirst()}
  else if ((e.metaKey||e.ctrlKey) && e.key==='Enter' && !data.value && !incoming.value && !busy.value) preview()
  else return
  e.preventDefault()
  e.stopPropagation()
}
</script>

<template>
  <dialog ref="dialog" aria-label="数据查看器" class="viewer" @close="close" @keydown="keys"
    @dragover="$event.dataTransfer.types.includes('Files') && $event.preventDefault()" @drop="drop">
    <template v-if="shown">
      <header>
        <span class="symbol"><Table2 :size="18"/></span><h2>数据查看器</h2>
        <span v-if="data" class="badge">{{type}}</span>
        <span class="muted truncate filename">{{label}}</span>
        <span class="spacer"/>
        <button v-if="data" class="btn sm ghost" @click="edit"><Pencil :size="13"/>编辑原文</button>
        <button class="icon-btn" title="清空数据" aria-label="清空数据" :disabled="!source && !busy && !error" @click="clear"><RotateCcw :size="15"/></button>
        <button class="icon-btn" title="关闭数据查看器" @click="dialog.close()"><X :size="17"/></button>
      </header>
      <div v-if="incoming" class="prompt" role="alert">
        <span>替换当前草稿并查看{{incoming.label}}？</span><span class="spacer"/>
        <button class="btn sm" @click="incoming=null">保留原稿</button>
        <button class="btn sm primary" @click="use(incoming)">替换并查看</button>
      </div>
      <div v-if="error" role="alert" class="failure">{{error}}</div>
      <template v-if="!data">
        <div class="inputs">
          <select class="input" aria-label="输入格式" v-model="format" @change="manualPath='';feedback()">
            <option v-for="[id,name] of formats" :key="id" :value="id">{{name}}</option>
          </select>
          <button class="btn" :disabled="busy" @click="picker.value='';picker.click()"><FileInput :size="15"/>导入文件</button>
          <input type="file" hidden ref="picker" aria-label="选择数据文件" @change="load($event.target.files)">
          <button class="btn" :disabled="busy" @click="capture"><ClipboardCopy :size="15"/>{{captureLabel}}</button>
          <span class="spacer"/>
          <button class="btn ghost" :disabled="busy" @click="propose({text:sample,label:'订单示例',format:'json'})">试用示例<ArrowRight :size="14"/></button>
        </div>
        <label class="source-path" v-if="['json','ndjson'].includes(format)">
          JSON Pointer
          <input class="input mono" placeholder="可选，如 /data/items" v-model="manualPath" maxlength="2048" spellcheck="false">
        </label>
        <div class="editor">
          <div class="caption"><Braces :size="15"/>输入内容<span class="spacer"/><span>{{size}} / 1 MiB</span></div>
          <textarea class="mono" ref="input" aria-label="待查看内容" :value="source" spellcheck="false" autocomplete="off" autocapitalize="off"
            placeholder="粘贴内容，或拖入一个 UTF-8 文件…&#10;&#10;支持 JSON、JSON Lines、CSV、TSV 和逐行文本。&#10;CSV 和 TSV 的第一行用作列名。"
            @input="change"/>
        </div>
        <footer>
          <span class="note"><ShieldCheck :size="15"/>仅在本页处理，刷新后清空</span><span class="spacer"/>
          <button class="btn primary" :disabled="!source.trim() || busy || !!incoming" @click="preview"><Table2 :size="15"/>查看数据</button>
        </footer>
      </template>
      <template v-else>
        <div class="toolbar">
          <form v-if="canNavigate" class="field path" @submit.prevent="drill(pathDraft)">
            <button type="button" class="icon-btn" title="查看根节点" @click="drill('')"><FolderTree :size="15"/></button>
            <input v-model="pathDraft" @input="feedback" maxlength="2048" ref="pathInput" class="mono" aria-label="JSON Pointer 路径" placeholder="根节点 · JSON Pointer" spellcheck="false">
            <button class="icon-btn" title="打开路径"><ArrowRight :size="15"/></button>
          </form>
          <label class="field query"><Search :size="15"/><input v-model="query" ref="filter" aria-label="搜索可见列" placeholder="搜索可见列…">
            <button v-if="query" class="icon-btn" title="清除搜索" @click="query=''"><X :size="14"/></button>
          </label>
          <button class="btn" :aria-pressed="panel==='columns'" title="管理可见列" @click="panel=panel==='columns'?'':'columns'"><Columns3 :size="15"/>列 {{visible.length}} / {{data.columns.length}}</button>
          <button class="btn" :aria-pressed="panel==='detail'" @click="panel=panel==='detail'?'':'detail'"><PanelRight :size="15"/>行详情</button>
        </div>
        <div class="path-warning" v-if="pathPending">
          <span class="truncate" role="status" :title="data.path">尚未切换，当前显示 {{data.path||'根节点'}}</span>
          <button class="btn sm" @click="pathDraft=data.path;feedback()">还原路径</button>
        </div>
        <div class="content">
          <div ref="grid" class="viewport" aria-label="查看器表格" role="region" tabindex="0">
            <table>
              <thead><tr><th>#</th>
                <th v-for="c of visible" :key="c" :aria-sort="sort===c ? desc?'descending':'ascending':'none'">
                  <button @click="order(c)" :title="data.labels[c]"><span class="truncate">{{data.labels[c]}}</span>
                    <component :is="sort!==c?ArrowUpDown:desc?ArrowDown:ArrowUp" :size="13"/>
                  </button>
                </th>
              </tr></thead>
              <tbody>
                <tr v-for="i of rows" :key="i" :class="{current:i===picked}" @click="select(i)">
                  <td><button :aria-label="'查看第 '+(i+1)+' 行'" @click.stop="select(i)">{{i+1}}</button></td>
                  <td v-for="c of visible" :key="c" :class="kind(cell(i,c))">{{display(cell(i,c)).slice(0,500)}}</td>
                </tr>
              </tbody>
            </table>
            <p v-if="!rows.length" class="empty">{{query?'没有匹配的记录':'当前范围没有记录'}}</p>
          </div>
          <section v-if="panel" class="inspector" :aria-label="panel==='columns'?'可见列设置':'当前行详情'">
            <div class="caption">
              <template v-if="panel==='columns'">可见列 <span class="spacer"/><button class="btn sm ghost" @click="hidden.clear();page=1">显示全部</button></template>
              <template v-else>行详情 <strong v-if="picked!==null" class="mono">#{{picked+1}}</strong><span class="spacer"/>
                <button class="icon-btn" title="上一条记录" :disabled="position<=0" @click="switchRecord(-1)"><ChevronLeft :size="16"/></button>
                <button class="icon-btn" title="下一条记录" :disabled="position<0 || position===filtered.length-1" @click="switchRecord(+1)"><ChevronRight :size="16"/></button>
              </template>
              <button class="icon-btn" title="收起详情" @click="panel='';focusFirst()"><X :size="14"/></button>
            </div>
            <div v-if="panel==='columns'" class="fields">
              <p class="muted">隐藏列不参与搜索和导出。至少保留一列。</p>
              <label v-for="(column,c) of data.labels" :key="c"><input type="checkbox" :checked="!hidden.has(c)"
                :disabled="!hidden.has(c) && visible.length===1" @change="toggle(c)"><span class="truncate">{{column}}</span></label>
            </div>
            <div v-else-if="picked!==null" :key="picked" class="values">
              <div v-for="c of visible" :key="c" class="field-value">
                <div class="key">
                  <b class="truncate" :title="data.labels[c]">{{data.labels[c]}}</b><span class="tag">{{kind(cell(picked,c))}}</span>
                  <span class="spacer"/>
                  <button v-if="fieldPath(c) && cell(picked,c)!==undefined" class="icon-btn" :title="'复制路径 '+fieldPath(c)" @click="copy(fieldPath(c))"><FolderTree :size="14"/></button>
                  <button v-if="cell(picked,c)!==undefined" class="icon-btn" :title="'复制值 · '+data.labels[c]" @click="copy(cellText(cell(picked,c)))"><Copy :size="14"/></button>
                </div>
                <pre :class="kind(cell(picked,c))" tabindex="0">{{display(cell(picked,c))}}</pre>
                <button v-if="fieldPath(c) && ['array','object'].includes(kind(cell(picked,c)))" class="btn sm" @click="drill(fieldPath(c))">打开子节点<ArrowRight :size="13"/></button>
              </div>
            </div>
            <p v-else class="empty">没有可查看的记录</p>
          </section>
        </div>
        <footer>
          <span class="note"><Filter :size="13"/>{{filtered.length}} / {{data.rows.length}} 行</span>
          <div class="nav">
            <button class="icon-btn" title="第一页" :disabled="page===1" @click="page=1"><ChevronsLeft :size="15"/></button>
            <button class="icon-btn" title="上一页" :disabled="page===1" @click="page--"><ChevronLeft :size="16"/></button>
            <span>{{page}} / {{pages}}</span>
            <button class="icon-btn" title="下一页" :disabled="page===pages" @click="page++"><ChevronRight :size="16"/></button>
            <button class="icon-btn" title="最后一页" :disabled="page===pages" @click="page=pages"><ChevronsRight :size="15"/></button>
          </div>
          <span class="spacer"/>
          <span role="status" class="note">{{notice||'导出全部匹配行的可见列'}}</span>
          <button class="btn" title="在内容对比中取用匹配行" :disabled="blocked" @click="compareRows"><GitCompareArrows :size="14"/>对比</button>
          <button class="btn" title="导出 CSV" :disabled="blocked" @click="save('csv')"><FileSpreadsheet :size="14"/>CSV</button>
          <button class="btn primary" title="导出 JSON" :disabled="blocked" @click="save('json')"><Download :size="14"/>JSON</button>
        </footer>
      </template>
    </template>
  </dialog>
</template>
<style scoped>
.viewer { width:min(1180px,95vw); max-width:none; height:min(760px,90dvh); max-height:none; background:var(--surface); color:var(--text); border:1px solid var(--line); border-radius:15px; padding:0; overflow:hidden; box-shadow:0 25px 100px #08163644; }
.viewer[open] {display:flex; flex-direction:column}
.viewer::backdrop {background:#10172f66;backdrop-filter:blur(3px)}
header,footer,.toolbar,.inputs,.caption,.field,.key,.note,.nav,.prompt {display:flex;align-items:center;gap:9px;flex:none}
header,footer,.toolbar,.inputs {padding:14px 18px}
header {border-bottom:1px solid var(--line)}
h2 {font-size:16px;font-weight:650;white-space:nowrap}
.symbol {border-radius:9px;width:32px;height:32px;display:grid;place-items:center;flex:none;background:var(--tint);color:var(--accent)}
.badge,.tag {border-radius:5px;background:var(--soft);color:var(--muted);font:11px var(--mono);padding:3px 7px;white-space:nowrap}
.filename {font-size:12px}
.failure,.prompt {padding:9px 18px;overflow-wrap:anywhere;max-height:100px;overflow:auto;flex:none}
.prompt {background:var(--tint);flex-wrap:wrap}
.failure {color:var(--red)}
.inputs,.toolbar,footer {flex-wrap:wrap}
.editor,.content {flex:1;min-height:0;overflow:hidden;border:1px solid var(--input-border);border-radius:9px;display:flex;margin:0 18px}
.path-warning,.source-path {display:flex;align-items:center;gap:9px;padding:0 18px 10px;color:var(--muted);font-size:12px}
.path-warning {color:var(--orange)}
.source-path input {flex:1}
.editor {flex-direction:column}
.caption {font-weight:550;background:var(--panel);padding:5px 10px 5px 14px;min-height:41px;border-bottom:1px solid var(--line)}
.caption .mono {color:var(--accent)}
.editor .caption span:last-child {font-weight:400;color:var(--muted);font-size:12px}
.editor:focus-within,.field:focus-within {border-color:var(--accent);box-shadow:0 0 0 2px var(--tint)}
textarea {flex:1;min-height:110px;padding:18px;resize:none;outline:none;line-height:1.8}
.note,.nav {color:var(--muted);font-size:12px;gap:5px;font-variant-numeric:tabular-nums}
.nav {gap:2px}
.nav span {min-width:46px;text-align:center}
.field {background:var(--panel);border:1px solid var(--input-border);border-radius:7px;gap:5px;color:var(--muted);height:32px;padding:0 2px;flex:1 0 150px;min-width:0}
.query {padding-left:10px;gap:7px}
.field input {flex:1;color:var(--text);outline:none;font-size:12px}
.btn[aria-pressed=true] {color:var(--accent);background:var(--tint);border-color:transparent}
.content {position:relative}
.viewport {flex:1;min-width:0;overflow:auto;outline-offset:-2px}
table {width:100%;border-collapse:separate;border-spacing:0;text-align:left;font-size:12px}
th,td {padding:0 12px;white-space:pre;overflow:hidden;text-overflow:ellipsis;min-width:92px;max-width:310px;max-height:38px;height:37px;border-right:1px solid var(--line);border-bottom:1px solid var(--line)}
th {position:sticky;top:0;z-index:1;height:41px;background:var(--panel);font-weight:550}
th button {width:100%;justify-content:space-between;font-weight:550;gap:14px;min-height:30px}
th button svg {color:var(--muted)}
th[aria-sort]:not([aria-sort=none]) button,th[aria-sort]:not([aria-sort=none]) svg {color:var(--accent)}
th:first-child,td:first-child {position:sticky;left:0;min-width:44px;max-width:65px;text-align:center;color:var(--muted);background:var(--panel);padding:0}
th:first-child {z-index:2}
td:first-child button {width:100%;min-height:35px;padding:0 7px}
td {scroll-margin-top:41px;cursor:pointer;color:var(--subtle);white-space:nowrap;font-variant-numeric:tabular-nums}
tr:hover td {background:var(--hover)}
tr.current td {background:color-mix(in srgb,var(--accent) 8%,var(--surface))}
tr.current td:first-child {box-shadow:inset 3px 0 var(--accent);color:var(--accent)}
.number,.boolean {color:var(--blue)}
.object,.array {color:var(--accent)}
.missing,.null {font-style:italic;color:var(--muted)}
.inspector {flex:none;width:clamp(250px,27%,335px);border-left:1px solid var(--line);background:var(--surface);display:flex;flex-direction:column;min-width:0}
.inspector .caption {gap:3px}
.inspector .caption strong {margin-left:7px}
.fields,.values {overflow:auto;min-height:0}
.fields {padding:8px 12px}
.fields p {font-size:12px;padding:5px 6px 10px}
.fields label {display:flex;align-items:center;gap:9px;padding:8px;cursor:pointer;border-radius:5px}
.fields label:hover {background:var(--soft)}
.field-value {padding:9px 15px 11px;border-bottom:1px solid var(--line)}
.key {gap:4px;font-size:12px}
.key b {font-weight:600}
.tag {font-size:10px;padding:2px 4px}
.key button {width:23px;height:24px}
pre {font-size:12px;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere;margin-top:4px;overflow:auto;max-height:160px;outline-offset:-2px}
pre:focus-visible {outline:2px solid var(--accent)}
.field-value .btn {margin-top:6px}
.empty {color:var(--muted);padding:26px;text-align:center}
@media(max-width:819px) {
  .viewer {width:96vw;height:96dvh;border-radius:11px}
  header,footer,.toolbar,.inputs {padding:9px;gap:6px}
  h2 {font-size:14px}
  .filename {display:none}
  .content,.editor {margin:0 9px}
  .inspector {position:absolute;inset:0 0 0 auto;width:min(330px,100%);z-index:4;box-shadow:-6px 0 25px #0c12322b}
  .btn {font-size:12px;padding:0 8px}
  .path {flex-basis:100%}
  .query {flex-basis:120px}
  .note {font-size:11px}
  textarea {padding:10px;font-size:12px}
  .prompt,.failure {padding:7px 10px;font-size:12px}
}
@media(max-width:540px) {
  .toolbar .field {flex-basis:100%}
  .toolbar .btn {flex:1}
  .inputs .spacer, .badge {display:none}
  .inputs .btn, .inputs select {flex:1 0 42%}
  .editor .caption {font-size:12px}
  .editor .caption span:last-child {font-size:11px}
  footer .spacer {display:none}
  footer .note {flex:1}
  footer .nav {margin-left:auto}
  footer span[role=status] {flex:1 0 100%}
  footer .btn {flex:1}
  th,td {max-width:205px}
}
@media(max-height:545px) {
  .viewer[open] {height:97dvh;overflow:auto}
  .content,.editor {flex:1 0 210px}
}
</style>
