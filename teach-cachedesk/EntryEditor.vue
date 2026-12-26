<script setup>
import { nextTick, ref, watch } from 'vue'
import { Plus, Trash2, X } from '@lucide/vue'
import { maxItems, types, writeValue } from './model.mjs'
const props=defineProps({ state:Object })
const emit=defineEmits(['save'])
const modal=ref()
const title=ref('')
const editing=ref(false)
const name=ref('')
const type=ref('string')
const raw=ref('')
const sets=ref({})
const fields=ref()
const error=ref('')
const baseline=ref('')
const snapshot=()=>JSON.stringify([name.value,type.value,raw.value,sets.value])
async function open(key) {
  const entry=props.state.keys.get(key)
  editing.value=!!entry
  title.value=entry?'编辑键值':'新建键'
  error.value=''
  name.value=key ?? ''
  type.value=entry?.type ?? 'string'
  raw.value=type.value==='string' && entry ? entry.value : ''
  sets.value={hash:[['','']],list:[''],set:['']}
  if(entry && type.value!=='string') sets.value[type.value]=entry.value.map(v=>Array.isArray(v)?[...v]:v)
  baseline.value=snapshot()
  await nextTick()
  modal.value.showModal()
  modal.value.querySelector('input:enabled, textarea')?.focus()
}
function cancel() {
  if(snapshot()===baseline.value || window.confirm('放弃这次未保存的编辑吗？')) modal.value.close()
}
async function append() {
  sets.value[type.value].push(type.value==='hash'?['','']:'')
  await nextTick()
  fields.value.lastElementChild.querySelector('textarea,input').focus()
}
function save() {
  if(!editing.value && !name.value.trim()) {error.value='请输入键名。';return}
  const value=type.value==='string'?raw.value:sets.value[type.value]
  try {
    writeValue(props.state,name.value,type.value,value,{createOnly:!editing.value})
    modal.value.close()
    emit('save',name.value,editing.value)
  } catch(e) { error.value=e.message }
}
watch(type,()=>{error.value=''})
defineExpose({open})
</script>
<template>
  <dialog ref="modal" aria-labelledby="edit-title" @cancel.prevent="cancel">
    <form @submit.prevent="save">
      <header>
        <strong id="edit-title">{{ title }}</strong>
        <button type="button" aria-label="关闭编辑" @click="cancel"><X :size="18"/></button>
      </header>
      <div class="contents">
        <label>键名<input v-model="name" :disabled="editing" aria-label="键名" autocomplete="off" placeholder="如 product:101" maxlength="128"/></label>
        <div class="group" role="group" aria-label="数据类型">
          <button v-for="kind in types" :key="kind" type="button" :aria-pressed="type===kind" :disabled="editing" @click="type=kind">{{kind}}</button>
        </div>
        <label v-if="type==='string'">字符串值<textarea v-model="raw" aria-label="字符串值" rows="5" placeholder="输入值，可留空" spellcheck="false"/></label>
        <template v-else>
          <div class="caption">{{type==='hash'?'字段与值':type==='list'?'列表元素，按行确定顺序':'集合成员，不能重复'}}</div>
          <div ref="fields">
            <div v-for="(item,i) in sets[type]" :key="i" class="record">
              <input v-if="type==='hash'" v-model="item[0]" :aria-label="'字段名 '+(i+1)" placeholder="字段名" autocomplete="off" />
              <span v-else>{{i}}</span>
              <textarea v-if="type==='hash'" v-model="item[1]" rows="1" :aria-label="'字段值 '+(i+1)" placeholder="字段值"/>
              <textarea v-else v-model="sets[type][i]" rows="1" :aria-label="'元素 '+(i+1)" placeholder="元素"/>
              <button type="button" :aria-label="'移除第 '+(i+1)+' 行'" :disabled="sets[type].length===1" @click="sets[type].splice(i,1)"><Trash2 :size="14"/></button>
            </div>
          </div>
          <button type="button" class="append" :disabled="sets[type].length>=maxItems" @click="append"><Plus :size="14"/>添加一行</button>
        </template>
      </div>
      <p v-if="error" role="alert">{{error}}</p>
      <footer>
        <small>{{editing?'保留现有过期时间':'创建后可设置过期时间'}}</small>
        <button type="button" @click="cancel">取消</button>
        <button type="submit" class="commit">{{editing?'保存修改':'创建键'}}</button>
      </footer>
    </form>
  </dialog>
</template>
<style scoped>
dialog {width:min(545px,94vw);max-width:none;max-height:90dvh;padding:0;background:var(--surface);border:1px solid var(--line);border-radius:14px;box-shadow:0 24px 80px #101a3850;color:var(--text)}
dialog::backdrop {background:#10192d66}
form { display:flex; flex-direction:column; max-height:89dvh;font-size:13px; }
header,footer,.group,.record,button {display:flex;align-items:center;gap:8px}
header,footer {padding:14px 20px;justify-content:space-between;flex:none}
header {font-size:16px;border-bottom:1px solid var(--line)}
footer {border-top:1px solid var(--line);gap:6px;flex-wrap:wrap}
small {color:var(--muted);flex:1;min-width:72px}
.contents {padding:18px 20px;overflow:auto}
label,.caption {display:block;font-weight:550}
input,textarea {width:100%;display:block;padding:8px 10px;min-width:0;border-radius:7px;border:1px solid var(--line);color:var(--text);font:13px/1.45 var(--mono);background:var(--panel);resize:vertical;}
input:disabled {color:var(--muted)}
input:focus,textarea:focus {outline:2px solid var(--accent);outline-offset:-1px}
label input,label textarea {margin-top:7px}
.group {margin:16px 0;padding:4px;background:var(--soft);border-radius:8px;gap:2px;}
.group button {flex:1;justify-content:center;font:12px var(--mono);padding:7px 0;}
button {padding:6px;border-radius:6px;color:var(--muted);font-size:13px}
button:hover:enabled {background:var(--soft);color:var(--text)}
.group button[aria-pressed=true] {background:var(--surface);font-weight:650;color:var(--accent);opacity:1;}
.record {margin:7px 0}
.record input {width:35%;flex:none}
.record span {min-width:18px;color:var(--muted)}
.record textarea {flex:1}
.commit {padding:7px 12px}
.commit,.commit:hover:enabled {background:var(--brand);color:white}
p {padding:8px 20px;color:var(--red)}
.append {color:var(--accent)}
@media(max-width:480px){.contents,header,footer{padding:12px}.record{gap:5px}.record input,.record textarea {padding:8px 6px}}
</style>
