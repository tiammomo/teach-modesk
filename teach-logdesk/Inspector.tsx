import * as React from 'react'
import * as deskUI from '../classroom/desk/state'
import { CircleCheck, Clipboard, ClipboardCheck, GitFork, Lightbulb, X } from 'lucide-react'
import { TRACE } from './model.mjs'
import './Inspector.module-view.css'

export default deskUI.view(
  'Inspector',
  ($input, $send) => {
    const props = $input
    const emit = $send
    const tab = deskUI.cell('chain'),
      copied = deskUI.cell(''),
      body = deskUI.cell(null)
    const active = deskUI.derive(() => (props.chain.length && tab.value === 'chain' ? 'chain' : 'fields'))
    const current = deskUI.derive(() => props.chain.indexOf(props.row))
    const data = deskUI.derive(() =>
      Object.entries(props.row.data).filter(([, value]) => value !== undefined),
    )
    const first = deskUI.derive(() => props.chain[0]?.time)
    const windowSize = 40
    const page = deskUI.cell(0)
    const offset = deskUI.derive(() => page.value * windowSize)
    const visible = deskUI.derive(() => props.chain.slice(offset.value, offset.value + windowSize))
    function delta(time) {
      if (time === null || first.value === null) return '—'
      const ms = time - first.value
      return ms < 1000
        ? '+' + ms + ' ms'
        : '+' +
            (ms / 1000).toLocaleString('zh-CN', {
              maximumFractionDigits: 3,
            }) +
            ' s'
    }
    async function copy() {
      const row = props.row
      try {
        await navigator.clipboard.writeText(JSON.stringify(row.data, null, 2))
        if (props.row === row) copied.value = '已复制字段'
      } catch {
        if (props.row === row) copied.value = '请手动选择并复制字段'
      }
    }
    deskUI.track(
      () => props.row,
      () => {
        copied.value = ''
        page.value = Math.max(0, Math.floor(current.value / windowSize))
        deskUI.afterPaint(() => {
          if (active.value === 'chain') {
            const element = body.value?.querySelector('.active')
            if (!element) return
            const box = body.value.getBoundingClientRect()
            const row = element.getBoundingClientRect()
            if (row.top < box.top || row.bottom > box.bottom) body.value.scrollTop += row.top - box.top - 20
          } else if (body.value) body.value.scrollTop = 0
        })
      },
      {
        immediate: true,
      },
    )
    return () => (
      <>
        <aside
          {...deskUI.attributeProps($input)}
          data-ui-7493f83d={''}
          aria-label={'事件详情'}
          className={'inspector'}
        >
          <header data-ui-7493f83d={''}>
            <h2 data-ui-7493f83d={''}>{'事件详情'}</h2>
            <span data-ui-7493f83d={''} className={'index'}>
              {'#'}
              {deskUI.text($input.row.id)}
            </span>
            <span data-ui-7493f83d={''} className={'filler'} />
            <button
              data-ui-7493f83d={''}
              title={'复制已处理的字段'}
              aria-label={'复制已处理的字段'}
              onClick={copy}
              className={'icon'}
            >
              <deskUI.Dynamic
                data-ui-7493f83d={''}
                as={copied.value === '已复制字段' ? ClipboardCheck : Clipboard}
                size={16}
              />
            </button>
            <button
              data-ui-7493f83d={''}
              aria-label={'关闭详情'}
              className={'icon'}
              onClick={($event: any) => {
                emit('close')
              }}
            >
              <X data-ui-7493f83d={''} size={17} />
            </button>
          </header>
          {copied.value ? (
            <div data-ui-7493f83d={''} role={'status'} className={'copy-note'}>
              {deskUI.text(copied.value)}
            </div>
          ) : null}
          <div data-ui-7493f83d={''} className={'summary'}>
            <div data-ui-7493f83d={''} className={'summary-head'}>
              <span data-ui-7493f83d={''} className={deskUI.classes('level', $input.row.level)}>
                {deskUI.text($input.row.level)}
              </span>
              <time data-ui-7493f83d={''}>{deskUI.text($input.row.stamp)}</time>
            </div>
            <strong data-ui-7493f83d={''}>{deskUI.text($input.row.service)}</strong>
            <p data-ui-7493f83d={''}>{deskUI.text($input.row.message)}</p>
          </div>
          {$input.demo && $input.row.traceId === TRACE ? (
            <section
              data-ui-7493f83d={''}
              className={deskUI.classes('exercise', {
                done: $input.complete,
              })}
            >
              <deskUI.Dynamic
                data-ui-7493f83d={''}
                as={$input.complete ? CircleCheck : Lightbulb}
                size={17}
              />
              {$input.complete ? (
                <span data-ui-7493f83d={''}>{'已核对通知重试结果。首次请求返回 503，重试返回 200。'}</span>
              ) : $input.found ? (
                <span data-ui-7493f83d={''}>
                  {'已找到 503。沿同一链路选择重试成功的日志，确认邮件服务是否恢复。'}
                </span>
              ) : (
                <span data-ui-7493f83d={''}>{'订单已创建，通知为什么延迟？选择链路中返回 503 的日志。'}</span>
              )}
            </section>
          ) : null}
          <div data-ui-7493f83d={''} className={'tabs'}>
            <button
              data-ui-7493f83d={''}
              disabled={!$input.chain.length}
              aria-pressed={active.value === 'chain'}
              onClick={($event: any) => {
                tab.value = 'chain'
              }}
            >
              {'请求链路 '}
              <b data-ui-7493f83d={''}>{deskUI.text($input.chain.length)}</b>
            </button>
            <button
              data-ui-7493f83d={''}
              aria-pressed={active.value === 'fields'}
              onClick={($event: any) => {
                tab.value = 'fields'
              }}
            >
              {'全部字段 '}
              <b data-ui-7493f83d={''}>{deskUI.text(data.value.length)}</b>
            </button>
          </div>
          <div data-ui-7493f83d={''} ref={deskUI.attach(body)} className={'body'}>
            {active.value === 'chain' ? (
              <React.Fragment>
                <div data-ui-7493f83d={''} className={'trace-head'}>
                  <span data-ui-7493f83d={''}>{'Trace ID'}</span>
                  <button
                    data-ui-7493f83d={''}
                    onClick={($event: any) => {
                      emit('trace', $input.row.traceId)
                    }}
                  >
                    <GitFork data-ui-7493f83d={''} size={14} />
                    {'仅看此链路'}
                  </button>
                </div>
                <code data-ui-7493f83d={''}>{deskUI.text($input.row.traceId)}</code>
                <ol data-ui-7493f83d={''} aria-label={'按时间排列的同链路事件'}>
                  {deskUI.entries(visible.value).map(([event], $index0) => (
                    <li data-ui-7493f83d={''} key={event.id}>
                      <span data-ui-7493f83d={''} className={deskUI.classes('node', event.level)} />
                      <button
                        data-ui-7493f83d={''}
                        aria-current={event === $input.row ? 'step' : undefined}
                        className={deskUI.classes({
                          active: event === $input.row,
                        })}
                        onClick={($event: any) => {
                          emit('select', event)
                        }}
                      >
                        <span data-ui-7493f83d={''} className={'event'}>
                          <strong data-ui-7493f83d={''}>{deskUI.text(event.service)}</strong>
                          <small data-ui-7493f83d={''}>{deskUI.text(delta(event.time))}</small>
                        </span>
                        <span data-ui-7493f83d={''} className={'text'}>
                          {deskUI.text(event.message)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
                {$input.chain.length > windowSize ? (
                  <div data-ui-7493f83d={''} className={'trace-head'}>
                    <button
                      data-ui-7493f83d={''}
                      disabled={!offset.value}
                      onClick={($event: any) => {
                        page.value--
                        body.value.scrollTop = 0
                      }}
                    >
                      {'上一组'}
                    </button>
                    <span data-ui-7493f83d={''}>
                      {deskUI.text(offset.value + 1)}
                      {' – '}
                      {deskUI.text(offset.value + visible.value.length)}
                      {' / '}
                      {deskUI.text($input.chain.length)}
                    </span>
                    <button
                      data-ui-7493f83d={''}
                      disabled={offset.value + windowSize >= $input.chain.length}
                      onClick={($event: any) => {
                        page.value++
                        body.value.scrollTop = 0
                      }}
                    >
                      {'下一组'}
                    </button>
                  </div>
                ) : null}
              </React.Fragment>
            ) : (
              <React.Fragment>
                {deskUI.entries(data.value).map(([[name, value]], $index1) => (
                  <dl data-ui-7493f83d={''} key={name}>
                    <dt data-ui-7493f83d={''}>{deskUI.text(name)}</dt>
                    <dd data-ui-7493f83d={''}>
                      {deskUI.text(typeof value === 'string' ? value : JSON.stringify(value, null, 2))}
                    </dd>
                  </dl>
                ))}
              </React.Fragment>
            )}
          </div>
        </aside>
      </>
    )
  },
  () => ({ demo: false, found: false, complete: false }),
)
