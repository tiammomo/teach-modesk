import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { ArrowDown, Download, RotateCcw, CircleCheck } from 'lucide-react'
import { download } from './history.mjs'
import './ConflictLab.module-view.css'

export default deskUI.view('ConflictLab', ($input, $send) => {
  const { source } = $input
  const file = (body) => 'export function billable(orders) {\n' + body + '\n}\n'
  const a = '  return orders.filter(o => o.paidAt)'
  const b = "  return orders.filter(o => o.status !== 'refunded')"
  const variants = source
    ? [
        {
          label: '当前版本',
          name: 'ours · 2',
          text: source.ours,
        },
        {
          label: '合入版本',
          name: 'theirs · 3',
          text: source.theirs,
        },
      ]
    : [
        {
          label: '当前分支',
          name: 'main',
          text: file(a),
        },
        {
          label: '合入分支',
          name: 'fix/refund',
          text: file(b),
        },
      ]
  const original = source
    ? '<<<<<<< ours\n' + source.ours + '\n=======\n' + source.theirs + '\n>>>>>>> theirs\n'
    : file('<<<<<<< HEAD\n' + a + '\n=======\n' + b + '\n>>>>>>> fix/refund')
  const filename = source ? source.path.split('/').pop() + '.merged.txt' : 'billable.js'
  const output = deskUI.cell(original)
  const blocked = deskUI.derive(
    () => !output.value.trim() || /^\s*(?:<{7}|={7}|>{7}|\|{7})/m.test(output.value),
  )
  return () => (
    <>
      <section {...deskUI.attributeProps($input)} data-ui-83ce49ae={''} className={'lab'}>
        <h2 data-ui-83ce49ae={''}>{deskUI.text($input.source ? '编辑冲突副本' : '合并冲突练习')}</h2>
        {$input.source ? (
          <p data-ui-83ce49ae={''}>
            <code data-ui-83ce49ae={''}>{deskUI.text($input.source.path)}</code>
            {' · 对照索引中的双方完整文件。关闭窗口将丢弃草稿，请先导出。'}
          </p>
        ) : (
          <p data-ui-83ce49ae={''}>
            {'练习文件 '}
            <code data-ui-83ce49ae={''}>{'billable.js'}</code>
            {' · 仅保留已支付且未退款的订单。选择一个版本，再编辑结果以同时满足两个条件。'}
          </p>
        )}
        <div data-ui-83ce49ae={''} className={'versions'}>
          {deskUI.entries(variants).map(([variant], $index0) => (
            <div data-ui-83ce49ae={''} key={variant.name}>
              <header data-ui-83ce49ae={''}>
                {deskUI.text(variant.label)} <code data-ui-83ce49ae={''}>{deskUI.text(variant.name)}</code>
              </header>
              <pre data-ui-83ce49ae={''} tabIndex={0}>
                {deskUI.text(variant.text)}
              </pre>
              <button
                data-ui-83ce49ae={''}
                className={'btn sm'}
                onClick={($event: any) => {
                  output.value = variant.text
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
          <span data-ui-83ce49ae={''} className={'spacer'} />
          <button
            data-ui-83ce49ae={''}
            className={'btn sm'}
            onClick={($event: any) => {
              output.value = original
            }}
          >
            <RotateCcw data-ui-83ce49ae={''} size={14} />
            {deskUI.text($input.source ? '重置副本' : '重置练习')}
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
