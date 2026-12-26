<script setup>
import { computed,ref } from 'vue'
import { Copy, RotateCcw, Pipette } from '@lucide/vue'
import { notify } from './client.js'
import { colorValues, setOpacity } from './color.mjs'

const colors = ['#7950C7','#1666CB','#087F78','#BB4C24','#D33B67','#202532']
const source = ref(colors[0])
const values = computed(()=>{
  try { return colorValues(source.value) }
  catch { return null }
})
const canPick = typeof window.EyeDropper==='function'
async function pick() {
  try {
    const sample = await new window.EyeDropper().open()
    source.value = sample.sRGBHex.toUpperCase()
  } catch(e) {
    if (e.name!=='AbortError') notify('当前浏览器无法从屏幕取色，请点击色块选择。','error')
  }
}
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    notify('已复制 '+text)
  } catch { notify('请选中颜色值手动复制。','error') }
}
</script>
<template>
  <section class="color-tool" aria-label="颜色转换">
    <div class="dev-bar">
      <button v-for="swatch in colors" :key="swatch" class="swatch" :aria-label="'使用 '+swatch" :title="swatch" :style="{backgroundColor:swatch}" @click="source=swatch"/>
      <div class="spacer"/>
      <button class="btn ghost" @click="source=colors[0]"><RotateCcw :size="15"/>还原</button>
      <button v-if="canPick" class="btn primary" @click="pick"><Pipette :size="15"/>屏幕取色</button>
    </div>
    <div class="colors-layout">
      <div class="colors-input">
        <label for="color-input">输入颜色</label>
        <div class="value-row">
          <input type="color" aria-label="选择颜色" :value="values?.hex.slice(0,7) || '#7950c7'" @input="source=$event.target.value.toUpperCase()">
          <input type="text" class="input mono" id="color-input" maxlength="128" autocomplete="off" spellcheck="false" v-model="source" placeholder="#7950C7">
        </div>
        <p v-if="!values" role="alert">请输入 HEX、RGB 或 HSL 色值。</p>
        <p v-else class="muted">点击色块选择颜色，或粘贴 HEX、RGB、HSL。带透明度的色值也可转换。</p>
        <div class="color-preview"><div v-if="values" :style="{backgroundColor:values.hex}"/></div>
        <label v-if="values" class="opacity">
          不透明度
          <input type="range" min="0" max="100" :value="values.opacity" @input="source=setOpacity(values.hex,+$event.target.value)">
          <span>{{values.opacity}}%</span>
        </label>
      </div>
      <section class="colors-output">
        <h2>转换结果</h2>
        <template v-if="values">
          <div v-for="name in ['hex','rgb','hsl']" :key="name" class="format">
            <h3>{{name.toUpperCase()}}</h3>
            <div class="value-row">
              <code>{{values[name]}}</code>
              <button class="icon-btn" :aria-label="'复制 '+name.toUpperCase()" @click="copy(values[name])" title="复制"><Copy :size="16"/></button>
            </div>
          </div>
          <h2>明度变化</h2>
          <div class="shades">
            <button v-for="(shade,i) in values.shades" :key="i" :aria-label="'选用 '+shade" :title="shade" :style="{backgroundColor:shade}" @click="source=shade"/>
          </div>
          <p class="muted">点击色带将对应颜色设为输入。</p>
        </template>
      </section>
    </div>
  </section>
</template>
<style scoped>
.color-tool { height:100%; overflow:auto; container-type:inline-size; }
.swatch { width:27px; height:27px; border-radius:6px; box-shadow:0 0 0 1px #0001 inset; }
.colors-layout { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); min-height:calc(100% - 54px); }
.colors-input,.colors-output { display:flex; flex-direction:column; padding:22px; gap:14px; min-width:0; }
.colors-output { background:var(--panel); border-left:1px solid var(--line); }
.colors-input label,h2 { font-size:1.05rem; font-weight:600; }
.colors-output h3,.muted { color:var(--muted); font-size:12px; line-height:1.8; }
.colors-output h3 { margin-bottom:5px; }
.value-row,.opacity { display:flex; align-items:center; gap:12px; }
.opacity input { flex:1; accent-color:var(--brand); }
.opacity span { min-width:4ch; text-align:right; }
.value-row input[type=color] { width:46px; height:38px; cursor:pointer; }
.value-row input[type=text] { flex:1; height:38px; }
[role=alert] { color:var(--red); }
.color-preview,.shades { background:repeating-conic-gradient(var(--line) 0 25%,var(--surface) 0 50%) 0 0 / 18px 18px; border-radius:9px; border:1px solid var(--line); overflow:hidden; }
.color-preview { height:clamp(200px,35vh,360px); }
.color-preview div { height:100%; }
.format .value-row { background:var(--surface); border:1px solid var(--line); padding:7px 10px 7px 14px; border-radius:8px; }
.format code { flex:1; overflow-wrap:anywhere; }
.format + h2 { margin-top:12px; }
.shades { display:flex; }
.shades button { flex:1; height:72px; border-radius:0; }
.shades button:hover,.swatch:hover { box-shadow:0 0 0 3px #fff9 inset; }
@container (max-width:720px) {
  .colors-layout { grid-template-columns:minmax(0,1fr); }
  .colors-input,.colors-output { padding:14px; }
  .colors-output { border:0; border-top:1px solid var(--line); }
  .color-preview { height:130px; }
}
</style>
