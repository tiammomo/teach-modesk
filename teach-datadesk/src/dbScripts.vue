<script setup>
import {ref} from 'vue'
import {CircleAlert, CopyPlus, Ellipsis, FileInput, Save, X} from '@lucide/vue'
import {dirty, scriptTitle, readScript} from './db'
import {downloadFile} from './dbLayout'
import {notify} from './client'

const props=defineProps(['source','item'])
const emit=defineEmits(['add','close','disconnect'])
const file=ref()
const rename=ref()
const discard=ref()
const target=ref()
const name=ref('')
const leaving=ref(false)
let selectedSource

function openFile() {
  selectedSource=props.source
  file.value.click()
}
async function read(event) {
  const file=event.target.files?.[0]
  if (!file) return
  const source=selectedSource
  selectedSource=null
  event.target.value=''
  try {
    const script=await readScript(file)
    if (source!==props.source) return notify('当前连接已切换，请再次打开脚本。','info')
    emit('add',script.title,script.sql)
    notify('脚本已打开，未执行。','info')
  } catch (e) { notify(e.message,'error') }
}
function saveFile(item=props.item) {
  downloadFile(scriptTitle(item.title)+'.sql',item.sql,'application/sql')
  item.original=item.sql
}
function manage(item=props.item) {
  target.value=item
  name.value=item.title
  rename.value.showModal()
  rename.value.querySelector('input').select()
}
function changeTitle() {
  target.value.title=scriptTitle(name.value)
  rename.value.close()
}
function duplicate(item=props.item) {
  if (rename.value.open) rename.value.close()
  emit('add',item.title+' 副本',item.sql,item.table,true)
}
function closeTab(item) {
  if (!dirty(item)) return emit('close',item)
  target.value=item
  leaving.value=false
  discard.value.showModal()
}
function disconnect(source) {
  target.value=source
  leaving.value=true
  discard.value.showModal()
}
function confirm() {
  discard.value.close()
  if (leaving.value) emit('disconnect',target.value)
  else emit('close',target.value)
}
defineExpose({manage, duplicate, closeTab, openFile, saveFile,disconnect})
</script>
<template>
  <div class="db-script-buttons">
    <input ref="file" type="file" hidden accept=".sql,.txt,text/plain,application/sql" @cancel="selectedSource=null" @change="read">
    <button class="icon-btn" title="打开 SQL 文件" @click="openFile"><FileInput :size="16"/></button>
    <button class="icon-btn" title="下载 SQL 文件" @click="saveFile()"><Save :size="15"/></button>
    <button class="icon-btn" title="管理查询页签" @click="manage()"><Ellipsis :size="17"/></button>
  </div>
  <dialog ref="rename" @close="target=null" class="modal db-dialog db-prompt" aria-label="管理查询页签">
    <form @submit.prevent="changeTitle">
      <div class="db-flex"><strong>管理查询页签</strong><span class="spacer"></span>
        <button type="button" class="icon-btn" title="关闭" @click="rename.close()"><X :size="16"/></button>
      </div>
      <label>查询名称<input class="input" v-model="name" maxlength="100" required autofocus/></label>
      <div class="db-flex">
        <button type="button" class="btn ghost" @click="duplicate(target)"><CopyPlus :size="15"/>复制为新页签</button>
        <span class="spacer"></span>
        <button type="submit" class="btn primary" :disabled="!name.trim()">重命名</button>
      </div>
    </form>
  </dialog>
  <dialog ref="discard" @close="target=null" class="modal db-dialog db-prompt" aria-label="确认关闭">
    <div class="db-flex"><CircleAlert color="var(--orange)" :size="18"/><strong>{{leaving?'断开连接':'查询有未下载的修改'}}</strong></div>
    <p v-if="leaving && target">断开「{{target.name}}」会停止正在执行的任务，并清空此连接的页签、结果、收藏和查询历史。{{target.tabs.some(dirty)?'存在未下载的修改，请先保存脚本。':''}}</p>
    <p v-else>关闭后「{{target?.title}}」的修改将丢失。可以先下载 SQL 文件。</p>
    <div class="db-flex">
      <button class="btn" autofocus @click="discard.close()">取消</button>
      <span class="spacer"></span>
      <button class="btn ghost db-danger" @click="confirm">{{leaving?'断开并清空':'放弃修改'}}</button>
      <button v-if="!leaving" class="btn primary" @click="saveFile(target);confirm()">下载并关闭</button>
    </div>
  </dialog>
</template>
