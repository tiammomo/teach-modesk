import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import {
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ChevronUp,
  Copy,
  FoldVertical,
  UnfoldVertical,
  RotateCcw,
  CircleAlert,
  Search,
} from 'lucide-react'
import SourcePanel from './SourcePanel.tsx'
import { order } from './inspect-sample.js'
import { copyText, useInspection } from './inspection.js'
import { pathOf, resolvePath } from './json-path.mjs'
import './JsonTreeTool.module-view.css'

export default deskUI.view('JsonTreeTool', ($input, $send) => {
  const source = deskUI.cell(order)
  const { result: rows, error, pending } = useInspection('tree', source)
  const style = deskUI.cell('dot')
  const path = deskUI.cell('$')
  const pathError = deskUI.cell('')
  const query = deskUI.cell('')
  const current = deskUI.cell(0)
  const expanded = deskUI.cell(new Set())
  const page = deskUI.cell(0)
  const list = deskUI.cell()
  const size = 100
  const selected = deskUI.derive(() => rows.value?.[current.value])
  const selectedPath = deskUI.derive(() =>
    selected.value ? pathOf(rows.value, current.value, style.value) : '',
  )
  const selectedValue = deskUI.derive(() => {
    if (pending.value || !selected.value) return ''
    const { offset, length } = selected.value
    return source.value.slice(offset, offset + length)
  })
  const available = deskUI.derive(() => !!rows.value && !pending.value)
  const matches = deskUI.derive(() => {
    const q = query.value.toLowerCase().trim()
    if (!q || !rows.value) return []
    return rows.value
      .filter((item) => item.key.toLowerCase().includes(q) || item.value?.toLowerCase().includes(q))
      .map((item) => item.id)
  })
  const visible = deskUI.derive(() => {
    const found = []
    function visit(id) {
      const item = rows.value[id]
      found.push(item)
      if (expanded.value.has(id)) item.children.forEach(visit)
    }
    if (rows.value) visit(0)
    return found
  })
  const entries = deskUI.derive(() => visible.value.slice(page.value * size, (page.value + 1) * size))
  const pages = deskUI.derive(() => Math.ceil(visible.value.length / size))
  const matchPos = deskUI.derive(() => matches.value.indexOf(current.value))
  function name(item) {
    if (item.parent === null) return '$'
    if (rows.value[item.parent].type === 'array') return '[' + item.key + ']'
    return item.key === '' || /[\n\t\r]/.test(item.key) ? JSON.stringify(item.key) : item.key
  }
  function summary(item) {
    if (item.type === 'object') return '{ ' + item.children.length + ' }'
    if (item.type === 'array') return '[ ' + item.children.length + ' ]'
    const truncated = item.value.length > 130
    const text = item.value.slice(0, 130) + (truncated ? '…' : '')
    return item.type === 'string' ? JSON.stringify(text) : text
  }
  function select(id, scroll = false) {
    if (!rows.value) return
    current.value = id
    pathError.value = ''
    path.value = selectedPath.value
    if (!scroll) return
    for (let parent = rows.value[id].parent; parent !== null; parent = rows.value[parent].parent) {
      expanded.value.add(parent)
    }
    page.value = Math.floor(visible.value.findIndex((row) => row.id === id) / size)
    deskUI.afterPaint(() => {
      const row = list.value?.querySelector('[aria-pressed="true"]')
      if (row) list.value.scrollTop = row.offsetTop - list.value.clientHeight / 2 + 17
    })
  }
  function toggle(item) {
    if (expanded.value.has(item.id)) expanded.value.delete(item.id)
    else expanded.value.add(item.id)
    select(item.id)
  }
  function jump() {
    try {
      select(resolvePath(rows.value, path.value), true)
    } catch (e) {
      pathError.value = e.message
    }
  }
  function nextHit(by = 1) {
    if (!matches.value.length) return
    const pos = matchPos.value < 0 ? 0 : (matchPos.value + by + matches.value.length) % matches.value.length
    select(matches.value[pos], true)
  }
  function unfold(all) {
    expanded.value = all
      ? new Set(rows.value.filter((r) => r.children.length).map((r) => r.id))
      : new Set([0])
    select(all ? current.value : 0, true)
  }
  function navigate(delta) {
    page.value += delta
    select(entries.value[0].id)
    list.value.scrollTop = 0
  }
  deskUI.track(style, () => {
    path.value = selectedPath.value
    pathError.value = ''
  })
  deskUI.track(matches, (ids) => {
    if (ids.length) select(ids[0], true)
  })
  deskUI.track(rows, (items, previous) => {
    if (!items) return
    expanded.value = new Set(items.filter((row) => row.depth < 2).map((row) => row.id))
    page.value = 0
    let id = 0
    if (previous?.[current.value]) {
      try {
        id = resolvePath(items, pathOf(previous, current.value))
      } catch {
        /* The previous node no longer exists. */
      }
    } else if (source.value === order) id = resolvePath(items, '/event_id')
    select(matches.value[0] ?? id, true)
  })
  function reset() {
    query.value = ''
    style.value = 'dot'
    source.value = order
    if (available.value && rows.value[2]?.key === 'event_id') {
      expanded.value = new Set(rows.value.filter((row) => row.depth < 2).map((row) => row.id))
      select(2, true)
    }
  }
  return () => (
    <>
      <section
        {...deskUI.attributeProps($input)}
        data-ui-8d89ff67={''}
        aria-label={'JSON 树浏览'}
        className={'dev-tool json-explorer'}
      >
        <div data-ui-8d89ff67={''} className={'dev-bar'}>
          <div data-ui-8d89ff67={''} className={'find-row'}>
            <Search data-ui-8d89ff67={''} size={15} />
            <input
              data-ui-8d89ff67={''}
              value={query.value ?? ''}
              type={'search'}
              placeholder={'搜索键或值'}
              aria-label={'搜索键或值'}
              onChange={($event: any) => {
                query.value = $event.target.value
              }}
              onKeyDown={($event: any) => {
                if ($event.key === 'Enter') {
                  nextHit()
                }
              }}
            />
            {query.value ? (
              <span data-ui-8d89ff67={''} aria-live={'polite'}>
                {deskUI.text(matchPos.value + 1)}
                {' / '}
                {deskUI.text(matches.value.length)}
              </span>
            ) : null}
            <button
              data-ui-8d89ff67={''}
              aria-label={'上一个匹配'}
              title={'上一个匹配'}
              disabled={!matches.value.length}
              className={'icon-btn'}
              onClick={($event: any) => {
                nextHit(-1)
              }}
            >
              <ChevronUp data-ui-8d89ff67={''} size={15} />
            </button>
            <button
              data-ui-8d89ff67={''}
              aria-label={'下一个匹配'}
              title={'下一个匹配'}
              disabled={!matches.value.length}
              className={'icon-btn'}
              onClick={($event: any) => {
                nextHit()
              }}
            >
              <ChevronDown data-ui-8d89ff67={''} size={15} />
            </button>
          </div>
          <div data-ui-8d89ff67={''} className={'spacer'} />
          <button data-ui-8d89ff67={''} onClick={reset} className={'btn ghost'}>
            <RotateCcw data-ui-8d89ff67={''} size={14} />
            {'示例'}
          </button>
          <button
            data-ui-8d89ff67={''}
            disabled={!available.value}
            className={'btn'}
            onClick={($event: any) => {
              copyText(selectedPath.value, '已复制选中节点路径')
            }}
          >
            <Copy data-ui-8d89ff67={''} size={15} />
            {'复制路径'}
          </button>
          <button
            data-ui-8d89ff67={''}
            disabled={!available.value}
            title={'复制 JSON 原文，字符串包含引号'}
            className={'btn primary'}
            onClick={($event: any) => {
              copyText(selectedValue.value, '已复制选中的 JSON 值')
            }}
          >
            <Copy data-ui-8d89ff67={''} size={15} />
            {'复制值'}
          </button>
        </div>
        <div data-ui-8d89ff67={''} className={'dev-grid'}>
          <SourcePanel
            data-ui-8d89ff67={''}
            modelValue={source.value}
            onUpdateModelValue={($value: any) => {
              source.value = $value
            }}
          />
          <section data-ui-8d89ff67={''} aria-busy={deskUI.read(pending)} className={'dev-pane'}>
            <div data-ui-8d89ff67={''} className={'dev-title'}>
              <h2 data-ui-8d89ff67={''}>{'节点'}</h2>
              {available.value ? (
                <span data-ui-8d89ff67={''} className={'muted'}>
                  {deskUI.text(deskUI.read(rows).length)}
                </span>
              ) : null}
              <div data-ui-8d89ff67={''} className={'spacer'} />
              <button
                data-ui-8d89ff67={''}
                disabled={!available.value}
                className={'btn sm ghost'}
                onClick={($event: any) => {
                  unfold(true)
                }}
              >
                <UnfoldVertical data-ui-8d89ff67={''} size={14} />
                {'展开全部'}
              </button>
              <button
                data-ui-8d89ff67={''}
                disabled={!available.value}
                className={'btn sm ghost'}
                onClick={($event: any) => {
                  unfold(false)
                }}
              >
                <FoldVertical data-ui-8d89ff67={''} size={14} />
                {'收起'}
              </button>
            </div>
            {deskUI.read(error) ? (
              <div data-ui-8d89ff67={''} role={'alert'} className={'dev-error'}>
                <CircleAlert data-ui-8d89ff67={''} size={17} />
                {deskUI.text(deskUI.read(error))}
              </div>
            ) : selected.value ? (
              <React.Fragment>
                <form
                  data-ui-8d89ff67={''}
                  className={'lookup'}
                  onSubmit={($event: any) => {
                    $event.preventDefault()
                    deskUI.invoke(jump, $event)
                  }}
                >
                  <select
                    data-ui-8d89ff67={''}
                    value={style.value ?? ''}
                    aria-label={'复制路径格式'}
                    className={'input'}
                    onChange={($event: any) => {
                      style.value = $event.target.value
                    }}
                  >
                    <option data-ui-8d89ff67={''} value={'dot'}>
                      {'点路径'}
                    </option>
                    <option data-ui-8d89ff67={''} value={'pointer'}>
                      {'Pointer'}
                    </option>
                  </select>
                  <input
                    data-ui-8d89ff67={''}
                    aria-label={'查询路径'}
                    placeholder={style.value === 'dot' ? '$.items[0].price' : '/items/0/price'}
                    value={path.value ?? ''}
                    autoComplete={'off'}
                    spellCheck={'false'}
                    className={'mono input'}
                    onChange={($event: any) => {
                      deskUI.invoke(($event: any) => {
                        path.value = $event.target.value
                      }, $event)
                      deskUI.invoke(($event: any) => {
                        pathError.value = ''
                      }, $event)
                    }}
                  />
                  <button data-ui-8d89ff67={''} disabled={!available.value} className={'btn'}>
                    {'查询'}
                  </button>
                </form>
                {pathError.value ? (
                  <p data-ui-8d89ff67={''} role={'alert'} className={'path-error'}>
                    {deskUI.text(pathError.value)}
                  </p>
                ) : null}
                <div
                  data-ui-8d89ff67={''}
                  ref={deskUI.attach(list)}
                  aria-label={'JSON 节点列表'}
                  className={'nodes'}
                >
                  {deskUI.entries(entries.value).map(([item], $index0) => (
                    <div
                      data-ui-8d89ff67={''}
                      key={item.id}
                      className={deskUI.classes('node', {
                        chosen: item.id === current.value,
                      })}
                      style={deskUI.styles({
                        paddingLeft: Math.min(item.depth, 10) * 14 + 6 + 'px',
                      })}
                    >
                      {item.children.length ? (
                        <button
                          data-ui-8d89ff67={''}
                          aria-label={'折叠开关 ' + name(item)}
                          aria-expanded={expanded.value.has(item.id)}
                          className={'icon-btn'}
                          onClick={($event: any) => {
                            toggle(item)
                          }}
                        >
                          <deskUI.Dynamic
                            data-ui-8d89ff67={''}
                            as={expanded.value.has(item.id) ? ChevronDown : ChevronRight}
                            size={14}
                          />
                        </button>
                      ) : (
                        <span data-ui-8d89ff67={''} className={'node-pad'} />
                      )}
                      <button
                        data-ui-8d89ff67={''}
                        aria-pressed={item.id === current.value}
                        className={'node-content mono'}
                        onClick={($event: any) => {
                          select(item.id)
                        }}
                        onDoubleClick={($event: any) => {
                          item.children.length && toggle(item)
                        }}
                      >
                        <span data-ui-8d89ff67={''} className={'node-key truncate'}>
                          {deskUI.text(name(item))}
                        </span>
                        <span
                          data-ui-8d89ff67={''}
                          className={deskUI.classes('truncate', 'kind-' + item.type)}
                        >
                          {deskUI.text(summary(item))}
                        </span>
                      </button>
                    </div>
                  ))}
                </div>
                {pages.value > 1 ? (
                  <div data-ui-8d89ff67={''} className={'dev-detail'}>
                    <button
                      data-ui-8d89ff67={''}
                      aria-label={'上页节点'}
                      disabled={page.value === 0}
                      className={'icon-btn'}
                      onClick={($event: any) => {
                        navigate(-1)
                      }}
                    >
                      <ChevronLeft data-ui-8d89ff67={''} size={15} />
                    </button>{' '}
                    {deskUI.text(page.value + 1)}
                    {' / '}
                    {deskUI.text(pages.value)}{' '}
                    <button
                      data-ui-8d89ff67={''}
                      aria-label={'下页节点'}
                      disabled={page.value + 1 >= pages.value}
                      className={'icon-btn'}
                      onClick={($event: any) => {
                        navigate(1)
                      }}
                    >
                      <ChevronRight data-ui-8d89ff67={''} size={15} />
                    </button>
                  </div>
                ) : null}
                <div data-ui-8d89ff67={''} className={'selection'}>
                  <div data-ui-8d89ff67={''}>
                    <span data-ui-8d89ff67={''} className={'dev-type'}>
                      {deskUI.text(selected.value.type)}
                    </span>
                    <code data-ui-8d89ff67={''} title={selectedPath.value} className={'truncate'}>
                      {deskUI.text(selectedPath.value || '根节点（空路径）')}
                    </code>
                  </div>
                  <pre data-ui-8d89ff67={''} tabIndex={0} role={'region'} aria-label={'选中值'}>
                    {deskUI.text(
                      deskUI.read(pending)
                        ? '重新解析中…'
                        : selectedValue.value.length > 2048
                          ? selectedValue.value.slice(0, 2048) + '…'
                          : selectedValue.value,
                    )}
                  </pre>
                </div>
              </React.Fragment>
            ) : (
              <p data-ui-8d89ff67={''} className={'dev-empty'}>
                {deskUI.text(deskUI.read(pending) ? '解析中…' : '输入 JSON 后可查询节点。')}
              </p>
            )}
          </section>
        </div>
      </section>
    </>
  )
})
