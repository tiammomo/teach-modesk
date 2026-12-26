<script setup>
import {ref, computed, watch, nextTick, onMounted, onBeforeUnmount} from 'vue'
import { LayoutGrid, Star, History, Sun, Moon, ArrowRight, ChevronRight, GraduationCap, CircleHelp, Search, X, Menu, Check, CircleCheck, Clock3, BookOpen, CloudOff, ChartNoAxesColumn, Upload, Download, RotateCcw, List, SlidersHorizontal, Play, FileCheck2, Info, ChevronDown, CheckCheck } from '@lucide/vue'
import {courses,byId,tracks,trackMinutes,routeFor} from './catalog.mjs'
import {downloadReport,mergeReport,nextTask} from './progress.mjs'
import Diagram from './Diagram.vue'
import Symbol from './Symbol.vue'
const props=defineProps({progress:Object,theme:String})
const emit=defineEmits(['toggle','update','notice'])
const menus=[{id:'all',label:'全部工具',icon:LayoutGrid},{id:'stars',label:'我的收藏',icon:Star},{id:'recent',label:'最近使用',icon:History}]
const view=ref('all'),query=ref(''),mode=ref('card'),filter=ref(''),input=ref(null),drawer=ref(false)
const drawerToggle=ref(null), drawerClose=ref(null)
const mobile=matchMedia('(max-width:850px)')
const dialog=ref(),panel=ref(''),error=ref(''),importFile=ref()
const activeTrack=computed(()=>tracks.find(t=>t.id===props.progress.track)||tracks[0])
const currentTask=computed(()=>nextTask(activeTrack.value,props.progress.done))
const count=track=>track.list.filter(id=>props.progress.done.includes(id)).length
const total=computed(()=>courses.length)
const done=computed(()=>props.progress.done.length)
const isTrack=computed(()=>tracks.some(t=>t.id===view.value))
const title=computed(()=>query.value.trim()?'搜索结果':menus.find(m=>m.id===view.value)?.label||activeTrack.value.name)
const visible=computed(()=>{
  const text=query.value.trim().toLowerCase()
  const list=text||view.value==='all'?courses:(isTrack.value?activeTrack.value.list:props.progress[view.value]).map(id=>byId[id])
  return list.filter(item=>{
    if(filter.value && (filter.value==='done')!==props.progress.done.includes(item.id)) return false
    const keywords=[item.name,item.title,item.tag,item.summary,item.goal,routeFor(item.id).name,...item.steps].join(' ').toLowerCase()
    return text.split(/\s+/).every(word=>keywords.includes(word))
  })
})
function switchView(key){
  view.value=key
  filter.value=query.value=''
  if (isTrack.value)emit('update',{...props.progress,track:key})
  drawer.value=false
  window.scrollTo(0,0)
}
function favorite(id){
  const stars=props.progress.stars
  emit('update',{...props.progress,stars:stars.includes(id)?stars.filter(key=>key!==id):[id,...stars]})
}
function open(name){
  error.value=''
  panel.value=name
  dialog.value.showModal()
}
function exportReport(){
  downloadReport(props.progress)
}
async function loadReport(e){
  const file=e.target.files[0]
  if(!file)return
  e.target.value=''
  error.value=''
  try{
    if(file.size>16384)throw Error()
    const next={...props.progress}
    mergeReport(next,await file.text())
    emit('update',next)
    dialog.value.close()
    emit('notice','学习记录与收藏已合并')
  }catch{error.value='读取失败，请选择实训室导出的 JSON 学习记录。'}
}
function reset(){
  emit('update',{...props.progress,done:[],recent:[]})
  panel.value='records'
  switchView('all')
}
function layout(){
  if(!mobile.matches)drawer.value=false
}
watch(drawer,open=>{
  if(open)drawerClose.value?.focus()
  else if(mobile.matches)drawerToggle.value?.focus()
},{flush:'post'})
async function keys(e){
  if (dialog.value?.open||e.isComposing)return
  if(e.key==='Escape'){
    if(drawer.value)drawer.value=false
    else {query.value='';input.value.blur()}
  }
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
    e.preventDefault()
    drawer.value=false
    await nextTick()
    input.value.focus()
    input.value.select()
  }
}
function first(){
  if(visible.value[0])location.assign('/'+visible.value[0].id+'/')
}
onMounted(()=>{
  window.addEventListener('keydown',keys)
  mobile.addEventListener('change',layout)
})
onBeforeUnmount(()=>{
  window.removeEventListener('keydown',keys)
  mobile.removeEventListener('change',layout)
})
</script>
<template>
  <div class="dashboard">
    <div v-if="drawer" class="scrim" aria-hidden="true" @click="drawer=false"/>
    <aside id="home-navigation" :class="{open:drawer}" aria-label="实训室导航">
      <button v-if="drawer" ref="drawerClose" class="close-nav iconbtn" aria-label="收起菜单" @click="drawer=false"><X :size="17"/></button>
      <a href="/" class="logo"><img src="/icon.svg" alt="" width="36" height="36"/><div>墨圆实训室<small>DESK LAB</small></div></a>
      <nav aria-label="工具导航">
        <button v-for="m in menus" :key="m.id" :class="{on:view===m.id}" @click="switchView(m.id)">
          <component :is="m.icon" :size="18"/>{{m.label}}<small>{{m.id==='all'?total:progress[m.id].length}}</small>
        </button>
      </nav>
      <div class="sep"/>
      <h3>学习路线</h3>
      <nav aria-label="学习路线">
        <button v-for="track in tracks" :key="track.id" :class="{on:view===track.id}" @click="switchView(track.id)">
          <Symbol :name="track.icon" :size="18"/>{{track.name}}<small>{{count(track)}}/{{track.list.length}}</small>
        </button>
      </nav>
      <div class="push"/>
      <button class="progress" @click="open('records')">
        <span><ChartNoAxesColumn :size="16"/>练习进度<ChevronRight :size="15"/></span>
        <div><b>{{done}}</b> / {{total}} 项已完成</div>
        <div class="meter"><i :style="{width:done/total*100+'%'}"/></div>
      </button>
      <button class="help" @click="open('help')"><CircleHelp :size="18"/>使用指南</button>
    </aside>
    <main :inert="drawer">
      <header>
        <button ref="drawerToggle" class="navtoggle iconbtn" aria-label="展开菜单" aria-controls="home-navigation" :aria-expanded="drawer" @click="drawer=true"><Menu :size="20"/></button>
        <div class="crumb"><GraduationCap :size="19"/>学员工作台<ChevronRight :size="15"/><b>{{title}}</b></div>
        <label class="search">
          <Search :size="16"/><input ref="input" type="search" v-model="query" placeholder="搜索工具、技能或练习" aria-label="搜索工具、技能或练习" @keydown.enter="!$event.isComposing && first()"/>
          <kbd v-if="!query">Ctrl K</kbd>
        </label>
        <button title="切换主题" aria-label="切换主题" class="iconbtn" @click="emit('toggle')"><component :is="theme==='dark'? Sun:Moon" :size="18"/></button>
        <button class="records" @click="open('records')"><FileCheck2 :size="16"/>学习记录</button>
      </header>
      <div class="content">
        <div class="hero" v-if="!query&&(view==='all'||isTrack)">
          <Diagram :track="activeTrack.id"/>
          <div class="intro">
            <div class="eyebrow"><span><BookOpen :size="15"/>{{isTrack?'学习路线':'推荐实训'}}</span><i/>{{activeTrack.list.length}} 个练习<i/>约 {{trackMinutes(activeTrack)}} 分钟</div>
            <h1>{{activeTrack.title}}</h1>
            <p>{{activeTrack.lead}}</p>
            <a :href="'/'+currentTask+'/?lesson=1'" class="primary">
              {{count(activeTrack)===activeTrack.list.length?'重新练习':count(activeTrack)?'继续实训':'开始实训'}}<ArrowRight :size="16"/>
            </a>
            <span class="path">
              <template v-for="(step,index) in activeTrack.list" :key="step">
                <ChevronRight v-if="index" :size="12"/>
                <a :href="'/'+step+'/?lesson=1'">{{byId[step].name}}</a>
              </template>
            </span>
          </div>
        </div>
        <div class="toolbar">
          <h2>{{title}}</h2><span class="amount" aria-live="polite">{{visible.length}}</span>
          <span class="push"/>
          <label class="filter"><SlidersHorizontal :size="15"/><span>{{filter?filter==='done'?'已完成':'未完成':'全部进度'}}</span><ChevronDown :size="13"/>
            <select v-model="filter" aria-label="筛选练习进度"><option value="">全部进度</option><option value="todo">未完成</option><option value="done">已完成</option></select>
          </label>
          <div class="views">
            <button title="卡片视图" aria-label="卡片视图" :aria-pressed="mode==='card'" @click="mode='card'"><LayoutGrid :size="16"/></button>
            <button title="列表视图" aria-label="列表视图" :aria-pressed="mode==='list'" @click="mode='list'"><List :size="17"/></button>
          </div>
        </div>
        <section v-if="visible.length" class="grid" :class="{list:mode==='list'}" aria-label="实训工具">
          <article v-for="c in visible" :key="c.id" :style="{'--color':c.color}">
            <a class="openapp" :href="'/'+c.id+'/'" :aria-label="'打开 '+c.name">
              <span class="mark"><Symbol :name="c.icon" :size="23"/></span>
              <div class="name"><strong>{{c.name}}</strong><small>{{c.title}}</small></div>
              <p>{{c.summary}}</p>
            </a>
            <button class="fav" :aria-label="(progress.stars.includes(c.id)?'取消收藏 ':'收藏 ')+c.name" :aria-pressed="progress.stars.includes(c.id)" @click="favorite(c.id)"><Star :size="17" :fill="progress.stars.includes(c.id)?'currentColor':'none'"/></button>
            <footer>
              <span class="tag">{{c.tag}}</span>
              <small class="passed" v-if="progress.done.includes(c.id)"><CircleCheck :size="13"/>已完成</small>
              <a class="lesson" :href="'/'+c.id+'/?lesson=1'" :aria-label="'打开 '+c.name+' 练习'"><Clock3 :size="13"/>{{c.minutes}} 分钟练习<ChevronRight :size="14"/></a>
            </footer>
          </article>
        </section>
        <section class="empty" v-else>
          <Search :size="30"/>
          <h2>{{query||filter?'没有匹配的工具':view==='stars'?'还没有收藏':'还没有使用记录'}}</h2>
          <p>{{query||filter?'试试 SQL、日志或 Git，也可以清除筛选。':view==='stars'?'点击工具卡片上的星标即可收藏。':'打开工作台后，它会出现在这里。'}}</p>
          <button class="primary" @click="switchView('all')">查看全部工具</button>
        </section>
        <p class="bottom"><CloudOff :size="14"/>课堂示例可离线使用，学习记录仅保存在当前浏览器。</p>
      </div>
    </main>
  </div>
  <dialog ref="dialog" aria-labelledby="panel-heading" @click.self="dialog.close()">
    <div class="dialogbody">
      <h2 id="panel-heading">{{panel==='help'?'使用指南':panel==='reset'?'清除练习进度？':'学习记录'}}<button class="iconbtn" aria-label="关闭" @click="dialog.close()"><X :size="18"/></button></h2>
      <template v-if="panel==='records'">
        <p>已完成 {{done}} / {{total}} 项。点击任意一项可打开对应练习。</p>
        <div class="meter"><i :style="{width:done/total*100+'%'}"/></div>
        <div class="recordlist"><a v-for="item in courses" :key="item.id" :href="'/'+item.id+'/?lesson=1'">
          <Symbol :name="item.icon" :size="16"/>{{item.name}}<span>{{item.title}}</span>
          <CircleCheck v-if="progress.done.includes(item.id)" :size="16" class="passed" aria-label="已完成"/><small v-else>待练习</small>
        </a></div>
        <p v-if="error" role="alert">{{error}}</p>
        <div class="actions"><button @click="panel='reset'"><RotateCcw :size="14"/>清除进度</button>
          <input hidden type="file" accept=".json" ref="importFile" @change="loadReport"/>
          <button @click="importFile.click()"><Upload :size="15"/>合并记录</button>
          <button class="primary" @click="exportReport"><Download :size="15"/>导出记录</button>
        </div>
      </template>
      <template v-else-if="panel==='reset'">
        <p>清除本浏览器的练习完成记录与最近使用列表，保留收藏和界面设置。若需恢复，请先导出记录。</p>
        <div class="actions"><button @click="panel='records'">取消</button><button class="primary" @click="reset">确认清除</button></div>
      </template>
      <template v-else>
        <h4>按路线练习</h4><p>先从推荐实训开始，或选择一条学习路线。点击工具卡片可直接操作。点击卡片右下角的练习入口可同时查看步骤。</p>
        <h4>核对学习结果</h4><p>在练习任务中核对答案。LogDesk、CacheDesk、QueueDesk 和七个进阶工作台会自动验收。基础课各个工具独立运行。TrainDesk 导出的模型可以手动导入 VisionDesk。</p>
        <h4>保存和迁移</h4><p>切换页面前请先下载想保留的草稿。学习记录只保存进度和收藏等偏好。导出后的 JSON 可以在其他浏览器合并，不包含编辑内容。</p>
        <h4>阅读源码</h4><p>每个任务底部标注了源码路径。GPU 与机器学习、星团模拟会运行本机计算。首次使用请在项目目录执行 npm run setup:compute。没有 NVIDIA 显卡也能选 CPU。图像、视频实验可直接在浏览器运行。</p>
      </template>
    </div>
  </dialog>
</template>
<style scoped src="./home.css"></style>
