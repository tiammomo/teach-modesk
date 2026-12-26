import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { FolderOpen, RotateCcw, X } from 'lucide-react'
import { fileLimit, sampleTable } from './table-data.mjs'
import TableView from './TableView.tsx'
import { convert } from './sheet-client.js'
import './SheetTool.module-view.css'

export default deskUI.view('SheetTool', ($input, $send) => {
  const input = deskUI.cell(null)
  const sheets = deskUI.handle([])
  const active = deskUI.cell(0)
  const name = deskUI.cell('')
  const busy = deskUI.cell(false)
  const error = deskUI.cell('')
  const version = deskUI.cell(0)
  let job
  function show(tables, title) {
    job?.abort()
    version.value++
    active.value = 0
    sheets.value = tables
    name.value = title
    error.value = ''
    busy.value = false
  }
  function example() {
    show([sampleTable('orders', 52, 108), sampleTable('products', 20, 108)], '订单与商品示例')
  }
  example()
  async function load(file) {
    if (!file) return
    show([], file.name)
    const controller = (job = new AbortController())
    const ext = file.name.split('.').pop().toLowerCase()
    busy.value = true
    try {
      if (!['xlsx', 'json', 'csv'].includes(ext)) throw new Error('请选择 XLSX、CSV 或 JSON 文件。')
      if (file.size > fileLimit || !file.size) throw new Error('请使用 4 MiB 以内的非空文件。')
      const { tables } = await convert(
        {
          ext,
          buffer: await file.arrayBuffer(),
        },
        controller.signal,
      )
      if (!controller.signal.aborted) show(tables, file.name)
    } catch (err) {
      if (!controller.signal.aborted) {
        error.value = err.message
        busy.value = false
      }
    }
  }
  deskUI.cleanupEffect(() => job?.abort())
  return () => (
    <>
      <section
        {...deskUI.attributeProps($input)}
        data-ui-50c2976a={''}
        aria-label={'表格转换'}
        className={'dev-tool'}
        onDragOver={($event: any) => {
          $event.preventDefault()
        }}
        onDrop={($event: any) => {
          $event.preventDefault()
          load($event.dataTransfer.files[0])
        }}
      >
        <div data-ui-50c2976a={''} className={'dev-bar'}>
          <input
            data-ui-50c2976a={''}
            ref={deskUI.attach(input)}
            type={'file'}
            hidden={true}
            aria-label={'本机表格'}
            accept={'.xlsx,.json,.csv'}
            onChange={($event: any) => {
              load($event.target.files[0])
              $event.target.value = ''
            }}
          />
          <button
            data-ui-50c2976a={''}
            className={'btn primary'}
            onClick={($event: any) => {
              input.value.click()
            }}
          >
            <FolderOpen data-ui-50c2976a={''} size={15} />
            {'打开表格'}
          </button>
          <button data-ui-50c2976a={''} onClick={example} className={'btn ghost'}>
            <RotateCcw data-ui-50c2976a={''} size={14} />
            {'示例'}
          </button>
          <span data-ui-50c2976a={''} title={name.value} className={'truncate'}>
            {deskUI.text(name.value)}
          </span>
          {name.value ? (
            <button
              data-ui-50c2976a={''}
              aria-label={'移除表格'}
              className={'icon-btn'}
              onClick={($event: any) => {
                show([], '')
              }}
            >
              <X data-ui-50c2976a={''} size={15} />
            </button>
          ) : null}
          <div data-ui-50c2976a={''} className={'spacer'} />
          {sheets.value.length > 1 ? (
            <select
              data-ui-50c2976a={''}
              value={active.value ?? ''}
              aria-label={'工作表'}
              className={'input'}
              onChange={($event: any) => {
                active.value = $event.target.value
              }}
            >
              {deskUI.entries(sheets.value).map(([sheet, i], $index0) => (
                <option data-ui-50c2976a={''} key={i} value={i}>
                  {deskUI.text(sheet.name)}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        <p data-ui-50c2976a={''} className={'note'}>
          {'可拖入 XLSX、UTF-8 CSV 或 JSON 对象数组。首行作列名，按值转换，不保留公式与样式。仅导出当前表。'}
        </p>
        {error.value ? (
          <p data-ui-50c2976a={''} role={'alert'} className={'dev-error'}>
            {deskUI.text(error.value)}
          </p>
        ) : busy.value ? (
          <p data-ui-50c2976a={''} role={'status'} className={'dev-empty'}>
            {'正在本地读取表格…'}
          </p>
        ) : sheets.value.length ? (
          <React.Fragment>
            {sheets.value[active.value].hasHiddenCells ? (
              <p data-ui-50c2976a={''} role={'status'} className={'note warning'}>
                {'原表中隐藏的行或列已展开并参与导出，请先核对筛选结果和所选列。'}
              </p>
            ) : null}
            <TableView
              data-ui-50c2976a={''}
              table={sheets.value[active.value]}
              key={version.value + '-' + active.value}
            />
          </React.Fragment>
        ) : (
          <p data-ui-50c2976a={''} className={'dev-empty'}>
            {'请选择或拖入文件，最大 4 MiB。'}
          </p>
        )}
      </section>
    </>
  )
})
