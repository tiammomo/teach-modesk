import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { ArrowDown, Download, RotateCcw, CircleCheck } from 'lucide-react'
import { download } from './history.mjs'
import './TextMerge.module-view.css'

export default deskUI.view('TextMerge', ($input, $send) => {
  const { source } = $input
  const variants = deskUI.store([
    { label: '当前版本', name: 'ours', text: source?.ours ?? '' },
    { label: '合入版本', name: 'theirs', text: source?.theirs ?? '' },
  ])
  const original = source
    ? '<<<<<<< ours\n' + source.ours + '\n=======\n' + source.theirs + '\n>>>>>>> theirs\n'
    : ''
  const filename = source ? source.path.split('/').pop() + '.merged.txt' : 'merged.txt'
  const output = deskUI.cell(original)
  const previous = deskUI.cell<string | null>(null)
  function replace(text: string) {
    if (text === output.value) return
    previous.value = output.value
    output.value = text
  }
  function combine() {
    const [a, b] = variants
    replace(a.text + (a.text.endsWith('\n') ? '' : '\n') + b.text)
  }
  const blocked = deskUI.derive(
    () => !output.value.trim() || /^\s*(?:<{7}|={7}|>{7}|\|{7})/m.test(output.value),
  )
  return () => (
    <>
      <section {...deskUI.attributeProps($input)} data-ui-83ce49ae={''} className={'merge-editor'}>
        <h2 data-ui-83ce49ae={''}>{deskUI.text($input.source ? '编辑冲突副本' : '文本合并')}</h2>
        {$input.source ? (
          <p data-ui-83ce49ae={''}>
            <code data-ui-83ce49ae={''}>{deskUI.text($input.source.path)}</code>
            {' · 对照索引中的双方完整文件。关闭窗口将丢弃草稿，请先导出。'}
          </p>
        ) : (
          <p data-ui-83ce49ae={''}>
            {'粘贴两份文本，选用其中一份或依次拼接。可在下方继续编辑，刷新或关闭前请先导出。'}
          </p>
        )}
        <div data-ui-83ce49ae={''} className={'versions'}>
          {deskUI.entries(variants).map(([variant], $index0) => (
            <div data-ui-83ce49ae={''} key={variant.name}>
              <header data-ui-83ce49ae={''}>
                {deskUI.text(variant.label)} <code data-ui-83ce49ae={''}>{deskUI.text(variant.name)}</code>
              </header>
              {source ? (
                <pre data-ui-83ce49ae={''} tabIndex={0}>
                  {deskUI.text(variant.text)}
                </pre>
              ) : (
                <textarea
                  data-ui-83ce49ae={''}
                  className="mono"
                  aria-label={variant.label}
                  value={variant.text}
                  placeholder={'粘贴' + variant.label + '的文本'}
                  wrap="off"
                  spellCheck={false}
                  onChange={(event) => {
                    variant.text = event.target.value
                  }}
                />
              )}
              <button
                disabled={!variant.text}
                data-ui-83ce49ae={''}
                className={'btn sm'}
                onClick={($event: any) => {
                  replace(variant.text)
                }}
              >
                <ArrowDown data-ui-83ce49ae={''} size={14} />
                {'采用'}
                {deskUI.text(variant.label)}
              </button>
            </div>
          ))}
        </div>
        <header data-ui-83ce49ae={''}>
          {'合并结果 '}
          {!source && (
            <button className="btn sm" disabled={!variants[0].text || !variants[1].text} onClick={combine}>
              依次拼接
            </button>
          )}
          {previous.value !== null && (
            <button
              className="btn sm"
              onClick={() => {
                output.value = previous.value
                previous.value = null
              }}
            >
              撤销替换
            </button>
          )}
          <span data-ui-83ce49ae={''} className={'spacer'} />
          <button
            data-ui-83ce49ae={''}
            className={'btn sm'}
            onClick={($event: any) => {
              replace(original)
            }}
          >
            <RotateCcw data-ui-83ce49ae={''} size={14} />
            {deskUI.text($input.source ? '重置副本' : '清空结果')}
          </button>
        </header>
        <textarea
          data-ui-83ce49ae={''}
          value={output.value ?? ''}
          aria-label={'合并结果'}
          spellCheck={'false'}
          wrap={'off'}
          className={'mono'}
          onChange={($event: any) => {
            output.value = $event.target.value
          }}
        />
        <footer data-ui-83ce49ae={''}>
          {blocked.value ? (
            <span data-ui-83ce49ae={''} className={'muted'}>
              {'请填写内容并清除冲突标记。'}
            </span>
          ) : (
            <span data-ui-83ce49ae={''}>
              <CircleCheck data-ui-83ce49ae={''} size={14} />
              {' 未检测到冲突标记，请自行验证逻辑。'}
            </span>
          )}
          <button
            data-ui-83ce49ae={''}
            disabled={blocked.value}
            className={'btn primary'}
            onClick={($event: any) => {
              download(output.value, filename)
            }}
          >
            <Download data-ui-83ce49ae={''} size={15} />
            {'导出结果'}
          </button>
        </footer>
        <p data-ui-83ce49ae={''}>
          {'编辑在浏览器内完成。导出的文件由你自行检查和保存，工作区和暂存区都不会被修改。'}
        </p>
      </section>
    </>
  )
})
