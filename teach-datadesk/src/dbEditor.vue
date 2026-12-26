<script>
const states = new WeakMap()
</script>

<script setup>
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { EditorView, basicSetup } from 'codemirror'
import { keymap, placeholder } from '@codemirror/view'
import { EditorState, Compartment, StateEffect } from '@codemirror/state'
import { syntaxHighlighting, HighlightStyle } from '@codemirror/language'
import { tags as t } from '@lezer/highlight'
import { sql, SQLite, MySQL, PostgreSQL } from '@codemirror/lang-sql'
import { notify } from './client'

const props = defineProps(['modelValue','engine','schema','tab','wrap'])
const emit = defineEmits(['update:modelValue', 'run', 'plan', 'position'])
const holder = ref()
const dialect = new Compartment()
const wrapping = new Compartment()
let view

function language() {
  return sql({
    dialect: { mysql:MySQL, postgres:PostgreSQL }[props.engine] || SQLite,
    schema:Object.fromEntries(props.schema.map(table => [table.name,table.columns.map(c => c.name)])),
    upperCaseKeywords:true,
  })
}
const palette = HighlightStyle.define([
  { tag:t.keyword, color:'var(--sql-keyword,#7045c5)', fontWeight:'600' },
  { tag:t.comment, color:'var(--muted)' },
  { tag:[t.number,t.bool], color:'var(--orange)' },
  { tag:t.string, color:'var(--green)' },
  { tag:[t.name,t.variableName], color:'var(--sql-name,#165a9b)' },
  { tag:t.operator, color:'var(--red)' },
  { tag:t.punctuation, color:'var(--sql-punctuation,#627189)' },
])
function position(state) {
  const pos = state.selection.main.head
  const line = state.doc.lineAt(pos)
  emit('position',line.number,pos-line.from+1)
}
function wrapLines() {
  return props.wrap ? EditorView.lineWrapping : []
}
onMounted(() => {
  const extensions = [
    keymap.of([
      {key:'Mod-Shift-Enter',run:() => {emit('plan');return true}},
      {key:'Mod-Enter',run:() => {emit('run');return true}},
    ]),
    basicSetup, dialect.of(language()), wrapping.of(wrapLines()), syntaxHighlighting(palette),
    placeholder('输入 SQL 或在左侧打开一张表…'),
    EditorView.contentAttributes.of({'aria-label':'SQL 编辑器',tabindex:'0',spellcheck:'false'}),
    EditorView.updateListener.of(update => {
      if (update.docChanged) emit('update:modelValue', update.state.doc.toString())
      if (update.selectionSet || update.docChanged) position(update.state)
    }),
  ]
  const cached = states.get(props.tab)
  const state = cached?.state.doc.toString() === props.modelValue ?
    cached.state.update({effects:StateEffect.reconfigure.of(extensions)}).state :
    EditorState.create({doc:props.modelValue,extensions})
  view = new EditorView({parent:holder.value,state})
  if (cached) {
    view.scrollDOM.scrollTo(cached.x,cached.y)
    states.delete(props.tab)
  }
  position(state)
})
watch(() => props.schema, () => view.dispatch({effects:dialect.reconfigure(language())}))
watch(() => props.wrap, () => view.dispatch({effects:wrapping.reconfigure(wrapLines())}))
onBeforeUnmount(() => {
  if (!view) return
  // Retain selection and undo history, without keeping component listeners or
  // an editor DOM tree alive for every background query.
  const state=view.state.update({effects:StateEffect.reconfigure.of(basicSetup)}).state
  states.set(props.tab,{state,x:view.scrollDOM.scrollLeft,y:view.scrollDOM.scrollTop})
  view.destroy()
  view=null
})

// A held shortcut can otherwise re-submit a fast query just after it finishes
// or immediately after the user has stopped it.
function ignoreRepeat(event) {
  if (!event.repeat || !(event.ctrlKey || event.metaKey) || event.key!=='Enter') return
  event.preventDefault()
  event.stopPropagation()
}
function selection() {
  const {state} = view
  const range=state.selection.main
  return range.empty ? null : state.sliceDoc(range.from,range.to)
}

async function prettify() {
  if (!view) return
  const state = view.state
  try {
    const { format } = await import('sql-formatter')
    const range=state.selection.main
    const from=range.empty?0:range.from, to=range.empty?state.doc.length:range.to
    const pretty = format(state.sliceDoc(from,to), {
      language: { mysql:'mysql', postgres:'postgresql' }[props.engine] || 'sqlite',
      keywordCase:'upper',tabWidth:2,
    })
    if (view?.state === state) {
      view.dispatch({changes:{from,to,insert:pretty},selection:{anchor:from,head:range.empty?from:from+pretty.length}})
      view.focus()
    }
  } catch {
    notify('格式化失败，请检查 SQL 语法。','error')
  }
}
defineExpose({selection,prettify,focus:() => view?.focus()})
</script>

<template><div ref="holder" class="db-editor" @keydown.capture="ignoreRepeat"></div></template>

<style>
.db-editor {min-height:0;height:100%;overflow:hidden}
.db-editor .cm-editor {height:100%;font-size:1.05em}
.db-editor .cm-scroller {font-family:var(--mono);line-height:1.72}
.db-editor .cm-gutters {background:var(--surface);color:var(--faint);border:none;padding-left:12px}
.db-editor .cm-line {padding:0 14px}
.db-editor .cm-content {padding-block:12px}
.db-editor .cm-activeLine,.db-editor .cm-activeLineGutter {background:var(--panel)}
.db-editor .cm-focused {outline:none}
.db-editor .cm-cursor {border-color:var(--text)}
.db-editor .cm-focused .cm-activeLine,.db-editor .cm-focused .cm-activeLineGutter {background:var(--tint)}
</style>
