<script setup>
import { ref, shallowRef, computed, nextTick, onBeforeUnmount } from 'vue'
import { X, History, Copy, Download, ArrowUpRight, FileDiff, GitCommitHorizontal, WrapText, Search } from '@lucide/vue'
import { api } from './client.js'
import { demoHistory } from './demo.mjs'
import { download } from './history.mjs'

const dialog=ref(null), pane=ref(null), query=ref(''), feedback=ref('')
const entries=shallowRef([]), more=ref(false), target=shallowRef({}), revision=shallowRef(null)
const loading=ref(false), issue=ref(''), content=shallowRef(null), patch=ref(false)
const position=ref(1), jump=ref(1), wrap=ref(false)
let request, timer
const kind={M:'修改',A:'新增',R:'重命名',C:'复制',D:'删除',T:'类型变化','=':'起点'}
const short=hash=>hash?.slice(0,8)
const matches=computed(()=>entries.value.filter(c=>[c.subject,c.author,c.hash,c.path].join(' ').toLowerCase().includes(query.value.trim().toLowerCase())))
const text=computed(()=>content.value?.text || '')
const lines=computed(()=>{
  if (!text.value) return []
  return text.value.replace(/\n$/,'').split('\n',2501).map((line,i)=>{
    const info=content.value.origins?.[i]
    return {line:line.replace(/\r$/,''),info,meta:content.value.commits?.[info?.hash]}
  })
})
const selected=computed(()=>lines.value[position.value-1])
const fileLabel=computed(()=>revision.value?.path || target.value.path)
function reset() {
  request?.abort()
  clearTimeout(timer)
  entries.value=[]
  more.value=false
  query.value=issue.value=feedback.value=''
  revision.value=content.value=null
  target.value={}
}
function begin() {
  request?.abort()
  request=new AbortController()
  issue.value=feedback.value=''
  loading.value=true
  content.value=null
  return request.signal
}
async function show(repo,path,oid) {
  reset()
  target.value={repo,path,oid}
  wrap.value=window.matchMedia('(max-width:580px)').matches
  dialog.value.showModal()
  const signal=begin()
  try {
    const result=repo ? await api('/api/git/file-log',target.value,{signal}) : demoHistory(path,oid)
    if (signal.aborted) return
    entries.value=result.items
    more.value=!!result.more
    if (result.items.length) await choose(result.items[0],result.items[0].status==='D')
    else loading.value=false
  } catch(err) {
    if (!signal.aborted) {issue.value=err.message;loading.value=false}
  }
}
async function choose(item,asPatch=false,n=1,focus=false) {
  const signal=begin()
  const body={repo:target.value.repo,path:item.path,oid:item.hash}
  revision.value=item
  patch.value=asPatch
  position.value=jump.value=1
  try {
    let result
    if (!body.repo) {
      const sample=demoHistory(body.path,body.oid)
      result=asPatch ? {text:sample.diff} : sample
    } else if (asPatch) {
      const delta=await api('/api/git/patch',{...body,group:'commit'},{signal})
      result={text:delta.diff}
    } else result=await api('/api/git/file-revision',body,{signal})
    if (signal.aborted) return
    content.value=result
  } catch(err) {
    if (!signal.aborted) issue.value=err.message
  } finally {
    if (!signal.aborted) {
      loading.value=false
      await nextTick()
      if (!signal.aborted) {
        if (pane.value) pane.value.scrollTop=pane.value.scrollLeft=0
        if (!asPatch && lines.value.length) move(n,focus)
      }
    }
  }
}
function move(n,focus=true) {
  const pos=Math.min(lines.value.length,Math.max(1,Math.floor(Number(n)||1)))
  position.value=jump.value=pos
  if (!focus) return
  nextTick(()=>{
    const row=pane.value?.querySelector('[data-row="'+pos+'"]')
    row?.scrollIntoView({block:'nearest',inline:'nearest'})
    row?.focus({preventScroll:true})
  })
}
function trace() {
  const {info,meta}=selected.value
  if (!meta?.path || !info) return
  let item=entries.value.find(c=>c.hash===info.hash && c.path===meta.path)
  if (!item) {
    item={...meta,status:'source'}
    entries.value=[...entries.value,item]
  }
  query.value=''
  choose(item,false,info.line,true)
  nextTick(()=>dialog.value.querySelector('.item[aria-pressed=true]')?.scrollIntoView({block:'nearest'}))
}
async function copy(value) {
  clearTimeout(timer)
  try {
    await navigator.clipboard.writeText(value)
    feedback.value='已复制'
  } catch { feedback.value='复制失败，请手动选择。' }
  timer=setTimeout(()=>{feedback.value=''},2500)
}
function save() {
  const name=fileLabel.value.split('/').pop()
  download(text.value,name+'.'+short(revision.value.hash)+(patch.value?'.diff':'.txt'))
}
onBeforeUnmount(reset)
defineExpose({show})
</script>

<template>
  <dialog ref="dialog" aria-label="文件历史" class="file-log" @close="reset" @click.self="dialog.close()">
    <section>
      <header>
        <History :size="18"/><h2>文件历史</h2>
        <code class="truncate" :title="target.path">{{target.path}}</code>
        <span class="spacer"/>
        <small v-if="target.path" class="optional">{{target.oid?'选定版本':'从 HEAD 追溯'}} · 只读</small>
        <button class="icon-btn" aria-label="关闭文件历史" title="关闭文件历史 (Esc)" @click="dialog.close()"><X :size="18"/></button>
      </header>
      <div class="layout">
        <aside>
          <label class="search"><Search :size="14"/><input v-model="query" autofocus aria-label="筛选文件历史" placeholder="作者、哈希或标题"/>
            <small>{{matches.length}}{{more?'+':''}}</small></label>
          <div class="revisions">
            <button v-for="item in matches" :key="item.hash+' '+item.path" class="item" :aria-pressed="item===revision"
              :title="item.path+' · '+item.subject" @click="choose(item,patch || item.status==='D')">
              <strong class="truncate">{{item.subject || '无标题提交'}}</strong>
              <span><code>{{short(item.hash)}}</code><span class="truncate">{{item.author}}</span>
                <small>{{kind[item.status] || '来源'}}</small>
              </span>
              <small class="truncate">{{item.time?.slice(0,10)}} {{item.from ? ' · '+item.from+' → '+item.path : ''}}</small>
            </button>
            <p class="tip" v-if="query && !matches.length">没有匹配的版本</p>
          </div>
        </aside>
        <div class="reader">
          <template v-if="revision">
            <div class="commands">
              <button class="toggle" :aria-pressed="!patch" @click="patch && choose(revision)"><GitCommitHorizontal :size="15"/>逐行追溯</button>
              <button class="toggle" :aria-pressed="patch" @click="!patch && choose(revision,true)"><FileDiff :size="15"/>此次差异</button>
              <span class="spacer"/>
              <button class="icon-btn" aria-label="折行显示" title="折行显示" :aria-pressed="wrap" @click="wrap=!wrap"><WrapText :size="15"/></button>
              <button class="icon-btn" aria-label="复制当前内容" title="复制当前内容" :disabled="!text" @click="copy(text)"><Copy :size="15"/></button>
              <button class="icon-btn" aria-label="下载当前内容" title="下载当前内容" :disabled="!text || text.includes('\uFFFD')" @click="save"><Download :size="15"/></button>
            </div>
            <div class="version">
              <button class="mono" :title="revision.hash" aria-label="复制当前提交标识" @click="copy(revision.hash)">{{short(revision.hash)}}</button>
              <code class="truncate" :title="fileLabel">{{fileLabel}}</code>
              <span class="spacer"/>
              <small role="status" v-if="feedback">{{feedback}}</small>
              <form v-if="!patch && lines.length" @submit.prevent="move(jump)">
                <input v-model="jump" type="number" aria-label="行号" min="1" :max="lines.length" required/>
                <small>/ {{lines.length}}</small><button>定位</button>
              </form>
            </div>
          </template>
          <p v-if="loading" class="tip" role="status">读取中…</p>
          <p v-else-if="issue" class="tip" role="alert">{{issue}}</p>
          <p v-else-if="!revision" class="tip">此路径在所选版本中没有提交历史。工作区只追溯已提交的内容。</p>
          <p v-else-if="content?.missing" class="tip">此版本中已无该文件，请选择较早的版本或查看此次差异。</p>
          <p v-else-if="!text" class="tip">{{patch?'该版本与第一父提交之间没有此文件的差异。':'此文件为空。'}}</p>
          <template v-else>
            <p v-if="content?.warning" class="tip">{{content.warning}}</p>
            <div ref="pane" :class="['scroll', {wrap}]" tabindex="0" role="region" :aria-label="patch ? '版本差异' : '文件逐行来源'">
              <div v-if="patch" class="grid changeset">
                <code v-for="({line},i) in lines.slice(0,2500)" :key="i"
                  :class="line.startsWith('+')?'add':line.startsWith('-')?'remove':line.startsWith('@@')?'hunk':''">{{line || ' '}}</code>
                <p v-if="lines.length>2500" class="tip">仅预览前 2500 行，下载可查看全部。</p>
              </div>
              <div v-else class="grid">
                <div v-for="({meta,line},i) in lines" :key="i" class="code-row" :class="{selected:position===i+1}"
                  @click="move(i+1,false)">
                  <button :data-row="i+1" :tabindex="position===i+1?0:-1" :aria-pressed="position===i+1"
                    :aria-label="'第 '+(i+1)+' 行 '+(meta?.author||'')" :title="meta?.subject"
                    @keydown.up.prevent="move(i)" @keydown.down.prevent="move(i+2)" @keydown.home.prevent="move(1)" @keydown.end.prevent="move(lines.length)">
                    <code>{{short(meta?.hash)}}</code><span class="truncate">{{meta?.author}}</span><b>{{i+1}}</b>
                  </button>
                  <code>{{line || ' '}}</code>
                </div>
              </div>
            </div>
            <footer v-if="!patch && selected?.info && selected?.meta">
              <div>
                <strong class="truncate" :title="selected.meta.subject">{{selected.meta.subject || '无标题提交'}}</strong>
                <span class="truncate">{{selected.meta.author}} · {{selected.meta.time?.slice(0,10)}} · {{short(selected.info.hash)}} · 原始行 {{selected.info.line}}</span>
              </div>
              <button class="icon-btn" aria-label="复制来源提交标识" title="复制来源提交标识" @click="copy(selected.info.hash)"><Copy :size="14"/></button>
              <button class="btn sm" :disabled="!selected.meta.path" @click="trace">定位来源提交<ArrowUpRight :size="14"/></button>
            </footer>
          </template>
        </div>
      </div>
    </section>
  </dialog>
</template>

<style scoped>
.file-log {padding:0;border:1px solid var(--line);border-radius:14px;width:min(1160px,95vw);height:min(790px,91dvh);
  max-width:100vw;max-height:100dvh;background:var(--surface);color:var(--text);box-shadow:0 24px 76px #0c193a33;overflow:hidden}
.file-log::backdrop {background:#0b132762}
section,.reader,aside,footer div {display:flex;flex-direction:column;min-height:0;min-width:0}
section {height:100%}
header,.commands,.version,footer,.search,form,.item>span {display:flex;align-items:center;gap:8px;min-width:0}
header,.commands,.version,footer {flex:none;min-height:43px;padding:6px 14px;border-bottom:1px solid var(--line)}
header {min-height:51px}
h2 {font-size:15px;flex:none}
header code,.version code,small,footer span {font-size:12px;color:var(--muted)}
.layout {flex:1;min-height:0;display:grid;grid-template-columns:clamp(225px,24%,288px) minmax(0,1fr)}
aside {border-right:1px solid var(--line);background:var(--panel);padding:10px 9px}
.search {background:var(--surface);padding:0 8px;height:32px;flex:none;border:1px solid var(--input-border);border-radius:7px;color:var(--muted)}
.search:focus-within {border-color:var(--accent)}
.search input {font-size:12px;flex:1;outline:none}
.revisions {overflow:auto;margin-top:9px}
.item {display:flex;flex-direction:column;align-items:stretch;gap:4px;text-align:left;width:100%;padding:10px;font-size:12px;color:var(--subtle);margin-bottom:3px}
.item strong {font-size:13px;font-weight:560;color:var(--text)}
.item code,.version button,form button {color:var(--accent);font-size:12px}
.item>span small {margin-left:auto}
.item small {font-size:11px}
.item[aria-pressed=true],.commands [aria-pressed=true] {background:var(--tint);color:var(--accent)}
.commands {padding:6px 10px;gap:4px}
.toggle {height:29px;padding:0 10px;color:var(--subtle);font-size:12px}
.version {background:var(--panel);min-height:39px}
.version button {padding:3px 5px}
form {flex:none;gap:4px}
form input {font:12px var(--mono);width:59px;border:1px solid var(--line);background:var(--surface);padding:3px 5px;border-radius:5px}
.tip {padding:22px;font-size:13px;color:var(--muted);text-align:center}
[role=alert] {color:var(--red)}
.scroll {overflow:auto;flex:1;min-height:0;font-size:12px;tab-size:4;overscroll-behavior:contain}
.scroll:focus-visible {outline:1px solid var(--accent);outline-offset:-1px}
.grid {width:max-content;min-width:100%;line-height:24px}
.code-row {display:flex}
.code-row:hover {background:var(--panel)}
.code-row.selected {background:var(--tint)}
.code-row button {flex:none;width:205px;align-items:baseline;justify-content:start;gap:12px;border-right:1px solid var(--line);
  padding:0 10px 0 12px;color:var(--subtle);font-size:12px;border-radius:0;background:color-mix(in srgb,var(--panel) 70%,transparent)}
.code-row button code {color:var(--blue);font-size:11px}
.code-row button b {font:11px var(--mono);color:var(--muted);margin-left:auto}
.code-row.selected button {box-shadow:inset 3px 0 var(--accent);background:var(--tint)}
.code-row>code,.changeset code {display:block;white-space:pre;padding:0 12px}
.wrap .grid {width:auto}
.wrap .code-row>code,.wrap .changeset code {white-space:pre-wrap;overflow-wrap:anywhere;min-width:0}
.add {background:color-mix(in srgb,#35c37c 13%,var(--surface))}
.remove {background:color-mix(in srgb,#e3495c 11%,var(--surface))}
.hunk {background:var(--soft);color:var(--blue)}
footer {padding:10px 14px;border-bottom:0;border-top:1px solid var(--line)}
footer div {flex:1;gap:2px}
footer strong {font-size:13px;font-weight:550}
footer .btn {flex:none}
@media(max-width:850px){
  .file-log {width:98vw;height:96dvh}
  .layout {display:flex;flex-direction:column}
  .reader {flex:1}
  aside {padding:7px 8px;flex:none;border-right:0;border-bottom:1px solid var(--line)}
  .revisions {display:flex;gap:5px;margin-top:6px;align-items:center}
  .item {flex:none;width:192px;padding:5px 8px;margin:0;gap:1px}
  .item>small {display:none}
  .revisions .tip {padding:10px}
  .code-row button {width:160px;gap:7px}
}
@media(max-width:580px){
  .file-log {width:100vw;height:100dvh;border-radius:0;border:0}
  .code-row button {width:96px;padding:0 6px}
  .code-row button code {display:none}
  .code-row>code,.changeset code {padding:0 8px}
  .commands,.version,footer,header {padding:5px 8px;gap:3px}
  .version small[role=status] {position:fixed;top:5px;right:50px;padding:5px;background:var(--surface)}
  .toggle {padding:0 6px;gap:4px}
  .toggle svg {display:none}
  header,footer {gap:6px}
  footer span {font-size:11px}
  footer .btn {padding:0 5px}
}
@media(max-height:500px){.search {display:none}.revisions {margin:0}.layout {overflow:auto}.reader {min-height:240px}}
</style>
