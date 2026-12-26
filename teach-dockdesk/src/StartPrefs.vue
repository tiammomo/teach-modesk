<script setup>
import { ref, computed } from 'vue'
import { Download, Upload, Link, ExternalLink, ArrowRight } from '@lucide/vue'
import { readSettings, packSettings } from './preferences.mjs'
import { views } from './views.js'

const props = defineProps({ app:String, ui:Object, accents:Array, current:String })
const emit = defineEmits(['apply'])
const browse = ref(null)
const preview = ref(null)
const message = ref('')
const error = ref('')
const selected = computed(()=>views.find(view=>view.id===props.ui.home))
const url = computed(()=>location.origin + '/#view=' + selected.value.id)
let reading = 0
function reset() {
  reading++
  message.value = error.value = ''
  preview.value = null
}
function change(id) {
  reset()
  emit('apply',{home:id})
  message.value='下次从根地址打开时生效。'
}
async function copyLink() {
  reset()
  try {
    await navigator.clipboard.writeText(url.value)
    message.value = '已复制本机入口，只含页面编号。'
  } catch { error.value = '浏览器未允许复制，请手动复制下方链接。' }
}
function save() {
  reset()
  const data = packSettings(props.app, props.ui, props.accents, views)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'}))
  a.download = props.app.toLowerCase() + '-settings.json'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
async function load(file) {
  if (!file) return
  reset()
  const id = reading
  try {
    if (file.size>8192) throw new Error()
    const text = await file.text()
    if (id === reading) preview.value = readSettings(text,props.app,props.accents,views)
  } catch {
    if (id===reading) error.value = '无法读取此设置。请选择工具导出的 JSON 文件，最大 8 KiB。'
  }
}
function apply() {
  emit('apply',preview.value.ui)
  reset()
  message.value = '设置已应用。'
}
</script>
<template>
  <section class="launch">
    <h3>启动页面</h3>
    <div class="line">
      <select class="input" aria-label="启动页面" :value="ui.home" @change="change($event.target.value)">
        <option v-for="v in views" :key="v.id" :value="v.id">{{v.label}}</option>
      </select>
      <button class="btn" :disabled="!current||current===ui.home" @click="change(current)">使用当前页</button>
    </div>
    <p>{{ selected.description || '只记录页面名称。新标签页会加载内置示例。' }}</p>
    <div class="entry">
      <a :href="url" target="_blank" rel="noopener noreferrer">{{ url }} <ExternalLink :size="13"/></a>
      <button class="icon-btn" aria-label="复制启动页链接" title="复制启动页链接" @click="copyLink"><Link :size="15"/></button>
    </div>
    <div class="divider"></div>
    <h3>迁移设置</h3>
    <p>文件只包含外观和启动页。跨工具导入时仅应用外观，保留本工具的启动页。</p>
    <div class="line">
      <button class="btn" @click="save"><Download :size="15"/>导出设置</button>
      <button class="btn" @click="browse.click()"><Upload :size="15"/>导入设置</button>
      <input ref="browse" type="file" hidden accept=".json" aria-label="选择设置文件" @change="load($event.target.files[0]); $event.target.value=''">
    </div>
    <div v-if="preview" class="preview">
      <strong>{{preview.source}} <ArrowRight :size="13"/> {{app}}</strong>
      <p>{{ {system:'系统主题',dark:'深色',light:'浅色'}[preview.ui.mode] }} · {{preview.ui.font}} px · {{preview.ui.tight?'紧凑':'标准'}} · 侧栏 {{preview.ui.width}} px</p>
      <p>{{preview.view?'启动时打开「'+preview.view+'」':'保留当前启动页'}}</p>
      <div class="line">
        <button class="btn sm" @click="reset">取消</button>
        <button class="btn sm primary" @click="apply">确认应用</button>
      </div>
    </div>
    <p v-if="error" class="warn" role="alert">{{error}}</p>
    <p v-if="message" role="status">{{message}}</p>
  </section>
</template>
<style scoped>
.launch { display:grid; gap:10px; }
h3 { font-size:13px; font-weight:600; }
p { font-size:12px; line-height:1.65; color:var(--subtle); }
.line,.entry,.preview strong { display:flex;align-items:center;gap:8px; }
.line { flex-wrap:wrap; }
.entry,.preview { background:var(--panel); border:1px solid var(--line); border-radius:8px; padding:5px 9px; }
a { flex:1; min-width:0; font:12px/1.6 var(--mono); color:var(--accent); text-decoration:none; overflow-wrap:anywhere; }
a:hover { text-decoration:underline; }
.entry svg { vertical-align:middle; }
.divider { border-top:1px solid var(--line); margin:6px 0; }
select { flex:1;min-width:125px; max-width:100%; }
.preview { display:grid; gap:6px; padding:12px; }
.preview .line { justify-content:flex-end; }
.warn {color:var(--red)}
</style>
