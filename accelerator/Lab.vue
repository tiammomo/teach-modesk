<script setup>
import { Cpu, Gpu, LoaderCircle, TriangleAlert, CircleStop, RefreshCw, X } from '@lucide/vue'
defineProps({lab:{type:Object,required:true},title:String,subtitle:String,browser:Boolean})
</script>
<template>
  <main class="lab-workbench">
    <div class="lab-wrap">
      <header class="lab-heading">
        <div><h1>{{ title }}</h1><p>{{ subtitle }}</p></div>
        <div v-if="!browser" class="lab-row lab-devices">
          <template v-if="lab.busy">
            <span class="lab-running" role="status"><LoaderCircle :size="15"/>正在计算或排队</span>
            <button class="lab-button" @click="lab.cancel()"><CircleStop :size="15"/>取消</button>
          </template>
          <span v-else-if="!lab.status && lab.online" class="lab-tip" role="status">正在检测设备…</span>
          <template v-else-if="lab.status?.ready">
            <span v-if="lab.id!=='gpu'" class="lab-tip lab-hardware">{{ lab.device==='cuda' ? (lab.status.gpu?.name || lab.status.name) : lab.status.cpu.name }}</span>
            <div class="lab-device" role="group" aria-label="计算设备">
              <button :aria-pressed="lab.device==='cpu'" @click="lab.device='cpu'"><Cpu :size="16"/>CPU</button>
              <button :disabled="!lab.status.cuda" :aria-pressed="lab.device==='cuda'" @click="lab.device='cuda'"
                :title="lab.status.cuda?'使用本机 CUDA 驱动':'当前驱动或显卡不支持此课堂的 CUDA 内核'"><Gpu :size="17"/>CUDA</button>
            </div>
          </template>
        </div>
      </header>
      <div v-if="!browser && (!lab.online || (lab.status && !lab.status.ready))" class="lab-banner" role="alert">
        <TriangleAlert :size="17"/>
        <span v-if="!lab.online">连接计算服务失败，请从本机课堂入口重新打开。</span>
        <span v-else>未检测到计算环境。请在项目目录执行 <code>npm run setup:compute</code>，再重新检测。</span>
        <button class="lab-button" @click="lab.refresh()"><RefreshCw :size="14"/>重新检测</button>
      </div>
      <div v-if="lab.error" class="lab-banner" role="alert"><TriangleAlert :size="17"/><span>{{ lab.error }}</span>
        <button aria-label="关闭提示" @click="lab.error=''"><X :size="16"/></button>
      </div>
      <slot/>
    </div>
  </main>
</template>
<style>
.lab-workbench{background:var(--panel);min-height:100%;padding:clamp(14px,2.2vw,32px);container-type:inline-size;font-size:14px;overflow-wrap:anywhere}
.lab-wrap{max-width:1440px;margin:0 auto}
.lab-heading{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-bottom:22px}
.lab-heading h1{font-size:clamp(20px,2vw,26px);line-height:1.4;letter-spacing:-.03em;font-weight:670}
.lab-heading p{color:var(--muted);margin-top:5px;font-size:13px}
.lab-grid{display:grid;grid-template-columns:280px minmax(0,1fr);gap:18px;align-items:start}
.lab-grid>*{min-width:0}
.lab-panel{border:1px solid var(--line);background:var(--surface);border-radius:14px;padding:20px;min-width:0;box-shadow:0 2px 3px #0b163103}
.lab-panel h2{font-size:16px;font-weight:620}.lab-panel h3{font-size:14px;font-weight:600}
.lab-row,.lab-button,.lab-device,.lab-device button,.lab-banner,.lab-running{display:flex;align-items:center;gap:8px}
.lab-row,.lab-banner{flex-wrap:wrap}.lab-fields,.lab-field{display:grid;gap:14px;min-width:0}
.lab-field{gap:7px;font-size:13px;font-weight:520}
.lab-field :is(input:not([type=range],[type=checkbox],[type=radio],[type=file],[type=color]),select,textarea){
  font:400 13px/1.5 var(--sans);width:100%;padding:9px 11px;border:1px solid var(--line);background:var(--panel);border-radius:8px}
.lab-field textarea{resize:vertical}.lab-field input[type=range]{width:100%;margin:3px 0}
.lab-workbench input{accent-color:var(--brand)}
.lab-workbench :is(input,select,textarea):focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.lab-button{display:inline-flex;justify-content:center;min-height:36px;font-size:13px;font-weight:540;background:var(--surface);padding:7px 13px;border:1px solid var(--line);border-radius:8px;transition:background .15s}
.lab-button:hover:not(:disabled){color:var(--accent);background:var(--tint);border-color:color-mix(in srgb,var(--accent) 30%,var(--line))}
.lab-button.primary,.lab-button.primary:hover:not(:disabled){background:var(--brand);border-color:var(--brand);color:white}
.lab-button.primary:hover:not(:disabled){filter:brightness(1.08)}
.lab-tip{color:var(--muted);font-size:12px;line-height:1.65}
.lab-devices{margin-left:auto;gap:13px}
.lab-device{background:var(--soft);padding:4px;gap:2px;border-radius:10px}
.lab-device button{padding:6px 12px;gap:6px;border-radius:7px;font:550 13px var(--sans);color:var(--muted);height:31px}
.lab-device button[aria-pressed=true]{background:var(--surface);box-shadow:0 1px 4px #15243f16;color:var(--accent)}
.lab-banner{color:var(--red);background:var(--surface);padding:12px 16px;margin:0 0 16px;border-radius:9px;border:1px solid var(--line);font-size:13px}
.lab-banner span{flex:1;min-width:150px}.lab-running{color:var(--accent);font-size:13px}
.lab-running svg{animation:lab-spin 1.2s linear infinite}@keyframes lab-spin{to{transform:rotate(360deg)}}
@container (max-width:850px){.lab-grid{grid-template-columns:minmax(0,1fr);gap:14px}.lab-panel{padding:16px}.lab-devices{margin-left:0}.lab-heading{margin-bottom:16px}.lab-hardware{display:none}}
</style>
