<script setup>
import { computed, ref, onBeforeUnmount, watch } from 'vue'
import { ArrowLeftRight, Download, GitCompareArrows } from '@lucide/vue'
import Changes from './Changes.vue'
import { api, notify } from './client.js'
import { demoCompare } from './demo.mjs'
import { download } from './history.mjs'

const props = defineProps({repo:String,data:Object,selected:Object,restore:Object})
const emit = defineEmits(['compared'])
const head = props.selected || props.data.commits[0]
const start = head?.parents[0] || props.data.commits.find(c=>c.hash!==head?.hash)?.hash
const options = computed(()=>{
  const names = new Map()
  for (const item of props.data.refs) names.set(item.name,(names.get(item.name)||0)+1)
  return [
    ...props.data.refs.map(r=>({id:r.id,name:names.get(r.name)>1?r.id:r.name,hash:r.hash,hint:r.hash.slice(0,8)})),
    ...props.data.commits.map(c=>({name:c.hash,hint:c.subject,hash:c.hash}))
  ]
})
const label = hash => options.value.find(r=>r.hash===hash)?.name || hash || ''
const left = ref(label(start)), right = ref(label(head?.hash))
const notice=ref('')
function remember(input,hash) {
  return {name:input.trim(),id:options.value.find(r=>r.name===input.trim())?.id,hash}
}
function restored(side) {
  if (side.id) return options.value.find(r=>r.id===side.id)?.name
  return options.value.some(r=>r.name===side.name && r.hash===side.hash) ? side.name : side.hash
}
function resetComparison() {
  left.value=label(start)
  right.value=label(head?.hash)
  notice.value='上次比较的分支、标签或提交已失效，已恢复默认版本。'
  emit('compared',null)
}
const selection = ref(null), error = ref(''), loading = ref(false), saving = ref(false)
const valid = computed(()=>left.value.trim() && right.value.trim())
let request
function resolve(value) {
  const key=value.trim()
  const match=options.value.find(r=>r.name===key)
  if (match) return match.hash
  if (props.repo && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(key)) return key
  if (/^[0-9a-f]{4,}$/.test(key)) {
    const matches = new Set(options.value.filter(r=>r.hash.startsWith(key)).map(r=>r.hash))
    if (matches.size===1) return [...matches][0]
  }
  throw new Error('请选择已有分支、标签或唯一的提交标识。')
}
function clear() {
  request?.abort()
  selection.value=null
  loading.value=saving.value=false
  error.value=''
}
watch([left,right],clear,{flush:'sync'})
onBeforeUnmount(clear)
function swap() {
  const old=left.value
  left.value=right.value
  right.value=old
  if(valid.value) run()
}
async function run(restoring=false) {
  clear()
  request=new AbortController()
  const signal=request.signal
  loading.value=true
  try {
    const base=resolve(left.value), oid=resolve(right.value)
    const result = props.repo ? await api('/api/git/compare',{repo:props.repo,base,oid},{signal}) : demoCompare(base,oid)
    if (!signal.aborted) {
      selection.value={...result,base,oid}
      emit('compared',{left:remember(left.value,base),right:remember(right.value,oid)})
    }
  } catch(err) {
    if (signal.aborted) return
    if (restoring===true && err.status===400) {
      resetComparison()
      if (valid.value) return run()
    }
    error.value=err.message
  } finally {
    if (!signal.aborted) loading.value=false
  }
}
async function save() {
  const {base,oid,files}=selection.value
  const signal=request.signal
  saving.value=true
  try {
    const content=props.repo ? (await api('/api/git/compare',{repo:props.repo,base,oid,download:true},{signal})).diff
      : files.map(f=>f.diff).join('')
    if (!signal.aborted) download(content,base.slice(0,8)+'..'+oid.slice(0,8)+'.diff')
  } catch(err) {
    if (!signal.aborted) notify(err.message,'error')
  } finally {
    if (!signal.aborted) saving.value=false
  }
}
if (props.restore) {
  const a=restored(props.restore.left), b=restored(props.restore.right)
  if (a && b) {
    left.value=a
    right.value=b
  } else resetComparison()
}
if (valid.value) run(!!props.restore && !notice.value)
</script>

<template>
  <form class="compare-bar" @submit.prevent="notice='';run()">
    <label>基准<input v-model="left" list="git-refs" class="mono input" spellcheck="false" placeholder="分支或哈希" @focus="$event.target.select()"/></label>
    <button type="button" title="交换比较方向" aria-label="交换比较方向" class="icon-btn" @click="swap"><ArrowLeftRight :size="16"/></button>
    <label>目标<input v-model="right" list="git-refs" class="mono input" spellcheck="false" placeholder="分支或哈希" @focus="$event.target.select()"/></label>
    <button class="btn primary" :disabled="loading||!valid"><GitCompareArrows :size="15"/>比较</button>
    <datalist id="git-refs"><option v-for="item in options" :key="item.name" :value="item.name">{{item.hint}}</option></datalist>
  </form>
  <p v-if="notice" class="compare-note" role="status">{{notice}}</p>
  <p v-if="error" class="empty" role="alert">{{error}}</p>
  <p v-else-if="loading" class="empty">正在读取两个版本…</p>
  <p v-else-if="!selection" class="empty">选择两个分支、标签或提交进行比较。也可以粘贴完整提交哈希。</p>
  <template v-else>
    <div class="stats">
      <span>{{selection.total}} 个文件</span>
      <b class="added">+{{selection.added}}</b>
      <b class="removed">−{{selection.removed}}</b>
      <span v-if="selection.binary">{{selection.binary}} 个二进制文件</span>
      <span class="spacer"/>
      <button class="btn sm" v-if="selection.total" :disabled="saving" @click="save"><Download :size="14"/>导出全部差异</button>
    </div>
    <p v-if="!selection.total" class="empty">两个版本没有文件差异。</p>
    <Changes v-else :repo="repo" :compare="selection" :changes="selection.files" :more-changes="selection.more"
      :subject="selection.base.slice(0,8)+' → '+selection.oid.slice(0,8)"/>
  </template>
</template>
<style scoped>
.compare-note {font-size:12px;color:var(--orange);padding:0 16px 10px}
.compare-bar,.stats,label {display:flex;align-items:center;gap:10px;min-width:0}
.compare-bar,.stats {padding:14px 16px}
.compare-bar label {flex:1;max-width:440px;font-weight:550}
.compare-bar input {flex:1;font-size:12px}
.stats {font-size:12px;flex-wrap:wrap;gap:8px;padding-top:0;color:var(--subtle)}
.stats b {font-family:var(--mono)}
.added {color:var(--green)}
.removed,[role=alert] {color:var(--red)}
@container (max-width:600px){
  .compare-bar,.stats {padding:10px 9px;gap:5px}
  .stats {padding-top:0}
  label {flex-direction:column;align-items:stretch;gap:5px}
  .compare-bar input {height:32px;flex:none;width:100%;padding:0 5px}
  .compare-bar {align-items:end}
  .compare-bar .btn {padding:0 8px}
}
</style>
