<script setup>
import {Layers, Database, SquareTerminal, GitBranch, Container, Braces, Network, Logs, Layers3, Workflow, ReceiptText, Activity, Blocks} from '@lucide/vue'
const icons={Layers, Database, SquareTerminal, GitBranch, Container, Braces, Network, Logs, Layers3, Workflow, ReceiptText, Activity, Blocks}
defineProps({name:String,size:{type:Number,default:22}})
</script>
<template><component :is="icons[name]" :size="size" :stroke-width="1.95" aria-hidden="true"/></template>
