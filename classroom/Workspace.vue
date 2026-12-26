<script setup>
import { onMounted,onUnmounted,computed,defineAsyncComponent,nextTick,ref,watch } from 'vue'
import {ArrowLeft,ArrowRight,ChevronRight,ChevronDown,BookOpen,CheckCircle2,CircleAlert,Clock3,Sun,Moon,X,CodeXml,RotateCcw,GraduationCap} from '@lucide/vue'
import {byId,courses,routeFor} from './catalog.mjs'
import Symbol from './Symbol.vue'
const props=defineProps({course:Object,progress:Object,theme:String})
const emit=defineEmits(['toggle','complete'])
const id=props.course.id
const track=routeFor(id)
const next=computed(()=>{
  const others=track.list.slice(track.list.indexOf(id)+1).concat(track.list.slice(0,track.list.indexOf(id)))
  const key=[...others,...courses.map(c=>c.id)].find(key=>key!==id&&!props.progress.done.includes(key))
  return byId[key]
})
const complete=computed(()=>props.progress.done.includes(id))
const selected=ref(null)
const submitted=ref(false)
const showGuide=ref(new URLSearchParams(location.search).has('lesson'))
const showSwitch=ref(false)
const taskButton=ref(),closeTask=ref(),switchButton=ref(),switchMenu=ref()
const frame=ref()
const address=ref('')
const frameState=ref('loading')
const frameRequest=new AbortController()
let frameTimeout
const local=import.meta.glob('../teach-*desk/App.vue')
const current=local['../teach-'+id+'desk/App.vue']
const component=current&&defineAsyncComponent(current)
const mobile=matchMedia('(max-width:820px)')
const compact=ref(mobile.matches)
const overlay=computed(()=>compact.value&&showGuide.value)
function layout(){ compact.value=mobile.matches }
watch(overlay,async open=>{
  await nextTick()
  if(open)closeTask.value?.focus()
  else if(compact.value)taskButton.value?.focus()
})
watch(showSwitch,open=>{
  if(open)switchMenu.value?.querySelector('[aria-current]')?.focus()
},{flush:'post'})
function dismissSwitch(){ showSwitch.value=false }
function focusChanged(e){
  if(showSwitch.value && e.target!==switchButton.value && !switchMenu.value?.contains(e.target))dismissSwitch()
}
function validate(){
  if(selected.value===null)return
  submitted.value=true
  if (selected.value===props.course.answer) emit('complete')
}
function receive(e){
  if(props.course.live && e.detail===id){
    emit('complete')
    if(!mobile.matches)showGuide.value=true
  }
}
function applyTheme(){
  if(frameState.value==='ready' && id!=='lan')frame.value?.contentWindow?.postMessage({type:'classroom-theme',theme:props.theme},address.value)
}
function frameFailed(){
  clearTimeout(frameTimeout)
  frameRequest.abort()
  frameState.value='error'
}
function frameReady(){
  clearTimeout(frameTimeout)
  frameState.value='ready'
  applyTheme()
}
function frameMessage(e){
  if(id==='lan'||!frame.value||e.source!==frame.value.contentWindow||e.origin!==address.value)return
  if(e.data?.type==='desk-ready')frameReady()
}
function frameLoaded(){
  // Even a failed iframe navigation dispatches load. Cross-origin tools confirm via desk-ready.
  if(id!=='lan')return
  const doc=frame.value?.contentDocument
  if(doc?.querySelector('#filters [data-filter]'))frameReady()
  else frameFailed()
}
function key(e){
  // Global keyboard shortcuts of an inline tool must not open dialogs under a drawer.
  if(overlay.value || showSwitch.value)e.stopImmediatePropagation()
  if (e.isComposing||e.key!=='Escape' || document.querySelector('dialog[open]'))return
  if (showSwitch.value) {
    dismissSwitch()
    switchButton.value?.focus()
  }
  else showGuide.value=false
}
watch(()=>props.theme,applyTheme)
onMounted(async()=>{
  window.addEventListener('desk-complete',receive)
  window.addEventListener('keydown',key)
  window.addEventListener('blur',dismissSwitch)
  window.addEventListener('message',frameMessage)
  mobile.addEventListener('change',layout)
  if(overlay.value)closeTask.value?.focus()
  if(component)return
  frameTimeout=setTimeout(frameFailed,8000)
  if (id==='lan') address.value='/lan-demo/index.html'
  else {
    try {
      const response=await fetch('/classroom.json',{mode:'same-origin',redirect:'error',signal:frameRequest.signal})
      if(!response.ok)throw Error()
      const mapping=await response.json()
      if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(mapping[id]))throw Error()
      address.value=mapping[id]
    }catch{if(!frameRequest.signal.aborted)frameFailed()}
  }
})
onUnmounted(()=>{
  window.removeEventListener('desk-complete',receive)
  window.removeEventListener('keydown',key)
  window.removeEventListener('blur',dismissSwitch)
  window.removeEventListener('message',frameMessage)
  mobile.removeEventListener('change',layout)
  clearTimeout(frameTimeout)
  frameRequest.abort()
})
</script>
<template>
  <div class="stage" @click="dismissSwitch" @focusin="focusChanged">
    <header class="classhead">
      <a class="back" href="/" aria-label="返回实训室"><ArrowLeft :size="17"/><img src="/icon.svg" alt=""/><span>实训室</span></a>
      <i/>
      <button ref="switchButton" class="choose" :aria-expanded="showSwitch" aria-label="切换工作台" @click.stop="showSwitch=!showSwitch">
        <Symbol :name="course.icon" :size="20"/><b>{{course.name}}</b><span>{{course.title}}</span><ChevronDown :size="15"/>
      </button>
      <span class="spacer"/>
      <span v-if="complete" class="finished"><CheckCircle2 :size="15"/> 已完成</span>
      <span class="local" v-else>{{['compute','visual'].includes(track.id)?'本机实验':'课堂示例'}}</span>
      <button v-if="id!=='lan'" aria-label="切换主题" title="切换主题" class="theme" @click="$emit('toggle')"><component :is="theme==='dark'? Sun:Moon" :size="17"/></button>
      <button ref="taskButton" class="taskbutton" :aria-expanded="showGuide" aria-controls="study-task" @click="showGuide=!showGuide"><BookOpen :size="16"/>{{showGuide?'收起任务':'练习任务'}}</button>
      <nav v-if="showSwitch" ref="switchMenu" @click.stop aria-label="选择工作台">
        <a v-for="item in courses" :key="item.id" :href="'/'+item.id+'/'" :aria-current="id===item.id?'page':undefined">
          <Symbol :name="item.icon" :size="18"/><b>{{item.name}}</b><span>{{item.title}}</span><CheckCircle2 v-if="progress.done.includes(item.id)" :size="14"/>
        </a>
      </nav>
    </header>
    <div class="body" :class="{guided:showGuide}">
      <div class="tool" :inert="overlay">
        <component v-if="component" :is="component"/>
        <div class="issue" v-else-if="frameState==='error'" role="alert">
          <CircleAlert :size="30"/><h2>暂时无法打开工作台</h2>
          <p>请检查本机的课堂服务是否已启动，再重新加载页面。</p>
          <button class="primary" @click="$event.currentTarget.ownerDocument.location.reload()"><RotateCcw :size="15"/>重新加载</button>
        </div>
        <div v-else class="frame-host">
          <iframe v-if="address" ref="frame" :title="course.name" :src="address" :inert="frameState==='loading'" allow="clipboard-read; clipboard-write" @load="frameLoaded"/>
          <div v-if="frameState==='loading'" class="issue" role="status">正在打开 {{course.name}}…</div>
        </div>
      </div>
      <div v-if="overlay" class="shade" aria-hidden="true" @click="showGuide=false"/>
      <aside v-show="showGuide" id="study-task" aria-label="练习任务">
        <div class="top"><GraduationCap :size="19"/>{{track.name}}<button ref="closeTask" aria-label="关闭练习任务" @click="showGuide=false"><X :size="18"/></button></div>
        <h1>{{course.goal}}</h1>
        <div class="time"><Clock3 :size="14"/>约 {{course.minutes}} 分钟 <span>·</span> 第 {{track.list.indexOf(id)+1}} / {{track.list.length}} 站</div>
        <ol><li v-for="(step,i) in course.steps" :key="step"><b>{{i+1}}</b>{{step}}</li></ol>
        <div class="review">
          <template v-if="complete">
            <strong class="pass"><CheckCircle2 :size="19"/>练习已完成</strong>
            <p>{{course.reason}}</p>
            <a class="primary" :href="next?'/'+next.id+'/?lesson=1':'/'">{{next?'继续学习 · '+next.name:'返回实训室'}}<ArrowRight :size="16"/></a>
          </template>
          <template v-else-if="course.live">
            <strong>操作验收</strong>
            <p>完成以上操作后，系统会自动记录本次练习进度。</p>
            <button class="primary" @click="showGuide=false">返回工作台<ArrowRight :size="16"/></button>
          </template>
          <form v-else @submit.prevent="validate">
            <strong>{{course.question}}</strong>
            <label v-for="(answer,i) in course.options" :key="answer" :class="{checked:selected===i}">
              <input type="radio" v-model="selected" :value="i" @change="submitted=false"/>{{answer}}
            </label>
            <p v-if="submitted" role="alert">再检查一下第 {{course.steps.length}} 步中的结果，然后重试。</p>
            <button class="primary" :disabled="selected===null">{{submitted?'再次核对':'核对答案'}}<ChevronRight :size="16"/></button>
          </form>
        </div>
        <div class="source"><CodeXml :size="16"/>源码阅读</div><code>teach-{{id}}desk/{{course.source}}</code>
        <button class="practice" @click="showGuide=false"><RotateCcw :size="14"/>返回操作区</button>
      </aside>
    </div>
  </div>
</template>
<style scoped>
.stage{height:100dvh;overflow:hidden;background:var(--surface)}
.classhead,.back,.choose,.theme,.taskbutton,.finished,.top,.source,.time,.primary,.practice,.pass,nav a{display:flex;align-items:center;gap:8px}
.classhead{height:56px;gap:14px;border-bottom:1px solid var(--line);padding:0 20px;position:relative;z-index:55;background:var(--surface);white-space:nowrap}
.back{font-weight:600}.back img{width:26px;height:26px}.classhead i{height:19px;border-left:1px solid var(--line)}
.choose{font-size:15px}.choose svg:first-child{color:var(--accent)}.choose span,.local,nav a span{color:var(--muted);font-size:12px}
.spacer{flex:1}.theme,.top button{height:32px;width:32px;justify-content:center;border-radius:7px}
.theme:hover,.top button:hover{background:var(--soft)}
.taskbutton{border-radius:7px;color:var(--accent);font-size:13px;padding:7px 11px;background:var(--tint);font-weight:550}
.finished,.pass{color:var(--green);font-size:13px}
nav{position:absolute;top:50px;left:105px;width:min(285px,calc(100% - 24px));box-shadow:0 12px 42px #09122a24;border:1px solid var(--line);padding:6px;overflow:auto;max-height:78vh;border-radius:14px;background:var(--surface)}
nav a{padding:9px 12px;border-radius:7px;gap:11px;font-size:13px}nav a[aria-current],nav a:hover{background:var(--tint);color:var(--accent)}nav a span{margin-left:auto}
.body{height:calc(100dvh - 56px);display:flex}.tool{flex:1;min-width:0;min-height:0;overflow:auto}
.frame-host{position:relative;height:100%}.frame-host .issue{position:absolute;inset:0;background:var(--surface)}
iframe{display:block;border:0;width:100%;height:100%}
.issue{display:grid;gap:12px;place-content:center;justify-items:center;min-height:100%;padding:20px;color:var(--muted);text-align:center}
.issue>svg{color:var(--accent)}.issue h2{font-size:19px;color:var(--text)}.issue .primary{width:auto;margin-top:6px;padding-inline:18px}
.shade{position:fixed;inset:56px 0 0;z-index:52;background:#16213a66;touch-action:none}
aside{width:335px;flex:none;overflow:auto;border-left:1px solid var(--line);padding:19px 20px;background:var(--surface);font-size:13px}
.top{color:var(--accent);font-size:13px;font-weight:600}.top button{margin-left:auto;display:grid;place-content:center;color:var(--muted)}
h1{font-size:19px;line-height:1.5;margin:10px 0 7px}.time,.source,code,.practice{font-size:12px;color:var(--muted)}
ol{padding:0;list-style:none;display:grid;gap:16px;margin:24px 0}
li{display:flex;gap:10px;line-height:1.8;overflow-wrap:anywhere}li b{background:var(--tint);color:var(--accent);font:600 12px var(--sans);border-radius:7px;width:23px;height:23px;display:grid;place-items:center;flex:none}
.review{border-block:1px solid var(--line);padding:18px 0;margin-bottom:17px}.review p{margin:10px 0 0;color:var(--muted);line-height:1.7}.review p[role=alert]{color:var(--red)}
label{display:flex;align-items:center;gap:9px;padding:9px;margin:8px 0;border:1px solid var(--line);border-radius:8px;cursor:pointer;overflow-wrap:anywhere}
label.checked{background:var(--tint);border-color:var(--accent)}
.primary{justify-content:center;background:var(--brand);color:white;width:100%;border-radius:7px;margin-top:14px;padding:10px;font-weight:550}
code{display:block;margin-top:5px;overflow-wrap:anywhere;user-select:all}.practice{margin:22px auto 0;color:var(--accent)}
@media(max-width:1080px){aside{width:304px}}
@media(max-width:820px){aside{position:fixed;right:0;top:56px;bottom:0;z-index:53;width:min(355px,100%);box-shadow:-8px 10px 36px #1623432b}.choose span,.local{display:none}}
@media(max-width:600px){.back img,.back span,.classhead i,.finished{display:none}.classhead{gap:8px;padding:0 9px}.back{width:30px;height:32px;justify-content:center}.taskbutton{font-size:12px;padding:7px 9px}.choose{gap:4px;font-size:13px}.choose svg:first-child{width:17px}nav{left:12px}}
</style>
