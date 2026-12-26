import * as React from 'react'
import * as deskUI from '../classroom/desk/state'
import { BookOpen, ChevronDown, ChevronUp, Eraser, Play, Terminal, X } from 'lucide-react'
import { execute, quote, reference } from './model.mjs'
import './CommandConsole.module-view.css'

export default deskUI.view('CommandConsole', ($input, $send) => {
  const props = $input
  const emit = $send
  const output = deskUI.cell()
  const guide = deskUI.cell()
  const input = deskUI.cell()
  const source = deskUI.cell('')
  const entries = deskUI.cell([])
  const main = deskUI.cell(true)
  const index = deskUI.cell(-1)
  const draft = deskUI.cell('')
  const entry = deskUI.derive(() => props.state.keys.get(props.selected))
  const suggest = deskUI.derive(() => {
    const key = quote(props.selected)
    const getter = {
      hash: 'HGETALL ' + key,
      string: 'GET ' + key,
      list: 'LRANGE ' + key + ' 0 -1',
      set: 'SMEMBERS ' + key,
    }
    return [getter[entry.value?.type] || 'DBSIZE', 'TTL ' + key, 'TYPE ' + key]
  })
  async function record(label, text, error = false, command = false) {
    entries.value.push({
      label,
      text,
      error,
      command,
    })
    if (entries.value.length > 60) entries.value.shift()
    await deskUI.afterPaint()
    if (output.value) output.value.scrollTop = output.value.scrollHeight
  }
  function reset() {
    source.value = ''
    entries.value = []
    index.value = -1
  }
  function submit() {
    const line = source.value.trim()
    if (!line) return
    index.value = -1
    try {
      const { data, key, command } = execute(props.state, line)
      const text =
        data === null
          ? '(nil)'
          : command === 'TYPE' || command === 'SET' || command === 'INCR'
            ? String(data)
            : JSON.stringify(data)
      record(line, text, false, true)
      emit('executed', key, command)
      source.value = ''
    } catch (e) {
      record(line, e.message, true, true)
    }
    input.value.focus()
  }
  function history(event, dir) {
    if (event.isComposing) return
    const lines = entries.value.filter((row) => row.command).reverse()
    if (!lines.length) return
    event.preventDefault()
    if (index.value === -1) draft.value = source.value
    index.value = Math.max(-1, Math.min(index.value + dir, lines.length - 1))
    source.value = lines[index.value]?.label ?? draft.value
  }
  async function fill(text) {
    main.value = true
    source.value = text
    index.value = -1
    await deskUI.afterPaint()
    input.value.focus()
  }
  function use(syntax) {
    const name = syntax.split(' ')[0]
    const prefilled = suggest.value.find((s) => s.startsWith(name + ' '))
    guide.value.close()
    fill(prefilled || (name === 'DBSIZE' ? name : name + ' '))
  }
  deskUI.publish({
    record,
    reset,
  })
  return () => (
    <>
      <section
        {...deskUI.attributeProps($input)}
        data-ui-bb837016={''}
        aria-label={'命令行'}
        className={deskUI.classes('console', {
          collapsed: !main.value,
        })}
      >
        <header data-ui-bb837016={''}>
          <button
            data-ui-bb837016={''}
            aria-expanded={main.value}
            className={'switch'}
            onClick={($event: any) => {
              main.value = !main.value
            }}
          >
            <Terminal data-ui-bb837016={''} size={16} />
            {'命令行'}
            <deskUI.Dynamic data-ui-bb837016={''} as={main.value ? ChevronDown : ChevronUp} size={14} />
          </button>
          <span data-ui-bb837016={''} className={'tag'}>
            {'本地模拟'}
          </span>
          <div data-ui-bb837016={''} style={deskUI.styles('flex:1')} />
          <button
            data-ui-bb837016={''}
            onClick={($event: any) => {
              guide.value.showModal()
            }}
          >
            <BookOpen data-ui-bb837016={''} size={14} />
            {'命令速查'}
          </button>
          <button data-ui-bb837016={''} aria-label={'清空命令历史'} title={'清空命令历史'} onClick={reset}>
            <Eraser data-ui-bb837016={''} size={15} />
          </button>
        </header>
        <div
          data-ui-bb837016={''}
          ref={deskUI.attach(output)}
          role={'log'}
          aria-label={'命令输出'}
          tabIndex={0}
          className={'out'}
          style={deskUI.styles(main.value ? {} : { display: 'none' })}
        >
          {!entries.value.length ? (
            <div data-ui-bb837016={''} className={'hint'}>
              {'试试下方命令，按 Enter 执行。使用 ↑ ↓ 调取历史记录。'}
            </div>
          ) : null}
          {deskUI.entries(entries.value).map(([{ label, text, error, command }, i], $index0) => (
            <div data-ui-bb837016={''} key={i} className={'pair'}>
              <div
                data-ui-bb837016={''}
                className={deskUI.classes('label', {
                  action: !command,
                })}
              >
                {deskUI.text(command ? '›' : '·')} {deskUI.text(label)}
              </div>
              <div
                data-ui-bb837016={''}
                className={deskUI.classes({
                  error,
                })}
              >
                {deskUI.text(text.length > 2600 ? text.slice(0, 2600) + '…（输出已截断）' : text)}
              </div>
            </div>
          ))}
        </div>
        <div
          data-ui-bb837016={''}
          className={'samples'}
          style={deskUI.styles(main.value ? {} : { display: 'none' })}
        >
          {deskUI.entries(suggest.value).map(([sample], $index1) => (
            <button
              data-ui-bb837016={''}
              key={sample}
              title={sample}
              onClick={($event: any) => {
                fill(sample)
              }}
            >
              {deskUI.text(sample)}
            </button>
          ))}
        </div>
        <form
          data-ui-bb837016={''}
          style={deskUI.styles(main.value ? {} : { display: 'none' })}
          onSubmit={($event: any) => {
            $event.preventDefault()
            deskUI.invoke(submit, $event)
          }}
        >
          <b data-ui-bb837016={''}>{'›'}</b>
          <input
            data-ui-bb837016={''}
            ref={deskUI.attach(input)}
            value={source.value ?? ''}
            maxLength={8192}
            placeholder={'输入命令…'}
            autoComplete={'off'}
            spellCheck={'false'}
            aria-label={'输入命令'}
            onChange={($event: any) => {
              deskUI.invoke(($event: any) => {
                source.value = $event.target.value
              }, $event)
              deskUI.invoke(($event: any) => {
                index.value = -1
              }, $event)
            }}
            onKeyDown={($event: any) => {
              if ($event.key === 'ArrowUp') {
                history($event, 1)
              }
              if ($event.key === 'ArrowDown') {
                history($event, -1)
              }
            }}
          />
          <button data-ui-bb837016={''} type={'submit'} disabled={!source.value.trim()}>
            <Play data-ui-bb837016={''} size={13} />
            {'执行'}
          </button>
        </form>
        <dialog
          data-ui-bb837016={''}
          ref={deskUI.attach(guide)}
          aria-label={'命令速查'}
          onClick={($event: any) => {
            if ($event.target === $event.currentTarget) {
              guide.value.close()
            }
          }}
        >
          <div data-ui-bb837016={''} className={'title'}>
            <strong data-ui-bb837016={''}>{'命令速查'}</strong>
            <button
              data-ui-bb837016={''}
              aria-label={'关闭速查'}
              onClick={($event: any) => {
                guide.value.close()
              }}
            >
              <X data-ui-bb837016={''} size={18} />
            </button>
          </div>
          <p data-ui-bb837016={''}>{'点击命令填入输入框，按回车执行。含空格的参数请用引号包裹。'}</p>
          {deskUI.entries(reference).map(([[kind, syntax, detail]], $index2) => (
            <button
              data-ui-bb837016={''}
              key={syntax}
              className={'ref'}
              onClick={($event: any) => {
                use(syntax)
              }}
            >
              <small data-ui-bb837016={''}>{deskUI.text(kind)}</small>
              <code data-ui-bb837016={''}>{deskUI.text(syntax)}</code>
              <span data-ui-bb837016={''}>{deskUI.text(detail)}</span>
            </button>
          ))}
        </dialog>
      </section>
    </>
  )
})
