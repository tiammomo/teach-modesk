<script setup>
import { computed, ref, watch, defineAsyncComponent } from 'vue'
import { CheckCircle2, CircleAlert } from '@lucide/vue'
import { byId, courses } from './catalog.mjs'
import { storeKey, readProgress, ids, restore, downloadReport } from './progress.mjs'
const Home=defineAsyncComponent(()=>import('./Home.vue'))
const Workspace=defineAsyncComponent(()=>import('./Workspace.vue'))
const id=location.pathname.split('/')[1]
const course=Object.hasOwn(byId,id)?byId[id]:null
const pref=window.matchMedia('(prefers-color-scheme: dark)')
const state=ref(readProgress({getItem:k=>localStorage.getItem(k)}))
const dark=ref(pref.matches)
const theme=computed(()=>state.value.theme||(dark.value?'dark':'light'))
const unsaved=ref(false)
const message=ref('')
const error=ref(false)
let timer
function notice(text,failed=false) {
  error.value=failed
  message.value=text
  clearTimeout(timer)
  timer=setTimeout(()=>message.value='',3400)
}
function toggle() { state.value.theme=theme.value==='light'?'dark':'light' }
pref.addEventListener('change',event=>dark.value=event.matches)
watch(theme,t=>document.documentElement.dataset.theme=t,{immediate:true})
watch(state,value=>{
  try {
    const json=JSON.stringify(value)
    if(localStorage.getItem(storeKey)!==json) localStorage.setItem(storeKey,json)
    unsaved.value=false
  } catch {unsaved.value=true}
},{deep:true,flush:'sync'})
window.addEventListener('storage',e=>{
  if(!unsaved.value && e.key===storeKey) state.value=readProgress({getItem:k=>localStorage.getItem(k)})
})
if (course) {
  document.title=course.name+' · '+course.title+' | 墨圆实训室'
  document.documentElement.style.setProperty('--brand',course.color)
  state.value.recent=ids([id,...state.value.recent])
}
function complete() {
  if (!course||state.value.done.includes(id)) return
  state.value.done=[...state.value.done,id]
  notice(course.name+' 练习已完成 · '+state.value.done.length+'/'+courses.length)
}
</script>
<template>
  <Workspace v-if="course" :course="course" :progress="state" :theme="theme" @toggle="toggle" @complete="complete"/>
  <Home v-else :progress="state" :theme="theme" @toggle="toggle" @notice="notice" @update="state=restore($event)"/>
  <div v-if="unsaved" class="hub-notice storage-alert" role="alert">
    <CircleAlert :size="17"/>进度暂未保存，离开前请导出。
    <button @click="downloadReport(state)">导出学习记录</button>
  </div>
  <div v-else-if="message" class="hub-notice"  role="status">
    <component :is="error?CircleAlert:CheckCircle2" :size="17"/>{{message}}
  </div>
</template>
<style>
.hub-notice{position:fixed;bottom:32px;left:50%;transform:translateX(-50%);padding:12px 17px;background:#1f293e;color:white;border-radius:10px;display:flex;align-items:center;gap:9px;z-index:9999;box-shadow:0 12px 40px #131f3933;width:max-content;max-width:90vw}
.hub-notice.storage-alert{bottom:10px;background:#812c26}
.storage-alert button{font-weight:650;white-space:nowrap;text-decoration:underline;text-underline-offset:3px}
</style>
