<script setup>
import { computed, ref } from 'vue'
import { ArrowUpToLine, CircleCheck, RotateCcw, X } from '@lucide/vue'
import { accessLog } from './ssh-demo.js'

defineEmits(['insert', 'close'])
const tasks = [
  { event: 'entered-logs', command: 'cd ~/logs', goal: '进入主目录下的日志目录' },
  { event: 'verified-path', command: 'pwd', goal: '确认当前路径为 /home/demo/logs' },
  { event: 'read-log', command: 'cat access.log', goal: '读取日志，留意每条路径后的状态码' },
]
const step = ref(0)
const task = computed(() => tasks[step.value])
const choice = ref(null)
const solved = computed(() => choice.value?.status === 404)

function reset() {
  step.value = 0
  choice.value = null
}
function observe(event) {
  if (!task.value) return
  if (event === 'left-logs') reset()
  else if (event === task.value.event) step.value++
}
defineExpose({ observe })
</script>

<template>
  <section class="lab" aria-label="日志排查练习">
    <header>
      <strong>定位 404 请求</strong>
      <div class="track" aria-hidden="true">
        <i v-for="n in tasks.length + 1" :key="n" :class="{ done: solved || step >= n, current: step + 1 === n }"></i>
      </div>
      <span class="mono">{{ solved ? '已完成' : (step + 1) + ' / ' + (tasks.length + 1) }}</span>
      <button class="icon-btn" title="收起练习" @click="$emit('close')"><X :size="15" /></button>
    </header>
    <div class="exercise" aria-live="polite">
      <template v-if="task">
        <p>{{ task.goal }}。填入后按回车执行。</p>
        <button class="action" @click="$emit('insert', task.command)">
          <ArrowUpToLine :size="14" />填入 <code>{{ task.command }}</code>
        </button>
      </template>
      <template v-else-if="solved">
        <p class="success"><CircleCheck :size="16" /><span><code>{{ choice.route }}</code> 返回 404，未找到该资源。</span></p>
        <button class="action" @click="reset"><RotateCcw :size="14" />再练一次</button>
      </template>
      <template v-else>
        <p>{{ choice ? '这条请求返回 ' + choice.status + '。请再看状态码。' : '哪条请求返回了 404？请选择路径的最后一段。' }}</p>
        <div class="answers">
          <button v-for="row in accessLog" :key="row.route" class="answer mono"
            :aria-pressed="choice?.route === row.route" @click="choice = row">{{ row.route.split('/').at(-1) }}</button>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.lab { background: #1a2236; border-top: 1px solid #33425e; padding: 7px 18px 12px; font-size: 12px; }
header, .exercise, .track, .answers, .success { display: flex; align-items: center; gap: 8px; }
header { margin-bottom: 4px; }
header strong { color: #e4eaf8; font-size: 13px; font-weight: 600; }
header .icon-btn { margin-left: auto; color: #acb8d3; }
.track { gap: 3px; margin-left: 5px; }
.track i { width: 18px; height: 4px; background: #394664; border-radius: 2px; }
.track .current { background: #9caaff; }
.track .done { background: #61d8b2; }
.exercise { justify-content: space-between; flex-wrap: wrap; color: #c3cee5; }
.action, .answer { padding: 5px 10px; color: #eef1ff; background: #303e60; border: 1px solid #465981; }
.action { background: #505bd2; border-color: #6976e7; }
.action:hover:enabled { background: #626fe0; }
.answer:hover:enabled { background: #3f4e72; }
.answer[aria-pressed=true] { border-color: #f0bc7c; color: #f0bc7c; }
.success { color: #75dcbc; overflow-wrap: anywhere; }
@media (max-width: 660px) {
  .lab { padding: 6px 10px 10px; }
  .answers { gap: 4px; flex-wrap: wrap; }
  .answer { padding: 5px 8px; }
}
</style>
