<script setup>
import { ref, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { PanelsTopLeft, X, ArrowRight, Plus, Trash2, Eraser } from '@lucide/vue'
import { builtins, knownSets, loadList } from './tool-sets.mjs'
import { tools } from './catalog.js'

const props=defineProps({tabs:Array,active:String})
const emit=defineEmits(['select','reset'])
const storage='DevDesk.sets.v1'
const groups=ref(loadList(storage,knownSets))
const labels=Object.fromEntries(tools.map(t=>[t.id,t.label]))
const modal=ref(null)
const name=ref('')
const confirm=ref('')
const notice=ref('')
const error=ref('')
function sync(event) {
  if (event.key===storage || event.key===null) {
    groups.value=loadList(storage,knownSets)
    confirm.value=''
    notice.value=''
  }
}
onMounted(()=>window.addEventListener('storage',sync))
onBeforeUnmount(()=>window.removeEventListener('storage',sync))
function open() {
  confirm.value=name.value=notice.value=error.value=''
  modal.value.showModal()
}
function select(group) {
  emit('select',group)
  modal.value.close()
}
function save(next) {
  error.value=notice.value=''
  try { localStorage.setItem(storage,JSON.stringify(next)) }
  catch { error.value='无法保存到本机，本次修改只在本页生效。' }
  groups.value=next
  confirm.value=''
}
function create() {
  const title = name.value.trim()
  if (!title) return
  if ([...builtins,...groups.value].some(g=>g.name===title)) {
    notice.value=''
    error.value='名称已存在，请换一个名称。'
    return
  }
  if (groups.value.length>=12) return
  save([{name:title,tabs:[...props.tabs],active:props.active},...groups.value])
  name.value=''
  if (!error.value) notice.value='已保存「'+title+'」'
}
function forget(group) {
  if (confirm.value!==group.name) { confirm.value=group.name; return }
  save(groups.value.filter(g=>g.name!==group.name))
}
function reset() {
  if (confirm.value!==true) {
    confirm.value=true
    nextTick(()=>modal.value.querySelector('.caution')?.scrollIntoView({block:'nearest'}))
    return
  }
  emit('reset')
  modal.value.close()
}
defineExpose({open})
</script>

<template>
  <dialog ref="modal" class="groups" aria-labelledby="toolsets" @click.self="modal.close()">
    <header>
      <PanelsTopLeft :size="19"/>
      <h2 id="toolsets">工具组</h2>
      <div class="spacer"/>
      <button class="icon-btn" aria-label="关闭工具组" @click="modal.close()"><X :size="17"/></button>
    </header>
    <div class="body">
      <p>点选一组切换标签。其他标签会隐藏，草稿仍在本页。</p>
      <div class="examples">
        <button v-for="group in builtins" :key="group.name" @click="select(group)">
          <strong>{{group.name}}<ArrowRight :size="14"/></strong>
          <span>{{group.tabs.map(id=>labels[id]).join(' · ')}}</span>
        </button>
      </div>
      <h3>我的工具组 <small>{{groups.length}} / 12</small></h3>
      <form @submit.prevent="create">
        <input class="input" v-model="name" aria-label="工具组名称" autocomplete="off" maxlength="24" placeholder="输入名称，如「订单核对」">
        <button class="btn primary" :disabled="!name.trim()||groups.length>=12"><Plus :size="15"/>保存当前 {{tabs.length}} 个标签</button>
      </form>
      <p>仅在本机记录组名、标签顺序和选中项。请勿在名称里填写敏感信息。</p>
      <p v-if="error" role="alert" class="caution">{{error}}</p>
      <p v-if="notice" role="status" class="ok">{{notice}}</p>
      <div v-for="group in groups" :key="group.name" class="row">
        <button class="saved" @click="select(group)">
          <strong>{{group.name}}</strong>
          <span>{{group.tabs.map(id=>labels[id]).join(' · ')}}</span>
        </button>
        <button v-if="confirm===group.name" class="btn sm" @click="confirm=''">取消</button>
        <button class="btn sm ghost" :aria-label="(confirm===group.name?'确认删除':'删除')+group.name" @click="forget(group)">
          <template v-if="confirm===group.name">确认删除</template>
          <Trash2 v-else :size="15"/>
        </button>
      </div>
      <footer>
        <button v-if="confirm===true" class="btn sm" @click="confirm=''">取消</button>
        <button class="btn sm ghost" @click="reset"><Eraser :size="14"/>{{confirm===true?'确认清空草稿':'清空本页草稿'}}</button>
      </footer>
      <p v-if="confirm===true" class="caution" role="alert">清空全部已打开和隐藏工具的本页草稿，回到初始示例。此操作无法撤销，收藏和工具组保留。</p>
    </div>
  </dialog>
</template>
<style scoped>
.groups { width:min(560px,94vw); border:none; border-radius:14px; max-height:90dvh; color:var(--text); background:var(--surface); box-shadow:0 22px 70px #030c2838; padding:0; }
.groups::backdrop {background:#12214155}
header,h3,form,.row,footer,strong {display:flex; gap:8px; align-items:center}
header { position:sticky;top:0;background:var(--surface);padding:14px 18px;border-bottom:1px solid var(--line); color:var(--accent); }
h2 { font-size:16px;color:var(--text) }
.body {padding:16px 20px}
h3 {font-size:14px; margin:18px 0 12px}
small,p,span {font-size:12px;color:var(--subtle);font-weight:400;line-height:1.7}
.examples {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;margin:12px 0}
.examples button,.saved {display:flex; flex-direction:column;align-items:stretch;justify-content:start; white-space:normal; text-align:left; gap:4px; padding:10px 12px; border:1px solid var(--line); background:var(--panel);overflow-wrap:anywhere}
.examples button:hover,.saved:hover {background:var(--tint);border-color:var(--accent)}
strong {justify-content:space-between; color:var(--accent)}
form {flex-wrap:wrap;margin-bottom:8px}
input { flex:1;min-width:140px; }
.row {margin-top:8px}
.saved {flex:1;min-width:0}
footer {justify-content:flex-end;margin-top:14px;padding:10px 0 0;border-top:1px solid var(--line)}
.caution {color:var(--red);margin-top:8px}
.ok {color:var(--green)}
@media(max-width:470px){.examples{grid-template-columns:1fr}.body {padding:12px}}
</style>
