import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import {
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  ArrowDown,
  ArrowUp,
  Clock3,
  Download,
  Filter,
  Table2,
  Columns3,
  Hash,
  CalendarClock,
  CaseSensitive,
  Play,
  Loader2,
  CircleAlert,
  KeyRound,
  X,
  ChartNoAxesColumn,
  ListTree,
  FileJson,
  Columns3Cog,
  RotateCcw,
  Search,
} from 'lucide-react'
import { notify } from '../../packages/shared/client'
import { orders } from './db'
import { ruleRows, describeRules } from './dbConditions'
import ColumnFilter from './dbColumnFilter.tsx'
import { columnLabels, matchRows, searchRows, sortRows, valueLabel } from './dbResults'
import { visibleIndices, toggleColumn, boundedWidth, fitWidth, exportData, downloadFile } from './dbLayout'
import Summary from './dbSummary.tsx'
import Plan from './dbPlanPanel.tsx'
import Inspection from './dbInspection.tsx'

export default deskUI.view('dbGrid', ($input, $send) => {
  const props = $input
  const result = deskUI.derive(() => props.tab.result)
  const table = deskUI.derive(() => props.tab.table)
  const orderSample = deskUI.derive(() => props.demo && props.tab.lastSQL?.trim() === orders)
  const layout = deskUI.derive(() => props.tab.layout)
  const columns = deskUI.derive(() => result.value?.columns || [])
  const visible = deskUI.derive(() => visibleIndices(columns.value, layout.value.hidden))
  const grid = deskUI.cell()
  const inspect = deskUI.cell()
  const statistics = deskUI.cell()
  const settings = deskUI.cell()
  const available = deskUI.cell(0)
  const focused = deskUI.cell([0, 0])
  const labels = deskUI.derive(() => columnLabels(columns.value))
  const openColumn = deskUI.cell(null)
  const filters = deskUI.derive(() => layout.value.filters)
  const searched = deskUI.derive(() => searchRows(result.value?.rows || [], layout.value.filter))
  const conditions = deskUI.derive(() => layout.value.conditions)
  const hasRules = deskUI.derive(() => conditions.value.items.length > 0)
  const constrained = deskUI.derive(() => ruleRows(searched.value, conditions.value))
  const filtered = deskUI.derive(() =>
    sortRows(matchRows(constrained.value, filters.value), layout.value.sortBy, layout.value.ascending),
  )
  const hasFilters = deskUI.derive(() => !!layout.value.filter || filters.value.size > 0 || hasRules.value)
  const total = deskUI.derive(() => filtered.value.length)
  const pages = deskUI.derive(() => Math.max(1, Math.ceil(total.value / layout.value.pageSize)))
  const offset = deskUI.derive(() => (layout.value.page - 1) * layout.value.pageSize)
  const rows = deskUI.derive(() => filtered.value.slice(offset.value, offset.value + layout.value.pageSize))
  const types = deskUI.derive(() =>
    columns.value.map((col, i) => {
      const sample = result.value.rows.find((row) => row[i] != null)?.[i]
      if (/^\d{4}-\d\d-\d\d/.test(sample)) return CalendarClock
      if (typeof sample === 'number' || /^-?\d+(\.\d+)?$/.test(sample)) return Hash
      return CaseSensitive
    }),
  )
  function rememberScroll() {
    const node = grid.value
    if (!node?.clientWidth) return
    layout.value.scrollTop = node.scrollTop
    layout.value.scrollLeft = node.scrollLeft
  }
  const observer = new ResizeObserver(([entry]) => {
    const node = entry.target
    const restore = !available.value && entry.contentRect.width
    available.value = entry.contentRect.width
    if (restore)
      deskUI.afterPaint(() => {
        if (node === grid.value) node.scrollTo(layout.value.scrollLeft, layout.value.scrollTop)
      })
  })
  deskUI.track(grid, (node) => {
    observer.disconnect()
    available.value = 0
    if (node) observer.observe(node)
  })
  deskUI.cleanupEffect(() => {
    rememberScroll()
    observer.disconnect()
  })
  deskUI.track([filtered, () => layout.value.pageSize], () => {
    layout.value.page = 1
    firstRow()
  })
  deskUI.track(() => layout.value.page, firstRow)
  deskUI.track(visible, () => {
    focused.value = [0, 0]
  })
  function firstRow() {
    focused.value = [0, 0]
    layout.value.scrollTop = 0
    if (grid.value) grid.value.scrollTop = 0
  }
  function sort(i) {
    const state = layout.value
    if (state.sortBy === i && !state.ascending) state.sortBy = -1
    else {
      state.ascending = state.sortBy !== i
      state.sortBy = i
    }
  }
  function clearFilters() {
    layout.value.filter = ''
    filters.value.clear()
    layout.value.conditions = { items: [], any: false }
  }
  function summary(values) {
    return values.size > 2 ? '已选 ' + values.size + ' 项' : Array.from(values, valueLabel).join('、')
  }
  function showSummary() {
    if (!total.value) return notify('没有可统计的记录。', 'info')
    statistics.value?.open()
  }
  function filterValue(i, value) {
    filters.value.set(i, new Set([value]))
  }
  deskUI.publish({
    showSummary,
    readComparison() {
      return {
        text: exportData(columns.value, filtered.value, visible.value, 'json'),
        label: '查询结果 · ' + total.value + ' 行',
      }
    },
  })
  function download(format) {
    const data = exportData(columns.value, filtered.value, visible.value, format)
    const type = format === 'csv' ? 'text/csv' : 'application/json'
    downloadFile('DataDesk-' + Date.now() + '.' + format, data, type)
  }
  const naturalWidths = deskUI.derive(() =>
    columns.value.map((name, i) => Math.min(272, fitWidth(name, result.value.rows, i))),
  )
  const widths = deskUI.derive(() => {
    const chosen = layout.value.widths
    const auto = visible.value.filter((i) => !chosen[i])
    const base = visible.value.reduce((sum, i) => sum + (chosen[i] || naturalWidths.value[i]), 48)
    let extra = Math.max(0, Math.floor(available.value - base))
    let left = auto.length
    return visible.value.map((i) => {
      if (chosen[i]) return chosen[i]
      const share = Math.floor(extra / left--)
      extra -= share
      return naturalWidths.value[i] + share
    })
  })
  const tableWidth = deskUI.derive(() => widths.value.reduce((n, v) => n + v, 48))
  let drag
  function resize(event, i, index) {
    if (event.type === 'pointerdown') {
      drag = {
        x: event.clientX,
        start: widths.value[index],
      }
      event.currentTarget.setPointerCapture(event.pointerId)
      return
    }
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    layout.value.widths[i] = boundedWidth(drag.start + event.clientX - drag.x)
  }
  function fit(i) {
    layout.value.widths[i] = fitWidth(columns.value[i], result.value.rows, i)
  }
  function keyResize(event, i, idx) {
    if (event.key === 'Enter') return fit(i)
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.preventDefault()
    layout.value.widths[i] = boundedWidth(widths.value[idx] + (event.key === 'ArrowRight' ? 12 : -12))
  }
  async function keyCell(event, rowIndex, colIndex) {
    const i = visible.value[colIndex]
    if (event.key === 'Enter') return inspect.value.inspect(offset.value + rowIndex, i)
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'c') {
      if (!window.getSelection().isCollapsed) return
      event.preventDefault()
      try {
        await navigator.clipboard.writeText(String(rows.value[rowIndex][i] ?? 'NULL'))
        notify('已复制单元格')
      } catch {
        notify('无法访问剪贴板，可双击查看完整内容。', 'error')
      }
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(event.key)) return
    event.preventDefault()
    const n = rowIndex + Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')
    const m = colIndex + Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
    if (m < 0 || m >= visible.value.length || n < 0 || n >= rows.value.length) return
    await deskUI.afterPaint()
    grid.value?.querySelectorAll('tbody tr')[n]?.cells[m + 1]?.focus()
  }
  const statusColor = {
    已完成: 'green',
    运输中: 'blue',
    待发货: 'orange',
    已退款: 'red',
  }
  return () => (
    <>
      <div {...deskUI.attributeProps($input)} className="db-results-head">
        <button
          className={deskUI.classes({
            on: $input.tab.pane === 'result',
          })}
          onClick={() => {
            $input.tab.pane = 'result'
          }}
        >
          <Table2 size={15} />
          {'查询结果 '}
          {result.value ? (
            <span className="db-count">
              {deskUI.text(result.value.rows.length)}
              {deskUI.text(result.value.truncated ? '+' : '')}
            </span>
          ) : null}
        </button>
        {table.value ? (
          <button
            title={table.value.name}
            className={deskUI.classes({
              on: $input.tab.pane === 'fields',
            })}
            onClick={() => {
              $input.tab.pane = 'fields'
            }}
          >
            <Columns3 size={15} />
            {'表结构 '}
          </button>
        ) : null}
        {$input.tab.plan ? (
          <button
            className={deskUI.classes({
              on: $input.tab.pane === 'plan',
            })}
            onClick={() => {
              $input.tab.pane = 'plan'
            }}
          >
            <ListTree size={15} />
            {'计划 '}
          </button>
        ) : null}
        <span className="spacer" />
        {result.value && $input.tab.pane === 'result' ? (
          <React.Fragment>
            <span className="db-elapsed">
              <Clock3 size={13} />
              {deskUI.text(result.value.ms)}
              {' ms'}
            </span>
            <label className="db-filter">
              <Search size={14} />
              <input
                value={layout.value.filter ?? ''}
                type="search"
                aria-label="筛选结果"
                placeholder="搜索全部列"
                onChange={($event) => {
                  layout.value.filter = $event.target.value
                }}
              />
            </label>
            <div className="db-grid-actions">
              <button
                title="按列筛选"
                aria-label="按列筛选"
                aria-haspopup="dialog"
                disabled={!result.value.rows.length}
                className={deskUI.classes('btn sm db-filter-toggle', {
                  active: filters.value.size || hasRules.value,
                })}
                onClick={() => {
                  openColumn.value = 0
                }}
              >
                <Filter size={14} />
                <span>{'按列筛选'}</span>
              </button>
              <button
                title="显示列"
                className={deskUI.classes('icon-btn', {
                  'db-on': layout.value.hidden.length,
                })}
                onClick={() => {
                  settings.value.showModal()
                }}
              >
                <Columns3Cog size={16} />
              </button>
              <button
                aria-label="列统计"
                title="列统计"
                disabled={!total.value}
                className="icon-btn"
                onClick={() => {
                  showSummary()
                }}
              >
                <ChartNoAxesColumn size={16} />
              </button>
              <button
                aria-label="导出 CSV"
                title="导出筛选后的全部结果"
                className="btn ghost sm"
                onClick={() => {
                  download('csv')
                }}
              >
                <Download size={14} />
                <span>{'CSV'}</span>
              </button>
              <button
                aria-label="导出 JSON"
                title="导出 JSON"
                className="btn ghost sm"
                onClick={() => {
                  download('json')
                }}
              >
                <FileJson size={15} />
                <span>{'JSON'}</span>
              </button>
            </div>
          </React.Fragment>
        ) : table.value && $input.tab.pane === 'fields' ? (
          <strong className="mono truncate">{deskUI.text(table.value.name)}</strong>
        ) : null}
      </div>
      {$input.tab.pane === 'plan' && $input.tab.plan ? (
        <Plan
          {...deskUI.attributeProps($input)}
          plan={$input.tab.plan}
          engine={$input.engine}
          sql={$input.tab.sql}
          resultSQL={result.value && $input.tab.lastSQL}
        />
      ) : table.value && $input.tab.pane === 'fields' ? (
        <div {...deskUI.attributeProps($input)} className="db-grid">
          <table>
            <thead>
              <tr>
                <th>{'#'}</th>
                <th>{'字段'}</th>
                <th>{'数据类型'}</th>
                <th>{'主键'}</th>
              </tr>
            </thead>
            <tbody>
              {deskUI.entries(table.value.columns).map(([column, i], $index0) => (
                <tr key={i}>
                  <td>{deskUI.text(i + 1)}</td>
                  <td>{deskUI.text(column.name)}</td>
                  <td>{deskUI.text(column.type || '—')}</td>
                  <td>
                    {column.pk ? (
                      <KeyRound size={14} color="var(--orange)" aria-label="主键" />
                    ) : (
                      <span>{'—'}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : $input.tab.busy && !$input.tab.planning ? (
        <div {...deskUI.attributeProps($input)} className="db-placeholder">
          <Loader2 size={22} className="db-spin" />
          {'正在执行查询…'}
        </div>
      ) : $input.tab.error ? (
        <div {...deskUI.attributeProps($input)} role="alert" className="db-placeholder db-failure">
          <CircleAlert size={21} />
          {deskUI.text($input.tab.error)}
        </div>
      ) : !result.value ? (
        <div {...deskUI.attributeProps($input)} className="db-placeholder">
          <Play size={22} />
          {'运行 SQL 后在这里查看数据'}
        </div>
      ) : (
        <React.Fragment>
          {$input.tab.editorAtRun !== $input.tab.sql ? (
            <div className="db-truncated">{'SQL 已修改，下方保留上次运行的结果。'}</div>
          ) : $input.tab.lastSQL !== $input.tab.editorAtRun ? (
            <div className="db-truncated">{'下方结果仅来自上次执行的 SQL 选区。'}</div>
          ) : null}
          {result.value.truncated ? (
            <div className="db-truncated">
              {'已达到 500 行或 2 MiB 上限，当前显示和导出仅含已读取的部分。'}
            </div>
          ) : null}
          {openColumn.value !== null ? (
            <ColumnFilter
              initialColumn={openColumn.value ?? 0}
              editRules={openColumn.value === -1}
              conditions={conditions.value}
              rows={searched.value}
              labels={labels.value}
              filters={filters.value}
              onApply={(values, rules) => {
                layout.value.filters = values
                layout.value.conditions = rules
              }}
              onClose={() => {
                openColumn.value = null
              }}
            />
          ) : null}
          {filters.value.size || hasRules.value ? (
            <div className="db-flex db-conditions">
              <div className="db-flex db-chips">
                {hasRules.value ? (
                  <div className="db-chip">
                    <button
                      aria-label="编辑条件组"
                      title={describeRules(conditions.value, labels.value)}
                      onClick={() => { openColumn.value = -1 }}
                    >
                      <span>{conditions.value.any ? '任意' : '全部'} · {conditions.value.items.length}</span>
                      <b className="truncate">{describeRules(conditions.value, labels.value)}</b>
                    </button>
                    <button
                      aria-label="移除条件组"
                      onClick={() => { layout.value.conditions = { items: [], any: false } }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                ) : null}
                {deskUI.entries(filters.value).map(([[i, values]], $index1) => (
                  <div key={i} className="db-chip">
                    <button
                      title={'编辑筛选 · ' + labels.value[i]}
                      onClick={() => {
                        openColumn.value = i
                      }}
                    >
                      <span className="truncate">{deskUI.text(labels.value[i])}</span>
                      <b className="truncate">{deskUI.text(summary(values))}</b>
                    </button>
                    <button
                      aria-label={'移除筛选 · ' + labels.value[i]}
                      onClick={() => {
                        filters.value.delete(i)
                      }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
              <button
                className="btn ghost sm"
                onClick={() => {
                  clearFilters()
                }}
              >
                {'清空全部'}
              </button>
            </div>
          ) : null}
          <div
            ref={deskUI.attach(grid)}
            className="db-grid db-data-grid"
            onScroll={() => {
              rememberScroll()
            }}
          >
            <table
              style={deskUI.styles({
                width: tableWidth.value + 'px',
              })}
            >
              <colgroup>
                <col style={deskUI.styles('width:48px')} />
                {deskUI.entries(widths.value).map(([w, j], $index2) => (
                  <col
                    key={visible.value[j]}
                    style={deskUI.styles({
                      width: w + 'px',
                    })}
                  />
                ))}
              </colgroup>
              <thead>
                <tr>
                  <th title="单击行号查看详情">{'#'}</th>
                  {deskUI.entries(visible.value).map(([i, j], $index3) => (
                    <th
                      key={i}
                      aria-sort={
                        layout.value.sortBy !== i
                          ? 'none'
                          : layout.value.ascending
                            ? 'ascending'
                            : 'descending'
                      }
                    >
                      <button
                        title={columns.value[i] + ' · 点击切换排序'}
                        onClick={() => {
                          sort(i)
                        }}
                      >
                        <deskUI.Dynamic as={types.value[i]} size={15} />
                        <span className="truncate">{deskUI.text(columns.value[i])}</span>
                        <deskUI.Dynamic
                          as={
                            layout.value.sortBy !== i
                              ? ChevronsUpDown
                              : layout.value.ascending
                                ? ArrowUp
                                : ArrowDown
                          }
                          size={12}
                        />
                      </button>
                      <span
                        role="separator"
                        tabIndex={0}
                        aria-orientation="vertical"
                        aria-label={'调整列宽 ' + columns.value[i]}
                        aria-valuenow={widths.value[j]}
                        aria-valuemin={88}
                        aria-valuemax={Math.max(720, widths.value[j])}
                        title={'拖动调整列宽，双击适应内容'}
                        onDoubleClick={() => {
                          fit(i)
                        }}
                        onKeyDown={($event) => {
                          keyResize($event, i, j)
                        }}
                        onPointerDown={($event) => {
                          $event.preventDefault()
                          resize($event, i, j)
                        }}
                        onPointerMove={($event) => {
                          resize($event, i, j)
                        }}
                      />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {deskUI.entries(rows.value).map(([row, n], $index4) => (
                  <tr key={n}>
                    <td>
                      <button
                        title={'查看第 ' + (offset.value + n + 1) + ' 行详情'}
                        onClick={() => {
                          inspect.value.inspect(offset.value + n)
                        }}
                      >
                        {deskUI.text(offset.value + n + 1)}
                      </button>
                    </td>
                    {deskUI.entries(visible.value).map(([i, j], $index5) => (
                      <td
                        key={i}
                        title="双击查看和复制值"
                        tabIndex={focused.value[0] === n && focused.value[1] === j ? 0 : -1}
                        onDoubleClick={() => {
                          inspect.value.inspect(offset.value + n, i)
                        }}
                        onFocus={() => {
                          focused.value = [n, j]
                        }}
                        onKeyDown={($event) => {
                          keyCell($event, n, j)
                        }}
                      >
                        {row[i] === null ? (
                          <em>{'NULL'}</em>
                        ) : row[i] === '' ? (
                          <em>{'空字符串'}</em>
                        ) : orderSample.value &&
                          columns.value[i] === 'status' &&
                          Object.hasOwn(statusColor, row[i]) ? (
                          <span
                            className="db-badge"
                            style={deskUI.styles({
                              color: 'var(--' + statusColor[row[i]] + ')',
                            })}
                          >
                            {deskUI.text(row[i])}
                          </span>
                        ) : orderSample.value &&
                          columns.value[i] === 'amount' &&
                          typeof row[i] === 'number' ? (
                          <span className="db-money">{deskUI.text(row[i].toFixed(2))}</span>
                        ) : (
                          <React.Fragment>{deskUI.text(String(row[i]).slice(0, 500))}</React.Fragment>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {!total.value ? (
              <div className="db-empty muted">
                {deskUI.text(hasFilters.value ? '没有匹配的记录' : '查询未返回记录')}{' '}
                {hasFilters.value ? (
                  <button
                    className="btn sm"
                    onClick={() => {
                      clearFilters()
                    }}
                  >
                    {'重置筛选'}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
          <div className="db-pages">
            <span role="status">
              {deskUI.text(
                hasFilters.value
                  ? '匹配 ' + total.value + ' / ' + result.value.rows.length
                  : '共 ' + total.value,
              )}
              {' 行'}
            </span>
            {layout.value.hidden.length ? (
              <button
                className="db-active-filter"
                onClick={() => {
                  settings.value.showModal()
                }}
              >
                {'隐藏 '}
                {deskUI.text(layout.value.hidden.length)}
                {' 列'}
              </button>
            ) : null}
            <span className="spacer" />
            <select
              value={layout.value.pageSize ?? ''}
              aria-label="每页行数"
              className="input"
              onChange={($event) => {
                layout.value.pageSize = $event.target.value
              }}
            >
              {deskUI.entries([10, 25, 50, 100]).map(([n], $index6) => (
                <option key={n} value={n}>
                  {deskUI.text(n)}
                  {' 行 / 页'}
                </option>
              ))}
            </select>
            <button
              disabled={layout.value.page === 1}
              title="上一页"
              className="icon-btn"
              onClick={() => {
                layout.value.page--
              }}
            >
              <ChevronLeft size={16} />
            </button>
            <span>
              {deskUI.text(layout.value.page)}
              {' / '}
              {deskUI.text(pages.value)}
            </span>
            <button
              title="下一页"
              disabled={layout.value.page >= pages.value}
              className="icon-btn"
              onClick={() => {
                layout.value.page++
              }}
            >
              <ChevronRight size={16} />
            </button>
          </div>
          <Summary
            ref={deskUI.attach(statistics)}
            labels={labels.value}
            visible={visible.value}
            rows={filtered.value}
            tab={$input.tab}
            onFilter={filterValue}
          />
          <Inspection
            ref={deskUI.attach(inspect)}
            columns={columns.value}
            visible={visible.value}
            rows={filtered.value}
          />
        </React.Fragment>
      )}
      <dialog
        {...deskUI.attributeProps($input)}
        ref={deskUI.attach(settings)}
        aria-label="显示列"
        className="modal db-dialog db-columns"
      >
        <div className="db-flex">
          <strong>{'显示列'}</strong>
          <span className="spacer" />
          <button
            title="关闭"
            className="icon-btn"
            onClick={() => {
              settings.value.close()
            }}
          >
            <X size={16} />
          </button>
        </div>
        <div className="db-flex">
          <b>
            {'显示列 · '}
            {deskUI.text(visible.value.length)}
            {' / '}
            {deskUI.text(columns.value.length)}
          </b>
          <span className="spacer" />
          <button
            className="btn ghost sm"
            onClick={($event) => {
              layout.value.widths = {}
            }}
          >
            <RotateCcw size={13} />
            {'重置列宽'}
          </button>
          <button
            className="btn sm"
            onClick={() => {
              layout.value.hidden = []
            }}
          >
            {'显示全部'}
          </button>
        </div>
        <div className="db-column-list">
          {deskUI.entries(columns.value).map(([name, i], $index7) => (
            <label key={i}>
              <input
                type="checkbox"
                checked={visible.value.includes(i)}
                disabled={visible.value.length === 1 && visible.value[0] === i}
                onChange={() => {
                  toggleColumn(layout.value, i, columns.value.length)
                }}
              />
              <small>{deskUI.text(i + 1)}</small>
              <span className="truncate">{deskUI.text(name)}</span>
            </label>
          ))}
        </div>
        <div className="db-flex">
          <span className="muted">{'仅导出可见列，筛选仍作用于全部列。'}</span>
          <span className="spacer" />
          <button
            className="btn primary"
            onClick={() => {
              settings.value.close()
            }}
          >
            {'完成'}
          </button>
        </div>
      </dialog>
    </>
  )
})
