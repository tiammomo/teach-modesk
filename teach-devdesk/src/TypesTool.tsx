import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { CheckCircle2, CircleAlert, Copy, Download, RotateCcw } from 'lucide-react'
import SourcePanel from './SourcePanel.tsx'
import CodePane from './CodePane.tsx'
import { order } from './inspect-sample.js'
import { useInspection, copyText } from './inspection.js'
import { saveBlob } from './media.js'
import './TypesTool.module-view.css'

export default deskUI.view('TypesTool', ($input, $send) => {
  const source = deskUI.cell(order)
  const defaults = {
    name: 'Order',
    optional: false,
    readonly: false,
  }
  const settings = deskUI.store({
    ...defaults,
  })
  const { result, error, pending } = useInspection('types', source, settings)
  function reset() {
    source.value = order
    Object.assign(settings, defaults)
  }
  function save() {
    saveBlob(
      new Blob([result.value.code], {
        type: 'text/plain;charset=utf-8',
      }),
      'devdesk-types.ts',
    )
  }
  return () => (
    <>
      <section
        {...deskUI.attributeProps($input)}
        data-ui-4fdcd3db={''}
        aria-label={'JSON 转 TypeScript'}
        className={'dev-tool types-tool'}
      >
        <div data-ui-4fdcd3db={''} className={'dev-bar'}>
          <label data-ui-4fdcd3db={''}>
            {'类型名'}
            <input
              data-ui-4fdcd3db={''}
              value={settings.name ?? ''}
              maxLength={64}
              spellCheck={'false'}
              autoComplete={'off'}
              className={'input mono'}
              onChange={($event: any) => {
                settings.name = $event.target.value
              }}
            />
          </label>
          <label data-ui-4fdcd3db={''}>
            <input
              data-ui-4fdcd3db={''}
              type={'checkbox'}
              checked={!!settings.optional}
              onChange={($event: any) => {
                settings.optional = $event.target.checked
              }}
            />
            {'全部可选'}
          </label>
          <label data-ui-4fdcd3db={''}>
            <input
              data-ui-4fdcd3db={''}
              type={'checkbox'}
              checked={!!settings.readonly}
              onChange={($event: any) => {
                settings.readonly = $event.target.checked
              }}
            />
            {'只读'}
          </label>
          <div data-ui-4fdcd3db={''} className={'spacer'} />
          <button data-ui-4fdcd3db={''} onClick={reset} className={'btn ghost'}>
            <RotateCcw data-ui-4fdcd3db={''} size={15} />
            {'示例'}
          </button>
          <button
            data-ui-4fdcd3db={''}
            onClick={save}
            disabled={deskUI.read(pending) || !deskUI.read(result)}
            className={'btn'}
          >
            <Download data-ui-4fdcd3db={''} size={15} />
            {'下载 .ts'}
          </button>
          <button
            data-ui-4fdcd3db={''}
            disabled={deskUI.read(pending) || !deskUI.read(result)}
            className={'btn primary'}
            onClick={($event: any) => {
              copyText(deskUI.read(result).code, '已复制 TypeScript 类型')
            }}
          >
            <Copy data-ui-4fdcd3db={''} size={15} />
            {'复制类型'}
          </button>
        </div>
        <div data-ui-4fdcd3db={''} className={'dev-grid'}>
          <SourcePanel
            data-ui-4fdcd3db={''}
            modelValue={source.value}
            onUpdateModelValue={($value: any) => {
              source.value = $value
            }}
          />
          <section data-ui-4fdcd3db={''} aria-busy={deskUI.read(pending)} className={'dev-pane'}>
            <div data-ui-4fdcd3db={''} className={'dev-title'}>
              <h2 data-ui-4fdcd3db={''}>{'类型定义'}</h2>
              {deskUI.read(result) && !deskUI.read(pending) ? (
                <span data-ui-4fdcd3db={''} className={'dev-success'}>
                  <CheckCircle2 data-ui-4fdcd3db={''} size={14} />
                  {'TypeScript'}
                </span>
              ) : null}
            </div>
            {deskUI.read(error) ? (
              <div data-ui-4fdcd3db={''} role={'alert'} className={'dev-error'}>
                <CircleAlert data-ui-4fdcd3db={''} size={17} />
                {deskUI.text(deskUI.read(error))}
              </div>
            ) : deskUI.read(result) ? (
              <React.Fragment>
                {deskUI.read(result).unsafe ? (
                  <p data-ui-4fdcd3db={''} className={'warning'}>
                    {'长整数可能超出 JavaScript 的精确范围。字段仍推断为 number，编号建议由接口返回字符串。'}
                  </p>
                ) : null}
                <CodePane
                  data-ui-4fdcd3db={''}
                  label={'TypeScript 类型'}
                  value={deskUI.read(result).code}
                  readonly={true}
                  wrap={true}
                />
                <div data-ui-4fdcd3db={''} className={'dev-detail'}>
                  {'合并所有数组样本，部分对象缺少的字段用 ? 标注。'}
                </div>
              </React.Fragment>
            ) : (
              <p data-ui-4fdcd3db={''} className={'dev-empty'}>
                {deskUI.text(deskUI.read(pending) ? '生成中…' : '输入 JSON 后自动推断类型。')}
              </p>
            )}
          </section>
        </div>
      </section>
    </>
  )
})
