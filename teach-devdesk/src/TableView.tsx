import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import {
  Clipboard,
  Download,
  Search,
  ChevronLeft,
  ChevronRight,
  Columns3,
  ArrowDown,
  ArrowUp,
} from 'lucide-react'
import { csvText, jsonText, matchRows } from './table-data.mjs'
import { convert } from './sheet-client.js'
import { saveBlob } from './media.js'
import { notify } from '../../packages/shared/client'
import './TableView.module-view.css'

export default deskUI.view('TableView', ($input, $send) => {
  const props = $input
  const filter = deskUI.cell('')
  const format = deskUI.cell('xlsx')
  const page = deskUI.cell(1)
  const sort = deskUI.cell(null)
  const hidden = deskUI.cell([])
  const busy = deskUI.cell(false)
  const error = deskUI.cell('')
  const popup = deskUI.cell(null)
  const step = 30
  const columns = deskUI.derive(() =>
    props.table.columns
      .map((key, index) => ({
        key,
        index,
      }))
      .filter((c) => !hidden.value.includes(c.index)),
  )
  const matching = deskUI.derive(() =>
    matchRows(
      props.table.rows,
      columns.value.map((c) => c.index),
      filter.value,
      sort.value,
    ),
  )
  const pages = deskUI.derive(() => Math.max(1, Math.ceil(matching.value.length / step)))
  const view = deskUI.derive(() => matching.value.slice((page.value - 1) * step, page.value * step))
  const canSave = deskUI.derive(() => !!matching.value.length && !busy.value)
  const grid = deskUI.cell(null)
  let job
  deskUI.track([matching, columns], () => {
    page.value = 1
    error.value = ''
    job?.abort()
    if (grid.value) grid.value.scrollTop = 0
  })
  deskUI.track(page, () => {
    grid.value.scrollTop = 0
  })
  deskUI.track(hidden, () => {
    if (hidden.value.includes(sort.value?.index)) sort.value = null
  })
  deskUI.cleanupEffect(() => job?.abort())
  function order(index) {
    if (sort.value?.index !== index)
      sort.value = {
        index,
        direction: 1,
      }
    else if (sort.value.direction === 1)
      sort.value = {
        index,
        direction: -1,
      }
    else sort.value = null
  }
  async function save(copy = false) {
    if (!canSave.value) return
    const keys = columns.value.map((c) => c.key)
    const rows = matching.value.map((row) => columns.value.map((c) => row[c.index]))
    const ext = copy ? 'json' : format.value
    const name = 'devdesk-data.' + ext
    const formats = {
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      json: 'application/json',
      csv: 'text/csv;charset=utf-8',
    }
    busy.value = true
    error.value = ''
    const controller = (job = new AbortController())
    try {
      let output
      if (ext === 'xlsx') {
        const result = await convert(
          {
            export: {
              columns: keys,
              rows,
            },
          },
          controller.signal,
        )
        if (controller.signal.aborted) return
        output = result.bytes
      } else output = ext === 'csv' ? '\ufeff' + csvText(keys, rows) : jsonText(keys, rows)
      if (copy) {
        await navigator.clipboard.writeText(output)
        notify('已复制 ' + rows.length + ' 条 JSON 记录')
      } else
        saveBlob(
          new Blob([output], {
            type: formats[ext],
          }),
          name,
        )
    } catch (err) {
      if (!controller.signal.aborted)
        error.value = err.name === 'NotAllowedError' ? '无法访问剪贴板，请直接下载 JSON。' : err.message
    } finally {
      busy.value = false
    }
  }
  return () => (
    <>
      <div {...deskUI.attributeProps($input)} data-ui-f84f5ebf={''} className={'table-view'}>
        <div data-ui-f84f5ebf={''} className={'grid-controls'}>
          <label data-ui-f84f5ebf={''} className={'input query'}>
            <Search data-ui-f84f5ebf={''} size={14} />
            <input
              data-ui-f84f5ebf={''}
              value={filter.value ?? ''}
              type={'search'}
              aria-label={'筛选可见列'}
              placeholder={'筛选可见列…'}
              onChange={($event: any) => {
                filter.value = $event.target.value
              }}
            />
          </label>
          <button
            data-ui-f84f5ebf={''}
            className={'btn'}
            onClick={($event: any) => {
              popup.value.showModal()
            }}
          >
            <Columns3 data-ui-f84f5ebf={''} size={14} />
            {'列 '}
            {deskUI.text(columns.value.length)}
            {'/'}
            {deskUI.text($input.table.columns.length)}
          </button>
          <div data-ui-f84f5ebf={''} className={'spacer'} />
          <button
            data-ui-f84f5ebf={''}
            disabled={!canSave.value}
            className={'btn'}
            onClick={($event: any) => {
              save(true)
            }}
          >
            <Clipboard data-ui-f84f5ebf={''} size={14} />
            {'复制 JSON'}
          </button>
          <select
            data-ui-f84f5ebf={''}
            aria-label={'表格导出格式'}
            value={format.value ?? ''}
            disabled={busy.value}
            className={'input'}
            onChange={($event: any) => {
              format.value = $event.target.value
            }}
          >
            <option data-ui-f84f5ebf={''} value={'xlsx'}>
              {'Excel (.xlsx)'}
            </option>
            <option data-ui-f84f5ebf={''} value={'csv'}>
              {'CSV'}
            </option>
            <option data-ui-f84f5ebf={''} value={'json'}>
              {'JSON'}
            </option>
          </select>
          <button
            data-ui-f84f5ebf={''}
            disabled={!canSave.value}
            className={'btn primary'}
            onClick={($event: any) => {
              save()
            }}
          >
            <Download data-ui-f84f5ebf={''} size={15} />
            {deskUI.text(busy.value ? '处理中…' : '导出 ' + matching.value.length + ' 行')}
          </button>
        </div>
        {error.value ? (
          <div data-ui-f84f5ebf={''} role={'alert'} className={'dev-error'}>
            {deskUI.text(error.value)}
          </div>
        ) : null}
        <div
          data-ui-f84f5ebf={''}
          ref={deskUI.attach(grid)}
          role={'region'}
          aria-label={'表格数据'}
          tabIndex={0}
          className={'sheet-grid'}
        >
          <table data-ui-f84f5ebf={''}>
            <thead data-ui-f84f5ebf={''}>
              <tr data-ui-f84f5ebf={''}>
                <th data-ui-f84f5ebf={''} scope={'col'}>
                  {'#'}
                </th>
                {deskUI.entries(columns.value).map(([{ index, key }], $index0) => (
                  <th
                    data-ui-f84f5ebf={''}
                    key={index}
                    scope={'col'}
                    aria-sort={
                      sort.value?.index === index
                        ? sort.value.direction === 1
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      data-ui-f84f5ebf={''}
                      title={key}
                      onClick={($event: any) => {
                        order(index)
                      }}
                    >
                      <span data-ui-f84f5ebf={''} className={'truncate'}>
                        {deskUI.text(key)}
                      </span>
                      {sort.value?.index === index ? (
                        <deskUI.Dynamic
                          data-ui-f84f5ebf={''}
                          as={sort.value.direction === 1 ? ArrowUp : ArrowDown}
                          size={13}
                        />
                      ) : null}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody data-ui-f84f5ebf={''}>
              {deskUI.entries(view.value).map(([row, i], $index1) => (
                <tr data-ui-f84f5ebf={''} key={i}>
                  <th data-ui-f84f5ebf={''} scope={'row'}>
                    {deskUI.text((page.value - 1) * step + i + 1)}
                  </th>
                  {deskUI.entries(columns.value).map(([{ index }], $index2) => (
                    <td
                      data-ui-f84f5ebf={''}
                      key={index}
                      title={String(row[index] ?? '')}
                      className={deskUI.classes(typeof row[index])}
                    >
                      {row[index] === null ? (
                        <i data-ui-f84f5ebf={''} className={'muted'}>
                          {'null'}
                        </i>
                      ) : (
                        <React.Fragment>{deskUI.text(row[index])}</React.Fragment>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {!view.value.length ? (
            <p data-ui-f84f5ebf={''} className={'dev-empty'}>
              {'没有匹配的行。'}
            </p>
          ) : null}
        </div>
        <div data-ui-f84f5ebf={''} className={'grid-footer'}>
          <span data-ui-f84f5ebf={''} aria-live={'polite'}>
            {deskUI.text(matching.value.length)}
            {' / '}
            {deskUI.text($input.table.rows.length)}
            {' 行'}
          </span>
          <span data-ui-f84f5ebf={''} className={'optional'}>
            {'导出全部匹配行，保留可见列和排序'}
          </span>
          <div data-ui-f84f5ebf={''} className={'spacer'} />
          <button
            data-ui-f84f5ebf={''}
            aria-label={'上一页'}
            disabled={page.value <= 1}
            className={'icon-btn'}
            onClick={($event: any) => {
              page.value--
            }}
          >
            <ChevronLeft data-ui-f84f5ebf={''} size={16} />
          </button>
          <span data-ui-f84f5ebf={''}>
            {deskUI.text(page.value)}
            {' / '}
            {deskUI.text(pages.value)}
          </span>
          <button
            data-ui-f84f5ebf={''}
            aria-label={'下一页'}
            disabled={page.value >= pages.value}
            className={'icon-btn'}
            onClick={($event: any) => {
              page.value++
            }}
          >
            <ChevronRight data-ui-f84f5ebf={''} size={16} />
          </button>
        </div>
        <dialog
          data-ui-f84f5ebf={''}
          ref={deskUI.attach(popup)}
          aria-label={'选择可见列'}
          className={'desk-dialog'}
          onClick={($event: any) => {
            if ($event.target === $event.currentTarget) {
              popup.value.close()
            }
          }}
        >
          <div data-ui-f84f5ebf={''} className={'columns-body'}>
            <div data-ui-f84f5ebf={''} className={'grid-footer'}>
              <strong data-ui-f84f5ebf={''}>{'选择可见列'}</strong>
              <div data-ui-f84f5ebf={''} className={'spacer'} />
              <button
                data-ui-f84f5ebf={''}
                className={'btn sm'}
                onClick={($event: any) => {
                  hidden.value = []
                }}
              >
                {'显示全部'}
              </button>
            </div>
            <div data-ui-f84f5ebf={''} className={'column-list'}>
              {deskUI.entries($input.table.columns).map(([name, i], $index3) => (
                <label data-ui-f84f5ebf={''} key={i}>
                  <input
                    data-ui-f84f5ebf={''}
                    type={'checkbox'}
                    checked={!hidden.value.includes(i)}
                    disabled={columns.value.length === 1 && !hidden.value.includes(i)}
                    onChange={($event: any) => {
                      hidden.value = $event.target.checked
                        ? hidden.value.filter((n) => n !== i)
                        : [...hidden.value, i]
                    }}
                  />{' '}
                  {deskUI.text(name)}
                </label>
              ))}
            </div>
            <button
              data-ui-f84f5ebf={''}
              className={'btn primary'}
              onClick={($event: any) => {
                popup.value.close()
              }}
            >
              {'完成'}
            </button>
          </div>
        </dialog>
      </div>
    </>
  )
})
