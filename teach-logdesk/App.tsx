import * as React from 'react'
import * as deskUI from '../packages/web/state'
import {
  ArrowDownWideNarrow,
  CalendarRange,
  ArrowUpNarrowWide,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  ClipboardCheck,
  Download,
  FileText,
  ListFilter,
  Logs,
  RotateCcw,
  Search,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react'
import TimeRange from './TimeRange'
import { logBounds, overlaps, rangeTotals, span } from './timeRange.mjs'
import Inspector from './Inspector.tsx'
import { sampleLogs } from './demo.mjs'
import {
  readLogs,
  MAX_FILE,
  LEVELS,
  TRACE,
  byTime,
  dateTime,
  filterRows,
  histogram,
  toJSONL,
} from './model.mjs'
import './App.module-view.css'

export default deskUI.view('App', ($input, $send) => {
  const sample = sampleLogs()
  const incident = sample.find((row) => row.traceId === TRACE && row.data.status === 503)
  const rows = deskUI.handle(sample)
  const source = deskUI.cell('')
  const command = /mac|iphone|ipad/i.test(navigator.platform) ? '⌘' : 'Ctrl'
  const demo = deskUI.derive(() => !source.value)
  const services = deskUI.derive(() => [...new Set(rows.value.map((row) => row.service))].sort())
  const query = deskUI.cell(''),
    service = deskUI.cell(''),
    level = deskUI.cell(''),
    traceId = deskUI.cell('')
  const scope = deskUI.handle(null),
    hovered = deskUI.handle(null)
  const bounds = deskUI.derive(() => logBounds(rows.value))
  const editingRange = deskUI.cell(false)
  const preview = deskUI.handle(null)
  const highlighted = deskUI.derive(() => preview.value || scope.value)
  let anchor = null
  let drag = null
  let skipClick = false
  const newest = deskUI.cell(true)
  const page = deskUI.cell(1)
  const pageSize = 50
  const inspected = deskUI.handle(incident)
  const inspectorKey = deskUI.cell(0)
  const found = deskUI.cell(false)
  const complete = deskUI.cell(false)
  const desk = deskUI.cell(null)
  const compact = deskUI.cell(window.innerWidth <= 1000)
  let observer
  const sideOpen = deskUI.cell(true)
  const mobileDetail = deskUI.cell(null),
    list = deskUI.cell(null),
    input = deskUI.cell(null)
  const importing = deskUI.cell(null),
    exporting = deskUI.cell(null)
  const fileInput = deskUI.cell(null),
    importText = deskUI.cell(''),
    filename = deskUI.cell(''),
    fileError = deskUI.cell('')
  const loading = deskUI.cell(false)
  const notice = deskUI.cell('')
  let timer,
    readId = 0
  const available = deskUI.derive(() =>
    filterRows(rows.value, {
      query: query.value,
      service: service.value,
      traceId: traceId.value,
    }),
  )
  // Keep the full histogram visible for context, but show the legend counts
  // for the selected time range before applying the level filter.
  const within = deskUI.derive(() =>
    scope.value ? filterRows(available.value, { range: scope.value }) : available.value,
  )
  const counts = deskUI.derive(() => {
    const data = Object.fromEntries(LEVELS.map((level) => [level, 0]))
    for (const row of within.value) data[row.level]++
    return data
  })
  const filtered = deskUI.derive(() =>
    filterRows(available.value, {
      level: level.value,
    }),
  )
  const bins = deskUI.derive(() => histogram(filtered.value))
  const undated = deskUI.derive(() => filtered.value.length - bins.value.reduce((n, bin) => n + bin.count, 0))
  const max = deskUI.derive(() => Math.max(1, ...bins.value.map((bin) => bin.count)))
  const axis = deskUI.derive(() => {
    const values = bins.value
    if (!values.length) return []
    const first = values[0],
      last = values.at(-1)
    const step = first.end - first.start
    const stamp = (time) => {
      const text = dateTime(time)
      if (last.start - first.start >= 86400000) return text.slice(0, 10)
      return text.slice(11, step >= 60000 ? 16 : step >= 1000 ? 19 : 23)
    }
    const labels = [stamp(first.start)]
    if (values.length > 4) labels.push(stamp(values[Math.floor(values.length / 2)].start))
    if (values.length > 1) labels.push(stamp(last.start))
    return labels
  })
  const matches = deskUI.derive(() =>
    byTime(
      filterRows(filtered.value, {
        range: scope.value,
      }),
      newest.value,
    ),
  )
  const selected = deskUI.derive(() => {
    if (preview.value) return { ...preview.value, count: rangeTotals(filtered.value, preview.value).total }
    if (hovered.value) return hovered.value
    return scope.value ? { ...scope.value, count: matches.value.length } : null
  })
  const pages = deskUI.derive(() => Math.max(1, Math.ceil(matches.value.length / pageSize)))
  const slice = deskUI.derive(() => matches.value.slice((page.value - 1) * pageSize, page.value * pageSize))
  const chain = deskUI.derive(() => {
    if (!inspected.value?.traceId) return []
    return byTime(
      filterRows(rows.value, {
        traceId: inspected.value.traceId,
      }),
      false,
    )
  })
  const hasFilter = deskUI.derive(
    () => !!(query.value || service.value || level.value || traceId.value || scope.value),
  )
  const multiDay = deskUI.derive(() => {
    const first = matches.value.find((r) => r.time !== null)?.stamp.slice(0, 10)
    return first && matches.value.some((r) => r.time !== null && r.stamp.slice(0, 10) !== first)
  })
  deskUI.track(
    [query, service, traceId, level, rows],
    () => {
      // A search or level change must not silently broaden the time window.
      anchor = null
      drag = null
      hovered.value = preview.value = null
    },
    {
      flush: 'sync',
    },
  )
  deskUI.track(rows, () => {
    inspectorKey.value++
  })
  deskUI.track(matches, (current) => {
    page.value = 1
    if (list.value) list.value.scrollTop = 0
    if (!current.includes(inspected.value)) inspected.value = current[0] || null
  })
  deskUI.track(page, () => {
    if (list.value) list.value.scrollTop = 0
  })
  function interval(bin) {
    const start = dateTime(bin.start),
      end = dateTime(bin.end - 1)
    if (bin.end - bin.start === 1) return start
    const last = start.slice(0, 10) === end.slice(0, 10) ? end.slice(11) : end
    return start.replace(/\.000$/, '') + ' – ' + last.replace(/\.000$/, '')
  }
  function setTimeRange(range) {
    scope.value = range
    anchor = null
    hovered.value = preview.value = null
  }
  function selectBin(bin, extend) {
    if (extend && anchor) scope.value = span(anchor, bin)
    else {
      const clear = scope.value?.start === bin.start && scope.value?.end === bin.end
      anchor = scope.value = clear ? null : bin
    }
    hovered.value = null
  }
  function startSelection(event, bin) {
    skipClick = false
    if (event.button !== 0 || !event.isPrimary) return
    drag = { bin, x: event.clientX, id: event.pointerId }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function updateSelection(event) {
    if (drag?.id !== event.pointerId || (Math.abs(event.clientX - drag.x) < 4 && !preview.value)) return
    const rect = event.currentTarget.parentElement.getBoundingClientRect()
    const i = Math.floor(((event.clientX - rect.left) * bins.value.length) / rect.width)
    const bin = bins.value[Math.max(0, Math.min(i, bins.value.length - 1))]
    const next = span(drag.bin, bin)
    if (preview.value?.start !== next.start || preview.value?.end !== next.end) preview.value = next
  }
  function finishSelection(event) {
    if (drag?.id !== event.pointerId) return
    updateSelection(event)
    if (preview.value) {
      anchor = drag.bin
      scope.value = preview.value
      preview.value = hovered.value = null
      skipClick = true
    }
    drag = null
  }
  function moveFocus(e, step) {
    const buttons = [...e.currentTarget.parentElement.querySelectorAll('button:not(:disabled)')]
    const target = buttons[buttons.indexOf(e.currentTarget) + step]
    target?.focus()
    return target
  }
  function resetFilters() {
    service.value = level.value = traceId.value = query.value = ''
    setTimeRange(null)
  }
  function focusTrace(id) {
    resetFilters()
    traceId.value = id
    newest.value = false
    mobileDetail.value?.close()
  }
  function loadSample() {
    source.value = ''
    rows.value = sample
    resetFilters()
    newest.value = true
    page.value = 1
    sideOpen.value = true
    inspected.value = incident
  }
  function inspect(row, explicit = true) {
    inspected.value = row
    sideOpen.value = true
    if (compact.value && !mobileDetail.value.open) mobileDetail.value.showModal()
    if (!explicit || !demo.value || row.traceId !== TRACE) return
    if (row.data.status === 503) found.value = true
    if (found.value && row.data.status === 200 && !complete.value) {
      complete.value = true
      window.dispatchEvent(
        new CustomEvent('desk-complete', {
          detail: 'log',
        }),
      )
    }
  }
  function commute(delta) {
    page.value += delta
    if (slice.value.length && sideOpen.value) inspected.value = slice.value[0]
  }
  function exercise() {
    resetFilters()
    query.value = 'MO20261208108'
    newest.value = true
    inspectorKey.value++
    inspect(incident, false)
  }
  function syncLayout() {
    compact.value = desk.value.clientWidth <= 1000
    if (!compact.value) mobileDetail.value?.close()
  }
  function alertUser(text) {
    clearTimeout(timer)
    notice.value = text
    timer = setTimeout(() => {
      notice.value = ''
    }, 4200)
  }
  function openImport() {
    fileError.value = filename.value = importText.value = ''
    importing.value.showModal()
  }
  function cancelRead() {
    readId++
    loading.value = false
    fileInput.value.value = ''
    importText.value = filename.value = ''
  }
  async function selectFile(file) {
    if (!file) return
    cancelRead()
    const active = readId
    loading.value = true
    fileError.value = ''
    try {
      if (file.size > MAX_FILE) throw new Error('每次最多导入 2 MiB，请拆分文件。')
      const buffer = await file.arrayBuffer()
      if (active !== readId) return
      importText.value = new TextDecoder('utf-8', {
        fatal: true,
      }).decode(buffer)
      filename.value = file.name
    } catch (error) {
      if (active === readId)
        fileError.value = error instanceof TypeError ? '无法读取，请检查 UTF-8 编码。' : error.message
    } finally {
      if (active === readId) loading.value = false
    }
  }
  function importNow() {
    let parsed
    try {
      parsed = readLogs(importText.value)
    } catch (error) {
      fileError.value = error.message
      return
    }
    resetFilters()
    newest.value = true
    source.value = filename.value || '粘贴的日志'
    rows.value = parsed.rows
    sideOpen.value = true
    importing.value.close()
    alertUser(
      '已导入 ' +
        rows.value.length +
        ' 条' +
        (parsed.malformed ? '，其中 ' + parsed.malformed + ' 行无效 JSON 按文本保留' : ''),
    )
  }
  function download() {
    const href = URL.createObjectURL(
      new Blob([toJSONL(matches.value)], {
        type: 'application/x-ndjson;charset=utf-8',
      }),
    )
    const link = document.createElement('a')
    link.href = href
    link.download = 'logdesk-results.jsonl'
    link.click()
    setTimeout(() => URL.revokeObjectURL(href), 1000)
    exporting.value.close()
  }
  function shortcuts(e) {
    if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open]')) return
    if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      input.value.focus()
      input.value.select()
    }
  }
  deskUI.mountEffect(() => {
    // The lesson panel can resize the workspace without changing the viewport.
    syncLayout()
    observer = new ResizeObserver(syncLayout)
    observer.observe(desk.value)
    window.addEventListener('keydown', shortcuts)
  })
  deskUI.cleanupEffect(() => {
    clearTimeout(timer)
    readId++
    observer?.disconnect()
    window.removeEventListener('keydown', shortcuts)
  })
  return () => (
    <>
      <section
        {...deskUI.attributeProps($input)}
        data-ui-fc4a695f={''}
        ref={deskUI.attach(desk)}
        aria-label={'日志检索工作区'}
        className={'logdesk'}
      >
        <div data-ui-fc4a695f={''} className={'toolbar'}>
          <div data-ui-fc4a695f={''} className={'source'}>
            {demo.value ? (
              <Logs data-ui-fc4a695f={''} size={18} />
            ) : (
              <FileText data-ui-fc4a695f={''} size={18} />
            )}
            <strong data-ui-fc4a695f={''} title={source.value} className={'cut'}>
              {deskUI.text(source.value || '订单服务')}
            </strong>
            {demo.value ? (
              <span data-ui-fc4a695f={''} className={'tag'}>
                {'示例'}
              </span>
            ) : (
              <button
                data-ui-fc4a695f={''}
                type={'button'}
                title={'恢复示例'}
                aria-label={'恢复示例'}
                onClick={loadSample}
                className={'icon'}
              >
                <RotateCcw data-ui-fc4a695f={''} size={15} />
              </button>
            )}
          </div>
          <label data-ui-fc4a695f={''} className={'search'}>
            <Search data-ui-fc4a695f={''} size={17} />
            <input
              data-ui-fc4a695f={''}
              ref={deskUI.attach(input)}
              value={query.value ?? ''}
              aria-label={'搜索日志'}
              placeholder={'搜索消息、服务、Trace ID 或字段'}
              maxLength={180}
              spellCheck={'false'}
              autoComplete={'off'}
              onChange={($event: any) => {
                query.value = $event.target.value
              }}
              onKeyDown={($event: any) => {
                if ($event.key === 'Escape') {
                  query.value = ''
                }
              }}
            />
            {query.value ? (
              <button
                data-ui-fc4a695f={''}
                type={'button'}
                aria-label={'清空搜索'}
                className={'icon'}
                onClick={($event: any) => {
                  query.value = ''
                  input.value.focus()
                }}
              >
                <X data-ui-fc4a695f={''} size={15} />
              </button>
            ) : (
              <kbd data-ui-fc4a695f={''}>
                {deskUI.text(command)}
                {' K'}
              </kbd>
            )}
          </label>
          <div data-ui-fc4a695f={''} className={'actions'}>
            <button
              data-ui-fc4a695f={''}
              aria-label={'导出结果'}
              disabled={!matches.value.length}
              className={'btn'}
              onClick={($event: any) => {
                exporting.value.showModal()
              }}
            >
              <Download data-ui-fc4a695f={''} size={16} />
              <span data-ui-fc4a695f={''}>{'导出结果'}</span>
            </button>
            <button data-ui-fc4a695f={''} onClick={openImport} className={'btn primary'}>
              <Upload data-ui-fc4a695f={''} size={16} />
              {'导入日志'}
            </button>
          </div>
        </div>
        {editingRange.value && bounds.value ? (
          <TimeRange
            rows={filtered.value}
            bounds={bounds.value}
            value={scope.value}
            onChange={setTimeRange}
            onClose={() => {
              editingRange.value = false
            }}
          />
        ) : null}
        <div data-ui-fc4a695f={''} className={'layout'}>
          <section data-ui-fc4a695f={''} aria-label={'日志列表'} className={'stream'}>
            <section data-ui-fc4a695f={''} aria-label={'日志分布'} className={'chart'}>
              <div data-ui-fc4a695f={''} className={'bar-head'}>
                <h2 data-ui-fc4a695f={''}>{'日志分布'}</h2>
                <small data-ui-fc4a695f={''}>{'UTC+8'}</small>
                {undated.value ? (
                  <small data-ui-fc4a695f={''}>
                    {'无时间 '}
                    {deskUI.text(undated.value)}
                  </small>
                ) : null}
                <span data-ui-fc4a695f={''} className={'spacer'} />
                <button
                  data-ui-fc4a695f=""
                  className="link log-time-trigger"
                  aria-label="时间范围"
                  title={
                    bounds.value
                      ? '自定义时间范围，也可在图中拖选或按住 Shift 点击'
                      : '当前日志没有可识别的时间'
                  }
                  disabled={!bounds.value}
                  aria-haspopup="dialog"
                  onClick={() => {
                    editingRange.value = true
                  }}
                >
                  <CalendarRange size={15} />
                  <span>时间范围</span>
                </button>
                {demo.value ? (
                  <button data-ui-fc4a695f={''} onClick={exercise} className={'link'}>
                    <deskUI.Dynamic
                      data-ui-fc4a695f={''}
                      as={complete.value ? CircleCheck : CircleHelp}
                      size={15}
                    />
                    {'订单排障 '}
                  </button>
                ) : null}
              </div>
              <div data-ui-fc4a695f={''} role={'group'} aria-label={'级别筛选'} className={'legend'}>
                <button
                  data-ui-fc4a695f={''}
                  aria-pressed={!level.value}
                  onClick={($event: any) => {
                    level.value = ''
                  }}
                >
                  {'全部 '}
                  <b data-ui-fc4a695f={''}>{deskUI.text(within.value.length)}</b>
                </button>
                {deskUI.entries(LEVELS).map(([kind], $index0) => (
                  <React.Fragment key={kind}>
                    {counts.value[kind] || level.value === kind ? (
                      <button
                        data-ui-fc4a695f={''}
                        aria-pressed={level.value === kind}
                        onClick={($event: any) => {
                          level.value = level.value === kind ? '' : kind
                        }}
                      >
                        <span data-ui-fc4a695f={''} className={deskUI.classes('dot', kind)} />
                        {deskUI.text(kind)}
                        <b data-ui-fc4a695f={''}>{deskUI.text(counts.value[kind])}</b>
                      </button>
                    ) : null}
                  </React.Fragment>
                ))}
              </div>
              {bins.value.length ? (
                <div data-ui-fc4a695f={''} className={'histogram'}>
                  <div
                    data-ui-fc4a695f={''}
                    className={'bars'}
                    onMouseLeave={($event: any) => {
                      hovered.value = null
                    }}
                  >
                    {deskUI.entries(bins.value).map(([bin, i], $index1) => (
                      <button
                        data-ui-fc4a695f={''}
                        key={bin.start}
                        type={'button'}
                        aria-label={interval(bin) + '，' + bin.count + ' 条日志'}
                        aria-pressed={overlaps(highlighted.value, bin)}
                        data-index={i}
                        title="拖动选取时段，或用 Shift + 方向键扩选"
                        onPointerDown={(event) => startSelection(event, bin)}
                        onPointerMove={updateSelection}
                        onPointerUp={finishSelection}
                        onLostPointerCapture={() => {
                          drag = preview.value = null
                        }}
                        tabIndex={i === 0 ? 0 : -1}
                        disabled={!bin.count}
                        className={deskUI.classes({
                          dim: highlighted.value && !overlaps(highlighted.value, bin),
                        })}
                        onMouseEnter={($event: any) => {
                          hovered.value = bin
                        }}
                        onFocus={($event: any) => {
                          hovered.value = bin
                        }}
                        onBlur={($event: any) => {
                          hovered.value = null
                        }}
                        onKeyDown={($event: any) => {
                          if ($event.key === 'Escape') {
                            drag = null
                            setTimeRange(null)
                          }
                          if (['ArrowLeft', 'ArrowRight'].includes($event.key)) {
                            $event.preventDefault()
                            const target = moveFocus($event, $event.key === 'ArrowLeft' ? -1 : 1)
                            if ($event.shiftKey && target) {
                              if (!anchor) anchor = bin
                              selectBin(bins.value[Number(target.dataset.index)], true)
                            }
                          }
                        }}
                        onClick={(event) => {
                          if (!skipClick || event.detail === 0) selectBin(bin, event.shiftKey)
                          skipClick = false
                        }}
                      >
                        {deskUI.entries(LEVELS).map(([kind], $index2) => (
                          <span
                            data-ui-fc4a695f={''}
                            key={kind}
                            className={deskUI.classes([
                              kind,
                              {
                                top: kind === LEVELS.findLast((k) => bin[k]),
                              },
                            ])}
                            style={deskUI.styles({
                              height: (100 * bin[kind]) / max.value + '%',
                            })}
                          />
                        ))}
                      </button>
                    ))}
                  </div>
                  {selected.value ? (
                    <div data-ui-fc4a695f={''} className={'chart-label'}>
                      {deskUI.text(interval(selected.value))}
                      {' · '}
                      {deskUI.text(selected.value.count)}
                      {' 条'}
                    </div>
                  ) : (
                    <div data-ui-fc4a695f={''} className={'axis'}>
                      {deskUI.entries(axis.value).map(([label, i], $index3) => (
                        <span data-ui-fc4a695f={''} key={i}>
                          {deskUI.text(label)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <p data-ui-fc4a695f={''} className={'uncharted'}>
                  {deskUI.text(
                    filtered.value.length ? '日志中没有可识别的时间，以下按原始行号排列。' : '暂无匹配记录',
                  )}
                </p>
              )}
            </section>
            <div data-ui-fc4a695f={''} className={'controls'}>
              <h2 data-ui-fc4a695f={''}>
                {'日志流 '}
                <span data-ui-fc4a695f={''}>{deskUI.text(matches.value.length)}</span>
              </h2>
              <span data-ui-fc4a695f={''} className={'spacer'} />
              {hasFilter.value ? (
                <button data-ui-fc4a695f={''} onClick={resetFilters} className={'link'}>
                  {'重置'}
                </button>
              ) : null}
              <label data-ui-fc4a695f={''} className={'select'}>
                <ListFilter data-ui-fc4a695f={''} size={15} />
                <select
                  data-ui-fc4a695f={''}
                  value={service.value ?? ''}
                  aria-label={'筛选服务'}
                  onChange={($event: any) => {
                    service.value = $event.target.value
                  }}
                >
                  <option data-ui-fc4a695f={''} value={''}>
                    {'全部服务'}
                  </option>
                  {deskUI.entries(services.value).map(([name], $index4) => (
                    <option data-ui-fc4a695f={''} key={name} value={name}>
                      {deskUI.text(name)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                data-ui-fc4a695f={''}
                disabled={!bins.value.length}
                className={'btn sort'}
                onClick={($event: any) => {
                  newest.value = !newest.value
                }}
              >
                <deskUI.Dynamic
                  data-ui-fc4a695f={''}
                  as={newest.value ? ArrowDownWideNarrow : ArrowUpNarrowWide}
                  size={15}
                />{' '}
                {deskUI.text(!bins.value.length ? '原始顺序' : newest.value ? '最新优先' : '最早优先')}
              </button>
            </div>
            {scope.value || traceId.value ? (
              <div data-ui-fc4a695f={''} className={'chips'}>
                {traceId.value ? (
                  <button
                    data-ui-fc4a695f={''}
                    className={'tag'}
                    onClick={($event: any) => {
                      traceId.value = ''
                    }}
                  >
                    <span data-ui-fc4a695f={''} className={'cut'}>
                      {deskUI.text(traceId.value)}
                    </span>
                    <X data-ui-fc4a695f={''} size={14} />
                  </button>
                ) : null}
                {scope.value ? (
                  <button
                    data-ui-fc4a695f={''}
                    className={'tag'}
                    onClick={($event: any) => {
                      setTimeRange(null)
                    }}
                    aria-label="清除时间范围"
                    title={interval(scope.value)}
                  >
                    <span className="cut" data-ui-fc4a695f="">
                      {interval(scope.value)}
                    </span>
                    <X data-ui-fc4a695f={''} size={14} />
                  </button>
                ) : null}
              </div>
            ) : null}
            <div data-ui-fc4a695f={''} className={'record heading'}>
              <span data-ui-fc4a695f={''}>{deskUI.text(bins.value.length ? '时间' : '行号')}</span>
              <span data-ui-fc4a695f={''}>{'级别'}</span>
              <span data-ui-fc4a695f={''}>{'服务'}</span>
              <span data-ui-fc4a695f={''}>{'消息'}</span>
            </div>
            {slice.value.length ? (
              <div data-ui-fc4a695f={''} ref={deskUI.attach(list)} className={'records'}>
                {deskUI.entries(slice.value).map(([row, i], $index5) => (
                  <button
                    data-ui-fc4a695f={''}
                    key={row.id}
                    tabIndex={
                      inspected.value === row || (!slice.value.includes(inspected.value) && !i) ? 0 : -1
                    }
                    className={deskUI.classes('record', {
                      chosen: inspected.value === row && (compact.value || sideOpen.value),
                    })}
                    onKeyDown={($event: any) => {
                      if ($event.key === 'ArrowUp') {
                        $event.preventDefault()
                        moveFocus($event, -1)
                      }
                      if ($event.key === 'ArrowDown') {
                        $event.preventDefault()
                        moveFocus($event, 1)
                      }
                    }}
                    onClick={($event: any) => {
                      inspect(row)
                    }}
                  >
                    <span data-ui-fc4a695f={''} title={row.stamp} className={'stamp'}>
                      {multiDay.value && row.time !== null ? (
                        <span data-ui-fc4a695f={''}>{deskUI.text(row.stamp.slice(0, 10))}</span>
                      ) : null}
                      {deskUI.text(row.time === null ? '#' + row.id : row.stamp.slice(11))}
                    </span>
                    <span data-ui-fc4a695f={''} className={deskUI.classes('level', row.level)}>
                      {deskUI.text(row.level)}
                    </span>
                    <span data-ui-fc4a695f={''} title={row.service} className={'service cut'}>
                      {deskUI.text(row.service)}
                    </span>
                    <span data-ui-fc4a695f={''} title={row.message} className={'message cut'}>
                      {deskUI.text(row.message)}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div data-ui-fc4a695f={''} className={'empty'}>
                <Search data-ui-fc4a695f={''} size={22} />
                <p data-ui-fc4a695f={''}>{'没有找到匹配的日志'}</p>
                <button data-ui-fc4a695f={''} onClick={resetFilters} className={'link'}>
                  {'清除筛选条件'}
                </button>
              </div>
            )}
            <footer data-ui-fc4a695f={''} className={'pager'}>
              <span data-ui-fc4a695f={''}>
                {'共 '}
                {deskUI.text(matches.value.length)}
                {' 条'}
              </span>
              <span data-ui-fc4a695f={''} className={'spacer'} />
              <button
                data-ui-fc4a695f={''}
                aria-label={'上一页'}
                disabled={page.value === 1}
                className={'icon'}
                onClick={($event: any) => {
                  commute(-1)
                }}
              >
                <ChevronLeft data-ui-fc4a695f={''} size={16} />
              </button>
              <span data-ui-fc4a695f={''}>
                {deskUI.text(page.value)}
                {' / '}
                {deskUI.text(pages.value)}
              </span>
              <button
                data-ui-fc4a695f={''}
                aria-label={'下一页'}
                disabled={page.value === pages.value}
                className={'icon'}
                onClick={($event: any) => {
                  commute(1)
                }}
              >
                <ChevronRight data-ui-fc4a695f={''} size={16} />
              </button>
            </footer>
          </section>
          {compact.value ? (
            <dialog
              data-ui-fc4a695f={''}
              ref={deskUI.attach(mobileDetail)}
              aria-label={'日志详情'}
              className={'mobile-detail'}
            >
              {inspected.value ? (
                <Inspector
                  data-ui-fc4a695f={''}
                  key={inspectorKey.value}
                  row={inspected.value}
                  chain={chain.value}
                  demo={demo.value}
                  found={found.value}
                  complete={complete.value}
                  onTrace={focusTrace}
                  onSelect={inspect}
                  onClose={($event: any) => {
                    mobileDetail.value.close()
                  }}
                />
              ) : null}
            </dialog>
          ) : inspected.value && sideOpen.value ? (
            <Inspector
              data-ui-fc4a695f={''}
              key={inspectorKey.value}
              row={inspected.value}
              chain={chain.value}
              demo={demo.value}
              found={found.value}
              complete={complete.value}
              onTrace={focusTrace}
              onSelect={inspect}
              onClose={($event: any) => {
                sideOpen.value = false
              }}
            />
          ) : null}
        </div>
        <dialog
          data-ui-fc4a695f={''}
          ref={deskUI.attach(importing)}
          aria-labelledby={'import-title'}
          onClose={cancelRead}
          className={'modal'}
        >
          <div data-ui-fc4a695f={''} className={'modal-head'}>
            <h2 data-ui-fc4a695f={''} id={'import-title'}>
              {'导入日志'}
            </h2>
            <button
              data-ui-fc4a695f={''}
              aria-label={'关闭导入'}
              className={'icon'}
              onClick={($event: any) => {
                importing.value.close()
              }}
            >
              <X data-ui-fc4a695f={''} size={17} />
            </button>
          </div>
          <p data-ui-fc4a695f={''}>
            {'支持 UTF-8 的 JSONL 和普通文本，每行一条。最多 2 MiB、10,000 条。导入会替换当前日志。'}
          </p>
          <input
            data-ui-fc4a695f={''}
            ref={deskUI.attach(fileInput)}
            aria-label={'日志文件'}
            type={'file'}
            hidden={true}
            accept={'.jsonl,.log,.txt,.ndjson,.json,text/plain'}
            onChange={($event: any) => {
              selectFile($event.target.files[0])
            }}
          />
          <button
            data-ui-fc4a695f={''}
            className={'dropzone'}
            onClick={($event: any) => {
              fileInput.value.click()
            }}
            onDragOver={($event: any) => {
              $event.preventDefault()
            }}
            onDrop={($event: any) => {
              $event.preventDefault()
              selectFile($event.dataTransfer.files[0])
            }}
          >
            <Upload data-ui-fc4a695f={''} size={20} />
            <strong data-ui-fc4a695f={''}>
              {deskUI.text(loading.value ? '正在读取' : filename.value || '选择文件或拖放至此')}
            </strong>
          </button>
          <textarea
            data-ui-fc4a695f={''}
            value={importText.value ?? ''}
            disabled={loading.value}
            aria-label={'粘贴日志'}
            placeholder={'也可以直接粘贴日志文本'}
            autoComplete={'off'}
            spellCheck={'false'}
            onChange={($event: any) => {
              deskUI.invoke(($event: any) => {
                importText.value = $event.target.value
              }, $event)
              deskUI.invoke(($event: any) => {
                filename.value = ''
                fileError.value = ''
              }, $event)
            }}
          />
          {fileError.value ? (
            <p data-ui-fc4a695f={''} role={'alert'} className={'error'}>
              {deskUI.text(fileError.value)}
            </p>
          ) : null}
          <p data-ui-fc4a695f={''} className={'notice'}>
            <ShieldCheck data-ui-fc4a695f={''} size={16} />
            {'仅在当前页面解析。请先移除敏感数据。'}
          </p>
          <div data-ui-fc4a695f={''} className={'actions'}>
            <button
              data-ui-fc4a695f={''}
              className={'btn'}
              onClick={($event: any) => {
                importing.value.close()
              }}
            >
              {'取消'}
            </button>
            <button
              data-ui-fc4a695f={''}
              disabled={loading.value}
              onClick={importNow}
              className={'btn primary'}
            >
              {'开始导入'}
            </button>
          </div>
        </dialog>
        <dialog
          data-ui-fc4a695f={''}
          ref={deskUI.attach(exporting)}
          aria-labelledby={'export-title'}
          className={'modal'}
        >
          <div data-ui-fc4a695f={''} className={'modal-head'}>
            <h2 data-ui-fc4a695f={''} id={'export-title'}>
              {'导出 '}
              {deskUI.text(matches.value.length)}
              {' 条日志'}
            </h2>
            <button
              data-ui-fc4a695f={''}
              aria-label={'关闭导出'}
              className={'icon'}
              onClick={($event: any) => {
                exporting.value.close()
              }}
            >
              <X data-ui-fc4a695f={''} size={17} />
            </button>
          </div>
          <p data-ui-fc4a695f={''}>
            {'JSONL 包含所有匹配页的时间、级别、服务名、链路 ID 和消息，按当前排序下载。'}
          </p>
          <p data-ui-fc4a695f={''} className={'notice'}>
            <ShieldCheck data-ui-fc4a695f={''} size={16} />
            {'已遮蔽常见凭据字段，消息与标识仍可能含有敏感信息，请先核对再分享。'}
          </p>
          <div data-ui-fc4a695f={''} className={'actions'}>
            <button
              data-ui-fc4a695f={''}
              className={'btn'}
              onClick={($event: any) => {
                exporting.value.close()
              }}
            >
              {'取消'}
            </button>
            <button data-ui-fc4a695f={''} onClick={download} className={'btn primary'}>
              <Download data-ui-fc4a695f={''} size={16} />
              {'下载 JSONL'}
            </button>
          </div>
        </dialog>
        {notice.value ? (
          <div data-ui-fc4a695f={''} role={'status'} className={'toast'}>
            <ClipboardCheck data-ui-fc4a695f={''} size={15} />
            {deskUI.text(notice.value)}
          </div>
        ) : null}
      </section>
    </>
  )
})
