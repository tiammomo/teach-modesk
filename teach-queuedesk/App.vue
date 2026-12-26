<script setup>
import { computed, ref, onBeforeUnmount, nextTick, watch } from 'vue'
import {
  ArrowLeft, Bell, Box, Braces, Check, CheckCheck, ChevronRight, CircleAlert,
  CircleCheck, Clock3, Copy, GraduationCap, History, Inbox, Layers3, Mail, PackageOpen,
  Play, Radio, Receipt, RefreshCw, RotateCcw, Search, Send, Server, X, XCircle,
} from '@lucide/vue'
import {
  act, counts, filterMessages, incident, makeLab, maxAttempts, maxMessages,
  parseBody, prettyTime, publish, queues, stages
} from './model.mjs'

const queueIcons = [Bell, Box, Receipt]
const icons = { ready:Inbox, pending:Clock3, acked:CheckCheck, retry:RefreshCw, dead:CircleAlert }
const stageOrder = ['ready', 'pending', 'acked', 'retry', 'dead']
const stageTips = {
  ready:'消息可以投递给消费者。',
  pending:'消费者已处理，等待确认或拒绝。',
  acked:'已确认的消息仅做记录，不会再次投递。',
  retry:'本轮还有投递机会，可手动重新入队。',
  dead:'已达本轮投递上限。修复故障后，手动重新入队可启动新一轮。'
}
const lab = ref(makeLab())
const current = ref(queues[0].id)
const queue = computed(() => queues.find(q => q.id === current.value))
const active = ref(incident)
const stage = ref('')
const query = ref('')
const timeline = ref(false)
const detailOpen = ref(false)
const detailTitle = ref(null)
const list = ref(null)
const detail = ref(null)
const draft = ref(null)
const editor = ref(null)
const resetDialog = ref(null)
const error = ref('')
const notice = ref('')
let timer

const groups = computed(() => queues.map(q => {
  const all = lab.value.messages.filter(m => m.queue === q.id)
  const size = counts(all)
  return { ...q, all, size, unfinished: all.length - size.acked }
}))
const group = computed(() => groups.value.find(g => g.id === current.value))
const visible = computed(() => filterMessages(group.value.all, stage.value, query.value))
const selected = computed(() => visible.value.find(m => m.id === active.value) || visible.value[0])
const events = computed(() => selected.value ? [...selected.value.events].reverse() : [])
const broken = computed(() => current.value === 'notify.order' && lab.value.mailDown)
const lesson = computed(() => lab.value.messages.find(m => m.id === incident))
const steps = computed(() => [
  { label:'恢复邮件服务', done: !lab.value.mailDown || lab.value.completed },
  { label:'将死信重新入队', done: lesson.value.rounds > 0 && lesson.value.stage !== 'dead' },
  { label:'模拟消费成功', done: ['pending','acked'].includes(lesson.value.stage) },
  { label:'确认 ACK', done: lab.value.completed }
])
const nextStep = computed(() => steps.value.findIndex(s => !s.done))
const sample = {
  'notify.order': { orderId:'MO20261208125', amount:599, channel:'email', traceId:'tr-order-125' },
  'inventory.sync': { sku:'KB-21', quantity:2 },
  'billing.events': { orderId:'MO20261208125', amount:599, currency:'CNY' },
}
const bodyText = computed(() => JSON.stringify(selected.value?.body, null, 2))
const tokens = computed(() => {
  // Body is normalized JSON. Render every piece as text, including angle brackets.
  const parts = bodyText.value.split(/("(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/g)
  return parts.map((text, i) => ({
    text,
    kind: i % 2 ? (parts[i+1].startsWith(':') ? 'property' : text[0] === '"' ? 'string' : 'literal') : ''
  }))
})

function feedback(message) {
  clearTimeout(timer)
  notice.value = message
  timer = setTimeout(() => { notice.value = '' }, 2700)
}
onBeforeUnmount(() => clearTimeout(timer))
watch(() => selected.value?.id, () => {
  timeline.value = false
  if (detail.value) detail.value.scrollTop = 0
})
function clearFilters() {
  query.value = ''
  stage.value = ''
  detailOpen.value = false
  if (list.value) list.value.scrollTop = 0
}
function selectQueue(id) {
  current.value = id
  clearFilters()
  active.value = visible.value[0]?.id
}
function showStage(id) {
  stage.value = id === stage.value ? '' : id
  detailOpen.value = false
  if (list.value) list.value.scrollTop = 0
}
function selectMessage(id) {
  active.value = id
  detailOpen.value = true
  nextTick(() => {
    if (!list.value?.offsetWidth) detailTitle.value?.focus({ preventScroll:true })
  })
}
function showLesson() {
  selectQueue(queues[0].id)
  selectMessage(incident)
  timeline.value = false
}
function back() {
  detailOpen.value = false
  nextTick(() => list.value?.querySelector('[aria-pressed=true]')?.focus())
}
function changeService() {
  lab.value.mailDown = !lab.value.mailDown
  feedback(lab.value.mailDown ? '邮件服务将返回 HTTP 503' : '邮件服务已恢复，可继续投递')
}
function transition(action) {
  const id = selected.value.id
  const { earned } = act(lab.value, id, action)
  const msg = lab.value.messages.find(m => m.id === id)
  if (stage.value !== msg.stage) stage.value = ''
  active.value = id
  if (list.value) list.value.scrollTop = 0
  if (detail.value) detail.value.scrollTop = 0
  nextTick(() => detailTitle.value?.focus({ preventScroll:true }))
  if (earned) {
    clearTimeout(timer)
    notice.value = ''
    window.dispatchEvent(new CustomEvent('desk-complete', {detail:'queue'}))
  } else {
    feedback(id + ' · ' + msg.events.at(-1).title)
  }
}
function startDraft() {
  error.value = ''
  draft.value = { name:queue.value.event, body:JSON.stringify(sample[current.value], null, 2) }
  editor.value.showModal()
}
function format() {
  try {
    draft.value.body = JSON.stringify(parseBody(draft.value.body), null, 2)
    error.value = ''
  } catch (e) { error.value = e.message }
}
function submit() {
  try {
    const msg = publish(lab.value, current.value, draft.value.name, draft.value.body)
    editor.value.close()
    clearFilters()
    selectMessage(msg.id)
    feedback(msg.id + ' 已发布，请手动投递')
  } catch (e) { error.value = e.message }
}
function reset() {
  lab.value = makeLab()
  selectQueue(queues[0].id)
  timeline.value = false
  resetDialog.value.close()
  feedback('已恢复初始示例')
}
async function copyBody() {
  try {
    await navigator.clipboard.writeText(bodyText.value)
    feedback('已复制消息体')
  } catch { feedback('请手动选择消息体并复制') }
}
</script>

<template>
  <div class="queue-viewport"><div class="qd">
    <aside class="sidebar">
      <div class="side-title"><Layers3 :size="16" />消息队列 <span>{{ groups.length }}</span></div>
      <nav aria-label="选择队列">
        <button v-for="(q,i) in groups" :key="q.id" :aria-pressed="q.id === current"
          class="queue-item" @click="selectQueue(q.id)">
          <component :is="queueIcons[i]" :size="17" />
          <span>{{ q.name }}<code>{{ q.id }}</code></span>
          <b :title="q.unfinished + ' 条未确认'">{{ q.unfinished }}</b>
        </button>
      </nav>
      <section class="lesson" aria-label="死信恢复练习">
        <div class="side-title"><GraduationCap :size="17" />恢复一条死信</div>
        <button class="lesson-link" @click="showLesson()">
          <code>{{ incident }}</code><ChevronRight :size="15" />
        </button>
        <p>一条订单通知连续投递失败。先排查依赖，再确认处理结果。</p>
        <ol>
          <li v-for="(step,index) in steps" :key="step.label"
            :class="{done:step.done,now:index===nextStep}">
            <span><Check v-if="step.done" :size="12" :stroke-width="3"/><template v-else>{{ index+1 }}</template></span>
            {{ step.label }}
          </li>
        </ol>
        <p v-if="lab.completed" class="passed" role="status">已完成死信恢复练习</p>
      </section>
      <div class="storage">
        <div><Server :size="14" /> 内存沙箱 <code>{{ lab.messages.length }} / {{ maxMessages }}</code></div>
        <p>仅使用当前页面内存，刷新即复原。</p>
      </div>
    </aside>
    <section class="workspace" :class="{'show-detail':detailOpen}" @keydown.esc="back">
      <div class="toolbar">
        <div class="queue-name">
          <h2>{{ queue.name }}</h2><code>{{ queue.id }}</code>
        </div>
        <select class="queue-select" aria-label="当前队列" :value="current" @change="selectQueue($event.target.value)">
          <option v-for="item in queues" :key="item.id" :value="item.id">{{ item.name }}</option>
        </select>
        <div class="stretch"></div>
        <button class="icon mobile-lesson" title="定位死信练习" aria-label="定位死信练习" @click="showLesson">
          <GraduationCap :size="18"/>
        </button>
        <button class="secondary reset" aria-label="重置示例" title="重置示例" @click="resetDialog.showModal()">
          <RotateCcw :size="15"/><span>重置示例</span>
        </button>
        <button class="primary" @click="startDraft"><Send :size="15"/>发布消息</button>
      </div>
      <div class="flow-wrap">
        <div class="flow-head">
          <Radio :size="16" /><h3>消息流转</h3>
          <button class="all" :aria-pressed="!stage" @click="showStage('')">全部 {{ group.all.length }}</button>
          <span class="flow-tip">选择节点筛选消息</span>
          <div class="stretch"></div>
          <div class="service" :class="{down:broken}">
            <i></i>{{ queue.dependency }} {{ broken ? '503' : '正常' }}
          </div>
          <button v-if="current==='notify.order'" class="fault-btn" @click="changeService">
            {{ broken ? '恢复服务' : '模拟故障' }}
          </button>
        </div>
        <div class="diagram" role="group" aria-label="按状态筛选">
          <div class="paths" aria-hidden="true">
            <div class="path top left"><span>投递</span></div>
            <div class="path bottom left"><span>失败 / NACK</span><i></i></div>
            <div class="path top right"><span>ACK</span></div>
            <div class="path bottom right"><span>达到上限</span></div>
          </div>
          <button v-for="id in stageOrder" :key="id" class="node" :class="id" :title="stageTips[id]"
            :aria-label="stages[id]+' '+group.size[id]+' 条'" :aria-pressed="stage===id" @click="showStage(id)">
            <span class="node-icon"><component :is="icons[id]" :size="18"/></span>
            <span>{{ stages[id] }}</span>
            <b>{{ group.size[id] }}</b>
          </button>
        </div>
      </div>
      <div class="panes">
        <section class="messages">
          <div class="messages-head">
            <h3>{{ stage ? stages[stage] : '消息列表' }}<span>{{ visible.length }}</span></h3>
            <label class="search"><Search :size="15"/>
              <input type="search" v-model="query" aria-label="搜索消息" placeholder="搜索 ID、事件或正文" maxlength="150"
                @input="list.scrollTop=0" />
            </label>
          </div>
          <div class="columns labels"><span>消息 ID</span><span>事件</span><span>状态</span><span>投递次数</span><span>更新时间</span></div>
          <div ref="list" class="message-list">
            <button v-for="msg in visible" :key="msg.id" class="columns row"
              :aria-pressed="msg.id === selected?.id" @click="selectMessage(msg.id)">
              <code>{{ msg.id }}</code>
              <span class="event-name" :title="msg.name">{{ msg.name }}</span>
              <span class="badge" :class="msg.stage"><i></i>{{ stages[msg.stage] }}</span>
              <code class="tries">{{ msg.attempts }}/{{ maxAttempts }}</code>
              <code class="time">{{ prettyTime(msg.time) }}</code>
            </button>
            <div v-if="!visible.length" class="empty">
              <PackageOpen :size="32" stroke-width="1.4"/>
              <strong>没有符合条件的消息</strong>
              <button @click="clearFilters">清除筛选</button>
            </div>
          </div>
          <div class="table-info">每轮最多 {{ maxAttempts }} 次投递 <span>·</span> 选中消息后手动推进</div>
        </section>

        <section v-if="selected" class="detail" aria-label="消息详情">
          <div class="detail-head">
            <button class="icon back" aria-label="返回消息列表" @click="back"><ArrowLeft :size="17"/></button>
            <h3 ref="detailTitle" tabindex="-1">{{ selected.id }}</h3>
            <span class="badge" :class="selected.stage"><i></i>{{ stages[selected.stage] }}</span>
            <span class="stretch"></span>
            <span class="attempt">本轮 {{ selected.attempts }} / {{ maxAttempts }} 次</span>
          </div>
          <div class="detail-scroll" ref="detail" tabindex="0" aria-label="消息内容">
            <div class="worker"><Server :size="14"/><code>{{ queue.worker }}</code>
              <span>·</span><span>{{ selected.name }}</span>
            </div>
            <div class="result" :class="selected.stage" role="status">
              <component :is="events[0].failure ? CircleAlert : selected.stage==='acked' ? CircleCheck : icons[selected.stage]" :size="16" />
              <div>
                <strong>{{ events[0].title }}</strong>
                <p>{{ events[0].note }}</p>
                <p v-if="broken && ['dead','retry','ready'].includes(selected.stage)">先恢复邮件服务，避免再次失败。</p>
                <p v-else-if="selected.stage==='dead'">重新入队将重置本轮投递次数。</p>
              </div>
            </div>
            <div class="detail-tabs">
              <button :aria-pressed="!timeline" @click="timeline=false"><Braces :size="15"/>消息体</button>
              <button :aria-pressed="timeline" @click="timeline=true"><History :size="15"/>投递轨迹</button>
              <span class="stretch"></span>
              <button v-if="!timeline" class="icon" aria-label="复制消息体" title="复制消息体" @click="copyBody"><Copy :size="14"/></button>
            </div>
            <ol v-if="timeline" class="history">
              <li v-for="event in events" :key="event.time" :class="event.stage">
                <span>{{ event.title }}</span><code>{{ prettyTime(event.time) }}</code>
                <p>{{ event.note }}</p>
              </li>
            </ol>
            <pre v-else class="payload"><span v-for="(token,i) in tokens" :key="i" :class="token.kind">{{ token.text }}</span></pre>
          </div>
          <div class="actions">
            <button v-if="selected.stage==='ready'" class="primary" @click="transition('deliver')"><Play :size="15" />模拟消费</button>
            <template v-else-if="selected.stage==='pending'">
              <button class="secondary nack" @click="transition('nack')"><XCircle :size="15" />拒绝 NACK</button>
              <button class="primary" @click="transition('ack')"><Check :size="16" />确认 ACK</button>
            </template>
            <span v-else-if="selected.stage==='acked'" class="confirmed"><CheckCheck :size="17"/>已完成，无需再次消费</span>
            <button v-else class="primary" @click="transition('requeue')"><RefreshCw :size="15"/>重新入队</button>
          </div>
        </section>
        <div class="detail empty" v-else><Mail :size="30"/>选择消息查看投递信息</div>
      </div>
    </section>
    <dialog ref="editor" aria-label="发布消息" @close="draft=null">
      <form v-if="draft" @submit.prevent="submit">
        <div class="dialog-head"><h2>发布消息</h2>
          <button class="icon" type="button" aria-label="关闭" @click="editor.close()"><X :size="17"/></button>
        </div>
        <p>目标 <code>{{ queue.id }}</code> · 仅发送至本页沙箱</p>
        <label>事件名<input v-model="draft.name" maxlength="48" autocomplete="off" @input="error=''" /></label>
        <div class="json-label">
          <label for="qd-json">消息体 · JSON</label>
          <button type="button" @click="format"><Braces :size="14"/>格式化</button>
        </div>
        <textarea id="qd-json" v-model="draft.body" spellcheck="false" maxlength="8193" @input="error=''"></textarea>
        <p v-if="error" role="alert">{{ error }}</p>
        <p v-else>最多 8 KiB。请使用虚构数据，长编号建议加双引号。</p>
        <div class="dialog-foot"><button type="button" class="secondary" @click="editor.close()">取消</button>
          <button type="submit" class="primary"><Send :size="15"/>确认发布</button>
        </div>
      </form>
    </dialog>
    <dialog ref="resetDialog" aria-label="重置示例">
      <h2>重置全部队列？</h2>
      <p>当前页面新建的消息和练习操作会被清空，所有队列与邮件服务将恢复初始状态。</p>
      <div class="dialog-foot">
        <button class="secondary" @click="resetDialog.close()">取消</button>
        <button class="primary" @click="reset">确认重置</button>
      </div>
    </dialog>
    <div v-if="notice" role="status" class="toast">{{ notice }}</div>
  </div></div>
</template>

<style scoped>
.queue-viewport { width:100%; height:100%; container:queue-viewport / inline-size }
.qd {
  --side: clamp(204px, 16vw, 254px);
  --inset: clamp(16px, 1.8vw, 32px);
  --blue: #2663b6;
  width:100%; height:100%; min-height:530px;
  display:grid; grid-template-columns:var(--side) minmax(0,1fr);
  background:var(--surface); color:var(--text); font-size:13px;
}
html[data-theme=dark] .qd { --blue:#90bfff; }
button { display:inline-flex; align-items:center; justify-content:center; gap:7px; border-radius:7px; white-space:nowrap; }
button:hover { background:var(--soft); }
button:focus-visible { outline-offset:-2px }
h2 { font-size:18px; font-weight:650 }
h3 { font-size:14px; font-weight:600 }
code { font-size:12px }
.stretch { flex:1 }
.primary,.secondary,.icon { flex:none; height:34px; padding:0 13px; font-weight:550; }
.primary { background:var(--brand); color:#fff; box-shadow:0 2px 4px #30116418,inset 0 1px 0 #ffffff20; }
.primary:hover { background:color-mix(in srgb,var(--brand) 89%,black) }
.primary:focus-visible { outline-color:white; outline-offset:-4px }
.secondary { background:var(--surface); border:1px solid var(--line); box-shadow:0 1px 2px #17153508 }
.icon { padding:0; width:28px; height:28px; color:var(--muted) }
.sidebar { display:flex; flex-direction:column; background:var(--panel); border-right:1px solid var(--line); padding:0 11px; overflow:auto; }
.side-title { padding:22px 8px 12px; display:flex; align-items:center; gap:8px; font-size:14px; font-weight:600; }
.side-title span { color:var(--muted); font-size:11px; padding:0 5px; background:var(--soft); border-radius:5px; }
.side-title svg { color:var(--muted) }
.queue-item { width:100%; text-align:left; padding:11px 9px; gap:10px; font-weight:550; margin-bottom:3px; border-radius:9px }
.queue-item span { flex:1; min-width:0 }
.queue-item code { display:block; font-weight:400; color:var(--muted); font-size:11.5px; margin-top:1px; }
.queue-item b { padding:1px 7px; border-radius:5px; font-size:12px; background:var(--soft); font-weight:550; }
.queue-item[aria-pressed=true] { background:var(--tint); color:var(--accent); }
.queue-item[aria-pressed=true] b { background:var(--surface) }
.queue-item[aria-pressed=true] code { color:inherit }
.lesson { margin:22px 4px; border:1px solid var(--line); border-radius:12px; padding:14px; background:var(--surface); }
.lesson .side-title { padding:0; font-size:13px }
.lesson .side-title svg,.lesson-link { color:var(--accent) }
.lesson-link { margin:8px 0 6px; padding:4px 8px; background:var(--tint); width:100%; justify-content:space-between }
.lesson p,.storage p { color:var(--muted); font-size:12px; line-height:1.7; }
.lesson ol { padding:0; list-style:none; margin:12px 0 0; display:grid; gap:10px; }
.lesson li { display:flex; align-items:center; gap:8px; color:var(--muted); font-size:12px }
.lesson li span { color:var(--muted); background:var(--soft); display:grid; place-items:center; border-radius:50%; height:19px; width:19px; font-weight:600; font-size:11px }
.lesson li.now { color:var(--accent); font-weight:550 }
.lesson li.now span { background:var(--brand); color:#fff }
.lesson li.done, .lesson li.done span, .lesson .passed { color:var(--green) }
.lesson .passed { margin-top:10px }
.storage { margin-top:auto; padding:14px 8px 18px; color:var(--muted); font-size:12px }
.storage div { display:flex; align-items:center; gap:6px; margin-bottom:5px }
.storage p,.storage code { font-size:11px }
.storage code { margin-left:auto }
.workspace,.messages,.detail { display:flex; flex-direction:column; min-height:0; min-width:0 }
.toolbar { height:64px; display:flex; align-items:center; gap:10px; padding:0 var(--inset); border-bottom:1px solid var(--line); flex:none; }
.queue-name,.flow-head,.service,.messages-head,.result,.actions,.detail-tabs,.detail-head,.worker,.confirmed,.table-info { display:flex; align-items:center }
.queue-name { gap:12px }
.queue-name code { color:var(--muted); background:var(--soft); border-radius:5px; padding:3px 8px }
.queue-select,.mobile-lesson,.back { display:none }
.flow-wrap { flex:none; padding:13px var(--inset) 18px; background:var(--panel); border-bottom:1px solid var(--line) }
.flow-head { gap:9px }
.flow-head>svg { color:var(--accent) }
.all, .fault-btn { font-size:12px; font-weight:500; border:1px solid var(--line); border-radius:6px; padding:3px 9px; background:var(--surface) }
.all[aria-pressed=true] { color:var(--accent); border-color:color-mix(in srgb,var(--accent) 25%,var(--line)); background:var(--tint); }
.flow-tip { color:var(--muted); font-size:12px }
.service { color:var(--green); gap:7px; font-size:12px; font-weight:550 }
.service.down { color:var(--red) }
i { width:6px; height:6px; border-radius:100%; background:currentColor; flex:none }
.service i { box-shadow:0 0 0 4px color-mix(in srgb,currentColor 12%,transparent) }
.diagram {
  --cols:minmax(128px,1fr) minmax(71px,.9fr) minmax(128px,1fr) minmax(71px,.9fr) minmax(128px,1fr);
  display:grid; grid-template-columns:var(--cols); grid-template-rows:56px 56px; margin:16px auto 0; gap:14px 0;
  max-width:1040px; position:relative;
}
.paths { display:grid; grid-template-columns:var(--cols); grid-template-rows:1fr 1fr; position:absolute; inset:28px 0; pointer-events:none; --wire:color-mix(in srgb,var(--muted) 38%,var(--line)); }
.path { position:relative; text-align:center; color:var(--muted); font-size:11px; min-width:0; }
.path.left { grid-column:2 }
.path.right { grid-column:4 }
.path.top { grid-row:1 }
.path.bottom { grid-row:2 }
.path::before,.path::after { content:''; position:absolute; width:50%; height:100% }
.path:before { left:0; top:0; border-top:1.5px solid var(--wire); border-right:1.5px solid var(--wire); border-top-right-radius:13px }
.path:after { right:0; bottom:0; border-bottom:1.5px solid var(--wire); border-left:1.5px solid var(--wire); border-bottom-left-radius:13px }
.path.right.top { transform:scaleX(-1) }
.path.left.bottom { transform:scaleY(-1) }
.path span { position:absolute; left:50%; top:36%; padding:0 8px; background:var(--panel); transform:translate(-50%,-50%); z-index:1; white-space:nowrap }
.path.right.top span { transform:translate(-50%,-50%) scaleX(-1) }
.path.left.bottom span { transform:translate(-50%,-50%) scaleY(-1) }
.path.right.bottom span { top:64% }
.ready { --state:var(--blue) }
.pending { --state:var(--accent) }
.acked { --state:var(--green) }
.retry { --state:var(--orange) }
.dead { --state:var(--red) }
.node { border:1px solid var(--line); background:var(--surface); border-radius:10px; gap:10px; padding:0 clamp(10px,1.1vw,20px); font-size:13px; font-weight:550; box-shadow:0 2px 3px #13172c05; position:relative; }
.node:hover,.node[aria-pressed=true] { border-color:var(--state); background:color-mix(in srgb,var(--state) 4%,var(--surface)); }
.node[aria-pressed=true] { box-shadow:0 0 0 3px color-mix(in srgb,var(--state) 10%,transparent); }
.node.ready { grid-column:1; grid-row:1 }
.node.retry { grid-column:1; grid-row:2 }
.node.pending { grid-column:3; grid-row:1 / 3; align-self:center; height:64px }
.node.acked { grid-column:5; grid-row:1 }
.node.dead { grid-column:5; grid-row:2 }
.node-icon { flex:none; display:grid; place-items:center; width:31px; height:31px; border-radius:8px; color:var(--state); background:color-mix(in srgb,var(--state) 11%,var(--surface)); }
.node b { margin-left:auto; font-size:21px; line-height:1; font-weight:620; font-variant-numeric:tabular-nums }
.node:not(.ready)::before { content:''; position:absolute; top:50%; left:-8px; transform:translateY(-50%); border:4px solid transparent; border-left:6px solid var(--muted); }
.node.retry::before { display:none }
.path.left.bottom i { position:absolute; left:0; top:-3px; width:0; height:0; border:4px solid transparent; border-right:6px solid var(--muted); background:none; border-radius:0 }
.panes { display:grid; grid-template-columns:minmax(0,1fr) minmax(350px,36%); min-height:0; flex:1; }
.messages-head,.detail-head { height:57px; padding:0 18px; justify-content:space-between; flex:none; gap:9px; }
.messages-head h3 { white-space:nowrap }
.messages-head h3 span { color:var(--muted); font-size:12px; font-weight:500; margin-left:7px }
.search { display:flex; align-items:center; flex:0 1 230px; min-width:0; color:var(--muted); gap:7px; height:31px; padding:0 9px; border-radius:7px; border:1px solid var(--line); background:var(--panel); }
.search:focus-within { border-color:var(--accent); box-shadow:0 0 0 3px var(--tint) }
.search input { width:100%; color:var(--text); outline:0; font-size:12px }
.search input::placeholder { color:var(--muted) }
.messages { container-type:inline-size; }
.columns { display:grid; grid-template-columns:89px minmax(0,1fr) 90px 84px 88px; gap:5px; text-align:left; align-items:center; width:100%; padding:0 18px }
.labels { height:35px; background:var(--panel); border-block:1px solid var(--line); font-size:12px; color:var(--muted); flex:none; }
.labels span:nth-child(4),.tries { text-align:center }
.labels span:last-child,.time { text-align:right }
.message-list { flex:1; overflow:auto }
.row { height:44px; border-bottom:1px solid var(--line); border-radius:0; position:relative; }
.row:hover { background:var(--panel) }
.row[aria-pressed=true] { background:var(--tint); box-shadow:inset 3px 0 0 var(--accent); }
.row[aria-pressed=true] code:first-child { color:var(--accent); font-weight:600 }
.event-name { font-family:var(--mono); font-size:12px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.time,.tries,.attempt { color:var(--muted); font-size:12px }
.badge { display:inline-flex; align-items:center; gap:6px; justify-self:start; padding:3px 8px; color:var(--state); font-size:11.5px; font-weight:550; border-radius:6px; background:color-mix(in srgb,var(--state) 9%,var(--surface)); white-space:nowrap; }
.badge i { width:5px; height:5px }
.table-info { height:34px; padding:0 18px; border-top:1px solid var(--line); flex:none; gap:7px; color:var(--muted); background:var(--panel); font-size:11.5px }
.detail { border-left:1px solid var(--line) }
.detail-head h3 { font-family:var(--mono); outline:0 }
.detail-scroll { overflow:auto; padding:0 18px 18px; flex:1 }
.detail-scroll:focus-visible { outline:2px solid var(--accent); outline-offset:-2px }
.worker { gap:6px; font-size:12px; color:var(--muted); padding-bottom:13px }
.worker span:last-child { white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.result { padding:11px 13px; gap:8px; align-items:start; border-radius:8px; color:var(--state); background:color-mix(in srgb,var(--state) 7%,var(--surface)); border:1px solid color-mix(in srgb,var(--state) 18%,var(--surface)) }
.result>svg { margin-top:2px }
.result strong { font-weight:600 }
.result p { margin-top:2px; font-size:12px }
.detail-tabs { margin:12px 0; gap:18px; height:40px; border-bottom:1px solid var(--line) }
.detail-tabs button { color:var(--muted); font-size:12px; font-weight:550; gap:6px; border-radius:0; height:100% }
.detail-tabs .icon { height:26px; border-radius:6px }
.detail-tabs button[aria-pressed=true] { color:var(--accent); box-shadow:inset 0 -2px 0 var(--accent) }
.payload { margin:0; font-size:12px; line-height:1.85; white-space:pre-wrap; overflow-wrap:anywhere; border-radius:8px; background:var(--panel); border:1px solid var(--line); padding:12px; }
.payload .property { color:var(--blue) }
.payload .literal { color:var(--orange) }
.payload .string { color:var(--green) }
.history { list-style:none; margin:8px 0 0; padding:0 0 0 5px; }
.history li { position:relative; padding:0 0 13px 15px; font-size:12px; }
.history li:not(:last-child) { border-left:1px solid var(--line) }
.history li::before { content:''; position:absolute; width:8px; height:8px; top:6px; left:-4px; background:var(--state); border-radius:50%; box-shadow:0 0 0 3px var(--surface) }
.history span { font-weight:550 }
.history p,.history code { color:var(--muted); margin-top:2px; }
.history code { float:right; font-size:11px }
.actions { padding:12px 18px; gap:10px; flex:none; border-top:1px solid var(--line) }
.actions button { flex:1; height:36px }
.nack { color:var(--red) }
.confirmed { font-size:13px; gap:6px; width:100%; justify-content:center; color:var(--green); height:36px; }
.empty { display:flex; justify-content:center; align-items:center; flex-direction:column; gap:9px; color:var(--muted); min-height:min(175px,100%) }
.empty button { color:var(--accent); padding:4px 8px }
dialog { width:min(460px,94vw); max-width:unset; max-height:90dvh; padding:20px; color:var(--text); background:var(--surface); border:1px solid var(--line); border-radius:14px; box-shadow:0 20px 80px #0c142b33; }
dialog::backdrop { background:#10172c61; backdrop-filter:blur(2px) }
dialog p { color:var(--muted); font-size:12.5px; margin:8px 0 0 }
dialog p[role=alert] { color:var(--red) }
.dialog-head,.json-label,.dialog-foot { display:flex; align-items:center; justify-content:space-between; gap:10px }
.dialog-foot { margin-top:20px; justify-content:flex-end }
dialog label { display:block; font-weight:550; font-size:13px }
dialog form>label,.json-label { margin-top:18px }
.json-label button { padding:2px 6px; font-size:12px; color:var(--accent) }
dialog textarea,dialog input { width:100%; display:block; border:1px solid var(--line); border-radius:7px; padding:7px 10px; background:var(--panel); font-family:var(--mono); font-weight:400; margin-top:7px; outline-color:var(--accent) }
dialog textarea { min-height:130px; height:min(195px,32dvh); resize:vertical; font-size:12.5px; line-height:1.8 }
.toast { position:fixed; z-index:20; bottom:26px; left:50%; transform:translateX(-50%); color:white; background:#22293e; padding:9px 16px; border-radius:8px; font-size:13px; box-shadow:0 5px 22px #171e3620; max-width:90vw; width:max-content; pointer-events:none }
@container (width < 620px) {
  .columns { grid-template-columns:83px minmax(0,1fr) 84px 80px; padding:0 14px }
  .labels span:nth-child(4),.tries { display:none }
}
@container (width < 460px) {
  .columns { grid-template-columns:80px minmax(0,1fr) 70px; padding:0 12px }
  .labels span:last-child,.time { display:none }
  .messages-head { padding:0 12px }
  .badge { font-size:11px }
}
@container queue-viewport (max-width:1099px) {
  .qd { grid-template-columns:minmax(0,1fr) }
  .sidebar,.queue-name { display:none }
  .queue-select { display:block; border:1px solid var(--line); border-radius:7px; height:34px; padding:0 8px; font-weight:550; }
  .mobile-lesson { display:flex; color:var(--accent); background:var(--tint); height:32px; width:32px }
}
@container queue-viewport (max-width:790px) {
  .qd { --inset:12px; }
  .panes { grid-template-columns:minmax(0,1fr) }
  .detail { display:none; border:0 }
  .show-detail .messages { display:none }
  .show-detail .detail { display:flex }
  .back { display:flex }
  .messages-head,.detail-head { padding:0 12px; height:50px }
  .detail-scroll { padding:0 12px 12px }
  .actions { padding:10px 12px }
  .toast { bottom:auto; top:57px }
  .flow-tip { display:none }
  .path span { font-size:10px; padding:0 3px }
  .toolbar { height:55px }
  .row[aria-pressed=true] { box-shadow:none; background:transparent }
  .row[aria-pressed=true] code:first-child { color:inherit; font-weight:400 }
}
@container queue-viewport (max-width:600px) {
  .toolbar { gap:6px }
  .toolbar .primary { padding:0 10px; font-size:12px }
  .reset { padding:0; width:30px; border:0; box-shadow:none; color:var(--muted) }
  .reset span,.flow-head>svg,.node-icon,.paths,.node:not(.ready)::before { display:none }
  .flow-head { gap:6px }
  .flow-head h3 { font-size:13px }
  .service,.fault-btn,.all { font-size:11.5px }
  .fault-btn,.all { padding:4px 6px }
  .flow-wrap { padding:10px var(--inset) 12px }
  .diagram { grid-template-columns:repeat(5,minmax(0,1fr)); grid-template-rows:auto; gap:5px; margin-top:10px }
  .diagram .node { grid-column:auto; grid-row:auto; flex-direction:column; font-size:11px; height:60px; gap:3px; padding:2px; border-radius:7px }
  .node b { margin:0; font-size:17px; color:var(--state) }
  .node[aria-pressed=true] { box-shadow:none }
}
@media(max-height:675px) {
@container queue-viewport (min-width:601px) {
  .toolbar { height:50px }
  .flow-wrap { padding-block:8px 10px }
  .diagram { margin-top:8px; grid-template-rows:40px 40px; gap:10px 0 }
  .paths { inset:20px 0 }
  .node.pending { height:50px }
  .messages-head,.detail-head { height:45px }
}
}
</style>
