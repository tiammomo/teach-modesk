<script setup>
import { computed, ref, watch, nextTick, onBeforeUnmount } from 'vue'
import {
  Search, GitBranch, GitCommitHorizontal, GitMerge, FolderOpen, Network, Files, Tags, History, GitCompareArrows,
  RefreshCw, X, BookOpen, FolderGit2, LockKeyhole, ChevronDown, Check, Cloud, ArrowLeft
} from '@lucide/vue'
import Shell from './Shell.vue'
import RecentRepositories from './RecentRepositories.vue'
import Changes from './Changes.vue'
import ConflictLab from './ConflictLab.vue'
import Compare from './Compare.vue'
import { demoOverview, demoStage } from './demo.mjs'
import { graph } from './history.mjs'
import { api, closeSidebar, notify } from './client.js'

const repo = ref(''), panel = ref('refs'), mode = ref('history'), refId = ref('')
const data = ref(demoOverview())
const demoChanges = ref(data.value.changes)
const selected = ref(data.value.tip), search = ref(''), filter = ref('')
const dialog = ref(), input = ref(null), folder = ref(''), error = ref(''), busy = ref(false)
const collapsed = ref(new Set())
const timeline = ref(), focused = ref(null), refreshId = ref(0)
const nav = [
  {id:'refs', label:'分支', icon:GitBranch},
  {id:'files', label:'变更', icon:Files},
  {id:'repos', label:'仓库', icon:FolderGit2}
]
const tabs = computed(()=>[
  {id:'history',label:'提交历史',icon:History},
  {id:'compare',label:'比较版本',icon:GitCompareArrows},
  {id:'work',label:'工作区',icon:Files},
  {id:'lab',label:'冲突练习',icon:GitMerge}
].map(t=>({...t,active:t.id===mode.value,run:()=>{mode.value=t.id}})))
const actions = [
  {id:'open',label:'打开本机仓库',icon:FolderOpen,run:showDialog},
  {id:'refresh',label:'刷新仓库',icon:RefreshCw,run:refresh},
  {id:'sample',label:'打开订单示例',icon:BookOpen,run:()=>load('')}
]
const labels = {heads:'本地分支',remotes:'远程跟踪分支',tags:'标签'}
const icons = {heads:GitBranch, remotes:Cloud, tags:Tags}
const colors = ['var(--brand)','var(--blue)','var(--green)','#9464d8','#378798']
const includes = (value,needle)=>value.toLowerCase().includes(needle.trim().toLowerCase())
const groups = computed(()=>Object.keys(labels).map(type=>({
  type, rows:data.value.refs.filter(r=>r.type===type && includes(r.name,filter.value))
})).filter(group=>group.rows.length))
const focus = computed(()=>data.value.refs.find(r=>r.id===refId.value))
const worklist = computed(()=>data.value.changes.filter(f=>includes(f.path,filter.value)))
const history = computed(()=>graph(data.value.commits))
const graphWidth = computed(()=>Math.min(150, Math.max(60, 20+15*Math.max(0,...history.value.map(c=>c.lanes)))))
const visible = computed(()=>history.value.filter(c=>includes([c.author,c.subject,c.hash].join(' '),search.value)))
const current = computed(()=>visible.value.find(c=>c.hash===selected.value)||visible.value[0])
const changesLabel = computed(()=>data.value.changes.length + (data.value.moreChanges ? '+' : ''))
const badges = computed(()=>{
  const map = new Map()
  for (const r of data.value.refs) {
    const list = map.get(r.hash)||[]
    list.push(r)
    map.set(r.hash,list)
  }
  return map
})
const headName = computed(()=>data.value.branch)
const names = {work:'未暂存',staged:'已暂存',conflict:'有冲突',untracked:'未跟踪'}
watch(panel,()=>{filter.value=''})
watch(search,()=>{if(timeline.value) timeline.value.scrollTop=0})
function toggle(type) {
  if (collapsed.value.has(type)) collapsed.value.delete(type)
  else collapsed.value.add(type)
}
function showDialog() {
  if (import.meta.env.MODE === 'classroom') return notify('课堂版使用合成数据。请打开内置 order-service 仓库的提交和冲突练习。', 'info')
  cancel()
  closeSidebar()
  error.value = ''
  folder.value = repo.value
  dialog.value.showModal()
  nextTick(()=>input.value.select())
}
// Only remember successful opens for this page. Keep locations, never file contents.
const limit = 8
const recent = ref([]), comparePair = ref(null), switching = ref(''), switchIssue = ref('')
function here() {
  return {
    path:repo.value, name:data.value.name, mode:mode.value, ref:refId.value,
    selected:current.value?.hash || selected.value, label:focus.value?.name || '全部提交',
    pair:comparePair.value
  }
}
const entries = computed(()=>recent.value.map(item=>item.path===repo.value ? here() : item))
let pending
function stop() {
  pending?.abort()
  busy.value=false
  switching.value=''
}
onBeforeUnmount(stop)
function forget(path) {
  if (switching.value && (!path || switching.value===path)) stop()
  recent.value=path ? recent.value.filter(item=>item.path!==path) : []
  switchIssue.value=''
  notify(path?'已移除此条记录，当前工作区保持不变。':'已清空清单，当前工作区保持不变。','info')
}
function openRepo(path,fromList=false) {
  if (!path || (busy.value && dialog.value.open)) return
  if (fromList) closeSidebar()
  if (path.startsWith('/')) path=path.replace(/\/+$/,'') || '/'
  const saved=entries.value.find(item=>item.path===path)
  return load(path,{saved,remember:true,fromList})
}
function refresh() { return load(repo.value,{saved:here(),keep:true}) }
async function updateStage(change) {
  if (repo.value) {
    const loaded=await refresh()
    if (!loaded) return
  } else {
    demoChanges.value=demoStage(demoChanges.value,change)
    data.value.changes=demoChanges.value
  }
  focused.value=data.value.changes.find(f=>f.path===change.path) || null
}
async function load(target,{reference='',saved,remember=false,fromList=false,keep=false}={}) {
  stop()
  pending=new AbortController()
  const signal=pending.signal
  busy.value=true
  switching.value=fromList ? target : ''
  switchIssue.value=error.value=''
  let activeRef=saved?.ref || reference
  const read=ref=>api('/api/git/overview',{repo:target,ref},{signal})
  let warning=''
  try {
    let result
    try {
      result=target ? await read(activeRef) : demoOverview(activeRef)
    } catch (err) {
      // Only retry a vanished saved reference. A failed repository read must
      // leave the visible project, its selection and the recent list untouched.
      if (!saved?.ref || signal.aborted || err.status!==400 || !err.message.includes('找不到该引用')) throw err
      result=await read('')
      activeRef=''
      warning='上次的分支或标签已不存在，已返回全部提交。'
    }
    if (signal.aborted) return false
    const previous=saved?.selected
    const available=result.commits.some(c=>c.hash===previous)
    if (previous && !available && !warning) {
      warning=result.commits.length?'上次的提交不在当前列表中，已选中首条提交。':'该仓库目前没有可查看的提交。'
    }
    const list=entries.value
    if (remember) {
      recent.value=[{path:target,name:result.name},...list.filter(item=>item.path!==target)].slice(0,limit)
    } else if (repo.value!==target) recent.value=list
    repo.value=target
    if (!target) result.changes=demoChanges.value
    data.value=result
    focused.value=null
    refreshId.value++
    refId.value=activeRef
    comparePair.value=saved?.pair || null
    selected.value=available ? previous : result.commits[0]?.hash
    if (!keep) {
      mode.value=saved?.mode || 'history'
      panel.value=fromList?'repos':'refs'
      search.value=filter.value=''
    }
    if (dialog.value.open) dialog.value.close()
    folder.value=''
    if (warning) notify(warning,'info')
    else if (keep) notify('已刷新仓库')
    nextTick(()=>{
      if (signal.aborted || !timeline.value) return
      const row=timeline.value.querySelector('button[aria-pressed=true]')
      if (saved && row) row.scrollIntoView({block:'center',inline:'nearest'})
      else timeline.value.scrollTop=0
    })
    return true
  } catch (err) {
    if (signal.aborted) return false
    if (dialog.value.open) error.value=err.message
    else if (fromList) switchIssue.value='切换失败，已保留当前仓库。'+err.message
    else notify(err.message,'error')
    return false
  } finally {
    if (!signal.aborted) {
      busy.value=false
      switching.value=''
    }
  }
}
function cancel() {
  stop()
  dialog.value.close()
  folder.value=''
}
function dateTime(value) { return value.slice(5,10).replace('-','/')+' '+value.slice(11,16) }
</script>

<template>
  <Shell v-model:panel="panel" :nav="nav" :actions="actions" :open-tabs="tabs">
    <template #tools>
      <button v-if="repo" class="btn ghost optional" @click="load('')"><ArrowLeft :size="14"/>返回示例</button>
      <button class="btn primary" @click="showDialog"><FolderOpen :size="15"/>打开仓库</button>
    </template>
    <template #sidebar>
      <div class="side-head">
        <FolderGit2 :size="17" class="repo-icon"/><span class="truncate" :title="repo||'订单示例'">{{data.name}}</span>
        <span class="repo-tag">{{repo?(data.allowStage?'可暂存':'只读'):'示例'}}</span>
      </div>
      <label class="side-search">
        <Search :size="14"/><input v-model="filter" aria-label="搜索侧栏内容"
          :placeholder="panel==='refs'?'搜索分支与标签':panel==='files'?'搜索变更文件':'搜索仓库'" />
        <button v-if="filter" aria-label="清空侧栏搜索" @click="filter=''"><X :size="13"/></button>
      </label>
      <div class="tree">
        <template v-if="panel==='refs'">
          <button class="tree-row" :class="{active:!refId && mode==='history'}" @click="load(repo)">
            <Network :size="15"/>全部提交
          </button>
          <button class="tree-row" :class="{active:mode==='work'}" @click="mode='work'"><Files :size="15"/>工作区变更
            <span class="spacer"/><span class="counter">{{changesLabel}}</span>
          </button>
          <section class="ref-group" v-for="group in groups" :key="group.type">
            <button class="tree-row header" :aria-expanded="!collapsed.has(group.type)" @click="toggle(group.type)">
              <ChevronDown :size="13"/>{{labels[group.type]}} <span class="spacer"/>{{group.rows.length}}
            </button>
            <template v-if="!collapsed.has(group.type)">
              <button v-for="r in group.rows" :key="r.id" class="tree-row ref-row" :title="r.name"
                :class="{active:refId===r.id && mode==='history'}" @click="load(repo,{reference:r.id})">
                <component :is="icons[group.type]" :size="14"/><span class="truncate">{{r.name}}</span>
                <template v-if="r.type==='heads' && headName===r.name">
                  <span class="spacer"/><Check :size="14" class="current" aria-label="当前分支"/>
                </template>
              </button>
            </template>
          </section>
          <p class="empty" v-if="!groups.length">没有匹配的分支或标签</p>
        </template>
        <template v-if="panel==='files'">
          <button class="tree-row" v-for="item in worklist" :key="item.group+item.path" :title="item.path"
            @click="mode='work'; focused={...item}"><span class="truncate">{{item.path}}</span><span class="spacer"/><small>{{names[item.group]}}</small></button>
          <p v-if="!worklist.length" class="empty">没有匹配的变更</p>
        </template>
        <RecentRepositories v-if="panel==='repos'" :entries="entries" :query="filter" :current="repo"
          :limit="limit" :switching="switching" @switch="openRepo($event,true)" @open="showDialog"
          @sample="load('')" @forget="forget" @clear="forget()"/>
      </div>
      <div class="side-footer"><LockKeyhole :size="13"/>{{data.allowStage?'允许逐文件暂存':'只读浏览'}} · 保持当前分支</div>
    </template>

    <div v-if="switching || switchIssue" class="switch-notice" role="status">
      <span v-if="switching" class="truncate">正在切换到 {{switching}}</span>
      <span v-else>{{switchIssue}}</span>
      <button v-if="switching" class="btn sm" @click="stop">取消切换</button>
      <button v-else class="icon-btn" aria-label="关闭切换提示" @click="switchIssue=''"><X :size="15"/></button>
    </div>
    <div class="tabbar">
      <button v-for="tab in tabs" :key="tab.id" class="tab" :class="{active:tab.active}" :aria-pressed="tab.active" @click="tab.run">
        <component :is="tab.icon" :size="15"/>{{tab.label}}
        <span v-if="tab.id==='work'" class="counter optional">{{changesLabel}}</span>
      </button>
      <span class="spacer"/>
      <button class="icon-btn refresh optional" :disabled="busy" aria-label="刷新仓库" title="刷新仓库" @click="refresh"><RefreshCw :size="15"/></button>
    </div>

    <template v-if="mode==='history'">
      <div class="history-head">
        <strong class="truncate" :title="focus?.name || data.name"><GitBranch :size="16"/><span class="truncate">{{focus?.name || '全部提交'}}</span></strong>
        <span class="optional muted">{{visible.length}}{{data.more?'+':''}} 条</span>
        <span class="spacer"/>
        <label class="side-search"><Search :size="14"/><input v-model="search" aria-label="查找提交" placeholder="搜索提交、作者、哈希" />
          <button v-if="search" aria-label="清空搜索" @click="search=''"><X :size="14"/></button>
        </label>
      </div>
      <div v-if="!visible.length" class="empty">{{ search ? '没有匹配的提交' : '仓库暂无提交' }}</div>
      <template v-else>
        <div ref="timeline" class="timeline" :style="{'--graph':graphWidth+'px'}">
          <div class="commit-row heading"><span>图谱</span><span>提交信息</span><span class="author">作者</span><span class="date">提交时间</span><span class="sha">哈希</span></div>
          <button v-for="item in visible" :key="item.hash" class="commit-row" :title="item.subject+' · '+item.author+' · '+item.time"
            :aria-pressed="item.hash===current?.hash" @click="selected=item.hash; comparePair=null">
            <svg aria-hidden="true" v-if="!search.trim() && item.at<9" :width="graphWidth" height="38" class="links">
              <path v-for="(edge,i) in item.edges" :key="i" :d="edge.d" :stroke="colors[edge.color%colors.length]" stroke-width="2" fill="none"/>
              <circle :cx="14+15*item.at" cy="19" :r="item.parents.length>1?6:4.5" :stroke="colors[item.at%colors.length]" stroke-width="2" fill="var(--surface)"/>
              <circle v-if="item.hash===current?.hash || item.parents.length>1" :cx="14+15*item.at" cy="19" r="2.5" :fill="colors[item.at%colors.length]"/>
            </svg>
            <GitCommitHorizontal v-else :size="17"/>
            <span class="subject">
              <span v-if="badges.has(item.hash)" class="ref-label" :class="badges.get(item.hash)[0].type" :title="badges.get(item.hash).map(r=>r.name).join(' · ')">
                <component :is="icons[badges.get(item.hash)[0].type]" :size="12"/>
                <span class="truncate">{{badges.get(item.hash)[0].name}}</span>
              </span>
              <span class="truncate">{{item.subject || '无标题提交'}}</span>
            </span>
            <span class="author"><span class="avatar" :style="{color:colors[(item.author.codePointAt(0)||0)%colors.length]}">{{Array.from(item.author)[0]}}</span>
              <span class="truncate">{{item.author}}</span></span>
            <span class="date">{{dateTime(item.time)}}</span>
            <code class="sha">{{item.hash.slice(0,8)}}</code>
          </button>
        </div>
        <Changes v-if="current" :repo="repo" :oid="current.hash" :subject="current.subject" :key="refreshId"/>
      </template>
    </template>
    <Compare v-else-if="mode==='compare'" :repo="repo" :data="data" :selected="current" :key="refreshId" :restore="comparePair" @compared="comparePair=$event"/>
    <Changes v-else-if="mode==='work'" :key="repo" :allow-stage="!repo||data.allowStage" :branch="headName" @updated="updateStage" :repo="repo" :changes="data.changes" :more-changes="data.moreChanges" :focused="focused"
      :subject="'当前工作区 · '+headName" />
    <ConflictLab v-show="mode==='lab'"/>
    <template #status>
      <GitBranch :size="13"/><span>{{headName}}</span><span class="optional">·</span>
      <span class="optional">{{repo?(data.allowStage?'允许暂存':'本机仓库'):'本地示例'}}</span>
      <span class="optional" v-if="busy">读取中…</span>
    </template>
    <template #help>
      选择分支或标签查看可达的提交，浏览不会触发检出。合并提交对比第一父提交。<br/>
      「比较版本」可对调基准和目标并导出全部差异。<br/>
      点击文件查看差异，切换「仅看改动」或「自动换行」。<br/>
      冲突练习使用独立示例，修改仅保留在本页。
    </template>
  </Shell>
  <dialog class="modal repo-dialog" ref="dialog" aria-labelledby="open-title" @cancel.prevent="cancel">
    <form @submit.prevent="openRepo(folder.trim())">
      <header><h2 id="open-title">打开本机仓库</h2><button type="button" class="icon-btn" aria-label="关闭" @click="cancel"><X :size="18"/></button></header>
      <label>仓库根目录的绝对路径<input ref="input" class="input mono" placeholder="/home/user/projects/order-service" v-model="folder" :readonly="busy" spellcheck="false" required autocomplete="off"/></label>
      <p>只打开你信任的 Git 工作区。路径以运行 GitDesk 的电脑为准。浏览时不会切换分支或写入文件。</p>
      <p v-if="error" role="alert">{{error}}</p>
      <footer>
        <button type="button" class="btn" @click="cancel">取消</button>
        <button type="submit" class="btn primary" :disabled="busy||!folder.trim()">{{busy?'正在读取…':'只读打开'}}</button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
.switch-notice {display:flex;align-items:center;justify-content:space-between;gap:12px;flex:none;padding:8px 12px;
  background:var(--tint);color:var(--subtle);font-size:12px;overflow-wrap:anywhere}
.switch-notice .btn {flex:none}
</style>
