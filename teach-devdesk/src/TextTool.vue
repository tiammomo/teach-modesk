<script setup>
import { computed, onBeforeUnmount, onDeactivated, onActivated, reactive, ref, watch } from 'vue'
import {
  ArrowRight, ArrowRightLeft, CheckCircle2, CircleAlert, Clock3, Copy, Download,
  Eraser, FileInput, FolderOpen, RefreshCw, RotateCcw, WrapText
} from '@lucide/vue'
import { saveBlob } from './media.js'
import { notify } from './client.js'
import { markdownPage } from './markdown-page.mjs'
import CodePane from './CodePane.vue'

const {tool} = defineProps({tool:{type:Object,required:true}})
const { id } = tool
const regexExample = {pattern:'MO(?<day>[0-9]{8})([0-9]{3})', flags:'gu', replacement:'订单 $<day> · $2'}
const settings = reactive({
  ...(id==='regex'?regexExample:{}),
  source:tool.sample ?? '', target:tool.target ?? '', mode:Object.keys(tool.modes || {})[0],
  indent:2, from:'toml', to:'json', count:10, upper:id === 'sql', compact:false, trim:false
})
const wrap = ref(true)
const inputFile = ref(null)
const result = ref({})
const busy = ref(false)
const formats = ['json','yaml','toml']
const sides = id==='uuid' ? [] : id==='diff' ? ['source','target'] : ['source']
const inputType = computed(()=>{
  if (['json','sql','xml'].includes(id)) return id
  if (id==='markdown') return 'md'
  if (id==='config') return settings.from
  if (id==='csv') return settings.mode==='json'?'csv':'json'
  return 'txt'
})
const resultType = computed(()=>{
  if (id==='config') return settings.to
  if (id==='csv') return settings.mode
  if (id==='diff') return 'diff'
  if (id==='markdown') return 'html'
  return inputType.value
})
const success = computed(()=>!busy.value && typeof result.value.text==='string')
const reversible = ['config','csv','base64','url'].includes(id)
const total = s => {
  const bytes = new TextEncoder().encode(s).length
  return s.split('\n').length + ' 行 · ' + (bytes<1024 ? bytes+' B' : (bytes/1024).toFixed(1)+' KiB')
}

let sequence = 0
let worker
let pendingTimer
let deadline
function stop() {
  clearTimeout(pendingTimer)
  clearTimeout(deadline)
  worker?.terminate()
  worker = undefined
}
function abort(timedOut = false) {
  stop()
  busy.value = false
  result.value = {error:timedOut && id==='regex' ? '匹配超时，已停止正则工作线程。请简化表达式后重试。' : '转换未能完成，请重试或缩小输入。'}
}
function run() {
  const current = ++sequence
  clearTimeout(pendingTimer)
  clearTimeout(deadline)
  if (busy.value) stop()
  if (!['uuid','regex'].includes(id) && !settings.source && !settings.target) {
    busy.value = false
    result.value = {}
    return
  }
  busy.value = true
  pendingTimer = setTimeout(()=>{
    if (!worker) {
      worker = ['regex','xml','markdown'].includes(id)
        ? new Worker(new URL('./extras.worker.js', import.meta.url), {type:'module'})
        : new Worker(new URL('./convert.worker.js', import.meta.url), {type:'module'})
      worker.onmessage = ({data})=>{
        if (data.sequence!==sequence) return
        clearTimeout(deadline)
        busy.value = false
        result.value = data
      }
      worker.onerror = () => abort()
    }
    deadline = setTimeout(()=>abort(true),id==='regex'?1800:5000)
    worker.postMessage({id, options:{...settings}, sequence:current})
  },115)
}
watch(settings,run,{immediate:true})
onDeactivated(stop)
onActivated(()=>{ if (busy.value && !worker) run() })
onBeforeUnmount(stop)

function example() {
  if (id==='regex') Object.assign(settings,regexExample)
  settings.mode = Object.keys(tool.modes || {})[0]
  settings.from = 'toml'
  settings.to = 'json'
  settings.source = tool.sample
  settings.target = tool.target || ''
}
function now() {
  settings.source = settings.mode==='iso'?new Date().toISOString():String(settings.mode==='sec'? Math.floor(Date.now()/1000):Date.now())
}
function reverse() {
  settings.source = result.value.text
  if (id==='config') {
    const before = settings.from
    settings.from = settings.to
    settings.to = before
  } else {
    const modes = Object.keys(tool.modes)
    settings.mode = modes.find(m=>m!==settings.mode)
  }
}
async function copy() {
  try {
    await navigator.clipboard.writeText(result.value.text)
    notify('已复制结果')
  } catch { notify('复制失败，请手动选择并复制。','error') }
}
function saveMarkdown() {
  saveBlob(new Blob([settings.source], {type:'text/markdown;charset=utf-8'}),'devdesk.md')
}
function download() {
  if (id==='markdown') {
    saveBlob(new Blob([markdownPage(result.value.text)], {type:'text/html;charset=utf-8'}),'devdesk.html')
    return
  }
  const content = resultType.value === 'csv' ? '\ufeff' + result.value.text : result.value.text
  saveBlob(new Blob([content], {type:'text/plain;charset=utf-8'}), 'devdesk-' + id + '.' + resultType.value)
}
let side = 'source'
function choose(field) {
  side = field
  inputFile.value.click()
}
async function read(event) {
  const file = event.target.files[0]
  if (!file) return
  event.target.value = ''
  const field = side
  if (file.size>512*1024) return notify('文本文件超过 512 KiB。','error')
  const before = settings[field]
  try {
    const text = new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
    if (before !== settings[field]) return notify('输入已有变化，请重新选择文件。','info')
    if (id === 'config') {
      const format = file.name.split('.').pop().toLowerCase()
      if (formats.includes(format) || format === 'yml') settings.from = format==='yml'?'yaml':format
    }
    settings[field] = text.replace(/\r\n?/g,'\n')
  } catch { notify('无法读取，请使用 UTF-8 文本文件。','error') }
}
</script>

<template>
  <section class="dev-tool" :aria-label="tool.label">
    <div class="dev-bar">
      <template v-if="id==='config'">
        <select class="input" v-model="settings.from" aria-label="输入格式">
          <option v-for="f in formats" :key="f" :value="f">{{f.toUpperCase()}}</option>
        </select>
        <ArrowRight :size="16" class="muted"/>
        <select class="input" v-model="settings.to" aria-label="输出格式">
          <option v-for="f in formats" :key="f" :value="f">{{f.toUpperCase()}}</option>
        </select>
      </template>
      <template v-else-if="id==='uuid'">
        <label>数量<input class="input" v-model.number="settings.count" type="number" min="1" max="1000"></label>
        <label><input v-model="settings.compact" type="checkbox">去连字符</label>
        <label><input v-model="settings.upper" type="checkbox">大写</label>
        <button class="btn primary" @click="run"><RefreshCw :size="15"/>重新生成</button>
      </template>
      <template v-else-if="id==='diff'">
        <button class="btn" @click="[settings.source,settings.target]=[settings.target,settings.source]"><ArrowRightLeft :size="15"/>交换文本</button>
        <label><input type="checkbox" v-model="settings.trim">忽略行首尾空白</label>
      </template>
      <template v-else>
        <div class="dev-options" role="group" aria-label="处理方式">
          <button v-for="(label,key) in tool.modes" :key="key" :aria-pressed="settings.mode===key" @click="settings.mode=key">{{label}}</button>
        </div>
        <select v-if="['json','xml'].includes(id) && settings.mode!=='min'" v-model="settings.indent" aria-label="缩进" class="input">
          <option :value="2">2 空格</option>
          <option :value="4">4 空格</option>
          <option value="tab">Tab</option>
        </select>
        <label v-if="id==='sql'"><input type="checkbox" v-model="settings.upper">关键字大写</label>
        <button v-if="id==='time'" class="btn" @click="now"><Clock3 :size="14"/>当前时间</button>
      </template>
      <div class="spacer"/>
      <button v-if="id==='markdown'" class="btn" :disabled="!settings.source" @click="saveMarkdown"><Download :size="15"/>保存 MD</button>
      <button class="icon-btn" aria-label="自动换行" title="自动换行" :aria-pressed="wrap" @click="wrap=!wrap"><WrapText :size="16"/></button>
      <button v-if="tool.sample" class="btn ghost" @click="example" title="恢复此工具的示例输入"><RotateCcw :size="15"/>示例</button>
      <input ref="inputFile" hidden type="file" @change="read">
      <button class="btn primary" :disabled="!success" @click="copy"><Copy :size="15"/>{{id==='markdown'?'复制 HTML':'复制结果'}}</button>
    </div>
    <div v-if="id==='regex'" class="regex-controls">
      <label>表达式<input class="input mono" aria-label="正则表达式" v-model="settings.pattern" maxlength="512" autocomplete="off" spellcheck="false" placeholder="例如 MO([0-9]+)"></label>
      <label>标志<input class="input mono" v-model="settings.flags" maxlength="5" autocapitalize="off" autocomplete="off" spellcheck="false"></label>
      <label v-if="settings.mode==='replace'">替换为<input class="input mono" v-model="settings.replacement" maxlength="512" autocomplete="off" spellcheck="false" placeholder="留空则删除匹配内容"></label>
      <span v-if="settings.mode==='replace'" class="muted">使用 $&amp;、$1、$&lt;名称&gt;、$$。</span>
      <span v-else class="muted">g 全局 · i 忽略大小写 · m 多行 · s 点匹配换行 · u Unicode</span>
    </div>
    <div class="dev-grid" :class="id">
      <section v-for="field in sides" :key="field" class="dev-pane">
        <div class="dev-title">
          <h2>{{id==='diff'?(field==='source'?'原始文本':'修改文本'):'输入'}}</h2>
          <span v-if="inputType!=='txt'" class="dev-type">{{inputType.toUpperCase()}}</span>
          <div class="spacer"/>
          <button class="btn sm ghost" @click="choose(field)" :aria-label="field==='target'?'打开修改文件':'打开文件'"><FolderOpen :size="15"/>打开文件</button>
          <button class="icon-btn" :aria-label="field==='target'?'清空修改文本':'清空输入'" title="清空" @click="settings[field]=''"><Eraser :size="15"/></button>
        </div>
        <CodePane :label="field==='target'?'修改文本':'输入文本'" :value="settings[field]" :format="inputType" :wrap="wrap" @edit="settings[field]=$event"/>
        <div class="dev-detail"><span>UTF-8</span><span>{{total(settings[field])}}</span></div>
      </section>
      <section class="dev-pane dev-result">
        <div class="dev-title">
          <h2>结果</h2>
          <span v-if="success" class="dev-success"><CheckCircle2 :size="14"/>{{id==='json'?'有效 JSON':resultType==='txt'?'已完成':resultType.toUpperCase()}}</span>
          <span v-else-if="busy" class="muted">处理中…</span>
          <div class="spacer"/>
          <button v-if="reversible" class="btn sm ghost" @click="reverse" :disabled="!success" title="用结果反向转换"><ArrowRightLeft :size="15"/>反向转换</button>
          <button v-else-if="!['uuid','diff','time','markdown','regex'].includes(id)" class="btn sm ghost" @click="settings.source=result.text" :disabled="!success" title="用结果替换输入"><FileInput :size="15"/>回填输入</button>
          <button v-if="id==='markdown'" class="btn sm ghost" @click="download" :disabled="!success"><Download :size="15"/>导出 HTML</button>
          <button v-else class="icon-btn" aria-label="下载结果" title="下载结果" @click="download" :disabled="!success"><Download :size="15"/></button>
        </div>
        <div v-if="result.error" class="dev-error" role="alert">
          <CircleAlert :size="18"/><p>{{result.error}}</p>
        </div>
        <!-- Markdown escapes source HTML and renders both links and images as text. -->
        <article v-else-if="id==='markdown' && settings.mode==='preview' && result.text!==undefined" class="md-paper" aria-label="Markdown 预览内容" v-html="result.text" />
        <CodePane v-else-if="result.text!==undefined" label="结果文本" :value="result.text" :format="resultType" :wrap="wrap" readonly/>
        <p v-else class="dev-empty">{{busy?'处理中…':'输入后自动更新结果。'}}</p>
        <div v-if="success" class="dev-detail"><span class="truncate" :title="result.note">{{result.note}}</span><span>{{total(result.text)}}</span></div>
      </section>
    </div>
  </section>
</template>
