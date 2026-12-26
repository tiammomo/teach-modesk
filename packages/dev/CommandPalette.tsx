import * as React from 'react'
import * as deskUI from '../web/state'
import { ArrowDown, ArrowUp, Check, CornerDownLeft, PanelsTopLeft, Search, X } from 'lucide-react'
import './CommandPalette.module-view.css'

export default deskUI.view('CommandPalette', ($input, $send) => {
  const props = $input
  const dialog = deskUI.cell(null)
  const shown = deskUI.cell(false)
  const input = deskUI.cell(null)
  const query = deskUI.cell('')
  const position = deskUI.cell(0)
  const results = deskUI.derive(() => {
    const keywords = query.value.toLowerCase().trim().split(/\s+/)
    const tabs = props.tabs.map((t) => ({
      icon: PanelsTopLeft,
      ...t,
      id: 'tab-' + t.id,
      group: '已打开的标签',
    }))
    return [...tabs, ...props.commands].filter((item) => {
      const text = [item.label, item.group, item.alias, item.id].join(' ').toLowerCase()
      return !item.disabled && keywords.every((term) => text.includes(term))
    })
  })
  deskUI.track(query, () => {
    position.value = 0
  })
  deskUI.track(results, (list) => {
    if (position.value >= list.length) position.value = 0
  })
  async function open() {
    query.value = ''
    position.value = 0
    shown.value = true
    await deskUI.afterPaint()
    if (!dialog.value.open) dialog.value.showModal()
    input.value.focus()
    dialog.value.querySelector('.results').scrollTop = 0
  }
  async function move(step) {
    const n = results.value.length
    if (!n) return
    position.value = (position.value + n + step) % n
    await deskUI.afterPaint()
    dialog.value.querySelector('[aria-selected="true"]')?.scrollIntoView({
      block: 'nearest',
    })
  }
  function choose(item) {
    if (!item) return
    dialog.value.close()
    item.run()
  }
  function keys(e) {
    if (e.isComposing) return
    if (e.key === 'ArrowDown') move(1)
    else if (e.key === 'ArrowUp') move(-1)
    else if (e.key === 'Enter') choose(results.value[position.value])
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  deskUI.publish({
    open,
  })
  return () => (
    <>
      <dialog
        {...deskUI.attributeProps($input)}
        data-ui-a169a021={''}
        ref={deskUI.attach(dialog)}
        aria-label={'命令面板'}
        className={'palette'}
        onClick={($event: any) => {
          if ($event.target === $event.currentTarget) {
            dialog.value.close()
          }
        }}
        onClose={($event: any) => {
          shown.value = false
        }}
      >
        {shown.value ? (
          <React.Fragment>
            <div data-ui-a169a021={''} className={'palette-head'}>
              <Search data-ui-a169a021={''} size={19} className={'muted'} />
              <input
                data-ui-a169a021={''}
                ref={deskUI.attach(input)}
                value={query.value ?? ''}
                type={'text'}
                autoComplete={'off'}
                spellCheck={'false'}
                autoFocus={true}
                aria-label={'搜索操作和标签'}
                placeholder={'搜索操作和标签…'}
                role={'combobox'}
                aria-expanded={'true'}
                aria-autocomplete={'list'}
                aria-controls={'command-list'}
                aria-activedescendant={results.value.length ? 'choice-' + position.value : undefined}
                onKeyDown={keys}
                onChange={($event: any) => {
                  query.value = $event.target.value
                }}
              />
              <button
                data-ui-a169a021={''}
                aria-label={'关闭命令面板'}
                className={'icon-btn'}
                onClick={($event: any) => {
                  dialog.value.close()
                }}
              >
                <X data-ui-a169a021={''} size={16} />
              </button>
            </div>
            <div
              data-ui-a169a021={''}
              id={'command-list'}
              role={'listbox'}
              aria-label={'操作和标签'}
              className={'results'}
            >
              {deskUI.entries(results.value).map(([item, i], $index0) => (
                <React.Fragment key={item.id}>
                  {item.group !== results.value[i - 1]?.group ? (
                    <h4 data-ui-a169a021={''} role={'presentation'}>
                      {deskUI.text(item.group)}
                    </h4>
                  ) : null}
                  <button
                    data-ui-a169a021={''}
                    id={'choice-' + i}
                    role={'option'}
                    type={'button'}
                    tabIndex={-1}
                    aria-selected={i === position.value}
                    onPointerMove={($event: any) => {
                      position.value = i
                    }}
                    onMouseDown={($event: any) => {
                      $event.preventDefault()
                    }}
                    onClick={($event: any) => {
                      choose(item)
                    }}
                  >
                    <deskUI.Dynamic data-ui-a169a021={''} as={item.icon} size={16} />
                    <span data-ui-a169a021={''} className={'truncate'}>
                      {deskUI.text(item.label)}
                    </span>
                    <span data-ui-a169a021={''} className={'spacer'} />
                    {item.active ? (
                      <small data-ui-a169a021={''}>
                        <Check data-ui-a169a021={''} size={13} />
                        {'当前'}
                      </small>
                    ) : null}
                    {item.shortcut ? (
                      <kbd data-ui-a169a021={''}>{deskUI.text(item.shortcut)}</kbd>
                    ) : i === position.value ? (
                      <CornerDownLeft data-ui-a169a021={''} size={14} />
                    ) : null}
                  </button>
                </React.Fragment>
              ))}
              {!results.value.length ? (
                <p data-ui-a169a021={''} role={'status'}>
                  {'没有匹配的操作或标签'}
                </p>
              ) : null}
            </div>
            <footer data-ui-a169a021={''}>
              <span data-ui-a169a021={''}>
                <ArrowUp data-ui-a169a021={''} size={12} />
                <ArrowDown data-ui-a169a021={''} size={12} />
                {'选择'}
              </span>
              <span data-ui-a169a021={''}>
                <CornerDownLeft data-ui-a169a021={''} size={12} />
                {'确认'}
              </span>
              <span data-ui-a169a021={''}>{'Esc 关闭'}</span>
            </footer>
          </React.Fragment>
        ) : null}
      </dialog>
    </>
  )
})
