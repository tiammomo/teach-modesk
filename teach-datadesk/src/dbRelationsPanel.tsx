import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import {
  Waypoints,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  X,
  Search,
  Table2,
  Columns3,
  ChevronRight,
  Link2,
  KeyRound,
  Layers3,
  Copy,
  FilePlus2,
  CircleAlert,
  ArrowDownLeft,
  Check,
  FileCode2,
} from 'lucide-react'
import Diagram from './dbDiagram.tsx'
import { relationGraph, tableId, tableLabel, searchTables, peerOf, direction, joinSQL } from './dbRelations'
import { engines, scriptTitle } from './db'
import './dbRelations.module-view.css'

export default deskUI.view('dbRelations', ($input, $send) => {
  const props = $input
  const emit = $send
  const dialog = deskUI.cell()
  const opened = deskUI.cell(false)
  const graph = deskUI.derive(() => relationGraph(opened.value ? props.source?.schema || [] : []))
  const history = deskUI.cell([])
  const current = deskUI.cell(-1)
  const center = deskUI.derive(
    () => graph.value.byId.get(history.value[current.value]) || graph.value.tables[0],
  )
  const links = deskUI.derive(() => graph.value.links.get(center.value) || [])
  const active = deskUI.cell(null)
  const selected = deskUI.derive(() => links.value.find((link) => link.id === active.value) || links.value[0])
  const draft = deskUI.derive(() => (selected.value ? joinSQL(props.source.engine, selected.value) : ''))
  const canDraft = deskUI.derive(() => draft.value.length <= 32000 && !/\\|\/\*|\x00/.test(draft.value))
  const pane = deskUI.cell('links')
  const panes = deskUI.derive(() => [
    ['links', '关联', links.value.length],
    ['columns', '字段', center.value?.columns.length],
    ['indexes', '索引', center.value?.indexes?.length || 0],
  ])
  const list = deskUI.cell()
  const field = deskUI.cell('')
  const foreign = deskUI.derive(
    () => new Set(center.value?.foreignKeys?.flatMap((link) => link.columns) || []),
  )
  const query = deskUI.cell('')
  const search = deskUI.cell()
  const expanded = deskUI.cell(false)
  const position = deskUI.cell(0)
  const matches = deskUI.derive(() => searchTables(graph.value.tables, query.value))
  const options = deskUI.derive(() => matches.value.slice(0, 60))
  const copied = deskUI.cell('')
  const code = deskUI.cell()
  const partial = deskUI.derive(() => graph.value.tables.some((table) => table.metadataIncomplete))
  function open(table) {
    opened.value = true
    const target = (table?.kind === 'table' && graph.value.byId.get(tableId(table))) || graph.value.tables[0]
    history.value = target ? [tableId(target)] : []
    current.value = 0
    reset()
    dialog.value.showModal()
  }
  function close() {
    dialog.value.close()
    opened.value = false
    history.value = []
    query.value = ''
  }
  function reset() {
    expanded.value = false
    query.value = ''
    field.value = ''
    active.value = null
    pane.value = links.value.length ? 'links' : 'columns'
    deskUI.afterPaint(() => list.value?.scrollTo(0, 0))
  }
  deskUI.track(
    () => props.source?.schema,
    () => {
      if (!opened.value) return
      history.value = center.value ? [tableId(center.value)] : []
      current.value = 0
      reset()
    },
  )
  deskUI.track(
    () => props.source,
    () => {
      if (opened.value) close()
    },
  )
  deskUI.track(draft, () => {
    copied.value = ''
  })
  function move(step) {
    current.value += step
    reset()
  }
  function jump(table, column = '') {
    if (!table) return
    if (table !== center.value) {
      history.value.splice(current.value + 1, Infinity, tableId(table))
      current.value++
    }
    reset()
    if (column) showColumn(column)
  }
  function changePane(id) {
    pane.value = id
    field.value = ''
    deskUI.afterPaint(() => list.value?.scrollTo(0, 0))
  }
  function inspect(link) {
    field.value = ''
    active.value = link.id
    pane.value = 'links'
    deskUI.afterPaint(() => {
      const row = list.value?.querySelector('.selected')
      if (row) reveal(row)
    })
  }
  function reveal(row) {
    const area = list.value
    const bounds = area.getBoundingClientRect()
    const rect = row.getBoundingClientRect()
    if (rect.top < bounds.top) area.scrollTop -= bounds.top - rect.top
    if (rect.bottom > bounds.bottom) area.scrollTop += rect.bottom - bounds.bottom
  }
  function showColumn(name) {
    const targets = links.value.filter(
      (link) =>
        (link.from === center.value && link.columns.includes(name)) ||
        (link.to === center.value && link.targetColumns.includes(name)),
    )
    if (targets.length) {
      const index = field.value === name ? targets.indexOf(selected.value) + 1 : 0
      inspect(targets[index % targets.length])
      field.value = name
      return
    }
    pane.value = 'columns'
    field.value = name
    deskUI.afterPaint(() => {
      const row = list.value?.querySelector('.column.selected')
      if (row) reveal(row)
    })
  }
  function choose(result) {
    if (!result) return
    jump(result.table, result.field)
    search.value?.focus()
  }
  function onKey(event) {
    if (event.isComposing) return
    if (event.key === 'Escape') {
      if (!expanded.value) return
      expanded.value = false
      query.value = ''
    } else if (event.key === 'Enter') {
      if (expanded.value) choose(options.value[position.value])
      else expanded.value = true
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const n = options.value.length
      const offset = event.key === 'ArrowDown' ? 1 : -1
      if (n) position.value = expanded.value ? (position.value + offset + n) % n : offset === 1 ? 0 : n - 1
      expanded.value = true
      deskUI.afterPaint(() =>
        dialog.value.querySelector('[aria-selected="true"]')?.scrollIntoView({
          block: 'nearest',
        }),
      )
    } else return
    event.preventDefault()
    event.stopPropagation()
  }
  function generate() {
    if (!canDraft.value || !selected.value) return
    const { from, to } = selected.value
    const title = scriptTitle(from.name + ' × ' + to.name)
    const sql = draft.value
    close()
    emit('draft', title, sql)
  }
  async function copy() {
    const text = draft.value
    try {
      await navigator.clipboard.writeText(text)
      if (text === draft.value) copied.value = 'ok'
    } catch {
      if (text === draft.value) {
        copied.value = 'manual'
        const selection = window.getSelection()
        if (code.value) selection?.selectAllChildren(code.value)
      }
    }
  }
  deskUI.publish({
    open,
  })
  return () => (
    <>
      <dialog
        {...deskUI.attributeProps($input)}
        data-ui-b0711872={''}
        ref={deskUI.attach(dialog)}
        aria-label="表关系图"
        className="modal db-relations"
        onCancel={($event) => {
          $event.preventDefault()
          close()
        }}
      >
        {opened.value ? (
          <React.Fragment>
            <header data-ui-b0711872={''} className="relations-head">
              <span data-ui-b0711872={''} className="graph-icon">
                <Waypoints data-ui-b0711872={''} size={21} />
              </span>
              <div data-ui-b0711872={''} className="graph-title">
                <strong data-ui-b0711872={''}>{'表关系图'}</strong>
                <span data-ui-b0711872={''} className="truncate">
                  {deskUI.text($input.source.name)}
                  <span data-ui-b0711872={''} className="engine-caption">
                    {' · '}
                    {deskUI.text(engines[$input.source.engine])}
                  </span>
                  {' · '}
                  {deskUI.text(graph.value.tables.length)}
                  {' 张表 · '}
                  {deskUI.text(graph.value.count)}
                  {' 个外键'}
                </span>
              </div>
              <div data-ui-b0711872={''} className="relations-nav">
                <button
                  data-ui-b0711872={''}
                  title="上一张表"
                  disabled={current.value <= 0}
                  className="icon-btn"
                  onClick={() => {
                    move(-1)
                  }}
                >
                  <ArrowLeft data-ui-b0711872={''} size={16} />
                </button>
                <button
                  data-ui-b0711872={''}
                  title="下一张表"
                  disabled={current.value >= history.value.length - 1}
                  className="icon-btn"
                  onClick={() => {
                    move(1)
                  }}
                >
                  <ArrowRight data-ui-b0711872={''} size={16} />
                </button>
                <div data-ui-b0711872={''} className="lookup">
                  <Search data-ui-b0711872={''} size={15} />
                  <input
                    data-ui-b0711872={''}
                    ref={deskUI.attach(search)}
                    role="combobox"
                    value={query.value ?? ''}
                    placeholder="查找表或字段"
                    aria-label="查找表或字段"
                    autoComplete="off"
                    aria-autocomplete="list"
                    aria-controls="db-graph-options"
                    aria-expanded={expanded.value}
                    aria-activedescendant={
                      expanded.value && options.value.length ? 'db-graph-option-' + position.value : undefined
                    }
                    onChange={($event) => {
                      query.value = $event.target.value
                    }}
                    onInput={() => {
                      position.value = 0
                      expanded.value = true
                    }}
                    onClick={() => {
                      expanded.value = true
                    }}
                    onKeyDown={onKey}
                    onBlur={() => {
                      expanded.value = false
                    }}
                  />
                  {expanded.value ? (
                    <div
                      data-ui-b0711872={''}
                      id="db-graph-options"
                      role="listbox"
                      aria-label="匹配的表"
                      className="options"
                      onMouseDown={($event) => {
                        $event.preventDefault()
                      }}
                    >
                      {deskUI.entries(options.value).map(([{ table, field: matched }, i], $index0) => (
                        <button
                          data-ui-b0711872={''}
                          key={tableId(table)}
                          id={'db-graph-option-' + i}
                          role="option"
                          aria-selected={position.value === i}
                          tabIndex={-1}
                          onClick={($event) => {
                            choose({
                              table,
                              field: matched,
                            })
                          }}
                        >
                          <Table2 data-ui-b0711872={''} size={14} />
                          <span data-ui-b0711872={''} className="mono truncate">
                            {deskUI.text(tableLabel(table))}
                          </span>
                          {matched ? (
                            <small data-ui-b0711872={''} className="mono truncate">
                              {deskUI.text(matched)}
                            </small>
                          ) : (
                            <span data-ui-b0711872={''} className="spacer" />
                          )}
                          {table === center.value ? <Check data-ui-b0711872={''} size={14} /> : null}
                        </button>
                      ))}
                      {!options.value.length ? (
                        <p data-ui-b0711872={''}>{'没有匹配的表或字段'}</p>
                      ) : matches.value.length > options.value.length ? (
                        <p data-ui-b0711872={''}>{'显示前 60 张表，输入名称缩小范围'}</p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
              <button
                data-ui-b0711872={''}
                title="关闭关系图"
                autoFocus={true}
                className="icon-btn graph-close"
                onClick={() => {
                  close()
                }}
              >
                <X data-ui-b0711872={''} size={18} />
              </button>
            </header>
            {$input.source.expired || partial.value ? (
              <div data-ui-b0711872={''} className="db-truncated">
                <CircleAlert data-ui-b0711872={''} size={14} />
                {deskUI.text(
                  $input.source.expired
                    ? '连接已过期，显示上次读取的结构。'
                    : '部分元数据不可用，仅展示已确认的关联和索引。',
                )}
              </div>
            ) : null}
            {center.value ? (
              <div data-ui-b0711872={''} className="relation-body">
                <Diagram
                  data-ui-b0711872={''}
                  center={center.value}
                  links={links.value}
                  selected={pane.value === 'links' ? selected.value : null}
                  field={field.value}
                  onJump={jump}
                  onSelect={inspect}
                  onColumn={showColumn}
                />
                <aside data-ui-b0711872={''}>
                  <h3 data-ui-b0711872={''}>
                    <Table2 data-ui-b0711872={''} size={16} />
                    <span data-ui-b0711872={''} title={tableLabel(center.value)} className="truncate mono">
                      {deskUI.text(tableLabel(center.value))}
                    </span>
                  </h3>
                  <div data-ui-b0711872={''} className="switch">
                    {deskUI.entries(panes.value).map(([[id, label, count]], $index1) => (
                      <button
                        data-ui-b0711872={''}
                        key={id}
                        aria-pressed={pane.value === id}
                        onClick={() => {
                          changePane(id)
                        }}
                      >
                        {deskUI.text(label)} <span data-ui-b0711872={''}>{deskUI.text(count)}</span>
                      </button>
                    ))}
                  </div>
                  <div
                    data-ui-b0711872={''}
                    ref={deskUI.attach(list)}
                    key={pane.value}
                    className="inspector-list"
                  >
                    {pane.value === 'links' ? (
                      <React.Fragment>
                        {!links.value.length ? (
                          <p data-ui-b0711872={''}>{'未找到当前账号可见的外键关系。'}</p>
                        ) : null}
                        {deskUI.entries(links.value).map(([link], $index2) => (
                          <div
                            data-ui-b0711872={''}
                            key={link.id}
                            className={deskUI.classes('relationship', {
                              selected: link === selected.value,
                            })}
                          >
                            <button
                              data-ui-b0711872={''}
                              aria-pressed={link === selected.value}
                              className="inspect"
                              onClick={() => {
                                inspect(link)
                              }}
                            >
                              <span data-ui-b0711872={''} className="relation-name">
                                <deskUI.Dynamic
                                  data-ui-b0711872={''}
                                  as={link.from === center.value ? ArrowUpRight : ArrowDownLeft}
                                  size={15}
                                />
                                <b
                                  data-ui-b0711872={''}
                                  title={tableLabel(peerOf(link, center.value))}
                                  className="truncate mono"
                                >
                                  {deskUI.text(tableLabel(peerOf(link, center.value)))}
                                </b>
                                <small data-ui-b0711872={''}>
                                  {deskUI.text(deskUI.read(direction)(link, center.value))}
                                </small>
                              </span>
                              {deskUI.entries(link.columns).map(([column, i], $index3) => (
                                <span data-ui-b0711872={''} key={i} className="mapping mono">
                                  <span
                                    data-ui-b0711872={''}
                                    title={tableLabel(link.from) + '.' + column}
                                    className="truncate"
                                  >
                                    {deskUI.text(column)}
                                  </span>
                                  <ArrowRight data-ui-b0711872={''} size={12} />
                                  <span
                                    data-ui-b0711872={''}
                                    title={tableLabel(link.to) + '.' + link.targetColumns[i]}
                                    className="truncate"
                                  >
                                    {deskUI.text(link.targetColumns[i])}
                                  </span>
                                </span>
                              ))}
                              {link.name ? (
                                <small
                                  data-ui-b0711872={''}
                                  title={link.name}
                                  className="constraint truncate mono"
                                >
                                  {deskUI.text(link.name)}
                                </small>
                              ) : null}
                            </button>
                            {link.from !== link.to ? (
                              <button
                                data-ui-b0711872={''}
                                title={'跳转到 ' + tableLabel(peerOf(link, center.value))}
                                className="icon-btn"
                                onClick={() => {
                                  jump(peerOf(link, center.value))
                                }}
                              >
                                <ChevronRight data-ui-b0711872={''} size={15} />
                              </button>
                            ) : null}
                          </div>
                        ))}
                      </React.Fragment>
                    ) : pane.value === 'columns' ? (
                      <React.Fragment>
                        {deskUI.entries(center.value.columns).map(([column], $index4) => (
                          <button
                            data-ui-b0711872={''}
                            key={column.name}
                            title={[
                              column.name,
                              column.type,
                              column.pk ? '主键' : '',
                              foreign.value.has(column.name) ? '外键' : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                            className={deskUI.classes('column', {
                              selected: field.value === column.name,
                            })}
                            onClick={() => {
                              showColumn(column.name)
                            }}
                          >
                            <deskUI.Dynamic
                              data-ui-b0711872={''}
                              as={column.pk ? KeyRound : foreign.value.has(column.name) ? Link2 : Columns3}
                              size={14}
                              color={
                                column.pk
                                  ? 'var(--orange)'
                                  : foreign.value.has(column.name)
                                    ? 'var(--accent)'
                                    : 'var(--muted)'
                              }
                            />
                            <span data-ui-b0711872={''} className="mono truncate">
                              {deskUI.text(column.name)}
                            </span>
                            <small data-ui-b0711872={''} className="mono truncate">
                              {deskUI.text(column.type)}
                            </small>
                          </button>
                        ))}
                      </React.Fragment>
                    ) : (
                      <React.Fragment>
                        {!center.value.indexes?.length ? (
                          <p data-ui-b0711872={''}>{'此表没有可见的索引记录。'}</p>
                        ) : null}
                        {deskUI.entries(center.value.indexes).map(([index], $index5) => (
                          <div data-ui-b0711872={''} key={index.name} className="index-row">
                            <div data-ui-b0711872={''}>
                              <Layers3 data-ui-b0711872={''} size={14} />
                              <b data-ui-b0711872={''} className="mono">
                                {deskUI.text(index.name)}
                              </b>
                            </div>
                            <p data-ui-b0711872={''}>
                              {deskUI.text(
                                index.primary ? '主键索引' : index.unique ? '唯一索引' : '普通索引',
                              )}
                              {deskUI.text(index.partial ? ' · 部分索引' : '')}
                            </p>
                            <div data-ui-b0711872={''} className="keys">
                              {deskUI.entries(index.columns).map(([column, i], $index6) => (
                                <span data-ui-b0711872={''} key={i} className="mono">
                                  {deskUI.text(column ?? '表达式')}
                                </span>
                              ))}
                            </div>
                          </div>
                        ))}
                      </React.Fragment>
                    )}
                  </div>
                  {selected.value && pane.value === 'links' ? (
                    <section data-ui-b0711872={''} className="draft">
                      <header data-ui-b0711872={''}>
                        <FileCode2 data-ui-b0711872={''} size={15} />
                        <b data-ui-b0711872={''}>{'JOIN 预览'}</b>
                        <span data-ui-b0711872={''} className="spacer" />
                        {copied.value ? (
                          <span data-ui-b0711872={''} role="status" className="feedback">
                            {deskUI.text(copied.value === 'ok' ? '已复制' : '请手动复制')}
                          </span>
                        ) : null}
                        <button
                          data-ui-b0711872={''}
                          title="复制 JOIN 语句"
                          className="icon-btn"
                          onClick={() => {
                            copy()
                          }}
                        >
                          <Copy data-ui-b0711872={''} size={14} />
                        </button>
                      </header>
                      <pre data-ui-b0711872={''} ref={deskUI.attach(code)} tabIndex={0} dir="ltr">
                        {deskUI.text(draft.value)}
                      </pre>
                      <button
                        data-ui-b0711872={''}
                        disabled={!canDraft.value}
                        className="btn primary"
                        onClick={() => {
                          generate()
                        }}
                      >
                        <FilePlus2 data-ui-b0711872={''} size={15} />
                        {'生成 JOIN 草稿'}
                      </button>
                      <p data-ui-b0711872={''}>
                        {deskUI.text(
                          canDraft.value
                            ? '在新页签中打开，需手动运行'
                            : '语句过长或标识符含不支持的字符，请复制后调整。',
                        )}
                      </p>
                    </section>
                  ) : null}
                </aside>
              </div>
            ) : (
              <div data-ui-b0711872={''} className="db-placeholder">
                <Table2 data-ui-b0711872={''} size={22} />
                {'当前连接没有可见的数据表'}
              </div>
            )}
          </React.Fragment>
        ) : null}
      </dialog>
    </>
  )
})
