<script setup>
import { ref, computed, nextTick } from 'vue'
import { X, CheckCircle2, ArrowRight, SquareArrowOutUpRight, Lightbulb, CircleAlert } from '@lucide/vue'
import { exercises } from './exercises.js'

const modal = ref(null)
const key = document.querySelector('meta[name="desk-app"]').content + '.practice.v1'
const index = ref(0)
const done = ref([])
const checked = ref(null)
const task = computed(()=>exercises[index.value])
function load() {
  try {
    const stored = JSON.parse(localStorage.getItem(key))
    if (Array.isArray(stored)) done.value = exercises.filter(ex=>stored.includes(ex.id)).map(ex=>ex.id)
  } catch { /* The panel works in memory if storage is unavailable. */ }
}
function select(i) {
  index.value = i
  checked.value = null
  nextTick(()=>modal.value.querySelector('h3')?.focus())
}
function open() {
  load()
  const pending = exercises.findIndex(ex=>!done.value.includes(ex.id))
  select(pending<0 ? 0 : pending)
  modal.value.showModal()
}
function check(i) {
  checked.value = i
  if (task.value.correct === i) {
    load()
    if (!done.value.includes(task.value.id)) {
      done.value.push(task.value.id)
      try { localStorage.setItem(key,JSON.stringify(done.value)) } catch { /* Private browser */ }
    }
  }
}
function next() {
  const pending = exercises.findIndex(ex=>!done.value.includes(ex.id))
  if (pending>=0) select(pending)
  else modal.value.close()
}
defineExpose({open})
</script>
<template>
  <dialog ref="modal" class="desk-dialog practice" aria-labelledby="practice-title" @click.self="modal.close()">
    <div class="practice-body">
      <header><h2 id="practice-title">订单实训</h2><span class="muted">{{done.length}} / {{exercises.length}} 已掌握</span>
        <div class="spacer"/><button class="icon-btn" aria-label="关闭实训" @click="modal.close()"><X :size="17"/></button>
      </header>
      <nav aria-label="选择练习">
        <button v-for="(ex,i) in exercises" :key="ex.id" :aria-pressed="i===index" @click="select(i)">
          <CheckCircle2 v-if="done.includes(ex.id)" :size="15" aria-label="已答对"/><span v-else>{{i+1}}</span>{{ex.label}}
        </button>
      </nav>
      <p class="muted">题目使用默认演示数据。<a href="/#demo" target="_blank" rel="noopener noreferrer">另开示例页 <SquareArrowOutUpRight :size="13"/></a></p>
      <h3 tabindex="-1">{{task.title}}</h3>
      <p class="guide">{{task.step}}</p>
      <div class="answers">
        <button v-for="(option,i) in task.options" :key="i" :aria-pressed="checked===i"
          :class="{right:checked===i&&i===task.correct,wrong:checked===i&&i!==task.correct}" @click="check(i)">
          <span>{{String.fromCharCode(65+i)}}</span>{{option}}
        </button>
      </div>
      <div aria-live="polite" class="tip">
        <template v-if="checked===null"><Lightbulb :size="16"/>选一个答案核对。进度只在本机浏览器保存。</template>
        <template v-else-if="checked===task.correct"><CheckCircle2 :size="16" class="ok"/>答对了。{{task.explain}}</template>
        <template v-else><CircleAlert :size="16" class="bad"/>再试一次。{{task.hint}}</template>
      </div>
      <footer>
        <button class="btn" @click="modal.close()">回到工作台</button>
        <div class="spacer"/>
        <button class="btn primary" :disabled="checked!==task.correct" @click="next">
          {{done.length===exercises.length ? '完成实训':'下一题'}}<ArrowRight :size="15"/>
        </button>
      </footer>
    </div>
  </dialog>
</template>
<style scoped>
.practice { width:min(548px,95vw); border:0; color:var(--text); padding:0; border-radius:14px; background:var(--surface); box-shadow:0 18px 60px #121b3944; max-height:92dvh; }
.practice::backdrop { background:#12214155; }
.practice-body { padding:22px; }
header,footer,nav,.tip,a { display:flex;align-items:center;gap:10px; }
h2 {font-size:17px}
nav { margin:16px 0 12px; gap:6px; flex-wrap:wrap; }
nav button { flex:1; background:var(--panel); padding:9px 6px; font-size:12px; color:var(--subtle); }
nav button[aria-pressed=true] { background:var(--tint);color:var(--accent);font-weight:600; }
.muted,.tip { font-size:12px; }
a {display:inline-flex;gap:4px;color:var(--accent);text-decoration:none}
a:hover {text-decoration:underline}
h3 { margin:19px 0 8px; outline:none; font-size:15px; }
.guide { color:var(--subtle); line-height:1.85; }
.answers {margin:16px 0 12px;display:grid;gap:8px;}
.answers button {white-space:normal;text-align:left;justify-content:flex-start;gap:12px;border:1px solid var(--line);padding:10px 12px;}
.answers span {font:600 12px var(--mono);color:var(--accent)}
.answers .right,.ok {color:var(--green);border-color:var(--green)}
.answers .wrong,.bad {color:var(--red);border-color:var(--red)}
.tip { background:var(--panel);color:var(--subtle);line-height:1.7;padding:12px;border-radius:7px;align-items:flex-start; }
.tip svg {margin-top:2px;}
footer {margin-top:18px;}
@media(max-width:470px){.practice-body{padding:15px}nav button{padding:8px 3px;gap:3px}}
</style>
