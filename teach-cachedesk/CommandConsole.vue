<script setup>
import {nextTick, ref, computed} from 'vue'
import {BookOpen, ChevronDown, ChevronUp, Eraser, Play, Terminal, X} from '@lucide/vue'
import {execute,quote,reference} from './model.mjs'
const props=defineProps({ state:Object, selected:String })
const emit=defineEmits(['executed'])
const output=ref()
const guide=ref()
const input=ref()
const source=ref('')
const entries=ref([])
const main=ref(true)
const index=ref(-1)
const draft=ref('')
const entry=computed(()=>props.state.keys.get(props.selected))
const suggest=computed(()=>{
  const key=quote(props.selected)
  const getter={hash:'HGETALL '+key,string:'GET '+key,list:'LRANGE '+key+' 0 -1',set:'SMEMBERS '+key}
  return [getter[entry.value?.type]||'DBSIZE', 'TTL '+key, 'TYPE '+key]
})
async function record(label,text,error=false,command=false){
  entries.value.push({label,text,error,command})
  if(entries.value.length>60) entries.value.shift()
  await nextTick()
  if(output.value) output.value.scrollTop=output.value.scrollHeight
}
function reset(){
  source.value=''
  entries.value=[]
  index.value=-1
}
function submit(){
  const line=source.value.trim()
  if(!line) return
  index.value=-1
  try {
    const {data,key,command}=execute(props.state,line)
    const text=data===null?'(nil)':command==='TYPE'||command==='SET'||command==='INCR'?String(data):JSON.stringify(data)
    record(line,text,false,true)
    emit('executed',key,command)
    source.value=''
  } catch(e) {
    record(line,e.message,true,true)
  }
  input.value.focus()
}
function history(event,dir) {
  if(event.isComposing)return
  const lines=entries.value.filter(row=>row.command).reverse()
  if(!lines.length) return
  event.preventDefault()
  if(index.value===-1) draft.value=source.value
  index.value=Math.max(-1,Math.min(index.value+dir,lines.length-1))
  source.value=lines[index.value]?.label??draft.value
}
async function fill(text) {
  main.value=true
  source.value=text
  index.value=-1
  await nextTick()
  input.value.focus()
}
function use(syntax){
  const name=syntax.split(' ')[0]
  const prefilled=suggest.value.find(s=>s.startsWith(name+' '))
  guide.value.close()
  fill(prefilled || (name==='DBSIZE'?name:name+' '))
}
defineExpose({record,reset})
</script>
<template>
  <section class="console" :class="{collapsed:!main}" aria-label="命令行">
    <header>
      <button class="switch" :aria-expanded="main" @click="main=!main">
        <Terminal :size="16"/>命令行<component :is="main?ChevronDown:ChevronUp" :size="14"/>
      </button>
      <span class="tag">本地模拟</span>
      <div style="flex:1"></div>
      <button @click="guide.showModal()"><BookOpen :size="14"/>命令速查</button>
      <button aria-label="清空命令历史" title="清空命令历史" @click="reset"><Eraser :size="15"/></button>
    </header>
    <div v-show="main" ref="output" class="out" role="log" aria-label="命令输出" tabindex="0">
      <div v-if="!entries.length" class="hint">试试下方命令，按 Enter 执行。使用 ↑ ↓ 调取历史记录。</div>
      <div v-for="({label,text,error,command},i) in entries" :key="i" class="pair">
        <div class="label" :class="{action:!command}">{{command?'›':'·'}} {{label}}</div>
        <div :class="{error}">{{text.length>2600?text.slice(0,2600)+'…（输出已截断）':text}}</div>
      </div>
    </div>
    <div v-show="main" class="samples">
      <button v-for="sample in suggest" :key="sample" :title="sample" @click="fill(sample)">{{sample}}</button>
    </div>
    <form v-show="main" @submit.prevent="submit">
      <b>›</b>
      <input ref="input" v-model="source" maxlength="8192" placeholder="输入命令…" autocomplete="off" spellcheck="false"
        aria-label="输入命令" @keydown.up="history($event,1)" @keydown.down="history($event,-1)" @input="index=-1"/>
      <button type="submit" :disabled="!source.trim()"><Play :size="13"/>执行</button>
    </form>
    <dialog ref="guide" aria-label="命令速查" @click.self="guide.close()">
      <div class="title">
        <strong>命令速查</strong>
        <button aria-label="关闭速查" @click="guide.close()"><X :size="18"/></button>
      </div>
      <p>点击命令填入输入框，按回车执行。含空格的参数请用引号包裹。</p>
      <button v-for="[kind,syntax,detail] in reference" :key="syntax" class="ref" @click="use(syntax)">
        <small>{{kind}}</small><code>{{syntax}}</code><span>{{detail}}</span>
      </button>
    </dialog>
  </section>
</template>
<style scoped>
.console { display:flex; flex-direction:column; flex:none; height:clamp(180px,25dvh,300px); color:#e2eafa; background:#161c2a; min-width:0; font-size:12px; }
.collapsed {height:39px}
header,form,.samples,.title {display:flex;align-items:center;gap:9px;flex:none}
header {height:39px;border-bottom:1px solid #303748;padding:0 14px}
button {display:inline-flex; align-items:center;gap:6px;padding:5px; border-radius:6px;color:#c4cce0}
button:hover:enabled {background:#273146;color:#fff}
button:focus-visible {outline-color:#ff9f91;outline-offset:0}
.switch {color:#f1f4ff;font-size:13px;font-weight:550}
.tag {font-size:11px;color:#a4d9cf;background:#243c41;padding:1px 6px;border-radius:5px}
.out {padding:10px 20px 0;flex:1;min-height:0;overflow:auto;scrollbar-width:thin;font:12px/1.6 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere;}
.out:focus-visible {outline:1px solid #f9a99f;outline-offset:-2px}
.hint {color:#aab5ce;font:12px var(--sans)}
.pair+.pair {margin-top:8px}
.label {color:#79dfc1}
.label.action {color:#aebfe6}
.error {color:#ff9d9d}
.samples {overflow:auto;scrollbar-width:thin;padding:7px 19px;gap:7px}
.samples button {display:block;text-overflow:ellipsis;overflow:hidden;white-space:nowrap;max-width:290px;flex:none;background:#252e42;border:1px solid #343e55;padding:4px 9px;font:11px var(--mono)}
.samples button:hover {background:#30415a}
form {height:46px;background:#1c2435;border-top:1px solid #30384e;padding:0 16px 0 20px}
form:focus-within {box-shadow:inset 0 0 0 1px #7e96bd}
form b {font-size:22px;color:#7de0bd}
input {flex:1;color:white;outline:0;font:13px var(--mono)}
input::placeholder {color:#acb9ce}
form button {background:#354159;color:white;padding:6px 12px}
form button:disabled {opacity:.75}
dialog {color:var(--text);background:var(--surface);border:1px solid var(--line);max-width:none;width:min(630px,94vw);max-height:85dvh;border-radius:14px;padding:16px 20px;overflow:auto}
dialog::backdrop {background:#10192d66}
dialog button {color:var(--text)}
dialog button:hover:enabled {background:var(--soft);color:var(--text)}
.title {justify-content:space-between;font-size:16px}
p {color:var(--muted);margin:8px 0 14px}
.ref {display:grid;width:100%;padding:8px;grid-template-columns:50px minmax(0,1.25fr) minmax(0,1fr);text-align:left;border-top:1px solid var(--line);border-radius:0}
.ref code {overflow-wrap:anywhere;color:var(--accent)}
.ref small {color:var(--muted);font-size:12px}
@media(max-width:700px){
  header,form,.samples,.out {padding-inline:12px}
  header {gap:3px}
  .ref {grid-template-columns:45px 1fr}
  .ref span {grid-column:2}
}
</style>
