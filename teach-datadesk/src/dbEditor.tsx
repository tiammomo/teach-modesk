import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { EditorView, basicSetup } from 'codemirror'
import { keymap, placeholder } from '@codemirror/view'
import { EditorState, Compartment, StateEffect } from '@codemirror/state'
import { syntaxHighlighting, HighlightStyle } from '@codemirror/language'
import { tags as t } from '@lezer/highlight'
import { sql, SQLite, MySQL, PostgreSQL } from '@codemirror/lang-sql'
import { notify } from '../../packages/shared/client'
import './dbEditor.module-view.css'

import type { Engine, QueryTab, SchemaTable, Cell } from './App'
const states = new WeakMap<QueryTab, { state: EditorState; x: number; y: number }>()

export default deskUI.view('dbEditor', ($input, $send) => {
  const props = $input as {
    engine: Engine
    tab: QueryTab
    schema: SchemaTable[]
    modelValue: string
    wrap: boolean
  }
  const emit = $send
  const holder: Cell<HTMLDivElement> = deskUI.cell()
  const dialect = new Compartment()
  const wrapping = new Compartment()
  let view: EditorView
  function language() {
    return sql({
      dialect:
        {
          mysql: MySQL,
          postgres: PostgreSQL,
        }[props.engine] || SQLite,
      schema: Object.fromEntries<string[]>(
        props.schema.map((table) => [table.name, table.columns.map((c) => c.name)]),
      ),
      upperCaseKeywords: true,
    })
  }
  const palette = HighlightStyle.define([
    {
      tag: t.keyword,
      color: 'var(--sql-keyword,#7045c5)',
      fontWeight: '600',
    },
    {
      tag: t.comment,
      color: 'var(--muted)',
    },
    {
      tag: [t.number, t.bool],
      color: 'var(--orange)',
    },
    {
      tag: t.string,
      color: 'var(--green)',
    },
    {
      tag: [t.name, t.variableName],
      color: 'var(--sql-name,#165a9b)',
    },
    {
      tag: t.operator,
      color: 'var(--red)',
    },
    {
      tag: t.punctuation,
      color: 'var(--sql-punctuation,#627189)',
    },
  ])
  function position(state: EditorState) {
    const pos = state.selection.main.head
    const line = state.doc.lineAt(pos)
    emit('position', line.number, pos - line.from + 1)
  }
  function wrapLines() {
    return props.wrap ? EditorView.lineWrapping : []
  }
  deskUI.mountEffect(() => {
    const extensions = [
      keymap.of([
        {
          key: 'Mod-Shift-Enter',
          run: () => {
            emit('plan')
            return true
          },
        },
        {
          key: 'Mod-Enter',
          run: () => {
            emit('run')
            return true
          },
        },
      ]),
      basicSetup,
      dialect.of(language()),
      wrapping.of(wrapLines()),
      syntaxHighlighting(palette),
      placeholder('输入 SQL 或在左侧打开一张表…'),
      EditorView.contentAttributes.of({
        'aria-label': 'SQL 编辑器',
        tabindex: '0',
        spellcheck: 'false',
      }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) emit('update:modelValue', update.state.doc.toString())
        if (update.selectionSet || update.docChanged) position(update.state)
      }),
    ]
    const cached = states.get(props.tab)
    const state =
      cached?.state.doc.toString() === props.modelValue
        ? cached.state.update({
            effects: StateEffect.reconfigure.of(extensions),
          }).state
        : EditorState.create({
            doc: props.modelValue,
            extensions,
          })
    view = new EditorView({
      parent: holder.value,
      state,
    })
    if (cached) {
      view.scrollDOM.scrollTo(cached.x, cached.y)
      states.delete(props.tab)
    }
    position(state)
  })
  deskUI.track(
    () => props.schema,
    () =>
      view.dispatch({
        effects: dialect.reconfigure(language()),
      }),
  )
  deskUI.track(
    () => props.wrap,
    () =>
      view.dispatch({
        effects: wrapping.reconfigure(wrapLines()),
      }),
  )
  deskUI.cleanupEffect(() => {
    if (!view) return
    // Retain selection and undo history, without keeping component listeners or
    // an editor DOM tree alive for every background query.
    const state = view.state.update({
      effects: StateEffect.reconfigure.of(basicSetup),
    }).state
    states.set(props.tab, {
      state,
      x: view.scrollDOM.scrollLeft,
      y: view.scrollDOM.scrollTop,
    })
    view.destroy()
    view = null
  })

  // A held shortcut can otherwise re-submit a fast query just after it finishes
  // or immediately after the user has stopped it.
  function ignoreRepeat(event: React.KeyboardEvent) {
    if (!event.repeat || !(event.ctrlKey || event.metaKey) || event.key !== 'Enter') return
    event.preventDefault()
    event.stopPropagation()
  }
  function selection() {
    const { state } = view
    const range = state.selection.main
    return range.empty ? null : state.sliceDoc(range.from, range.to)
  }
  async function prettify() {
    if (!view) return
    const state = view.state
    try {
      const { format } = await import('sql-formatter')
      const range = state.selection.main
      const from = range.empty ? 0 : range.from,
        to = range.empty ? state.doc.length : range.to
      const pretty = format(state.sliceDoc(from, to), {
        language:
          {
            mysql: 'mysql',
            postgres: 'postgresql',
          }[props.engine] || 'sqlite',
        keywordCase: 'upper',
        tabWidth: 2,
      })
      if (view?.state === state) {
        view.dispatch({
          changes: {
            from,
            to,
            insert: pretty,
          },
          selection: {
            anchor: from,
            head: range.empty ? from : from + pretty.length,
          },
        })
        view.focus()
      }
    } catch {
      notify('格式化失败，请检查 SQL 语法。', 'error')
    }
  }
  deskUI.publish({
    selection,
    prettify,
    focus: () => view?.focus(),
  })
  return () => (
    <>
      <div
        {...deskUI.attributeProps($input)}
        ref={deskUI.attach(holder)}
        className="db-editor"
        onKeyDownCapture={ignoreRepeat}
      />
    </>
  )
})
