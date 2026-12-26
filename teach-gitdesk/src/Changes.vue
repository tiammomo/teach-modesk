<script setup>
import { ref, computed, watch, nextTick } from 'vue'
import FileHistory from './FileHistory.vue'
import StageButton from './StageButton.vue'
import ConflictLab from './ConflictLab.vue'
import { Copy, Download, History, GitMerge, X, FileCode2, WrapText, FileDiff, ListFilter } from '@lucide/vue'
import { api, notify } from './client.js'
import { parseDiff, download } from './history.mjs'
import { demoFiles } from './demo.mjs'

const emit = defineEmits(['updated'])
const props = defineProps({compare:Object,allowStage:Boolean,branch:String,repo:String, oid:String, changes:Array, focused:Object, subject:String, moreChanges:Boolean})
const groups = {compare:'版本变更',commit:'变更文件',work:'未暂存',staged:'已暂存',conflict:'冲突 · 对比当前分支',untracked:'未跟踪'}
const files = ref([]), current = ref(null), diff = ref(''), more = ref(false)
const wrap = ref(false), only = ref(false), error = ref(''), busy = ref(false)
const grouped = computed(()=>Object.keys(groups).map(id=>({id,items:files.value.filter(f=>f.group===id)})).filter(g=>g.items.length))
const view = computed(()=>parseDiff(diff.value))
const rows = computed(()=>view.value.rows.filter(row=>!only.value||row.kind!=='same'))
const canSave = computed(()=>!!diff.value && !diff.value.includes('\uFFFD'))
const scroller = ref(null), modal = ref(), snapshot = ref(null)
const chosen = file => file.path === props.focused?.path && file.group === props.focused?.group
const loadingSides = ref(false), fileHistory = ref(null)
function openHistory() {
  const oid=props.compare ? (current.value.status==='D'?props.compare.base:props.compare.oid) : props.oid
  fileHistory.value.show(props.repo,current.value.path,oid)
}
async function inspect() {
  const file = current.value, signal = request.signal
  loadingSides.value = true
  try {
    const versions = await api('/api/git/conflict',{repo:props.repo,path:file.path},{signal})
    if (signal.aborted) return
    snapshot.value = {path:file.path,...versions}
    await nextTick()
    modal.value.showModal()
  } catch (err) {
    if (!signal.aborted) notify(err.message,'error')
  } finally { loadingSides.value = false }
}
let request

function begin() {
  request?.abort()
  request = new AbortController()
  busy.value = true
  diff.value = error.value = ''
  return request.signal
}
async function select(file) {
  const signal = begin()
  current.value = file
  if (scroller.value) scroller.value.scrollTop = scroller.value.scrollLeft = 0
  try {
    if (!file || file.group === 'untracked') return
    const result = props.repo ? await api('/api/git/patch',{repo:props.repo,oid:props.compare?.oid || props.oid,base:props.compare?.base,group:file.group,path:file.path},{signal}) : file
    if (!signal.aborted) diff.value = result.diff
  } catch(err) {
    if (!signal.aborted) error.value = err.message
  } finally {
    if (!signal.aborted) busy.value = false
  }
}
watch(()=>[props.repo,props.oid,props.changes],async (_,__,cleanup)=>{
  const signal = begin()
  cleanup(()=>request?.abort())
  files.value = []
  current.value = null
  more.value = false
  try {
    const result = props.changes ? {files:props.changes,more:props.moreChanges}
      : !props.repo ? {files:demoFiles(props.oid)}
      : await api('/api/git/files',{repo:props.repo,oid:props.oid},{signal})
    if (signal.aborted) return
    files.value = result.files
    more.value = result.more
    await select(files.value.find(chosen) || grouped.value[0]?.items[0])
  } catch(err) {
    if (!signal.aborted) {
      error.value = err.message
      busy.value = false
    }
  }
},{immediate:true})
watch(()=>props.focused, ()=>{ const file=files.value.find(chosen); if (file) select(file) })
async function copy() {
  try { await navigator.clipboard.writeText(props.oid); notify('已复制提交标识') }
  catch { notify('复制失败，请手动选择。','error') }
}
</script>
<template>
  <section class="changes">
    <header class="summary">
      <FileDiff :size="16" />
      <strong class="truncate" :title="subject">{{subject}}</strong>
      <span class="spacer"/>
      <span class="muted" v-if="more">仅前 500 项</span>
      <StageButton v-if="allowStage && current && current.group!=='conflict' && !busy && !error" :repo="repo"
        :file="current" :diff="diff" :key="current.group+current.path" :branch="branch" @updated="emit('updated',$event)"/>
      <button class="hash mono" v-if="oid" @click="copy" title="复制提交标识" :aria-label="'复制提交标识 '+oid">
        {{oid.slice(0,8)}} <Copy :size="13"/>
      </button>
    </header>
    <div class="body">
      <div class="files" v-if="files.length">
        <div class="group" v-for="group in grouped" :key="group.id">
          <h3>{{groups[group.id]}} <span>{{group.items.length}}</span></h3>
          <button v-for="file in group.items" :key="file.path" class="tree-row" :class="{active:current===file}"
            :title="file.path" :aria-pressed="current===file" @click="select(file)">
            <FileCode2 :size="15"/><span class="truncate">{{ file.path }}</span>
            <small v-if="file.group==='compare' && file.added!==undefined" class="counts">
              <span class="added">+{{file.added}}</span> <span class="removed">−{{file.removed}}</span>
            </small>
            <b :class="'badge ' +file.status">{{file.status}}</b>
          </button>
        </div>
      </div>
      <div class="patch">
        <div class="tools" v-if="current">
          <code class="truncate" :title="current.path">{{current.path}}</code><span class="spacer"/>
          <button v-if="current.group!=='untracked'" class="history-trigger" title="文件历史" aria-label="文件历史" @click="openHistory">
            <History :size="15"/><span>文件历史</span>
          </button>
          <template v-if="diff">
            <span class="added">+{{view.added}}</span><span class="removed">−{{view.removed}}</span>
            <button class="icon-btn" aria-label="仅看改动" title="仅看改动" :aria-pressed="only" @click="only=!only"><ListFilter :size="15"/></button>
            <button class="icon-btn" aria-label="自动换行" title="自动换行" :aria-pressed="wrap" @click="wrap=!wrap"><WrapText :size="15"/></button>
            <button class="icon-btn" aria-label="下载差异文本" title="下载差异文本" :disabled="!canSave" @click="download(diff,current.path.split('/').pop()+'.diff')"><Download :size="15"/></button>
          </template>
        </div>
        <button v-if="current?.group==='conflict'" class="btn sm resolve" :disabled="loadingSides" @click="inspect">
          <GitMerge :size="14"/>对照双方并编辑副本
        </button>
        <p class="empty" v-if="busy">正在读取变更…</p>
        <p class="empty" v-else-if="error" role="alert">{{error}}</p>
        <p class="empty" v-else-if="!current">{{oid ? '该提交相对第一父提交没有文件改动。' : '工作区干净，没有待处理的更改。'}}</p>
        <p class="empty" v-else-if="current.group==='untracked'">{{allowStage?'此文件尚未加入版本管理。点击暂存文件以核对路径。':'未跟踪的文件仅列出路径。'}}</p>
        <p class="empty" v-else-if="!diff">未找到文本差异，请尝试刷新。</p>
        <pre class="raw" v-else-if="!view.rows.length">{{diff}}</pre>
        <div v-else ref="scroller" class="raw mono" tabindex="0" aria-label="文件差异" role="region" :class="{wrap}">
          <div class="lines"><div v-for="(row,i) in rows.slice(0,2500)" :key="i" :class="['line',row.kind]">
            <span>{{row.old}}</span><span>{{row.next}}</span><code>{{row.line}}</code>
          </div></div>
          <p class="empty" v-if="rows.length>2500">预览仅显示前 2500 行。</p>
        </div>
      </div>
    </div>
  </section>
  <FileHistory ref="fileHistory"/>
  <dialog class="modal merge-modal" aria-label="合并冲突副本" ref="modal" @close="snapshot = null">
    <button class="icon-btn close-merge" aria-label="关闭并丢弃副本" title="关闭并丢弃副本" @click="modal.close()"><X :size="17"/></button>
    <ConflictLab v-if="snapshot" :source="snapshot"/>
  </dialog>
</template>
<style scoped>
.history-trigger {flex:none;padding:0 7px;color:var(--accent);height:28px;font-size:12px}
@container(max-width:760px){.history-trigger span {display:none}.history-trigger {padding:0 5px}}
.resolve {margin:8px 12px;align-self:flex-start;flex:none}
.merge-modal {width:min(1000px,95vw);color:var(--text);padding:0;border:1px solid var(--line)}
.merge-modal::backdrop {background:#10182e61}
.close-merge {position:absolute;top:12px;right:12px}
.changes {flex:1;min-height:0;display:flex;flex-direction:column;border-top:1px solid var(--input-border);container-type:inline-size}
.summary,.tools {display:flex;align-items:center;gap:9px;padding:0 15px;min-height:42px;border-bottom:1px solid var(--line);font-size:12px;flex:none}
.summary strong {font-size:13px;font-weight:580}
.hash {padding:3px 7px;background:var(--soft);color:var(--subtle)}
.body {display:flex;flex:1;min-height:0}
.files {width:clamp(178px,25%,345px);flex:none;border-right:1px solid var(--line);padding:4px 8px 12px;overflow:auto}
.group h3 {font-size:12px;font-weight:540;color:var(--muted);padding:9px 8px;display:flex;gap:10px}
.group h3 span {color:var(--subtle)}
.group .tree-row {font-size:12px;gap:6px}
.counts {margin-left:auto;font-family:var(--mono)}
.counts + .badge {margin-left:2px}
.badge {margin-left:auto;font:600 12px var(--mono);color:var(--blue)}
.badge.A,.added {color:var(--green)}
.badge.D,.badge.U,.removed {color:var(--red)}
.patch {min-width:0;flex:1;display:flex;flex-direction:column}
.tools {padding:0 9px 0 15px;gap:6px;background:var(--panel);min-height:38px}
.tools span {font-weight:600;font-variant-numeric:tabular-nums}
.tools [aria-pressed=true] {background:var(--tint);color:var(--accent)}
.raw {font-size:12px;line-height:1.9;overflow:auto;tab-size:4;flex:1}
pre.raw {padding:12px}
.lines {min-width:100%;width:max-content}
.line {display:flex}
.line span {min-width:4em;text-align:right;padding:0 9px;user-select:none;color:var(--muted);border-right:1px solid #8c9bb026}
.line code {padding:0 12px;white-space:pre}
.wrap .line code {white-space:pre-wrap;overflow-wrap:anywhere}
.wrap .lines {width:auto}
.hunk {background:var(--soft);color:var(--blue)}
.add {background:color-mix(in srgb,#35c37c 13%,var(--surface))}
.del {background:color-mix(in srgb,#e3495c 11%,var(--surface))}
.add span {color:var(--green)}
.del span {color:var(--red)}
.empty {text-align:center;color:var(--muted);padding:24px}
@container (max-width: 660px) {
  .body {flex-direction:column}
  .files,.group {display:flex;align-items:center;width:auto;flex:none}
  .files {padding:3px 8px;border-bottom:1px solid var(--line);border-right:0}
  .group h3 {white-space:nowrap;gap:5px}
  .group .tree-row {width:auto;max-width:62vw}
  .patch {min-height:0}
  .summary {min-height:37px;padding:0 10px}
  .tools {min-height:33px;gap:3px;padding:0 5px 0 10px}
  .line span {min-width:3em;padding:0 4px}
}
</style>
