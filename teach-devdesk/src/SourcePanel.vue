<script setup>
import { ref } from 'vue'
import { Eraser, FolderOpen, WrapText } from '@lucide/vue'
import { notify } from './client.js'
import CodePane from './CodePane.vue'

const props = defineProps({format:{type:String,default:'json'}})
const value = defineModel({type:String,required:true})
const wrap = ref(true)
const file = ref()
async function read(e) {
  const selected=e.target.files[0]
  if (!selected) return
  e.target.value=''
  if (selected.size>512*1024) return notify('文件超过 512 KiB，请缩小后再试。','error')
  const initial=value.value
  try {
    const text=new TextDecoder('utf-8',{fatal:true}).decode(await selected.arrayBuffer())
    if (initial!==value.value) return notify('输入已有改动，请重新选择文件。','info')
    value.value=text.replace(/\r\n?/g,'\n')
  } catch { notify('请使用 UTF-8 文本文件。','error') }
}
</script>
<template>
  <section class="dev-pane">
    <div class="dev-title">
      <h2>{{props.format==='json'?'JSON 输入':'文本输入'}}</h2>
      <div class="spacer"/>
      <button class="btn sm ghost" @click="file.click()"><FolderOpen :size="15"/>打开文件</button>
      <input ref="file" type="file" hidden aria-label="输入文件" @change="read">
      <button class="icon-btn" aria-label="自动换行" title="自动换行" :aria-pressed="wrap" @click="wrap=!wrap"><WrapText :size="16"/></button>
      <button class="icon-btn" aria-label="清空输入" title="清空输入" @click="value=''"><Eraser :size="15"/></button>
    </div>
    <CodePane label="输入文本" :format="format" :value="value" @edit="value=$event" :wrap="wrap"/>
    <div class="dev-detail"><span>UTF-8</span><span>{{value ? value.split('\n').length : 0}} 行</span></div>
  </section>
</template>
