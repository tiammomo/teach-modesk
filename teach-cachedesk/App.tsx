import * as React from 'react'
import * as deskUI from '../classroom/desk/state'
import {
  ArrowRight,
  Braces,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  Database,
  FastForward,
  KeyRound,
  List,
  Pencil,
  RotateCcw,
  Table2,
  Timer,
  Trash2,
  X,
} from 'lucide-react'
import KeyList from './KeyList.tsx'
import EntryEditor from './EntryEditor.tsx'
import CommandConsole from './CommandConsole.tsx'
import {
  advance,
  asJSON,
  bytes,
  clockLabel,
  createLab,
  expire,
  maxTTL,
  orderKey,
  persist,
  quote,
  remaining,
} from './model.mjs'
import './App.module-view.css'

export default deskUI.view('App', ($input, $send) => {
  const host = deskUI.cell()
  const mobile = deskUI.cell(false)
  const observer = new ResizeObserver(([{ contentRect }]) => {
    // The lesson panel also consumes space at tablet widths.
    if (contentRect.width > 760) drawer.value?.close()
    mobile.value = contentRect.width <= 760
  })
  const state = deskUI.store(createLab())
  const selected = deskUI.cell(orderKey)
  const entry = deskUI.derive(() => state.keys.get(selected.value))
  const ttl = deskUI.derive(() => remaining(state, selected.value))
  const count = deskUI.derive(() => entry.value?.value.length ?? 0)
  const query = deskUI.cell(''),
    type = deskUI.cell(''),
    order = deskUI.cell('default')
  const desktopKeys = deskUI.cell(),
    drawer = deskUI.cell(),
    editor = deskUI.cell(),
    terminal = deskUI.cell()
  const modal = deskUI.cell(),
    task = deskUI.cell(''),
    duration = deskUI.cell(10),
    error = deskUI.cell('')
  const format = deskUI.cell('table')
  const actions = deskUI.cell('')
  const tombstone = deskUI.cell('')
  const armed = deskUI.derive(
    () => [...state.keys].filter(([, v]) => v.practice).sort(([, a], [, b]) => a.expiresAt - b.expiresAt)[0],
  )
  const rows = deskUI.derive(() => {
    const data = entry.value
    if (!data || data.type === 'string') return []
    return data.type === 'hash' ? data.value : data.value.map((value, index) => [index, value])
  })
  const view = deskUI.derive(() => (entry.value ? JSON.stringify(asJSON(entry.value), null, 2) : ''))
  const prompt = deskUI.derive(() => {
    if (state.completed) return '实验完成，过期的键已不可读取。'
    if (armed.value) return '推进 ' + remaining(state, armed.value[0]) + ' 秒，观察到期后的键。'
    return '选择一个键，设置 10 秒有效期。'
  })
  const ticks = Array.from(
    {
      length: 31,
    },
    (_, i) => i,
  )
  let timer
  function notice(message) {
    actions.value = message
    clearTimeout(timer)
    timer = setTimeout(() => {
      actions.value = ''
    }, 3000)
  }
  function select(key, clear = false) {
    if (clear) {
      query.value = ''
      type.value = ''
    }
    selected.value = key
    tombstone.value = ''
    format.value = 'table'
    drawer.value?.close()
  }
  function add() {
    drawer.value?.close()
    editor.value.open()
  }
  function saved(key, editing) {
    select(key, true)
    terminal.value.record(
      (editing ? '修改' : '创建') + ' · ' + key,
      entry.value.type + ' · ' + entry.value.size + ' B',
    )
    notice(editing ? '已保存键值' : '已创建键')
  }
  function show(kind) {
    task.value = kind
    duration.value = 10
    error.value = ''
    modal.value.showModal()
    deskUI.afterPaint(() => modal.value.querySelector('input')?.select())
  }
  function move(step) {
    const before = state.completed
    const expired = advance(state, step)
    const summary = expired.length
      ? '已过期 ' + expired.length + ' 个键 · ' + expired.join('、')
      : '没有键过期'
    terminal.value.record('虚拟时钟 +' + step + ' 秒', summary)
    if (expired.includes(selected.value)) tombstone.value = '键已过期'
    if (!before && state.completed) {
      window.dispatchEvent(
        new CustomEvent('desk-complete', {
          detail: 'cache',
        }),
      )
      notice('过期实验已完成')
    } else if (expired.length) notice('已过期 ' + expired.length + ' 个键')
  }
  function confirm() {
    const key = selected.value
    try {
      if (task.value === '设置过期时间') {
        expire(state, key, duration.value)
        terminal.value.record('EXPIRE ' + quote(key) + ' ' + duration.value, '1')
        notice('已设置 ' + duration.value + ' 秒有效期')
      } else if (task.value === '推进虚拟时钟') move(duration.value)
      else if (task.value === '删除键') {
        state.keys.delete(key)
        tombstone.value = '键已删除'
        terminal.value.record('DEL ' + quote(key), '1')
      } else if (task.value === '重置示例') {
        Object.assign(state, createLab())
        select(orderKey, true)
        order.value = 'default'
        terminal.value.reset()
        notice('已重置示例和虚拟时钟')
      }
      modal.value.close()
    } catch (e) {
      error.value = e.message
    }
  }
  function permanent() {
    persist(state, selected.value)
    terminal.value.record('PERSIST ' + quote(selected.value), '1')
    modal.value.close()
    notice('已移除过期时间')
  }
  async function copy(text, label) {
    try {
      await navigator.clipboard.writeText(text)
      notice('已复制' + label)
    } catch {
      notice('无法写入剪贴板，请选中文本后手动复制。')
    }
  }
  function handleCommand(key, command) {
    if (!state.keys.has(selected.value) && !tombstone.value) tombstone.value = '键已删除'
    if (key && state.keys.has(key) && !['EXISTS', 'DEL'].includes(command))
      select(key, key !== selected.value)
  }
  function keys(e) {
    if (e.isComposing || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.key !== '/') return
    if (document.querySelector('dialog[open]') || e.target.closest('input,textarea,select,[contenteditable]'))
      return
    e.preventDefault()
    if (mobile.value) {
      drawer.value.showModal()
      drawer.value.querySelector('input')?.focus()
    } else desktopKeys.value.focus()
  }
  deskUI.mountEffect(() => {
    window.addEventListener('keydown', keys)
    observer.observe(host.value)
  })
  deskUI.cleanupEffect(() => {
    window.removeEventListener('keydown', keys)
    observer.disconnect()
    clearTimeout(timer)
  })
  return () => (
    <>
      <div
        {...deskUI.attributeProps($input)}
        data-ui-fc4a695f={''}
        ref={deskUI.attach(host)}
        className={'cache-host'}
      >
        <div data-ui-fc4a695f={''} className={'cache'}>
          {!mobile.value ? (
            <div data-ui-fc4a695f={''} className={'desktop'}>
              <KeyList
                data-ui-fc4a695f={''}
                ref={deskUI.attach(desktopKeys)}
                state={state}
                selected={selected.value}
                query={query.value}
                onUpdateQuery={($value: any) => {
                  query.value = $value
                }}
                type={type.value}
                onUpdateType={($value: any) => {
                  type.value = $value
                }}
                order={order.value}
                onUpdateOrder={($value: any) => {
                  order.value = $value
                }}
                onNew={add}
                onPick={select}
              />
            </div>
          ) : (
            <dialog
              data-ui-fc4a695f={''}
              ref={deskUI.attach(drawer)}
              aria-label={'选择键'}
              className={'drawer'}
              onClick={($event: any) => {
                if ($event.target === $event.currentTarget) {
                  drawer.value.close()
                }
              }}
            >
              <KeyList
                data-ui-fc4a695f={''}
                mobile={true}
                state={state}
                selected={selected.value}
                query={query.value}
                onUpdateQuery={($value: any) => {
                  query.value = $value
                }}
                type={type.value}
                onUpdateType={($value: any) => {
                  type.value = $value
                }}
                order={order.value}
                onUpdateOrder={($value: any) => {
                  order.value = $value
                }}
                onNew={add}
                onPick={select}
                onClose={($event: any) => {
                  drawer.value.close()
                }}
              />
            </dialog>
          )}
          <div data-ui-fc4a695f={''} className={'stage'}>
            <div data-ui-fc4a695f={''} className={'work'}>
              <section data-ui-fc4a695f={''} aria-label={'键值查看器'} className={'inspector'}>
                <div data-ui-fc4a695f={''} className={'top'}>
                  <div data-ui-fc4a695f={''} className={'title'}>
                    {entry.value ? (
                      <span data-ui-fc4a695f={''} className={deskUI.classes('type', entry.value.type)}>
                        {deskUI.text(entry.value.type)}
                      </span>
                    ) : null}
                    <h2 data-ui-fc4a695f={''} title={selected.value}>
                      {deskUI.text(selected.value)}
                    </h2>
                    <button
                      data-ui-fc4a695f={''}
                      aria-label={'复制键名'}
                      title={'复制键名'}
                      className={'icon'}
                      onClick={($event: any) => {
                        copy(selected.value, '键名')
                      }}
                    >
                      <Copy data-ui-fc4a695f={''} size={15} />
                    </button>
                    <span data-ui-fc4a695f={''} className={'push'} />
                    {entry.value ? (
                      <button
                        data-ui-fc4a695f={''}
                        aria-label={'编辑键值'}
                        className={'btn edit'}
                        onClick={($event: any) => {
                          editor.value.open(selected.value)
                        }}
                      >
                        <Pencil data-ui-fc4a695f={''} size={14} />
                        <span data-ui-fc4a695f={''}>{'编辑'}</span>
                      </button>
                    ) : null}
                    {entry.value ? (
                      <button
                        data-ui-fc4a695f={''}
                        aria-label={'删除键'}
                        title={'删除键'}
                        className={'icon danger'}
                        onClick={($event: any) => {
                          show('删除键')
                        }}
                      >
                        <Trash2 data-ui-fc4a695f={''} size={15} />
                      </button>
                    ) : null}
                  </div>
                  {entry.value ? (
                    <div data-ui-fc4a695f={''} className={'meta'}>
                      {entry.value.type !== 'string' ? (
                        <span data-ui-fc4a695f={''}>
                          {deskUI.text(count.value)}{' '}
                          {deskUI.text(entry.value.type === 'hash' ? '个字段' : '个元素')}
                        </span>
                      ) : null}
                      <span data-ui-fc4a695f={''} title={'JSON 序列化后的 UTF-8 字节数'}>
                        {deskUI.text(entry.value.size)}
                        {' B'}
                      </span>
                      <i data-ui-fc4a695f={''} />
                      <span data-ui-fc4a695f={''} className={'life'}>
                        <Timer data-ui-fc4a695f={''} size={14} />
                        {'TTL '}
                        <b data-ui-fc4a695f={''}>
                          {deskUI.text(ttl.value === -1 ? '永久' : ttl.value + ' 秒')}
                        </b>
                      </span>
                      <button
                        data-ui-fc4a695f={''}
                        className={'link'}
                        onClick={($event: any) => {
                          show('设置过期时间')
                        }}
                      >
                        {'设置过期时间'}
                      </button>
                    </div>
                  ) : null}
                  {ttl.value > 0 ? (
                    <div data-ui-fc4a695f={''} title={'剩余 ' + ttl.value + ' 秒'} className={'track'}>
                      <span
                        data-ui-fc4a695f={''}
                        style={deskUI.styles({
                          width: (ttl.value / entry.value.lifetime) * 100 + '%',
                        })}
                      />
                    </div>
                  ) : null}
                </div>
                {entry.value ? (
                  <React.Fragment>
                    <div data-ui-fc4a695f={''} className={'bar'}>
                      <div data-ui-fc4a695f={''} className={'view'}>
                        <button
                          data-ui-fc4a695f={''}
                          aria-pressed={format.value === 'table'}
                          onClick={($event: any) => {
                            format.value = 'table'
                          }}
                        >
                          <Table2 data-ui-fc4a695f={''} size={14} />
                          {deskUI.text(entry.value.type === 'string' ? '文本' : '表格')}
                        </button>
                        <button
                          data-ui-fc4a695f={''}
                          aria-pressed={format.value === 'json'}
                          onClick={($event: any) => {
                            format.value = 'json'
                          }}
                        >
                          <Braces data-ui-fc4a695f={''} size={14} />
                          {'JSON'}
                        </button>
                      </div>
                      <span data-ui-fc4a695f={''} className={'push'} />
                      <button
                        data-ui-fc4a695f={''}
                        className={'copy'}
                        onClick={($event: any) => {
                          copy(
                            entry.value.type === 'string' && format.value === 'table'
                              ? entry.value.value
                              : view.value,
                            '键值',
                          )
                        }}
                      >
                        <Copy data-ui-fc4a695f={''} size={14} />
                        {'复制值'}
                      </button>
                    </div>
                    <div
                      data-ui-fc4a695f={''}
                      key={selected.value + format.value}
                      tabIndex={0}
                      aria-label={'键值内容'}
                      className={'data'}
                    >
                      {format.value === 'json' ? (
                        <pre data-ui-fc4a695f={''}>{deskUI.text(view.value)}</pre>
                      ) : entry.value.type === 'string' ? (
                        <pre data-ui-fc4a695f={''}>{deskUI.text(entry.value.value || '（空字符串）')}</pre>
                      ) : (
                        <table data-ui-fc4a695f={''}>
                          <thead data-ui-fc4a695f={''}>
                            <tr data-ui-fc4a695f={''}>
                              <th data-ui-fc4a695f={''}>
                                {deskUI.text(
                                  entry.value.type === 'hash'
                                    ? '字段'
                                    : entry.value.type === 'list'
                                      ? '索引'
                                      : '序号',
                                )}
                              </th>
                              <th data-ui-fc4a695f={''}>{'值'}</th>
                              <th data-ui-fc4a695f={''}>{'字节'}</th>
                            </tr>
                          </thead>
                          <tbody data-ui-fc4a695f={''}>
                            {deskUI.entries(rows.value).map(([[field, value], i], $index0) => (
                              <tr data-ui-fc4a695f={''} key={i}>
                                <td data-ui-fc4a695f={''}>{deskUI.text(field === '' ? '（空）' : field)}</td>
                                <td data-ui-fc4a695f={''}>
                                  {deskUI.text(value === '' ? '（空字符串）' : value)}
                                </td>
                                <td data-ui-fc4a695f={''}>{deskUI.text(bytes(value))}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </React.Fragment>
                ) : (
                  <div data-ui-fc4a695f={''} className={'empty'}>
                    <KeyRound data-ui-fc4a695f={''} size={28} />
                    <strong data-ui-fc4a695f={''}>{deskUI.text(tombstone.value || '键不存在')}</strong>
                    <p data-ui-fc4a695f={''}>
                      {'TTL 返回 '}
                      <code data-ui-fc4a695f={''}>{'-2'}</code>
                      {'，表示键已不存在。'}
                    </p>
                    <button data-ui-fc4a695f={''} onClick={add} className={'btn primary'}>
                      {'新建键'}
                    </button>
                  </div>
                )}
              </section>
              <aside data-ui-fc4a695f={''} aria-label={'虚拟时钟'} className={'clock'}>
                <button
                  data-ui-fc4a695f={''}
                  aria-label={'打开键空间'}
                  className={'btn choose'}
                  onClick={($event: any) => {
                    drawer.value.showModal()
                  }}
                >
                  <List data-ui-fc4a695f={''} size={16} />
                  {'键空间'}
                </button>
                <div data-ui-fc4a695f={''} className={'clock-head'}>
                  <Clock3 data-ui-fc4a695f={''} size={16} />
                  <strong data-ui-fc4a695f={''}>{'虚拟时钟'}</strong>
                  <span data-ui-fc4a695f={''} className={'push'} />
                  <button
                    data-ui-fc4a695f={''}
                    title={'重置示例'}
                    aria-label={'重置示例'}
                    className={'reset'}
                    onClick={($event: any) => {
                      show('重置示例')
                    }}
                  >
                    <RotateCcw data-ui-fc4a695f={''} size={14} />
                    <span data-ui-fc4a695f={''}>{'重置示例'}</span>
                  </button>
                </div>
                <div data-ui-fc4a695f={''} className={'dial'}>
                  <code data-ui-fc4a695f={''}>{deskUI.text(clockLabel(state.now))}</code>
                  <div data-ui-fc4a695f={''} aria-hidden={'true'} className={'ruler'}>
                    {deskUI.entries(ticks).map(([tick], $index1) => (
                      <i
                        data-ui-fc4a695f={''}
                        key={tick}
                        className={deskUI.classes({
                          major: tick % 5 === 0,
                          lit: tick <= (state.now % 60) / 2,
                        })}
                      />
                    ))}
                  </div>
                  <p data-ui-fc4a695f={''}>{'仅在手动推进时计时'}</p>
                </div>
                <div data-ui-fc4a695f={''} className={'steps'}>
                  {deskUI.entries([1, 10, 60]).map(([step], $index2) => (
                    <button
                      data-ui-fc4a695f={''}
                      key={step}
                      className={deskUI.classes('btn', {
                        primary: step === 10,
                        extra: step !== 10,
                      })}
                      onClick={($event: any) => {
                        move(step)
                      }}
                    >
                      {'+'}
                      {deskUI.text(step)}
                      {' 秒'}
                    </button>
                  ))}
                  <button
                    data-ui-fc4a695f={''}
                    aria-label={'推进虚拟时钟'}
                    title={'自定义秒数'}
                    className={'btn custom'}
                    onClick={($event: any) => {
                      show('推进虚拟时钟')
                    }}
                  >
                    <FastForward data-ui-fc4a695f={''} size={14} />
                  </button>
                </div>
                <div data-ui-fc4a695f={''} className={'practice'}>
                  <h3 data-ui-fc4a695f={''}>
                    {'过期实验'}
                    <span data-ui-fc4a695f={''}>
                      {deskUI.text(state.completed ? '2' : armed.value ? '1' : '0')}
                      {' / 2'}
                    </span>
                  </h3>
                  <div
                    data-ui-fc4a695f={''}
                    className={deskUI.classes('step', {
                      done: armed.value || state.completed,
                    })}
                  >
                    {armed.value || state.completed ? (
                      <CheckCircle2 data-ui-fc4a695f={''} size={17} />
                    ) : (
                      <b data-ui-fc4a695f={''}>{'1'}</b>
                    )}
                    {'设置键的有效期'}
                  </div>
                  <div
                    data-ui-fc4a695f={''}
                    className={deskUI.classes('step', {
                      done: state.completed,
                    })}
                  >
                    {state.completed ? (
                      <CheckCircle2 data-ui-fc4a695f={''} size={17} />
                    ) : (
                      <b data-ui-fc4a695f={''}>{'2'}</b>
                    )}
                    {'推进时间，等待键过期'}
                  </div>
                  <p data-ui-fc4a695f={''}>{deskUI.text(prompt.value)}</p>
                  {armed.value && !state.completed ? (
                    <button
                      data-ui-fc4a695f={''}
                      className={'link'}
                      onClick={($event: any) => {
                        select(armed.value[0], true)
                      }}
                    >
                      <span data-ui-fc4a695f={''}>{deskUI.text(armed.value[0])}</span>
                      <ArrowRight data-ui-fc4a695f={''} size={13} />
                    </button>
                  ) : null}
                </div>
                <button
                  data-ui-fc4a695f={''}
                  aria-label={'重置示例'}
                  className={'icon mobile-reset'}
                  onClick={($event: any) => {
                    show('重置示例')
                  }}
                >
                  <RotateCcw data-ui-fc4a695f={''} size={15} />
                </button>
              </aside>
            </div>
            <CommandConsole
              data-ui-fc4a695f={''}
              ref={deskUI.attach(terminal)}
              state={state}
              selected={selected.value}
              onExecuted={handleCommand}
            />
          </div>
          <EntryEditor data-ui-fc4a695f={''} ref={deskUI.attach(editor)} state={state} onSave={saved} />
          <dialog
            data-ui-fc4a695f={''}
            ref={deskUI.attach(modal)}
            aria-labelledby={'modal-label'}
            className={'prompt'}
            onClick={($event: any) => {
              if ($event.target === $event.currentTarget) {
                modal.value.close()
              }
            }}
          >
            <form
              data-ui-fc4a695f={''}
              onSubmit={($event: any) => {
                $event.preventDefault()
                deskUI.invoke(confirm, $event)
              }}
            >
              <div data-ui-fc4a695f={''} className={'title'}>
                <strong data-ui-fc4a695f={''} id={'modal-label'}>
                  {deskUI.text(task.value)}
                </strong>
                <span data-ui-fc4a695f={''} className={'push'} />
                <button
                  data-ui-fc4a695f={''}
                  type={'button'}
                  aria-label={'关闭'}
                  className={'icon'}
                  onClick={($event: any) => {
                    modal.value.close()
                  }}
                >
                  <X data-ui-fc4a695f={''} size={18} />
                </button>
              </div>
              {task.value === '删除键' ? (
                <p data-ui-fc4a695f={''}>
                  {'将删除 '}
                  <code data-ui-fc4a695f={''}>{deskUI.text(selected.value)}</code>
                  {' 及其全部内容，无法撤销。'}
                </p>
              ) : task.value === '重置示例' ? (
                <p data-ui-fc4a695f={''}>{'将恢复内置示例，清空本页修改、实验进度和命令记录。'}</p>
              ) : (
                <React.Fragment>
                  {task.value === '设置过期时间' ? (
                    <p data-ui-fc4a695f={''}>
                      {'到达设定时间后，'}
                      <code data-ui-fc4a695f={''}>{deskUI.text(selected.value)}</code>
                      {' 会自动从键空间移除。'}
                    </p>
                  ) : (
                    <p data-ui-fc4a695f={''}>{'推进后将清理所有到期的键。这个操作无法撤销。'}</p>
                  )}
                  <label data-ui-fc4a695f={''}>
                    {'秒数'}
                    <input
                      data-ui-fc4a695f={''}
                      value={duration.value ?? ''}
                      type={'number'}
                      required={true}
                      min={'1'}
                      max={maxTTL}
                      aria-label={'秒数'}
                      onChange={($event: any) => {
                        duration.value = deskUI.numberInput($event.target.value)
                      }}
                    />
                  </label>
                  <div data-ui-fc4a695f={''} className={'quick'}>
                    {deskUI.entries([10, 60, 300, 3600]).map(([n], $index3) => (
                      <button
                        data-ui-fc4a695f={''}
                        key={n}
                        type={'button'}
                        className={'btn'}
                        onClick={($event: any) => {
                          duration.value = n
                        }}
                      >
                        {deskUI.text(n)}
                        {' 秒'}
                      </button>
                    ))}
                  </div>
                </React.Fragment>
              )}
              {error.value ? (
                <p data-ui-fc4a695f={''} role={'alert'}>
                  {deskUI.text(error.value)}
                </p>
              ) : null}
              <div data-ui-fc4a695f={''} className={'actions'}>
                {task.value === '设置过期时间' && ttl.value > 0 ? (
                  <button data-ui-fc4a695f={''} type={'button'} onClick={permanent} className={'link'}>
                    {'移除有效期'}
                  </button>
                ) : null}
                <span data-ui-fc4a695f={''} className={'push'} />
                <button
                  data-ui-fc4a695f={''}
                  type={'button'}
                  className={'btn'}
                  onClick={($event: any) => {
                    modal.value.close()
                  }}
                >
                  {'取消'}
                </button>
                <button data-ui-fc4a695f={''} type={'submit'} className={'btn primary'}>
                  {deskUI.text(
                    {
                      删除键: '确认删除',
                      重置示例: '确认重置',
                      设置过期时间: '应用过期时间',
                      推进虚拟时钟: '确认推进',
                    }[task.value],
                  )}
                </button>
              </div>
            </form>
          </dialog>
          {actions.value ? (
            <div data-ui-fc4a695f={''} role={'status'} className={'notice'}>
              <Check data-ui-fc4a695f={''} size={15} />
              {deskUI.text(actions.value)}
            </div>
          ) : null}
        </div>
      </div>
    </>
  )
})
