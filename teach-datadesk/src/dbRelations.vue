<script setup>
import { ref, computed, watch, nextTick } from 'vue'
import {
  Waypoints, ArrowLeft, ArrowRight, ArrowUpRight, X, Search, Table2, Columns3, ChevronRight,
  Link2, KeyRound, Layers3, Copy, FilePlus2, CircleAlert, ArrowDownLeft, Check, FileCode2,
} from '@lucide/vue'
import Diagram from './dbDiagram.vue'
import { relationGraph, tableId, tableLabel, searchTables, peerOf, direction, joinSQL } from './dbRelations'
import { engines, scriptTitle } from './db'

const props=defineProps(['source'])
const emit=defineEmits(['draft'])
const dialog=ref()
const opened=ref(false)
const graph=computed(()=>relationGraph(opened.value ? props.source?.schema || [] : []))
const history=ref([])
const current=ref(-1)
const center=computed(()=>graph.value.byId.get(history.value[current.value]) || graph.value.tables[0])
const links=computed(()=>graph.value.links.get(center.value) || [])
const active=ref(null)
const selected=computed(()=>links.value.find(link=>link.id===active.value) || links.value[0])
const draft=computed(()=>selected.value ? joinSQL(props.source.engine,selected.value) : '')
const canDraft=computed(()=>draft.value.length<=32000 && !/\\|\/\*|\x00/.test(draft.value))
const pane=ref('links')
const panes=computed(()=>[
  ['links','关联',links.value.length],
  ['columns','字段',center.value?.columns.length],
  ['indexes','索引',center.value?.indexes?.length || 0],
])
const list=ref()
const field=ref('')
const foreign=computed(()=>new Set(center.value?.foreignKeys?.flatMap(link=>link.columns) || []))
const query=ref('')
const search=ref()
const expanded=ref(false)
const position=ref(0)
const matches=computed(()=>searchTables(graph.value.tables,query.value))
const options=computed(()=>matches.value.slice(0,60))
const copied=ref('')
const code=ref()
const partial=computed(()=>graph.value.tables.some(table=>table.metadataIncomplete))

function open(table) {
  opened.value=true
  const target=table?.kind==='table' && graph.value.byId.get(tableId(table)) || graph.value.tables[0]
  history.value=target ? [tableId(target)] : []
  current.value=0
  reset()
  dialog.value.showModal()
}
function close() {
  dialog.value.close()
  opened.value=false
  history.value=[]
  query.value=''
}
function reset() {
  expanded.value=false
  query.value=''
  field.value=''
  active.value=null
  pane.value=links.value.length ? 'links':'columns'
  nextTick(()=>list.value?.scrollTo(0,0))
}
watch(()=>props.source?.schema,()=>{
  if (!opened.value) return
  history.value=center.value ? [tableId(center.value)] : []
  current.value=0
  reset()
})
watch(()=>props.source,()=>{if(opened.value) close()})
watch(draft,()=>{copied.value=''})
function move(step) {
  current.value+=step
  reset()
}
function jump(table,column='') {
  if (!table) return
  if (table!==center.value) {
    history.value.splice(current.value+1,Infinity,tableId(table))
    current.value++
  }
  reset()
  if (column) showColumn(column)
}
function changePane(id) {
  pane.value=id
  field.value=''
  nextTick(()=>list.value?.scrollTo(0,0))
}
function inspect(link) {
  field.value=''
  active.value=link.id
  pane.value='links'
  nextTick(()=>{
    const row=list.value?.querySelector('.selected')
    if (row) reveal(row)
  })
}
function reveal(row) {
  const area=list.value
  const bounds=area.getBoundingClientRect()
  const rect=row.getBoundingClientRect()
  if (rect.top<bounds.top) area.scrollTop-=bounds.top-rect.top
  if (rect.bottom>bounds.bottom) area.scrollTop+=rect.bottom-bounds.bottom
}
function showColumn(name) {
  const targets=links.value.filter(link=>
    (link.from===center.value && link.columns.includes(name)) ||
    (link.to===center.value && link.targetColumns.includes(name)))
  if (targets.length) {
    const index=field.value===name ? targets.indexOf(selected.value)+1 : 0
    inspect(targets[index%targets.length])
    field.value=name
    return
  }
  pane.value='columns'
  field.value=name
  nextTick(()=>{
    const row=list.value?.querySelector('.column.selected')
    if (row) reveal(row)
  })
}
function choose(result) {
  if (!result) return
  jump(result.table,result.field)
  search.value?.focus()
}
function onKey(event) {
  if (event.isComposing) return
  if (event.key==='Escape') {
    if (!expanded.value) return
    expanded.value=false
    query.value=''
  } else if (event.key==='Enter') {
    if (expanded.value) choose(options.value[position.value])
    else expanded.value=true
  } else if (event.key==='ArrowDown' || event.key==='ArrowUp') {
    const n=options.value.length
    const offset=event.key==='ArrowDown' ? 1:-1
    if (n) position.value=expanded.value ? (position.value+offset+n)%n : offset===1 ? 0 : n-1
    expanded.value=true
    nextTick(()=>dialog.value.querySelector('[aria-selected="true"]')?.scrollIntoView({block:'nearest'}))
  } else return
  event.preventDefault()
  event.stopPropagation()
}
function generate() {
  if (!canDraft.value || !selected.value) return
  const {from,to}=selected.value
  const title=scriptTitle(from.name+' × '+to.name)
  const sql=draft.value
  close()
  emit('draft',title,sql)
}
async function copy() {
  const text=draft.value
  try {
    await navigator.clipboard.writeText(text)
    if (text===draft.value) copied.value='ok'
  } catch {
    if (text===draft.value) {
      copied.value='manual'
      const selection=window.getSelection()
      if (code.value) selection?.selectAllChildren(code.value)
    }
  }
}
defineExpose({open})
</script>

<template>
  <dialog ref="dialog" class="modal db-relations" aria-label="表关系图" @cancel.prevent="close">
    <template v-if="opened">
      <header class="relations-head">
        <span class="graph-icon"><Waypoints :size="21"/></span>
        <div class="graph-title">
          <strong>表关系图</strong>
          <span class="truncate">{{source.name}}<span class="engine-caption"> · {{engines[source.engine]}}</span> · {{graph.tables.length}} 张表 · {{graph.count}} 个外键</span>
        </div>
        <div class="relations-nav">
          <button class="icon-btn" title="上一张表" :disabled="current<=0" @click="move(-1)"><ArrowLeft :size="16"/></button>
          <button class="icon-btn" title="下一张表" :disabled="current>=history.length-1" @click="move(1)"><ArrowRight :size="16"/></button>
          <div class="lookup">
            <Search :size="15"/>
            <input ref="search" role="combobox" v-model="query" placeholder="查找表或字段" aria-label="查找表或字段" autocomplete="off"
              aria-autocomplete="list" aria-controls="db-graph-options" :aria-expanded="expanded"
              :aria-activedescendant="expanded && options.length ? 'db-graph-option-'+position : undefined"
              @input="position=0;expanded=true" @click="expanded=true" @keydown="onKey" @blur="expanded=false">
            <div v-if="expanded" id="db-graph-options" class="options" role="listbox" aria-label="匹配的表" @mousedown.prevent>
              <button v-for="({table,field:matched},i) in options" :key="tableId(table)" :id="'db-graph-option-'+i"
                role="option" :aria-selected="position===i" tabindex="-1" @click="choose({table,field:matched})">
                <Table2 :size="14"/><span class="mono truncate">{{tableLabel(table)}}</span>
                <small v-if="matched" class="mono truncate">{{matched}}</small>
                <span v-else class="spacer"></span>
                <Check v-if="table===center" :size="14"/>
              </button>
              <p v-if="!options.length">没有匹配的表或字段</p>
              <p v-else-if="matches.length>options.length">显示前 60 张表，输入名称缩小范围</p>
            </div>
          </div>
        </div>
        <button class="icon-btn graph-close" title="关闭关系图" autofocus @click="close"><X :size="18"/></button>
      </header>
      <div v-if="source.expired || partial" class="db-truncated">
        <CircleAlert :size="14"/>{{source.expired?'连接已过期，显示上次读取的结构。':'部分元数据不可用，仅展示已确认的关联和索引。'}}
      </div>
      <div v-if="center" class="relation-body">
        <Diagram :center="center" :links="links" :selected="pane==='links'?selected:null" :field="field"
          @jump="jump" @select="inspect" @column="showColumn"/>
        <aside>
          <h3><Table2 :size="16"/><span class="truncate mono" :title="tableLabel(center)">{{tableLabel(center)}}</span></h3>
          <div class="switch">
            <button v-for="[id,label,count] in panes" :key="id" :aria-pressed="pane===id" @click="changePane(id)">
              {{label}} <span>{{count}}</span>
            </button>
          </div>
          <div class="inspector-list" ref="list" :key="pane">
            <template v-if="pane==='links'">
              <p v-if="!links.length">未找到当前账号可见的外键关系。</p>
              <div v-for="link in links" :key="link.id" class="relationship" :class="{selected:link===selected}">
                <button class="inspect" :aria-pressed="link===selected" @click="inspect(link)">
                  <span class="relation-name">
                    <component :is="link.from===center?ArrowUpRight:ArrowDownLeft" :size="15"/>
                    <b class="truncate mono" :title="tableLabel(peerOf(link,center))">{{tableLabel(peerOf(link,center))}}</b>
                    <small>{{direction(link,center)}}</small>
                  </span>
                  <span v-for="(column,i) in link.columns" :key="i" class="mapping mono">
                    <span class="truncate" :title="tableLabel(link.from)+'.'+column">{{column}}</span>
                    <ArrowRight :size="12"/>
                    <span class="truncate" :title="tableLabel(link.to)+'.'+link.targetColumns[i]">{{link.targetColumns[i]}}</span>
                  </span>
                  <small v-if="link.name" class="constraint truncate mono" :title="link.name">{{link.name}}</small>
                </button>
                <button v-if="link.from!==link.to" class="icon-btn" :title="'跳转到 '+tableLabel(peerOf(link,center))" @click="jump(peerOf(link,center))">
                  <ChevronRight :size="15"/>
                </button>
              </div>
            </template>
            <template v-else-if="pane==='columns'">
              <button v-for="column in center.columns" :key="column.name" class="column" :class="{selected:field===column.name}"
                :title="[column.name,column.type,column.pk?'主键':'',foreign.has(column.name)?'外键':''].filter(Boolean).join(' · ')" @click="showColumn(column.name)">
                <component :is="column.pk?KeyRound:foreign.has(column.name)?Link2:Columns3" :size="14"
                  :color="column.pk?'var(--orange)':foreign.has(column.name)?'var(--accent)':'var(--muted)'"/>
                <span class="mono truncate">{{column.name}}</span><small class="mono truncate">{{column.type}}</small>
              </button>
            </template>
            <template v-else>
              <p v-if="!center.indexes?.length">此表没有可见的索引记录。</p>
              <div v-for="index in center.indexes" :key="index.name" class="index-row">
                <div><Layers3 :size="14"/><b class="mono">{{index.name}}</b></div>
                <p>{{index.primary?'主键索引':index.unique?'唯一索引':'普通索引'}}{{index.partial?' · 部分索引':''}}</p>
                <div class="keys"><span class="mono" v-for="(column,i) in index.columns" :key="i">{{column??'表达式'}}</span></div>
              </div>
            </template>
          </div>
          <section v-if="selected && pane==='links'" class="draft">
            <header>
              <FileCode2 :size="15"/><b>JOIN 预览</b><span class="spacer"></span>
              <span v-if="copied" class="feedback" role="status">{{copied==='ok'?'已复制':'请手动复制'}}</span>
              <button class="icon-btn" title="复制 JOIN 语句" @click="copy"><Copy :size="14"/></button>
            </header>
            <pre ref="code" tabindex="0" dir="ltr">{{draft}}</pre>
            <button class="btn primary" :disabled="!canDraft" @click="generate"><FilePlus2 :size="15"/>生成 JOIN 草稿</button>
            <p>{{canDraft?'在新页签中打开，需手动运行':'语句过长或标识符含不支持的字符，请复制后调整。'}}</p>
          </section>
        </aside>
      </div>
      <div v-else class="db-placeholder"><Table2 :size="22"/>当前连接没有可见的数据表</div>
    </template>
  </dialog>
</template>

<style scoped>
.db-relations {width:min(1330px,96vw);height:min(840px,92dvh);max-height:96dvh;max-width:97vw;padding:0;border:1px solid var(--line);color:var(--text);overflow:hidden}
.db-relations[open] {display:flex;flex-direction:column}
.db-relations::backdrop {background:#10182e69}
.relations-head,.relations-nav,.lookup,.db-truncated,.relationship,.relation-name,.mapping,.column,.index-row>div,.draft header,h3 {display:flex;align-items:center;gap:8px;min-width:0}
.relations-head {padding:15px 20px;gap:14px;border-bottom:1px solid var(--line)}
.graph-icon {display:grid;place-items:center;width:39px;height:39px;flex:none;border-radius:12px;background:var(--tint);color:var(--accent)}
.graph-title {display:grid;min-width:0;gap:2px;margin-right:auto}
.graph-title strong {font-size:16px;font-weight:620}
.graph-title span,.feedback {font-size:12px;color:var(--muted)}
.relations-nav {gap:3px}
.lookup {position:relative;background:var(--panel);width:clamp(220px,24vw,320px);border:1px solid var(--input-border);border-radius:8px;padding-inline:11px;color:var(--muted);margin-left:9px}
.lookup:focus-within {border-color:var(--accent);box-shadow:0 0 0 3px var(--tint)}
.lookup input {flex:1;height:33px;outline:none;color:var(--text)}
.options {position:absolute;z-index:4;right:0;top:calc(100% + 6px);width:max(100%,min(340px,88vw));padding:5px;box-shadow:0 12px 24px #061f3830;background:var(--surface);border:1px solid var(--line);border-radius:9px;max-height:min(45dvh,360px);overflow:auto}
.options button {height:34px;justify-content:flex-start;padding:0 10px;width:100%;color:var(--text);font-size:12px}
.options button[aria-selected=true] {background:var(--tint);color:var(--accent)}
.options small,.column small {margin-left:auto;max-width:46%;color:var(--muted)}
.options p,.inspector-list>p {padding:18px 10px;text-align:center;color:var(--muted);font-size:12px}
.relation-body {display:grid;grid-template-columns:minmax(0,1fr) clamp(300px,26vw,355px);grid-template-rows:minmax(0,1fr);min-height:0;flex:1}
aside {display:flex;flex-direction:column;border-left:1px solid var(--line);min-height:0;overflow:auto}
h3 {font-size:15px;padding:18px 19px 9px;font-weight:620}
h3 svg,.relation-name svg,.draft header>svg,.index-row svg {color:var(--accent)}
.switch {display:flex;gap:20px;padding:0 18px;border-bottom:1px solid var(--line)}
.switch button {height:36px;color:var(--muted);font-weight:500;border-radius:0}
.switch button:hover {color:var(--accent);background:transparent}
.switch button[aria-pressed=true] {color:var(--accent);box-shadow:inset 0 -2px var(--accent);font-weight:600}
.switch span {font-size:11px}
.inspector-list {padding:12px;min-height:100px;overflow:auto;flex:1}
.relationship {border:1px solid var(--line);border-radius:9px;padding:0 8px 0 12px;gap:4px;margin-bottom:8px}
.relationship.selected {background:var(--tint);border-color:color-mix(in srgb,var(--accent) 48%,var(--line))}
.relationship:hover:not(.selected) {background:var(--panel)}
.inspect {flex:1;display:grid;justify-content:stretch;gap:5px;padding:10px 0;text-align:left;background:transparent}
.relation-name b,.draft b,.index-row b {font-weight:590}
.relation-name small {margin-left:auto;color:var(--muted)}
.mapping,.constraint {font-size:11px;color:var(--muted);padding-left:22px}
.selected .mapping,.selected small {color:var(--subtle)}
.mapping span {max-width:46%}
.constraint {display:block}
.column {padding:0 10px;justify-content:flex-start;height:34px;width:100%}
.column.selected {background:var(--tint);color:var(--accent)}
.index-row {border-bottom:1px solid var(--line);padding:10px 7px 14px;font-size:12px;overflow-wrap:anywhere}
.index-row p {color:var(--muted);margin-block:6px}
.index-row b {min-width:0}
.keys {flex-wrap:wrap}
.keys span {background:var(--soft);border-radius:5px;padding:3px 7px}
.draft {border-top:1px solid var(--line);padding:10px 16px 14px;font-size:12px}
.draft pre {white-space:pre-wrap;overflow-wrap:anywhere;background:var(--panel);border:1px solid var(--line);border-radius:9px;padding:10px 12px;font-size:11px;line-height:1.75;margin:6px 0 12px;max-height:160px;overflow:auto}
.draft pre:focus-visible {outline:2px solid var(--accent)}
.draft .btn {width:100%;height:34px}
.draft p {text-align:center;color:var(--muted);margin-top:8px;font-size:11px}
@media(max-width:880px) {
  .db-relations {width:96vw;height:96dvh}
  .relation-body {display:flex;flex-direction:column;overflow:auto}
  .db-diagram {flex:none;height:clamp(285px,46dvh,445px)}
  aside {border-left:0;border-top:1px solid var(--line);overflow:visible;flex:none}
  h3 {padding:12px 16px 4px}
  .inspector-list {flex:auto;max-height:300px;min-height:80px}
  .relationship {margin-bottom:5px}
  .draft pre {font-size:12px}
}
@media(max-width:620px) {
  .relations-head {padding:10px 12px;gap:9px;flex-wrap:wrap}
  .relations-nav {order:3;width:100%}
  .graph-title {flex:1}
  .graph-icon {width:33px;height:33px}
  .graph-title strong {font-size:14px}
  .graph-title span {font-size:11px}
  .lookup {flex:1;margin-left:3px}
  .lookup input {height:29px}
  .options {width:calc(96vw - 26px)}
  .graph-close {margin-left:auto}
}
@media(max-width:355px) { .engine-caption {display:none} }
</style>
