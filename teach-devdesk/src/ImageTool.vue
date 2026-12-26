<script setup>
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { Download, ImageUp, Image as ImageIcon, RotateCcw } from '@lucide/vue'
import { drawImage, imageTypes, readImage, saveBlob } from './media.js'
import './media.css'

const picker = ref(null)
const preview = ref(null)
const source = shallowRef(null)
const output = shallowRef(null)
const type = ref('webp')
const edge = ref(1920)
const quality = ref(82)
const error = ref('')
const reading = ref(false)
const busy = ref(false)
const before = ref(false)
const change = computed(() => {
  if (!output.value) return ''
  const diff = output.value.blob.size / source.value.size - 1
  return (diff > 0 ? '增大 ' : '减少 ') + Math.abs(diff * 100).toFixed(1) + '%'
})
let loadId = 0
let encodeId = 0
let timer

function displaySize(bytes) {
  return bytes < 1024 ? bytes + ' B' : bytes < 1024 ** 2
    ? (bytes / 1024).toFixed(1) + ' KiB' : (bytes / 1024 ** 2).toFixed(2) + ' MiB'
}
function reset() {
  type.value = 'webp'
  edge.value = 1920
  quality.value = 82
}
function release() {
  ++encodeId
  clearTimeout(timer)
  source.value?.bitmap.close()
  source.value = output.value = null
  error.value = ''
  busy.value = before.value = false
  if (preview.value) preview.value.width = 0
}
onBeforeUnmount(() => { ++loadId; release() })

async function load(file) {
  if (!file) return
  const id = ++loadId
  release()
  reading.value = true
  try {
    const bitmap = await readImage(file)
    if (id !== loadId) return bitmap.close()
    source.value = {bitmap, size:file.size, name:file.name}
  } catch (e) {
    if (id === loadId) error.value = e.message
  } finally {
    if (id === loadId) reading.value = false
  }
}
watch([source, edge, quality, type], () => {
  const id = ++encodeId
  clearTimeout(timer)
  if (!source.value) return
  output.value = null
  error.value = ''
  busy.value = false
  if (!Number.isInteger(edge.value) || edge.value < 1 || edge.value > 8192) {
    error.value = '最长边需为 1 至 8192 之间的整数。'
    return
  }
  busy.value = true
  timer = setTimeout(() => encode(id), 180)
})
async function encode(id) {
  try {
    const canvas = document.createElement('canvas')
    drawImage(canvas, source.value.bitmap, edge.value, type.value === 'jpeg')
    const mime = 'image/' + type.value
    const blob = await new Promise(resolve => canvas.toBlob(resolve, mime, quality.value / 100))
    if (id !== encodeId) return
    if (!blob || blob.type !== mime) throw new Error()
    output.value = {blob, width:canvas.width, height:canvas.height}
    before.value = false
  } catch {
    if (id === encodeId) error.value = '此浏览器无法导出当前格式，请尝试 PNG 或减小尺寸。'
  } finally {
    if (id === encodeId) busy.value = false
  }
}
watch([output, before], async ([current, original]) => {
  if (!current) return
  if (original) return drawImage(preview.value, source.value.bitmap, 1200)
  try {
    const image = await createImageBitmap(current.blob)
    if (current === output.value && !before.value) drawImage(preview.value, image, 1200)
    image.close()
  } catch {
    if (current === output.value) error.value = '无法显示转换后预览。'
  }
}, {flush:'post'})
function download() {
  if (!output.value) return
  const base = source.value.name.replace(/\.[^.]*$/, '') || 'image'
  saveBlob(output.value.blob, base + '-converted.' + (type.value === 'jpeg' ? 'jpg' : type.value))
}
</script>

<template>
  <section class="media-tool" aria-label="图片压缩与转换">
    <div class="media-actions">
      <input ref="picker" type="file" hidden :accept="imageTypes" aria-label="本机图片" @change="load($event.target.files[0]); $event.target.value = ''">
      <button class="btn primary" @click="picker.click()"><ImageUp :size="15"/>选择图片</button>
      <button class="btn" @click="reset"><RotateCcw :size="14"/>重置参数</button>
      <button v-if="source" class="btn ghost" @click="release">移除</button>
    </div>
    <div class="media-split" @dragover.prevent @drop.prevent="load($event.dataTransfer.files[0])">
      <div class="media-form">
        <button class="media-drop" @click="picker.click()">
          <ImageIcon :size="26" />
          <span>{{reading ? '解码中…' : source?.name || '拖入图片，或点击此处选择'}}</span>
          <small class="muted" v-if="source">{{source.bitmap.width}} × {{source.bitmap.height}} px · {{displaySize(source.size)}}</small>
          <small class="muted" v-else>PNG / JPEG / WebP · 最大 20 MiB</small>
        </button>
        <div class="media-field">
          <label for="image-type">输出格式</label>
          <select id="image-type" v-model="type" class="input">
            <option value="webp">WebP</option><option value="jpeg">JPEG</option><option value="png">PNG</option>
          </select>
        </div>
        <div class="media-field">
          <label for="image-edge">最长边（像素）</label>
          <input class="input" id="image-edge" v-model.number="edge" type="number" min="1" max="8192" step="1">
        </div>
        <div class="media-field" v-if="type !== 'png'">
          <label for="image-quality">质量</label>
          <input id="image-quality" v-model.number="quality" type="range" min="1" max="100"><output for="image-quality">{{quality}}%</output>
        </div>
        <p class="media-note">按比例缩小，不放大小图。仅导出静态画面，JPEG 透明区域填充白色。图片在浏览器内处理。</p>
        <p class="media-error" role="alert" v-if="error">{{error}}</p>
      </div>
      <div class="media-result">
        <div class="media-title">
          {{before ? '原图预览' : '转换后预览'}}<div class="spacer"/>
          <button class="btn sm" @click="before = !before" :disabled="!output">{{before ? '查看结果' : '对比原图'}}</button>
        </div>
        <div class="media-preview">
          <canvas v-show="output" ref="preview" aria-label="图片预览"/>
          <span v-if="!output" class="muted">{{busy ? '正在转换…' : '选择图片后在这里预览'}}</span>
        </div>
        <div class="media-title" v-if="output" role="status">
          <span class="muted">{{output.width}} × {{output.height}} px</span>
          <span>{{displaySize(output.blob.size)}}</span>
          <span :class="output.blob.size <= source.size ? 'smaller' : 'larger'">{{change}}</span>
        </div>
        <button class="btn primary" :disabled="!output" @click="download"><Download :size="15"/>下载图片</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.media-form .media-drop { height:166px; overflow-wrap:anywhere; overflow:auto; }
.media-drop span { max-width:100%; }
.media-drop small { font-size:12px; }
.media-field input[type=range] { accent-color:var(--accent); flex:1; }
.smaller { color:var(--green); }
.larger { color:var(--orange); }
.media-preview { background:repeating-conic-gradient(var(--soft) 0% 25%,var(--surface) 0% 50%) 50% / 20px 20px; }
</style>
