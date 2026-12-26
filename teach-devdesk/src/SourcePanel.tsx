import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { Eraser, FolderOpen, WrapText } from 'lucide-react'
import { notify } from '../../packages/shared/client'
import CodePane from './CodePane.tsx'

export default deskUI.view(
  'SourcePanel',
  ($input, $send) => {
    const props = $input
    const value = deskUI.binding($input, 'modelValue')
    const wrap = deskUI.cell(true)
    const file = deskUI.cell()
    async function read(e) {
      const selected = e.target.files[0]
      if (!selected) return
      e.target.value = ''
      if (selected.size > 512 * 1024) return notify('文件超过 512 KiB，请缩小后再试。', 'error')
      const initial = value.value
      try {
        const text = new TextDecoder('utf-8', {
          fatal: true,
        }).decode(await selected.arrayBuffer())
        if (initial !== value.value) return notify('输入已有改动，请重新选择文件。', 'info')
        value.value = text.replace(/\r\n?/g, '\n')
      } catch {
        notify('请使用 UTF-8 文本文件。', 'error')
      }
    }
    return () => (
      <>
        <section {...deskUI.attributeProps($input)} className={'dev-pane'}>
          <div className={'dev-title'}>
            <h2>{deskUI.text(props.format === 'json' ? 'JSON 输入' : '文本输入')}</h2>
            <div className={'spacer'} />
            <button
              className={'btn sm ghost'}
              onClick={($event: any) => {
                file.value.click()
              }}
            >
              <FolderOpen size={15} />
              {'打开文件'}
            </button>
            <input
              ref={deskUI.attach(file)}
              type={'file'}
              hidden={true}
              aria-label={'输入文件'}
              onChange={read}
            />
            <button
              aria-label={'自动换行'}
              title={'自动换行'}
              aria-pressed={wrap.value}
              className={'icon-btn'}
              onClick={($event: any) => {
                wrap.value = !wrap.value
              }}
            >
              <WrapText size={16} />
            </button>
            <button
              aria-label={'清空输入'}
              title={'清空输入'}
              className={'icon-btn'}
              onClick={($event: any) => {
                value.value = ''
              }}
            >
              <Eraser size={15} />
            </button>
          </div>
          <CodePane
            label={'输入文本'}
            format={$input.format}
            value={value.value}
            wrap={wrap.value}
            onEdit={($event: any) => {
              value.value = $event
            }}
          />
          <div className={'dev-detail'}>
            <span>{'UTF-8'}</span>
            <span>
              {deskUI.text(value.value ? value.value.split('\n').length : 0)}
              {' 行'}
            </span>
          </div>
        </section>
      </>
    )
  },
  () => ({ format: 'json' }),
)
