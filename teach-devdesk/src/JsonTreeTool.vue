<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { ChevronDown, ChevronRight, ChevronLeft, ChevronUp, Copy, FoldVertical, UnfoldVertical, RotateCcw, CircleAlert, Search } from '@lucide/vue'
import SourcePanel from './SourcePanel.vue'
import { order } from './inspect-sample.js'
import { copyText, useInspection } from './inspection.js'
import { pathOf, resolvePath } from './json-path.mjs'

const source = ref(order)
const {result:rows,error,pending}=useInspection('tree',source)
const style=ref('dot')
const path=ref('$')
const pathError=ref('')
const query=ref('')
const current=ref(0)
const expanded=ref(new Set())
const page=ref(0)
const list=ref()
const size=100
const selected=computed(()=>rows.value?.[current.value])
const selectedPath=computed(()=>selected.value ? pathOf(rows.value,current.value,style.value) : '')
const selectedValue=computed(()=>{
  if (pending.value || !selected.value) return ''
  const {offset,length}=selected.value
  return source.value.slice(offset,offset+length)
})
const available=computed(()=>!!rows.value && !pending.value)
const matches=computed(()=>{
  const q=query.value.toLowerCase().trim()
  if (!q || !rows.value) return []
  return rows.value.filter(item=>item.key.toLowerCase().includes(q) || item.value?.toLowerCase().includes(q)).map(item=>item.id)
})
const visible=computed(()=>{
  const found=[]
  function visit(id) {
    const item=rows.value[id]
    found.push(item)
    if (expanded.value.has(id)) item.children.forEach(visit)
  }
  if (rows.value) visit(0)
  return found
})
const entries=computed(()=>visible.value.slice(page.value*size,(page.value+1)*size))
const pages=computed(()=>Math.ceil(visible.value.length/size))
const matchPos=computed(()=>matches.value.indexOf(current.value))
function name(item) {
  if (item.parent===null) return '$'
  if (rows.value[item.parent].type==='array') return '['+item.key+']'
  return item.key==='' || /[\n\t\r]/.test(item.key) ? JSON.stringify(item.key) : item.key
}
function summary(item) {
  if (item.type==='object') return '{ '+item.children.length+' }'
  if (item.type==='array') return '[ '+item.children.length+' ]'
  const truncated=item.value.length>130
  const text=item.value.slice(0,130)+(truncated?'…':'')
  return item.type==='string'?JSON.stringify(text):text
}
function select(id,scroll=false) {
  if (!rows.value) return
  current.value=id
  pathError.value=''
  path.value=selectedPath.value
  if (!scroll) return
  for(let parent=rows.value[id].parent;parent!==null;parent=rows.value[parent].parent) {
    expanded.value.add(parent)
  }
  page.value=Math.floor(visible.value.findIndex(row=>row.id===id)/size)
  nextTick(()=>{
    const row=list.value?.querySelector('[aria-pressed="true"]')
    if (row) list.value.scrollTop=row.offsetTop-list.value.clientHeight/2+17
  })
}
function toggle(item) {
  if (expanded.value.has(item.id)) expanded.value.delete(item.id)
  else expanded.value.add(item.id)
  select(item.id)
}
function jump() {
  try { select(resolvePath(rows.value,path.value),true) }
  catch(e) { pathError.value=e.message }
}
function nextHit(by=1) {
  if (!matches.value.length) return
  const pos=matchPos.value<0 ? 0 : (matchPos.value+by+matches.value.length)%matches.value.length
  select(matches.value[pos],true)
}
function unfold(all) {
  expanded.value=all ? new Set(rows.value.filter(r=>r.children.length).map(r=>r.id)) : new Set([0])
  select(all?current.value:0,true)
}
function navigate(delta) {
  page.value+=delta
  select(entries.value[0].id)
  list.value.scrollTop=0
}
watch(style,()=>{path.value=selectedPath.value;pathError.value=''})
watch(matches,ids=>{ if (ids.length) select(ids[0],true) })
watch(rows,(items,previous)=>{
  if (!items) return
  expanded.value=new Set(items.filter(row=>row.depth<2).map(row=>row.id))
  page.value=0
  let id=0
  if (previous?.[current.value]) {
    try { id=resolvePath(items,pathOf(previous,current.value)) } catch { /* The previous node no longer exists. */ }
  } else if (source.value===order) id=resolvePath(items,'/event_id')
  select(matches.value[0] ?? id,true)
})
function reset() {
  query.value=''
  style.value='dot'
  source.value=order
  if (available.value && rows.value[2]?.key==='event_id') {
    expanded.value=new Set(rows.value.filter(row=>row.depth<2).map(row=>row.id))
    select(2,true)
  }
}
</script>

<template>
  <section class="dev-tool json-explorer" aria-label="JSON 树浏览">
    <div class="dev-bar">
      <div class="find-row">
        <Search :size="15"/>
        <input v-model="query" type="search" placeholder="搜索键或值" aria-label="搜索键或值" @keydown.enter="nextHit()">
        <span v-if="query" aria-live="polite">{{matchPos+1}} / {{matches.length}}</span>
        <button class="icon-btn" aria-label="上一个匹配" title="上一个匹配" :disabled="!matches.length" @click="nextHit(-1)"><ChevronUp :size="15"/></button>
        <button class="icon-btn" aria-label="下一个匹配" title="下一个匹配" :disabled="!matches.length" @click="nextHit()"><ChevronDown :size="15"/></button>
      </div>
      <div class="spacer"/>
      <button class="btn ghost" @click="reset"><RotateCcw :size="14"/>示例</button>
      <button class="btn" :disabled="!available" @click="copyText(selectedPath,'已复制选中节点路径')"><Copy :size="15"/>复制路径</button>
      <button class="btn primary" :disabled="!available" title="复制 JSON 原文，字符串包含引号" @click="copyText(selectedValue,'已复制选中的 JSON 值')"><Copy :size="15"/>复制值</button>
    </div>
    <div class="dev-grid">
      <SourcePanel v-model="source"/>
      <section class="dev-pane" :aria-busy="pending">
        <div class="dev-title">
          <h2>节点</h2><span v-if="available" class="muted">{{rows.length}}</span>
          <div class="spacer"/>
          <button class="btn sm ghost" @click="unfold(true)" :disabled="!available"><UnfoldVertical :size="14"/>展开全部</button>
          <button class="btn sm ghost" @click="unfold(false)" :disabled="!available"><FoldVertical :size="14"/>收起</button>
        </div>
        <div v-if="error" role="alert" class="dev-error"><CircleAlert :size="17"/>{{error}}</div>
        <template v-else-if="selected">
          <form class="lookup" @submit.prevent="jump">
            <select class="input" v-model="style" aria-label="复制路径格式">
              <option value="dot">点路径</option><option value="pointer">Pointer</option>
            </select>
            <input class="mono input" aria-label="查询路径" :placeholder="style==='dot'?'$.items[0].price':'/items/0/price'" v-model="path" autocomplete="off" spellcheck="false" @input="pathError=''">
            <button class="btn" :disabled="!available">查询</button>
          </form>
          <p v-if="pathError" role="alert" class="path-error">{{pathError}}</p>
          <div ref="list" class="nodes" aria-label="JSON 节点列表">
            <div v-for="item in entries" :key="item.id" class="node" :class="{chosen:item.id===current}" :style="{paddingLeft:(Math.min(item.depth,10)*14+6)+'px'}">
              <button v-if="item.children.length" class="icon-btn" :aria-label="'折叠开关 '+name(item)" :aria-expanded="expanded.has(item.id)" @click="toggle(item)">
                <component :is="expanded.has(item.id)?ChevronDown:ChevronRight" :size="14"/>
              </button>
              <span v-else class="node-pad"/>
              <button class="node-content mono" :aria-pressed="item.id===current" @click="select(item.id)" @dblclick="item.children.length && toggle(item)">
                <span class="node-key truncate">{{name(item)}}</span>
                <span class="truncate" :class="'kind-'+item.type">{{summary(item)}}</span>
              </button>
            </div>
          </div>
          <div v-if="pages>1" class="dev-detail">
            <button class="icon-btn" aria-label="上页节点" :disabled="page===0" @click="navigate(-1)"><ChevronLeft :size="15"/></button>
            {{page+1}} / {{pages}}
            <button class="icon-btn" aria-label="下页节点" :disabled="page+1>=pages" @click="navigate(1)"><ChevronRight :size="15"/></button>
          </div>
          <div class="selection">
            <div><span class="dev-type">{{selected.type}}</span><code class="truncate" :title="selectedPath">{{selectedPath || '根节点（空路径）'}}</code></div>
            <pre tabindex="0" role="region" aria-label="选中值">{{pending?'重新解析中…':selectedValue.length>2048?selectedValue.slice(0,2048)+'…':selectedValue}}</pre>
          </div>
        </template>
        <p v-else class="dev-empty">{{pending?'解析中…':'输入 JSON 后可查询节点。'}}</p>
      </section>
    </div>
  </section>
</template>

<style scoped>
.find-row,.lookup,.node,.selection div { display:flex; align-items:center; gap:6px; }
.find-row { flex:1 1 235px; background:var(--surface); border:1px solid var(--input-border); padding:2px 4px 2px 9px; color:var(--muted); border-radius:7px; }
.find-row input,.lookup input { flex:1; color:var(--text); }
.find-row input:focus { outline:none; }
.find-row:focus-within { border-color:var(--accent); box-shadow:0 0 0 3px var(--tint); }
.find-row span { font-size:12px; }
.lookup { flex:none; padding:10px; border-bottom:1px solid var(--line); }
.lookup select { width:91px; }
.path-error { padding:6px 12px; color:var(--red); overflow-wrap:anywhere; }
.nodes { position:relative; overflow:auto; flex:1; padding:6px 0; }
.node { gap:0; min-width:0; color:var(--subtle); }
.node:hover { background:var(--soft); }
.node.chosen,.node.chosen:hover { background:var(--tint); }
.node-pad,.node .icon-btn { width:23px; flex:none; }
.node-content { flex:1; height:31px; justify-content:flex-start; text-align:left; gap:12px; padding-right:12px; font-size:12px; }
.node-content:hover { background:transparent; }
.node-key { max-width:60%; flex:none; color:var(--blue); }
.kind-number { color:var(--orange); }
.kind-string { color:var(--green); }
.kind-boolean,.kind-null { color:var(--accent); }
.selection { padding:12px; border-top:1px solid var(--line); background:var(--panel); min-width:0; }
.selection div code { color:var(--accent); font-size:12px; }
.selection pre:focus-visible { outline:2px solid var(--accent); }
.selection pre { margin-top:8px; max-height:95px; overflow:auto; white-space:pre-wrap; overflow-wrap:anywhere; }
@container (max-width:710px) {
  .json-explorer .dev-grid:not(.uuid) { grid-template-rows:minmax(230px,0.7fr) minmax(390px,1.3fr); min-height:620px; }
  .lookup { padding:7px; }
}
</style>
