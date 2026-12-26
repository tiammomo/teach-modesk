import * as React from 'react'
import * as deskUI from '../classroom/desk/state'
import { Plus, Trash2, X } from 'lucide-react'
import { maxItems, types, writeValue } from './model.mjs'
import './EntryEditor.module-view.css'

export default deskUI.view('EntryEditor', ($input, $send) => {
  const props = $input
  const emit = $send
  const modal = deskUI.cell()
  const title = deskUI.cell('')
  const editing = deskUI.cell(false)
  const name = deskUI.cell('')
  const type = deskUI.cell('string')
  const raw = deskUI.cell('')
  const sets = deskUI.cell({})
  const fields = deskUI.cell()
  const error = deskUI.cell('')
  const baseline = deskUI.cell('')
  const snapshot = () => JSON.stringify([name.value, type.value, raw.value, sets.value])
  async function open(key) {
    const entry = props.state.keys.get(key)
    editing.value = !!entry
    title.value = entry ? '编辑键值' : '新建键'
    error.value = ''
    name.value = key ?? ''
    type.value = entry?.type ?? 'string'
    raw.value = type.value === 'string' && entry ? entry.value : ''
    sets.value = {
      hash: [['', '']],
      list: [''],
      set: [''],
    }
    if (entry && type.value !== 'string')
      sets.value[type.value] = entry.value.map((v) => (Array.isArray(v) ? [...v] : v))
    baseline.value = snapshot()
    await deskUI.afterPaint()
    modal.value.showModal()
    modal.value.querySelector('input:enabled, textarea')?.focus()
  }
  function cancel() {
    if (snapshot() === baseline.value || window.confirm('放弃这次未保存的编辑吗？')) modal.value.close()
  }
  async function append() {
    sets.value[type.value].push(type.value === 'hash' ? ['', ''] : '')
    await deskUI.afterPaint()
    fields.value.lastElementChild.querySelector('textarea,input').focus()
  }
  function save() {
    if (!editing.value && !name.value.trim()) {
      error.value = '请输入键名。'
      return
    }
    const value = type.value === 'string' ? raw.value : sets.value[type.value]
    try {
      writeValue(props.state, name.value, type.value, value, {
        createOnly: !editing.value,
      })
      modal.value.close()
      emit('save', name.value, editing.value)
    } catch (e) {
      error.value = e.message
    }
  }
  deskUI.track(type, () => {
    error.value = ''
  })
  deskUI.publish({
    open,
  })
  return () => (
    <>
      <dialog
        {...deskUI.attributeProps($input)}
        data-ui-2438a989={''}
        ref={deskUI.attach(modal)}
        aria-labelledby={'edit-title'}
        onCancel={($event: any) => {
          $event.preventDefault()
          deskUI.invoke(cancel, $event)
        }}
      >
        <form
          data-ui-2438a989={''}
          onSubmit={($event: any) => {
            $event.preventDefault()
            deskUI.invoke(save, $event)
          }}
        >
          <header data-ui-2438a989={''}>
            <strong data-ui-2438a989={''} id={'edit-title'}>
              {deskUI.text(title.value)}
            </strong>
            <button data-ui-2438a989={''} type={'button'} aria-label={'关闭编辑'} onClick={cancel}>
              <X data-ui-2438a989={''} size={18} />
            </button>
          </header>
          <div data-ui-2438a989={''} className={'contents'}>
            <label data-ui-2438a989={''}>
              {'键名'}
              <input
                data-ui-2438a989={''}
                value={name.value ?? ''}
                disabled={editing.value}
                aria-label={'键名'}
                autoComplete={'off'}
                placeholder={'如 product:101'}
                maxLength={128}
                onChange={($event: any) => {
                  name.value = $event.target.value
                }}
              />
            </label>
            <div data-ui-2438a989={''} role={'group'} aria-label={'数据类型'} className={'group'}>
              {deskUI.entries(types).map(([kind], $index0) => (
                <button
                  data-ui-2438a989={''}
                  key={kind}
                  type={'button'}
                  aria-pressed={type.value === kind}
                  disabled={editing.value}
                  onClick={($event: any) => {
                    type.value = kind
                  }}
                >
                  {deskUI.text(kind)}
                </button>
              ))}
            </div>
            {type.value === 'string' ? (
              <label data-ui-2438a989={''}>
                {'字符串值'}
                <textarea
                  data-ui-2438a989={''}
                  value={raw.value ?? ''}
                  aria-label={'字符串值'}
                  rows={5}
                  placeholder={'输入值，可留空'}
                  spellCheck={'false'}
                  onChange={($event: any) => {
                    raw.value = $event.target.value
                  }}
                />
              </label>
            ) : (
              <React.Fragment>
                <div data-ui-2438a989={''} className={'caption'}>
                  {deskUI.text(
                    type.value === 'hash'
                      ? '字段与值'
                      : type.value === 'list'
                        ? '列表元素，按行确定顺序'
                        : '集合成员，不能重复',
                  )}
                </div>
                <div data-ui-2438a989={''} ref={deskUI.attach(fields)}>
                  {deskUI.entries(sets.value[type.value]).map(([item, i], $index1) => (
                    <div data-ui-2438a989={''} key={i} className={'record'}>
                      {type.value === 'hash' ? (
                        <input
                          data-ui-2438a989={''}
                          value={item[0] ?? ''}
                          aria-label={'字段名 ' + (i + 1)}
                          placeholder={'字段名'}
                          autoComplete={'off'}
                          onChange={($event: any) => {
                            item[0] = $event.target.value
                          }}
                        />
                      ) : (
                        <span data-ui-2438a989={''}>{deskUI.text(i)}</span>
                      )}
                      {type.value === 'hash' ? (
                        <textarea
                          data-ui-2438a989={''}
                          value={item[1] ?? ''}
                          rows={1}
                          aria-label={'字段值 ' + (i + 1)}
                          placeholder={'字段值'}
                          onChange={($event: any) => {
                            item[1] = $event.target.value
                          }}
                        />
                      ) : (
                        <textarea
                          data-ui-2438a989={''}
                          value={sets.value[type.value][i] ?? ''}
                          rows={1}
                          aria-label={'元素 ' + (i + 1)}
                          placeholder={'元素'}
                          onChange={($event: any) => {
                            sets.value[type.value][i] = $event.target.value
                          }}
                        />
                      )}
                      <button
                        data-ui-2438a989={''}
                        type={'button'}
                        aria-label={'移除第 ' + (i + 1) + ' 行'}
                        disabled={sets.value[type.value].length === 1}
                        onClick={($event: any) => {
                          sets.value[type.value].splice(i, 1)
                        }}
                      >
                        <Trash2 data-ui-2438a989={''} size={14} />
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  data-ui-2438a989={''}
                  type={'button'}
                  disabled={sets.value[type.value].length >= maxItems}
                  onClick={append}
                  className={'append'}
                >
                  <Plus data-ui-2438a989={''} size={14} />
                  {'添加一行'}
                </button>
              </React.Fragment>
            )}
          </div>
          {error.value ? (
            <p data-ui-2438a989={''} role={'alert'}>
              {deskUI.text(error.value)}
            </p>
          ) : null}
          <footer data-ui-2438a989={''}>
            <small data-ui-2438a989={''}>
              {deskUI.text(editing.value ? '保留现有过期时间' : '创建后可设置过期时间')}
            </small>
            <button data-ui-2438a989={''} type={'button'} onClick={cancel}>
              {'取消'}
            </button>
            <button data-ui-2438a989={''} type={'submit'} className={'commit'}>
              {deskUI.text(editing.value ? '保存修改' : '创建键')}
            </button>
          </footer>
        </form>
      </dialog>
    </>
  )
})
