import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import {
  EditorView,
  lineNumbers,
  highlightActiveLine,
  keymap,
  placeholder,
  Decoration,
  ViewPlugin,
} from '@codemirror/view'
import { Compartment, EditorState, EditorSelection } from '@codemirror/state'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { searchKeymap } from '@codemirror/search'
import {
  foldGutter,
  foldKeymap,
  syntaxHighlighting,
  HighlightStyle,
  bracketMatching,
} from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { json } from '@codemirror/lang-json'
import { yaml } from '@codemirror/lang-yaml'
import './CodePane.module-view.css'

export default deskUI.view(
  'CodePane',
  ($input, $send) => {
    const props = $input
    const emit = $send
    const container = deskUI.cell(null)
    const lang = new Compartment()
    const wrapping = new Compartment()
    const colors = HighlightStyle.define([
      {
        tag: [tags.propertyName],
        color: 'var(--blue)',
      },
      {
        tag: tags.string,
        color: 'var(--green)',
      },
      {
        tag: [tags.number],
        color: 'var(--orange)',
      },
      {
        tag: [tags.null, tags.bool, tags.keyword],
        color: 'var(--accent)',
      },
      {
        tag: tags.comment,
        color: 'var(--muted)',
      },
    ])
    const diffColors = ViewPlugin.define(
      (view) => {
        function draw() {
          const lines = []
          const { doc } = view.state
          for (let n = 1; n <= doc.lines; n++) {
            const line = doc.line(n)
            const sign = line.text[0]
            if (sign === '+' || sign === '-') {
              lines.push(
                Decoration.line({
                  class: sign === '+' ? 'added' : 'removed',
                }).range(line.from),
              )
            }
          }
          return Decoration.set(lines)
        }
        return {
          decorations: draw(),
          update(change) {
            if (change.docChanged) this.decorations = draw()
          },
        }
      },
      {
        decorations: (p) => p.decorations,
      },
    )
    function language() {
      if (props.format === 'json') return [json(), foldGutter()]
      if (props.format === 'yaml') return [yaml(), foldGutter()]
      if (props.format === 'diff') return diffColors
      return []
    }
    function wrap() {
      return props.wrap ? EditorView.lineWrapping : []
    }
    let view
    let applying = false
    deskUI.mountEffect(() => {
      view = new EditorView({
        parent: container.value,
        doc: props.value,
        extensions: [
          EditorState.readOnly.of(props.readonly),
          EditorView.editable.of(!props.readonly),
          EditorView.contentAttributes.of({
            role: 'textbox',
            'aria-label': props.label,
            'aria-multiline': 'true',
            'aria-readonly': String(props.readonly),
            tabindex: '0',
            spellcheck: 'false',
            autocomplete: 'off',
            autocapitalize: 'off',
          }),
          lineNumbers(),
          lang.of(language()),
          wrapping.of(wrap()),
          syntaxHighlighting(colors),
          bracketMatching(),
          keymap.of([...searchKeymap, ...foldKeymap, ...historyKeymap, ...defaultKeymap]),
          ...(props.readonly
            ? []
            : [
                history(),
                highlightActiveLine(),
                placeholder('粘贴文本或打开本地文件…'),
                EditorView.updateListener.of(({ docChanged, state }) => {
                  if (docChanged && !applying) emit('edit', state.doc.toString())
                }),
              ]),
        ],
      })
    })
    deskUI.track(
      () => props.value,
      (value) => {
        if (view.state.doc.toString() === value) return
        applying = true
        try {
          view.dispatch({
            changes: {
              from: 0,
              to: view.state.doc.length,
              insert: value,
            },
            selection: EditorSelection.single(0),
            scrollIntoView: true,
          })
        } finally {
          applying = false
        }
      },
    )
    deskUI.track(
      () => props.wrap,
      () =>
        view.dispatch({
          effects: wrapping.reconfigure(wrap()),
        }),
    )
    deskUI.track(
      () => props.format,
      () =>
        view.dispatch({
          effects: lang.reconfigure(language()),
        }),
    )
    deskUI.whenShown(() => view?.requestMeasure())
    deskUI.cleanupEffect(() => view?.destroy())
    return () => (
      <>
        <div {...deskUI.attributeProps($input)} ref={deskUI.attach(container)} className={'dev-code'} />
      </>
    )
  },
  () => ({ readonly: false, wrap: false }),
)
