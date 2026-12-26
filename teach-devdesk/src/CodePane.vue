<script setup>
import { ref, onMounted, onBeforeUnmount, watch, onActivated } from 'vue'
import { EditorView, lineNumbers, highlightActiveLine, keymap, placeholder, Decoration, ViewPlugin } from '@codemirror/view'
import { Compartment, EditorState, EditorSelection } from '@codemirror/state'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { searchKeymap } from '@codemirror/search'
import { foldGutter, foldKeymap, syntaxHighlighting, HighlightStyle, bracketMatching } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { json } from '@codemirror/lang-json'
import { yaml } from '@codemirror/lang-yaml'

const props = defineProps({ label:String, value:String, format:String, readonly:Boolean, wrap:Boolean })
const emit = defineEmits(['edit'])
const container = ref(null)
const lang = new Compartment()
const wrapping = new Compartment()
const colors = HighlightStyle.define([
  {tag:[tags.propertyName], color:'var(--blue)'},
  {tag:tags.string, color:'var(--green)'},
  {tag:[tags.number], color:'var(--orange)'},
  {tag:[tags.null,tags.bool,tags.keyword], color:'var(--accent)'},
  {tag:tags.comment, color:'var(--muted)'}
])
const diffColors = ViewPlugin.define(view => {
  function draw() {
    const lines = []
    const {doc} = view.state
    for (let n=1;n<=doc.lines;n++) {
      const line = doc.line(n)
      const sign = line.text[0]
      if (sign === '+' || sign === '-') {
        lines.push(Decoration.line({class:sign === '+' ? 'added':'removed'}).range(line.from))
      }
    }
    return Decoration.set(lines)
  }
  return {
    decorations:draw(),
    update(change) { if (change.docChanged) this.decorations = draw() }
  }
}, {decorations:p=>p.decorations})

function language() {
  if (props.format === 'json') return [json(),foldGutter()]
  if (props.format === 'yaml') return [yaml(),foldGutter()]
  if (props.format === 'diff') return diffColors
  return []
}
function wrap() { return props.wrap ? EditorView.lineWrapping : [] }
let view
let applying = false
onMounted(() => {
  view = new EditorView({
    parent:container.value,
    doc:props.value,
    extensions:[
      EditorState.readOnly.of(props.readonly),
      EditorView.editable.of(!props.readonly),
      EditorView.contentAttributes.of({
        role:'textbox', 'aria-label':props.label, 'aria-multiline':'true',
        'aria-readonly':String(props.readonly), tabindex:'0', spellcheck:'false',
        autocomplete:'off', autocapitalize:'off'
      }),
      lineNumbers(), lang.of(language()), wrapping.of(wrap()), syntaxHighlighting(colors),
      bracketMatching(), keymap.of([...searchKeymap,...foldKeymap,...historyKeymap,...defaultKeymap]),
      ...(props.readonly ? [] : [
        history(), highlightActiveLine(), placeholder('粘贴文本或打开本地文件…'),
        EditorView.updateListener.of(({docChanged,state}) => {
          if (docChanged && !applying) emit('edit',state.doc.toString())
        })
      ])
    ]
  })
})
watch(() => props.value, value => {
  if (view.state.doc.toString() === value) return
  applying = true
  try {
    view.dispatch({
      changes:{from:0, to:view.state.doc.length, insert:value},
      selection:EditorSelection.single(0), scrollIntoView:true
    })
  } finally { applying = false }
})
watch(() => props.wrap, () => view.dispatch({effects:wrapping.reconfigure(wrap())}))
watch(() => props.format, () => view.dispatch({effects:lang.reconfigure(language())}))
onActivated(()=>view?.requestMeasure())
onBeforeUnmount(()=>view?.destroy())
</script>

<template>
  <div ref="container" class="dev-code" />
</template>

<style>
.dev-code { min-width:0; min-height:0; flex:1; overflow:hidden; }
.dev-code .cm-editor { height:100%; font-size:1rem; }
.dev-code .cm-editor.cm-focused { outline:none; }
.dev-code .cm-scroller { line-height:1.85; font-family:var(--mono); font-variant-ligatures:none; }
.dev-code .cm-cursor { border-left-color:var(--text); }
.dev-code .cm-content { padding:13px 0 60px; caret-color:var(--text); }
.dev-code .cm-activeLine { background:color-mix(in srgb, var(--tint) 55%, transparent); }
.dev-code .cm-gutters { background:var(--surface); color:var(--muted); border:0; padding:0 3px 0 5px; }
.dev-code .cm-gutterElement { font-size:12px; }
.dev-code .cm-lineNumbers .cm-gutterElement { padding-right:8px; }
.dev-code .cm-placeholder { color:var(--faint); }
.dev-code .cm-foldPlaceholder { background:var(--tint); color:var(--accent); border:0; }
.dev-code .cm-panels { background:var(--panel); color:var(--text); }
.dev-code .cm-search button, .dev-code .cm-search input { background:var(--surface); border:1px solid var(--line); color:var(--text); }
.dev-code .cm-searchMatch { background:color-mix(in srgb, var(--orange) 25%, transparent); }
.dev-code .cm-searchMatch.cm-searchMatch-selected { background:color-mix(in srgb, var(--orange) 45%, transparent); }
.dev-code .cm-line.added { color:var(--green); background:color-mix(in srgb, var(--green) 9%, transparent); }
.dev-code .cm-line.removed { color:var(--red); background:color-mix(in srgb, var(--red) 9%, transparent); }
</style>
