<script setup>
import { computed, ref, watch } from 'vue'
import {
  Search, Copy, ChevronDown, ChevronRight, Loader2, CircleAlert, ScanLine, KeyRound, ArrowDownWideNarrow,
  Table2, Combine, Layers, Sigma, ListTree, Braces, Database, Workflow, PanelRight,
} from '@lucide/vue'
import { notify } from './client'
import { engines } from './db'
import { kindTitle, kindHint, parsePlan, planRows } from './dbPlan'

const props=defineProps(['plan','engine','sql','resultSQL'])
const icons={scan:ScanLine,index:KeyRound,walk:KeyRound,sort:ArrowDownWideNarrow,temp:Table2,
  join:Combine,group:Sigma,part:Layers,other:Workflow}
const view=computed(() => props.plan.data && parsePlan(props.engine,props.plan.data))
const rows=computed(() => planRows(view.value.nodes,props.plan.search,props.plan.collapsed))
const selected=computed(() => rows.value.find(n => n.id===props.plan.selected) || rows.value[0])
const raw=ref(false)
watch(() => props.plan, () => { raw.value=false })
const totals=computed(() => {
  const counts=new Map()
  for (const node of view.value.nodes) counts.set(node.kind,(counts.get(node.kind)||0)+1)
  return counts
})
function fold(row) {
  if (!props.plan.collapsed.delete(row.id)) {
    props.plan.collapsed.add(row.id)
    if (!rows.value.some(n => n.id===props.plan.selected)) props.plan.selected=row.id
  }
}
async function copy() {
  const source=props.plan
  try {
    await navigator.clipboard.writeText(view.value.raw)
    notify('已复制原始计划')
  } catch {
    if (source!==props.plan) return
    raw.value=true
    notify('无法访问剪贴板，请在原文中手动复制。','error')
  }
}
</script>

<template>
  <div v-if="plan.error" class="db-placeholder db-failure" role="alert"><CircleAlert :size="21"/>{{plan.error}}</div>
  <div v-else-if="!plan.data" class="db-placeholder" role="status"><Loader2 class="db-spin" :size="22"/>正在生成执行计划…</div>
  <template v-else>
    <div v-if="plan.at!==sql || plan.sql!==plan.at || (resultSQL && resultSQL!==plan.sql)" class="db-truncated">
      <span v-if="plan.at!==sql">SQL 已修改，当前计划来自上次分析。</span>
      <span v-if="plan.sql!==plan.at">仅分析了上次选中的 SQL。</span>
      <span v-if="resultSQL && resultSQL!==plan.sql">计划与查询结果对应的 SQL 不同。</span>
    </div>
    <div class="db-plan-bar db-flex">
      <strong class="db-flex"><Database :size="14"/>{{engines[engine]}}</strong>
      <span class="muted">{{view.nodes.length}} 个节点</span>
      <span class="spacer"></span>
      <label class="db-filter" v-if="!raw && !view.error">
        <Search :size="14"/><input type="search" v-model="plan.search" aria-label="搜索计划" placeholder="搜索节点或属性">
      </label>
      <button v-if="!view.error" class="btn sm" @click="raw=!raw">
        <component :is="raw?ListTree:Braces" :size="14"/>{{raw?'树形视图':'原始计划'}}
      </button>
      <button class="btn sm" title="复制原始计划" aria-label="复制原始计划" @click="copy"><Copy :size="13"/><span>复制</span></button>
    </div>
    <div v-if="view.error" class="db-truncated">{{view.error}}</div>
    <pre v-if="raw || view.error" tabindex="0" class="db-plan-raw">{{view.raw}}</pre>
    <div v-else-if="!rows.length" class="db-placeholder">
      {{view.nodes.length?'没有匹配的节点':'优化器未返回计划节点'}}
      <button v-if="plan.search" class="btn sm" @click="plan.search=''">清空搜索</button>
    </div>
    <div v-else class="db-plan">
      <div class="plan-list">
        <div v-for="row in rows" :key="row.id" class="plan-node" :class="[row.kind,{current:row===selected}]"
          :style="{'--depth':plan.search.trim()?0:Math.min(7,row.depth)}">
          <span class="mono seq">{{String(row.id+1).padStart(2,'0')}}</span>
          <span class="branch" :class="{nested:row.depth && !plan.search.trim()}">
            <button v-if="row.branch && !plan.search.trim()" class="icon-btn" :aria-expanded="!plan.collapsed.has(row.id)"
              :title="plan.collapsed.has(row.id)?'展开子节点':'折叠子节点'" @click="fold(row)">
              <component :is="plan.collapsed.has(row.id)?ChevronRight:ChevronDown" :size="15"/>
            </button>
          </span>
          <button class="node-label" :title="row.title" :aria-pressed="row===selected" @click="plan.selected=row.id">
            <span class="kind"><component :is="icons[row.kind]" :size="15"/></span>
            <span class="node-description"><b>{{kindTitle(row.kind)}}</b>
              <span class="truncate mono">{{row.title}}</span>
            </span>
          </button>
        </div>
      </div>
      <div :key="selected.id" tabindex="0" class="plan-info" :class="selected.kind">
        <div class="db-flex"><PanelRight :size="15"/>节点详情 <span class="muted mono">#{{selected.id+1}}</span></div>
        <div class="plan-hint"><strong><component :is="icons[selected.kind]" :size="15"/>{{kindTitle(selected.kind)}}</strong>
          <p>{{kindHint(selected.kind)}}</p>
        </div>
        <dl>
          <template v-for="(value,key) in selected.properties" :key="key">
            <dt>{{key}}</dt><dd class="mono">{{typeof value==='object'?JSON.stringify(value):value}}</dd>
          </template>
        </dl>
        <details>
          <summary>本次分析的 SQL</summary>
          <pre>{{plan.sql}}</pre>
        </details>
      </div>
    </div>
    <div class="plan-foot db-flex">
      <span v-for="[kind,total] in totals" :key="kind" :class="kind" class="db-flex">
        <component :is="icons[kind]" :size="13"/>{{kindTitle(kind)}} {{total}}
      </span>
      <span class="spacer"></span>
      <span>预估计划 · 生成耗时 {{plan.data.ms}} ms</span>
    </div>
  </template>
</template>

<style scoped>
.db-plan-bar,.plan-foot {flex:none;font-size:12px;gap:9px;padding:9px 16px}
.db-plan-bar {border-bottom:1px solid var(--line);background:var(--panel)}
.db-plan-bar strong {color:var(--accent)}
.db-plan-bar .db-filter {background:var(--surface);width:175px}
.plan-foot {border-top:1px solid var(--line);flex-wrap:wrap;color:var(--muted);gap:6px 14px}
.plan-foot span {gap:5px}
.plan-foot svg {color:var(--tone,var(--accent))}
.db-plan,.db-plan-raw {flex:1 0 180px;height:180px;min-height:180px}
.db-plan {display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);grid-template-rows:minmax(0,1fr)}
.plan-list,.plan-info,.db-plan-raw {overflow:auto}
.plan-list {padding:6px 0}
.plan-node,.plan-info {--tone:var(--blue)}
.scan,.temp {--tone:var(--orange)}
.index,.walk {--tone:var(--green)}
.part,.join,.group {--tone:var(--sql-keyword,#7045c5)}
.plan-node {display:flex;align-items:center;padding:0 14px;height:59px;position:relative}
.plan-node:hover {background:var(--panel)}
.plan-node.current {background:var(--tint);box-shadow:inset 3px 0 var(--accent)}
.current .seq,.current .node-description span {color:var(--subtle)}
.seq {font-size:11px;color:var(--faint);width:23px;flex:none;text-align:center}
.branch {margin-left:calc(var(--depth)*18px);width:21px;flex:none;position:relative}
.branch::before {content:"";height:32px;position:absolute;bottom:50%;right:100%;width:10px;border-bottom:1px solid var(--line);border-left:1px solid var(--line);visibility:hidden}
.branch.nested::before {visibility:visible}
.branch button {width:21px}
.node-label {justify-content:flex-start;gap:11px;text-align:left;flex:1;height:100%;background:none}
.kind {display:grid;place-items:center;width:32px;height:32px;flex:none;border-radius:10px;color:var(--tone);background:color-mix(in srgb,var(--tone) 10%,var(--surface))}
.node-description {display:grid;gap:2px;min-width:0}
.node-description b {font-weight:550}
.node-description span {font-size:12px;color:var(--muted)}
.plan-info {padding:16px 20px;border-left:1px solid var(--line);overflow-wrap:anywhere;font-size:12px}
.plan-info:focus-visible,.db-plan-raw:focus-visible {outline:2px solid var(--accent);outline-offset:-2px}
.plan-info>.db-flex {font-size:13px;font-weight:600}
.plan-info .mono.muted {font-size:12px;font-weight:400}
.plan-hint {line-height:1.7;border-radius:8px;padding:10px 13px;background:color-mix(in srgb,var(--tone) 7%,var(--surface));margin:12px 0}
.plan-hint strong {display:flex;gap:7px;color:var(--tone);align-items:center;margin-bottom:3px}
dl {display:grid;grid-template-columns:minmax(65px,30%) 1fr;gap:7px 12px}
dt {color:var(--muted)}
dd {margin:0;white-space:pre-wrap}
details {border-top:1px solid var(--line);padding-top:10px;margin-top:14px;color:var(--muted)}
pre {white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;color:var(--text);padding:12px 2px;line-height:1.75}
.db-plan-raw {padding:15px 18px}
@container(max-width:690px) {
  .db-plan {grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr) minmax(0,1fr);flex-basis:300px;min-height:300px}
  .plan-info {border-left:0;border-top:1px solid var(--line);padding:10px 14px}
  .plan-node {height:51px;padding:0 9px}
  .db-plan-bar {padding-inline:9px;gap:6px}
  .db-plan-bar .db-filter {flex:1}
  .db-plan-bar .btn span,.db-plan-bar .spacer,.plan-foot .db-flex {display:none}
  .plan-foot {padding:7px 12px}
}
@container(max-width:510px) {
  .db-plan-bar strong {display:none}
  .db-plan-bar .btn {padding-inline:6px}
}
</style>
