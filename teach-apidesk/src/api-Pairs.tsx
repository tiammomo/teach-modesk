import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { Trash2, Eye, EyeOff } from 'lucide-react'
import { field, sensitiveName } from './api-model.mjs'

export default deskUI.view(
  'api-Pairs',
  ($input, $send) => {
    const props = $input
    const revealed = deskUI.cell(-1)
    const emit = $send
    function edit(index, key, value) {
      if (!props.rows[index]) props.rows.push(field())
      if (key === 'key') revealed.value = -1
      props.rows[index][key] = value
      emit('edit')
    }
    function remove(index) {
      revealed.value = -1
      props.rows.splice(index, 1)
      emit('edit')
    }
    return () => (
      <>
        <div
          {...deskUI.attributeProps($input)}
          className={deskUI.classes('api-pairs', {
            notes: $input.notes,
            masked: $input.masked,
          })}
        >
          <div className={'pair-head'}>
            <span />
            <span>
              {deskUI.text($input.title)}
              {'名'}
            </span>
            <span>
              {deskUI.text($input.title)}
              {'值'}
            </span>
            {$input.notes ? <span>{'说明'}</span> : null}
            {$input.masked ? <span /> : null}
            <span />
          </div>
          {deskUI.entries([...$input.rows, field()]).map(([item, i], $index0) => (
            <div
              key={i}
              className={deskUI.classes('pair-row', {
                disabled: !item.enabled,
                draft: i === $input.rows.length,
              })}
            >
              <label>
                {i < $input.rows.length ? (
                  <input
                    type={'checkbox'}
                    checked={item.enabled}
                    aria-label={'启用' + $input.title + (i + 1)}
                    onChange={($event: any) => {
                      edit(i, 'enabled', $event.target.checked)
                    }}
                  />
                ) : (
                  <span>{'+'}</span>
                )}
              </label>
              <input
                aria-label={$input.title + '名' + (i + 1)}
                placeholder={i === $input.rows.length ? '添加' + $input.title : '名称'}
                value={item.key}
                spellCheck={'false'}
                onChange={($event: any) => {
                  edit(i, 'key', $event.target.value)
                }}
              />
              <input
                type={($input.masked ? revealed.value !== i : sensitiveName(item.key)) ? 'password' : 'text'}
                autoComplete={'off'}
                aria-label={$input.title + '值' + (i + 1)}
                placeholder={'值'}
                value={item.value}
                spellCheck={'false'}
                onChange={($event: any) => {
                  edit(i, 'value', $event.target.value)
                }}
              />
              {$input.notes ? (
                <input
                  aria-label={'说明' + (i + 1)}
                  placeholder={'可选'}
                  value={item.note}
                  onChange={($event: any) => {
                    edit(i, 'note', $event.target.value)
                  }}
                />
              ) : null}
              {$input.masked && i < $input.rows.length ? (
                <button
                  type={'button'}
                  aria-label={
                    (revealed.value === i ? '隐藏' : '显示') + '第' + (i + 1) + '个' + $input.title + '值'
                  }
                  title={revealed.value === i ? '隐藏变量值' : '显示变量值'}
                  aria-pressed={revealed.value === i}
                  className={'icon-btn api-reveal'}
                  onClick={($event: any) => {
                    revealed.value = revealed.value === i ? -1 : i
                  }}
                >
                  <deskUI.Dynamic as={revealed.value === i ? EyeOff : Eye} size={14} />
                </button>
              ) : null}
              {i < $input.rows.length ? (
                <button
                  title={'删除' + $input.title}
                  type={'button'}
                  className={'icon-btn'}
                  onClick={($event: any) => {
                    remove(i)
                  }}
                >
                  <Trash2 size={14} />
                </button>
              ) : null}
            </div>
          ))}
        </div>
      </>
    )
  },
  () => ({ notes: false, masked: false }),
)
