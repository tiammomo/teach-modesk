<script setup>
import { ref } from 'vue'
import { Check, RotateCcw, X } from '@lucide/vue'
import { palettes, preferences } from './ssh-themes.js'

const props = defineProps({ value: { type: Object, required: true } })
const emit = defineEmits(['apply'])
const dialog = ref(null)
const draft = ref(preferences())
function open() {
  draft.value = { ...props.value }
  dialog.value.showModal()
}
function submit() {
  emit('apply', preferences(draft.value))
  dialog.value.close()
}
defineExpose({ open })
</script>

<template>
  <dialog ref="dialog" class="modal ssh-dialog ssh-settings" aria-label="终端偏好">
    <form @submit.prevent="submit">
      <h2>终端偏好<span class="spacer"></span>
        <button type="button" class="icon-btn" title="关闭" @click="dialog.close()"><X :size="17" /></button>
      </h2>
      <div class="ssh-colors">
        <button v-for="({ label, colors }, id) of palettes" :key="id" type="button" :aria-pressed="id === draft.theme"
          :style="{ backgroundColor: colors.background, color: colors.foreground }" @click="draft.theme = id">
          <span class="mono" :style="{ color: colors.brightGreen }">$ <span :style="{ color: colors.brightBlue }">ls</span></span>
          {{ label }}<Check v-if="draft.theme === id" :size="14" />
        </button>
      </div>
      <div class="ssh-form-row">
        <label>字号 · {{ draft.fontSize }} px
          <input type="range" v-model.number="draft.fontSize" min="10" max="24" step="1" />
        </label>
        <label>行间距
          <select class="input" v-model.number="draft.lineHeight">
            <option v-for="factor in [1, 1.2, 1.4, 1.6]" :value="factor" :key="factor">{{ factor }} 倍</option>
          </select>
        </label>
      </div>
      <div class="ssh-form-row">
        <label>滚动缓冲区
          <select class="input" v-model.number="draft.scrollback">
            <option v-for="count in [0, 1000, 5000, 10000, 20000]" :value="count" :key="count">{{ count }} 行</option>
          </select>
        </label>
        <label>光标样式
          <select class="input" v-model="draft.cursorStyle">
            <option value="block">方块</option><option value="bar">竖线</option><option value="underline">下划线</option>
          </select>
        </label>
      </div>
      <div class="ssh-form-row">
        <label class="ssh-save"><input type="checkbox" v-model="draft.cursorBlink" />光标闪烁</label>
        <label class="ssh-save"><input type="checkbox" v-model="draft.shortcuts" />显示快捷命令栏</label>
      </div>
      <p>偏好对所有标签生效。调小缓冲区会释放较早的终端输出。</p>
      <div class="ssh-actions">
        <button type="button" class="btn ghost" @click="draft = preferences()"><RotateCcw :size="14" />恢复默认</button>
        <span class="spacer"></span>
        <button type="button" class="btn" @click="dialog.close()">取消</button>
        <button class="btn primary">应用设置</button>
      </div>
    </form>
  </dialog>
</template>
