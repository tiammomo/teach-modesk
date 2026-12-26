<script setup>
import {computed, reactive, ref, nextTick, onMounted, onUnmounted} from 'vue'
import {
  ArrowRight, Braces, Check, CheckCircle2, Clock3, Copy, Database, FastForward,
  KeyRound, List, Pencil, RotateCcw, Table2, Timer, Trash2, X
} from '@lucide/vue'
import KeyList from './KeyList.vue'
import EntryEditor from './EntryEditor.vue'
import CommandConsole from './CommandConsole.vue'
import {advance, asJSON, bytes, clockLabel, createLab, expire, maxTTL, orderKey, persist, quote, remaining} from './model.mjs'

const host=ref()
const mobile=ref(false)
const observer=new ResizeObserver(([{contentRect}])=>{
  // The lesson panel also consumes space at tablet widths.
  if(contentRect.width>760) drawer.value?.close()
  mobile.value=contentRect.width<=760
})
const state=reactive(createLab())
const selected=ref(orderKey)
const entry=computed(()=>state.keys.get(selected.value))
const ttl=computed(()=>remaining(state,selected.value))
const count=computed(()=>entry.value?.value.length ?? 0)
const query=ref(''), type=ref(''), order=ref('default')
const desktopKeys=ref(), drawer=ref(), editor=ref(), terminal=ref()
const modal=ref(), task=ref(''), duration=ref(10), error=ref('')
const format=ref('table')
const actions=ref('')
const tombstone=ref('')
const armed=computed(()=>[...state.keys].filter(([,v])=>v.practice).sort(([,a],[,b])=>a.expiresAt-b.expiresAt)[0])
const rows=computed(()=>{
  const data=entry.value
  if(!data || data.type==='string') return []
  return data.type==='hash'?data.value:data.value.map((value,index)=>[index,value])
})
const view=computed(()=>entry.value?JSON.stringify(asJSON(entry.value),null,2):'')
const prompt=computed(()=>{
  if(state.completed) return '实验完成，过期的键已不可读取。'
  if(armed.value) return '推进 '+remaining(state,armed.value[0])+' 秒，观察到期后的键。'
  return '选择一个键，设置 10 秒有效期。'
})
const ticks=Array.from({length:31},(_,i)=>i)
let timer
function notice(message) {
  actions.value=message
  clearTimeout(timer)
  timer=setTimeout(()=>{ actions.value='' },3000)
}
function select(key, clear=false){
  if(clear){query.value=''; type.value=''}
  selected.value=key
  tombstone.value=''
  format.value='table'
  drawer.value?.close()
}
function add(){
  drawer.value?.close()
  editor.value.open()
}
function saved(key,editing){
  select(key,true)
  terminal.value.record((editing?'修改':'创建')+' · '+key,entry.value.type+' · '+entry.value.size+' B')
  notice(editing?'已保存键值':'已创建键')
}
function show(kind) {
  task.value=kind
  duration.value=10
  error.value=''
  modal.value.showModal()
  nextTick(()=>modal.value.querySelector('input')?.select())
}
function move(step) {
  const before=state.completed
  const expired=advance(state,step)
  const summary=expired.length?'已过期 '+expired.length+' 个键 · '+expired.join('、'):'没有键过期'
  terminal.value.record('虚拟时钟 +'+step+' 秒',summary)
  if(expired.includes(selected.value)) tombstone.value='键已过期'
  if(!before && state.completed) {
    window.dispatchEvent(new CustomEvent('desk-complete',{detail:'cache'}))
    notice('过期实验已完成')
  } else if(expired.length) notice('已过期 '+expired.length+' 个键')
}
function confirm(){
  const key=selected.value
  try{
    if(task.value==='设置过期时间'){
      expire(state,key,duration.value)
      terminal.value.record('EXPIRE '+quote(key)+' '+duration.value,'1')
      notice('已设置 '+duration.value+' 秒有效期')
    } else if(task.value==='推进虚拟时钟') move(duration.value)
    else if(task.value==='删除键'){
      state.keys.delete(key)
      tombstone.value='键已删除'
      terminal.value.record('DEL '+quote(key),'1')
    } else if(task.value==='重置示例'){
      Object.assign(state,createLab())
      select(orderKey,true)
      order.value='default'
      terminal.value.reset()
      notice('已重置示例和虚拟时钟')
    }
    modal.value.close()
  }catch(e){ error.value=e.message }
}
function permanent(){
  persist(state,selected.value)
  terminal.value.record('PERSIST '+quote(selected.value),'1')
  modal.value.close()
  notice('已移除过期时间')
}
async function copy(text,label) {
  try { await navigator.clipboard.writeText(text); notice('已复制'+label) }
  catch {notice('无法写入剪贴板，请选中文本后手动复制。')}
}
function handleCommand(key,command) {
  if(!state.keys.has(selected.value) && !tombstone.value) tombstone.value='键已删除'
  if(key && state.keys.has(key) && !['EXISTS','DEL'].includes(command)) select(key,key!==selected.value)
}
function keys(e) {
  if(e.isComposing || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.key!=='/') return
  if(document.querySelector('dialog[open]') || e.target.closest('input,textarea,select,[contenteditable]')) return
  e.preventDefault()
  if(mobile.value) {
    drawer.value.showModal()
    drawer.value.querySelector('input')?.focus()
  } else desktopKeys.value.focus()
}
onMounted(()=>{
  window.addEventListener('keydown',keys)
  observer.observe(host.value)
})
onUnmounted(()=>{
  window.removeEventListener('keydown',keys)
  observer.disconnect()
  clearTimeout(timer)
})
</script>

<template>
  <div ref="host" class="cache-host">
  <div class="cache">
    <div v-if="!mobile" class="desktop">
      <KeyList ref="desktopKeys" :state="state" :selected="selected" v-model:query="query" v-model:type="type" v-model:order="order" @new="add" @pick="select"/>
    </div>
    <dialog v-else class="drawer" ref="drawer" aria-label="选择键" @click.self="drawer.close()">
      <KeyList mobile :state="state" :selected="selected" v-model:query="query" v-model:type="type" v-model:order="order" @new="add" @pick="select" @close="drawer.close()"/>
    </dialog>
    <div class="stage">
      <div class="work">
        <section class="inspector" aria-label="键值查看器">
          <div class="top">
            <div class="title">
              <span v-if="entry" class="type" :class="entry.type">{{entry.type}}</span>
              <h2 :title="selected">{{selected}}</h2>
              <button class="icon" aria-label="复制键名" title="复制键名" @click="copy(selected,'键名')"><Copy :size="15"/></button>
              <span class="push"></span>
              <button v-if="entry" class="btn edit" aria-label="编辑键值" @click="editor.open(selected)"><Pencil :size="14"/><span>编辑</span></button>
              <button v-if="entry" class="icon danger" aria-label="删除键" title="删除键" @click="show('删除键')"><Trash2 :size="15"/></button>
            </div>
            <div v-if="entry" class="meta">
              <span v-if="entry.type!=='string'">{{ count }} {{entry.type==='hash'?'个字段':'个元素'}}</span>
              <span title="JSON 序列化后的 UTF-8 字节数">{{entry.size}} B</span>
              <i></i>
              <span class="life"><Timer :size="14"/>TTL <b>{{ttl===-1?'永久':ttl+' 秒'}}</b></span>
              <button class="link" @click="show('设置过期时间')">设置过期时间</button>
            </div>
            <div v-if="ttl>0" class="track" :title="'剩余 '+ttl+' 秒'">
              <span :style="{width:ttl/entry.lifetime*100+'%'}"></span>
            </div>
          </div>
          <template v-if="entry">
            <div class="bar">
              <div class="view">
                <button :aria-pressed="format==='table'" @click="format='table'"><Table2 :size="14"/>{{entry.type==='string'?'文本':'表格'}}</button>
                <button :aria-pressed="format==='json'" @click="format='json'"><Braces :size="14"/>JSON</button>
              </div>
              <span class="push"></span>
              <button class="copy" @click="copy(entry.type==='string' && format==='table'?entry.value:view,'键值')"><Copy :size="14"/>复制值</button>
            </div>
            <div :key="selected+format" class="data" tabindex="0" aria-label="键值内容">
              <pre v-if="format==='json'">{{view}}</pre>
              <pre v-else-if="entry.type==='string'">{{entry.value||'（空字符串）'}}</pre>
              <table v-else>
                <thead><tr><th>{{entry.type==='hash'?'字段':entry.type==='list'?'索引':'序号'}}</th><th>值</th><th>字节</th></tr></thead>
                <tbody>
                  <tr v-for="([field,value],i) in rows" :key="i">
                    <td>{{field===''?'（空）':field}}</td>
                    <td>{{value===''?'（空字符串）':value}}</td>
                    <td>{{bytes(value)}}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
          <div v-else class="empty">
            <KeyRound :size="28"/>
            <strong>{{tombstone || '键不存在'}}</strong>
            <p>TTL 返回 <code>-2</code>，表示键已不存在。</p>
            <button class="btn primary" @click="add">新建键</button>
          </div>
        </section>
        <aside class="clock" aria-label="虚拟时钟">
          <button class="btn choose" aria-label="打开键空间" @click="drawer.showModal()"><List :size="16"/>键空间</button>
          <div class="clock-head">
            <Clock3 :size="16"/><strong>虚拟时钟</strong>
            <span class="push"></span>
            <button class="reset" title="重置示例" aria-label="重置示例" @click="show('重置示例')"><RotateCcw :size="14"/><span>重置示例</span></button>
          </div>
          <div class="dial">
            <code>{{clockLabel(state.now)}}</code>
            <div class="ruler" aria-hidden="true">
              <i v-for="tick in ticks" :key="tick" :class="{major:tick%5===0,lit:tick<=state.now%60/2}"></i>
            </div>
            <p>仅在手动推进时计时</p>
          </div>
          <div class="steps">
            <button v-for="step in [1,10,60]" :key="step" class="btn" :class="{'primary':step===10,extra:step!==10}" @click="move(step)">+{{step}} 秒</button>
            <button class="btn custom" aria-label="推进虚拟时钟" title="自定义秒数" @click="show('推进虚拟时钟')"><FastForward :size="14"/></button>
          </div>
          <div class="practice">
            <h3>过期实验<span>{{state.completed?'2':armed?'1':'0'}} / 2</span></h3>
            <div class="step" :class="{done:armed||state.completed}"><CheckCircle2 v-if="armed||state.completed" :size="17"/><b v-else>1</b>设置键的有效期</div>
            <div class="step" :class="{done:state.completed}"><CheckCircle2 v-if="state.completed" :size="17"/><b v-else>2</b>推进时间，等待键过期</div>
            <p>{{prompt}}</p>
            <button v-if="armed && !state.completed" class="link" @click="select(armed[0],true)"><span>{{armed[0]}}</span><ArrowRight :size="13"/></button>
          </div>
          <button class="icon mobile-reset" aria-label="重置示例" @click="show('重置示例')"><RotateCcw :size="15"/></button>
        </aside>
      </div>
      <CommandConsole ref="terminal" :state="state" :selected="selected" @executed="handleCommand"/>
    </div>
    <EntryEditor ref="editor" :state="state" @save="saved"/>
    <dialog class="prompt" ref="modal" aria-labelledby="modal-label" @click.self="modal.close()">
      <form @submit.prevent="confirm">
        <div class="title">
          <strong id="modal-label">{{task}}</strong><span class="push"></span>
          <button type="button" class="icon" aria-label="关闭" @click="modal.close()"><X :size="18"/></button>
        </div>
        <p v-if="task==='删除键'">将删除 <code>{{selected}}</code> 及其全部内容，无法撤销。</p>
        <p v-else-if="task==='重置示例'">将恢复内置示例，清空本页修改、实验进度和命令记录。</p>
        <template v-else>
          <p v-if="task==='设置过期时间'">到达设定时间后，<code>{{selected}}</code> 会自动从键空间移除。</p>
          <p v-else>推进后将清理所有到期的键。这个操作无法撤销。</p>
          <label>秒数<input v-model="duration" type="number" required min="1" :max="maxTTL" aria-label="秒数"/></label>
          <div class="quick">
            <button v-for="n in [10,60,300,3600]" type="button" :key="n" class="btn" @click="duration=n">{{n}} 秒</button>
          </div>
        </template>
        <p v-if="error" role="alert">{{error}}</p>
        <div class="actions">
          <button v-if="task==='设置过期时间' && ttl>0" type="button" class="link" @click="permanent">移除有效期</button>
          <span class="push"></span><button type="button" class="btn" @click="modal.close()">取消</button>
          <button type="submit" class="btn primary">{{({'删除键':'确认删除','重置示例':'确认重置','设置过期时间':'应用过期时间','推进虚拟时钟':'确认推进'})[task]}}</button>
        </div>
      </form>
    </dialog>
    <div class="notice" v-if="actions" role="status"><Check :size="15"/>{{actions}}</div>
  </div>
  </div>
</template>
<style scoped src="./cache.css"></style>
