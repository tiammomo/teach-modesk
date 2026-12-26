<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Clipboard, Download, QrCode, ScanLine, ImageUp, ArrowRight } from '@lucide/vue'
import { drawImage, imageTypes, readImage, saveBlob } from './media.js'
import { notify } from './client.js'
import './media.css'

const sample = 'https://example.com/orders/MO20261208108'
const mode = ref('generate')
const text = ref(sample)
const level = ref('M')
const size = ref(512)
const image = ref('')
const error = ref('')
const picker = ref(null)
const decoded = ref('')
const reading = ref(false)
const scanned = ref('')
const scanError = ref('')
const bytes = computed(() => new TextEncoder().encode(text.value).length)
let job = 0
let scan = 0
let timer
watch([text, level, size], () => {
  const id = ++job
  clearTimeout(timer)
  image.value = ''
  error.value = ''
  if (!text.value) return
  if (bytes.value > 2953) {
    error.value = '内容过长，请缩短后重试。'
    return
  }
  timer = setTimeout(async () => {
    try {
      const {default: QRCode} = await import('qrcode')
      const url = await QRCode.toDataURL(text.value, {
        errorCorrectionLevel: level.value, margin: 4, width: size.value
      })
      if (id === job) image.value = url
    } catch {
      if (id === job) error.value = '无法生成，请缩短内容或调低纠错等级。'
    }
  }, 120)
}, {immediate: true})
onBeforeUnmount(() => { job++; scan++; clearTimeout(timer) })

async function parse(file) {
  if (!file) return
  const id = ++scan
  reading.value = true
  decoded.value = scanned.value = scanError.value = ''
  let bitmap
  try {
    bitmap = await readImage(file)
    const {default: jsQR} = await import('jsqr')
    if (id !== scan) return
    const canvas = document.createElement('canvas')
    const ctx = drawImage(canvas, bitmap, 1800, true)
    const {width, height} = canvas
    const result = jsQR(ctx.getImageData(0, 0, width, height).data, width, height)
    drawImage(canvas, bitmap, 560, true)
    scanned.value = canvas.toDataURL()
    if (!result) throw new Error('未找到二维码，请裁剪到一个完整、清晰的二维码后重试。')
    decoded.value = result.data
  } catch (e) {
    if (id === scan) scanError.value = e.message
  } finally {
    bitmap?.close()
    if (id === scan) reading.value = false
  }
}
async function download() {
  if (!image.value) return
  const binary = atob(image.value.split(',')[1])
  saveBlob(new Blob([Uint8Array.from(binary, c => c.charCodeAt(0))], { type:'image/png' }), 'qrcode.png')
}
async function copyText() {
  try {
    await navigator.clipboard.writeText(decoded.value)
    notify('已复制识别结果')
  } catch { notify('无法写入剪贴板，请手动选择并复制。', 'error') }
}
</script>

<template>
  <section class="media-tool" aria-label="二维码工具">
    <div class="media-actions">
      <button v-for="(name, id) in {generate:'生成二维码', read:'识别二维码'}" :key="id" class="btn"
        :class="{ primary:mode === id }" :aria-pressed="mode === id" @click="mode = id">
        <component :is="id === 'generate' ? QrCode : ScanLine" :size="15"/>{{name}}
      </button>
    </div>
    <div class="media-split" v-if="mode === 'generate'">
      <div class="media-form">
        <div class="media-title">
          <label for="qr-text">文本或链接</label>
          <span class="muted">{{bytes}} 字节</span>
          <div class="spacer" />
          <button class="btn sm ghost" @click="text = sample">示例</button>
          <button class="btn sm ghost" @click="text = ''">清空</button>
        </div>
        <textarea id="qr-text" class="mono" v-model="text" placeholder="粘贴文本或链接" maxlength="4096" spellcheck="false"/>
        <div class="media-field">
          <label for="qr-size">边长</label>
          <select class="input" id="qr-size" v-model="size">
            <option v-for="n in [256,512,1024,2048]" :key="n" :value="n">{{n}} px</option>
          </select>
        </div>
        <div class="media-field">
          <label for="qr-level">纠错等级</label>
          <select class="input" id="qr-level" v-model="level">
            <option v-for="value in ['L','M','Q','H']" :key="value">{{value}}</option>
          </select>
        </div>
        <p class="media-note">纠错等级越高，二维码可容纳的文本越短。所有内容在浏览器中处理。</p>
      </div>
      <div class="media-result">
        <div class="media-title">预览</div>
        <div class="media-preview">
          <img v-if="image" :src="image" alt="生成的二维码" style="width:min(100%,320px); image-rendering:pixelated">
          <p v-else-if="error" class="media-error" role="alert">{{error}}</p>
          <span v-else class="muted">{{text ? '正在生成…' : '输入内容后生成二维码'}}</span>
        </div>
        <button class="btn primary" @click="download" :disabled="!image"><Download :size="15"/>下载 PNG</button>
      </div>
    </div>
    <div class="media-split" v-else>
      <div class="media-form">
        <input hidden type="file" ref="picker" aria-label="选择二维码图片" :accept="imageTypes"
          @change="parse($event.target.files[0]); $event.target.value = ''">
        <button class="media-drop" @dragover.prevent @drop.prevent="parse($event.dataTransfer.files[0])" @click="picker.click()">
          <img v-if="scanned" :src="scanned" alt="已读取的图片" />
          <ImageUp v-else :size="28" />
          {{reading ? '识别中…' : '选择或拖入二维码图片'}}
        </button>
        <p class="media-note">支持 20 MiB 以内的 PNG、JPEG、WebP。只读取一张图片中的一个二维码。</p>
        <p class="media-error" role="alert" v-if="scanError">{{scanError}}</p>
      </div>
      <div class="media-result">
        <div class="media-title"><label for="qr-data">识别结果</label><div class="spacer"/>
          <button class="btn sm" :disabled="!decoded" @click="copyText"><Clipboard :size="14"/>复制</button>
        </div>
        <textarea id="qr-data" class="mono" readonly :value="decoded" placeholder="识别后在此显示文本，不自动打开链接"/>
        <button class="btn" :disabled="!decoded" @click="text = decoded; mode = 'generate'">用结果生成二维码 <ArrowRight :size="14"/></button>
      </div>
    </div>
  </section>
</template>
