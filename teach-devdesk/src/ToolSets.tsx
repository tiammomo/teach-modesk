import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { PanelsTopLeft, X, ArrowRight, Plus, Trash2, Eraser } from 'lucide-react'
import { builtins, knownSets, loadList } from './tool-sets.mjs'
import { tools } from './catalog.js'
import './ToolSets.module-view.css'

export default deskUI.view('ToolSets', ($input, $send) => {
  const props = $input
  const emit = $send
  const storage = 'DevDesk.sets.v1'
  const groups = deskUI.cell(loadList(storage, knownSets))
  const labels = Object.fromEntries(tools.map((t) => [t.id, t.label]))
  const modal = deskUI.cell(null)
  const name = deskUI.cell('')
  const confirm = deskUI.cell('')
  const notice = deskUI.cell('')
  const error = deskUI.cell('')
  function sync(event) {
    if (event.key === storage || event.key === null) {
      groups.value = loadList(storage, knownSets)
      confirm.value = ''
      notice.value = ''
    }
  }
  deskUI.mountEffect(() => window.addEventListener('storage', sync))
  deskUI.cleanupEffect(() => window.removeEventListener('storage', sync))
  function open() {
    confirm.value = name.value = notice.value = error.value = ''
    modal.value.showModal()
  }
  function select(group) {
    emit('select', group)
    modal.value.close()
  }
  function save(next) {
    error.value = notice.value = ''
    try {
      localStorage.setItem(storage, JSON.stringify(next))
    } catch {
      error.value = '无法保存到本机，本次修改只在本页生效。'
    }
    groups.value = next
    confirm.value = ''
  }
  function create() {
    const title = name.value.trim()
    if (!title) return
    if ([...builtins, ...groups.value].some((g) => g.name === title)) {
      notice.value = ''
      error.value = '名称已存在，请换一个名称。'
      return
    }
    if (groups.value.length >= 12) return
    save([
      {
        name: title,
        tabs: [...props.tabs],
        active: props.active,
      },
      ...groups.value,
    ])
    name.value = ''
    if (!error.value) notice.value = '已保存「' + title + '」'
  }
  function forget(group) {
    if (confirm.value !== group.name) {
      confirm.value = group.name
      return
    }
    save(groups.value.filter((g) => g.name !== group.name))
  }
  function reset() {
    if (confirm.value !== true) {
      confirm.value = true
      deskUI.afterPaint(() =>
        modal.value.querySelector('.caution')?.scrollIntoView({
          block: 'nearest',
        }),
      )
      return
    }
    emit('reset')
    modal.value.close()
  }
  deskUI.publish({
    open,
  })
  return () => (
    <>
      <dialog
        {...deskUI.attributeProps($input)}
        data-ui-83d2258a={''}
        ref={deskUI.attach(modal)}
        aria-labelledby={'toolsets'}
        className={'groups'}
        onClick={($event: any) => {
          if ($event.target === $event.currentTarget) {
            modal.value.close()
          }
        }}
      >
        <header data-ui-83d2258a={''}>
          <PanelsTopLeft data-ui-83d2258a={''} size={19} />
          <h2 data-ui-83d2258a={''} id={'toolsets'}>
            {'工具组'}
          </h2>
          <div data-ui-83d2258a={''} className={'spacer'} />
          <button
            data-ui-83d2258a={''}
            aria-label={'关闭工具组'}
            className={'icon-btn'}
            onClick={($event: any) => {
              modal.value.close()
            }}
          >
            <X data-ui-83d2258a={''} size={17} />
          </button>
        </header>
        <div data-ui-83d2258a={''} className={'body'}>
          <p data-ui-83d2258a={''}>{'点选一组切换标签。其他标签会隐藏，草稿仍在本页。'}</p>
          <div data-ui-83d2258a={''} className={'examples'}>
            {deskUI.entries(builtins).map(([group], $index0) => (
              <button
                data-ui-83d2258a={''}
                key={group.name}
                onClick={($event: any) => {
                  select(group)
                }}
              >
                <strong data-ui-83d2258a={''}>
                  {deskUI.text(group.name)}
                  <ArrowRight data-ui-83d2258a={''} size={14} />
                </strong>
                <span data-ui-83d2258a={''}>
                  {deskUI.text(group.tabs.map((id) => labels[id]).join(' · '))}
                </span>
              </button>
            ))}
          </div>
          <h3 data-ui-83d2258a={''}>
            {'我的工具组 '}
            <small data-ui-83d2258a={''}>
              {deskUI.text(groups.value.length)}
              {' / 12'}
            </small>
          </h3>
          <form
            data-ui-83d2258a={''}
            onSubmit={($event: any) => {
              $event.preventDefault()
              deskUI.invoke(create, $event)
            }}
          >
            <input
              data-ui-83d2258a={''}
              value={name.value ?? ''}
              aria-label={'工具组名称'}
              autoComplete={'off'}
              maxLength={24}
              placeholder={'输入名称，如「订单核对」'}
              className={'input'}
              onChange={($event: any) => {
                name.value = $event.target.value
              }}
            />
            <button
              data-ui-83d2258a={''}
              disabled={!name.value.trim() || groups.value.length >= 12}
              className={'btn primary'}
            >
              <Plus data-ui-83d2258a={''} size={15} />
              {'保存当前 '}
              {deskUI.text($input.tabs.length)}
              {' 个标签'}
            </button>
          </form>
          <p data-ui-83d2258a={''}>{'仅在本机记录组名、标签顺序和选中项。请勿在名称里填写敏感信息。'}</p>
          {error.value ? (
            <p data-ui-83d2258a={''} role={'alert'} className={'caution'}>
              {deskUI.text(error.value)}
            </p>
          ) : null}
          {notice.value ? (
            <p data-ui-83d2258a={''} role={'status'} className={'ok'}>
              {deskUI.text(notice.value)}
            </p>
          ) : null}
          {deskUI.entries(groups.value).map(([group], $index1) => (
            <div data-ui-83d2258a={''} key={group.name} className={'row'}>
              <button
                data-ui-83d2258a={''}
                className={'saved'}
                onClick={($event: any) => {
                  select(group)
                }}
              >
                <strong data-ui-83d2258a={''}>{deskUI.text(group.name)}</strong>
                <span data-ui-83d2258a={''}>
                  {deskUI.text(group.tabs.map((id) => labels[id]).join(' · '))}
                </span>
              </button>
              {confirm.value === group.name ? (
                <button
                  data-ui-83d2258a={''}
                  className={'btn sm'}
                  onClick={($event: any) => {
                    confirm.value = ''
                  }}
                >
                  {'取消'}
                </button>
              ) : null}
              <button
                data-ui-83d2258a={''}
                aria-label={(confirm.value === group.name ? '确认删除' : '删除') + group.name}
                className={'btn sm ghost'}
                onClick={($event: any) => {
                  forget(group)
                }}
              >
                {confirm.value === group.name ? (
                  <React.Fragment>{'确认删除'}</React.Fragment>
                ) : (
                  <Trash2 data-ui-83d2258a={''} size={15} />
                )}
              </button>
            </div>
          ))}
          <footer data-ui-83d2258a={''}>
            {confirm.value === true ? (
              <button
                data-ui-83d2258a={''}
                className={'btn sm'}
                onClick={($event: any) => {
                  confirm.value = ''
                }}
              >
                {'取消'}
              </button>
            ) : null}
            <button data-ui-83d2258a={''} onClick={reset} className={'btn sm ghost'}>
              <Eraser data-ui-83d2258a={''} size={14} />
              {deskUI.text(confirm.value === true ? '确认清空草稿' : '清空本页草稿')}
            </button>
          </footer>
          {confirm.value === true ? (
            <p data-ui-83d2258a={''} role={'alert'} className={'caution'}>
              {'清空全部已打开和隐藏工具的本页草稿，恢复初始状态。此操作无法撤销，收藏和工具组保留。'}
            </p>
          ) : null}
        </div>
      </dialog>
    </>
  )
})
