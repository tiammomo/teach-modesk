import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { Dices, RefreshCw } from 'lucide-react'
import { presets, sampleTable } from './table-data.mjs'
import TableView from './TableView.tsx'
import './MockTool.module-view.css'

export default deskUI.view('MockTool', ($input, $send) => {
  const kind = deskUI.cell('orders')
  const count = deskUI.cell(50)
  const seed = deskUI.cell(108)
  const table = deskUI.handle(null)
  const error = deskUI.cell('')
  const version = deskUI.cell(0)
  function generate(random = false) {
    try {
      if (random) seed.value = 1 + Math.floor(Math.random() * 999999)
      table.value = sampleTable(kind.value, count.value, seed.value)
      version.value++
      error.value = ''
    } catch (e) {
      error.value = e.message
      table.value = null
    }
  }
  generate()
  return () => (
    <>
      <section
        {...deskUI.attributeProps($input)}
        data-ui-8623fce6={''}
        aria-label={'模拟数据'}
        className={'dev-tool'}
      >
        <div data-ui-8623fce6={''} className={'dev-bar'}>
          <div data-ui-8623fce6={''} role={'group'} aria-label={'数据模板'} className={'dev-options'}>
            {deskUI.entries(presets).map(([name, id], $index0) => (
              <button
                data-ui-8623fce6={''}
                key={id}
                aria-pressed={kind.value === id}
                onClick={($event: any) => {
                  kind.value = id
                  generate()
                }}
              >
                {deskUI.text(name)}
              </button>
            ))}
          </div>
          <label data-ui-8623fce6={''}>
            {'条数'}
            <input
              data-ui-8623fce6={''}
              type={'number'}
              min={'1'}
              max={'1000'}
              value={count.value ?? ''}
              className={'input'}
              onChange={($event: any) => {
                deskUI.invoke(($event: any) => {
                  count.value = deskUI.numberInput($event.target.value)
                }, $event)
                deskUI.invoke(($event: any) => {
                  table.value = null
                }, $event)
              }}
              onKeyDown={($event: any) => {
                if ($event.key === 'Enter') {
                  generate()
                }
              }}
            />
          </label>
          <label data-ui-8623fce6={''}>
            {'种子'}
            <input
              data-ui-8623fce6={''}
              type={'number'}
              min={'1'}
              max={'999999'}
              value={seed.value ?? ''}
              className={'input'}
              onChange={($event: any) => {
                deskUI.invoke(($event: any) => {
                  seed.value = deskUI.numberInput($event.target.value)
                }, $event)
                deskUI.invoke(($event: any) => {
                  table.value = null
                }, $event)
              }}
              onKeyDown={($event: any) => {
                if ($event.key === 'Enter') {
                  generate()
                }
              }}
            />
          </label>
          <button
            data-ui-8623fce6={''}
            className={'btn primary'}
            onClick={($event: any) => {
              generate()
            }}
          >
            <RefreshCw data-ui-8623fce6={''} size={14} />
            {'生成数据'}
          </button>
          <button
            data-ui-8623fce6={''}
            className={'btn'}
            onClick={($event: any) => {
              generate(true)
            }}
          >
            <Dices data-ui-8623fce6={''} size={14} />
            {'随机种子'}
          </button>
        </div>
        <p data-ui-8623fce6={''} className={'note'}>
          {'虚构测试数据 · 使用相同模板、条数与种子可重复生成相同结果。最多生成 1000 条。'}
        </p>
        {table.value ? (
          <TableView data-ui-8623fce6={''} table={table.value} key={version.value} />
        ) : error.value ? (
          <div data-ui-8623fce6={''} role={'alert'} className={'dev-error'}>
            {deskUI.text(error.value)}
          </div>
        ) : (
          <p data-ui-8623fce6={''} className={'dev-empty'}>
            {'按回车或点击「生成数据」查看新结果。'}
          </p>
        )}
      </section>
    </>
  )
})
