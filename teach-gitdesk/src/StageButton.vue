<script setup>
import { ref, computed, onBeforeUnmount } from 'vue'
import { CirclePlus, CircleMinus } from '@lucide/vue'
import { api, notify } from './client.js'

const props=defineProps({repo:String,file:Object,branch:String,diff:String})
const emit=defineEmits(['updated'])
const modal=ref(), busy=ref(false), error=ref(''), plan=ref(null)
const undo=computed(()=>props.file.group==='staged')
const action=computed(()=>undo.value?'取消暂存':'暂存文件')
const signal=new AbortController()
onBeforeUnmount(()=>signal.abort())
async function prepare() {
  busy.value=true
  error.value=''
  plan.value=null
  modal.value.showModal()
  const {path,group,status}=props.file
  try {
    plan.value=props.repo ? await api('/api/git/prepare',{repo:props.repo,path,group,expectedDiff:props.diff,branch:props.branch},{signal:signal.signal})
      : {path,group,status:undo.value?status+' ':' '+status}
  } catch(err) {error.value=err.message}
  finally {busy.value=false}
}
async function confirm() {
  if (busy.value || !plan.value || error.value) return
  const {path,group,token}=plan.value
  busy.value=true
  try {
    if (props.repo) await api('/api/git/stage',{repo:props.repo,path,group,token,confirm:true},{signal:signal.signal})
    if (!signal.signal.aborted) {
      modal.value.close()
      notify(undo.value?'已取消暂存，工作区文件未改动。':'已暂存选定文件。')
      emit('updated',{path,group})
    }
  } catch (err) {error.value=err.message+' 请关闭后刷新，核对实际状态。'}
  finally {busy.value=false}
}
</script>

<template>
  <button class="btn sm stage" @click="prepare" :disabled="busy"><component :is="undo?CircleMinus:CirclePlus" :size="14"/>{{action}}</button>
  <dialog class="modal stage-dialog" aria-labelledby="stage-title" ref="modal" @cancel.prevent="!busy && modal.close()">
    <h2 id="stage-title">{{repo?'':'演示 · '}}{{action}}</h2>
    <p>{{repo||'order-service 教学示例'}} · {{branch}}</p>
    <code>{{file.path}}</code>
    <p v-if="busy" role="status">正在处理…</p>
    <p v-if="error" role="alert">{{error}}</p>
    <template v-else-if="plan">
      <p>{{undo?'将此路径在索引中的内容还原到 HEAD。若这是新增文件，它将变为未跟踪文件。':
        plan.status[1]==='D'?'将此文件的删除记录加入索引。':'将整个文件的当前内容加入索引，替换此文件之前暂存的内容。'}}</p>
      <p v-if="repo">仅更新此文件的暂存状态，保留工作区内容。确认有效期为 90 秒。</p>
      <p v-else>只更改此页教学数据，刷新页面即可恢复。</p>
      <template v-if="plan.group==='untracked' && repo">
        <p>未跟踪文件 · {{plan.bytes}} 字节。请确认文件可提交且不含敏感信息。</p>
        <pre v-if="plan.sample" tabindex="0">{{plan.sample}}</pre>
        <small v-if="plan.bytes>4096">预览前 4 KiB</small>
      </template>
    </template>
    <footer>
      <button class="btn" autofocus :disabled="busy" @click="modal.close()">{{error?'关闭':'取消'}}</button>
      <button v-if="!error" class="btn primary" :disabled="busy||!plan" @click="confirm">{{undo?'确认取消暂存':'确认暂存'}}</button>
    </footer>
  </dialog>
</template>
<style scoped>
.stage {color:var(--accent);flex:none}
.stage-dialog {border:1px solid var(--line);color:var(--text);overflow-wrap:anywhere}
.stage-dialog::backdrop {background:#10182e61}
h2 {font-size:16px}
p {margin:10px 0;color:var(--subtle)}
code,pre {display:block;background:var(--soft);padding:10px;border-radius:6px;font-size:12px}
pre {overflow:auto;max-height:26vh}
footer {display:flex;justify-content:end;gap:10px;margin-top:18px}
[role=alert] {color:var(--red)}
</style>
