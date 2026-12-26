import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { Clock3, Copy, CalendarDays, CircleAlert } from 'lucide-react'
import { cronPreview } from './cron.mjs'
import { notify } from '../../packages/shared/client'
import './CronTool.module-view.css'

export default deskUI.view('CronTool', ($input, $send) => {
  const presets = [
    ['每 15 分钟', '*/15 * * * *'],
    ['每天零点', '0 0 * * *'],
    ['周一至周五 09:00', '0 9 * * 1-5'],
    ['每月 1 日', '0 8 1 * *'],
    ['每 30 秒', '*/30 * * * * *'],
  ]
  const zones = [
    ...new Set([
      'Asia/Shanghai',
      'UTC',
      Intl.DateTimeFormat().resolvedOptions().timeZone,
      'Asia/Tokyo',
      'Europe/London',
      'America/New_York',
      'America/Los_Angeles',
      ...(Intl.supportedValuesOf?.('timeZone') || []),
    ]),
  ]
  const expression = deskUI.cell(presets[2][1])
  const timezone = deskUI.cell('Asia/Shanghai')
  const stamp = () => new Date().toISOString().slice(0, 19)
  const reference = deskUI.cell(stamp())
  const count = deskUI.cell(5)
  const result = deskUI.derive(() => {
    try {
      return cronPreview(expression.value, timezone.value, reference.value + 'Z', count.value)
    } catch (e) {
      return {
        error: e.message,
      }
    }
  })
  async function copy(list) {
    const content = list
      ? result.value.runs.map((r) => [r.local, timezone.value, r.utc + ' UTC'].join('\t')).join('\n')
      : expression.value.trim()
    try {
      await navigator.clipboard.writeText(content)
      notify(list ? '已复制时间表' : '已复制表达式')
    } catch {
      notify('请手动复制。', 'error')
    }
  }
  return () => (
    <>
      <section
        {...deskUI.attributeProps($input)}
        data-ui-81eda0b5={''}
        aria-label={'Cron 解析'}
        className={'cron-tool'}
      >
        <div data-ui-81eda0b5={''} className={'dev-bar'}>
          {deskUI.entries(presets).map(([[label, pattern]], $index0) => (
            <button
              data-ui-81eda0b5={''}
              key={pattern}
              aria-pressed={expression.value === pattern}
              className={deskUI.classes('btn sm', {
                primary: expression.value === pattern,
              })}
              onClick={($event: any) => {
                expression.value = pattern
              }}
            >
              {deskUI.text(label)}
            </button>
          ))}
        </div>
        <div data-ui-81eda0b5={''} className={'cron-split'}>
          <div data-ui-81eda0b5={''} className={'cron-settings'}>
            <label data-ui-81eda0b5={''} htmlFor={'cron-expr'}>
              {'Cron 表达式'}
            </label>
            <div data-ui-81eda0b5={''} className={'input-row'}>
              <input
                data-ui-81eda0b5={''}
                id={'cron-expr'}
                value={expression.value ?? ''}
                maxLength={160}
                autoComplete={'off'}
                spellCheck={'false'}
                className={'input mono expr'}
                onChange={($event: any) => {
                  expression.value = $event.target.value
                }}
              />
              <button
                data-ui-81eda0b5={''}
                title={'复制表达式'}
                aria-label={'复制表达式'}
                disabled={!!result.value.error}
                className={'icon-btn'}
                onClick={($event: any) => {
                  copy(false)
                }}
              >
                <Copy data-ui-81eda0b5={''} size={15} />
              </button>
            </div>
            {result.value.error ? (
              <div data-ui-81eda0b5={''} role={'alert'} className={'dev-error'}>
                <CircleAlert data-ui-81eda0b5={''} size={17} />
                {deskUI.text(result.value.error)}
              </div>
            ) : (
              <div data-ui-81eda0b5={''} className={'cron-parts'}>
                {deskUI.entries(result.value.parts).map(([part], $index1) => (
                  <div data-ui-81eda0b5={''} key={part.label}>
                    <span data-ui-81eda0b5={''}>{deskUI.text(part.label)}</span>
                    <code data-ui-81eda0b5={''}>{deskUI.text(part.value)}</code>
                    <small data-ui-81eda0b5={''}>{deskUI.text(part.range)}</small>
                  </div>
                ))}
              </div>
            )}
            <p data-ui-81eda0b5={''} className={'muted'}>
              {'5 段从分钟开始，默认在 0 秒执行。6 段从秒开始。星期日可写 0 或 7，周一至周五为 1-5。'}
            </p>
            {result.value.either ? (
              <p data-ui-81eda0b5={''} className={'either'}>
                {'日和星期同时指定时，满足其中一项即可。'}
              </p>
            ) : null}
            <label data-ui-81eda0b5={''} htmlFor={'cron-zone'}>
              {'执行时区'}
            </label>
            <select
              data-ui-81eda0b5={''}
              id={'cron-zone'}
              value={timezone.value ?? ''}
              className={'input'}
              onChange={($event: any) => {
                timezone.value = $event.target.value
              }}
            >
              {deskUI.entries(zones).map(([zone], $index2) => (
                <option data-ui-81eda0b5={''} key={zone}>
                  {deskUI.text(zone)}
                </option>
              ))}
            </select>
            <label data-ui-81eda0b5={''} htmlFor={'cron-start'}>
              {'参考时间（UTC）'}
            </label>
            <div data-ui-81eda0b5={''} className={'input-row'}>
              <input
                data-ui-81eda0b5={''}
                type={'datetime-local'}
                step={'1'}
                id={'cron-start'}
                value={reference.value ?? ''}
                className={'input'}
                onChange={($event: any) => {
                  reference.value = $event.target.value
                }}
              />
              <button
                data-ui-81eda0b5={''}
                title={'设为当前时间'}
                aria-label={'设为当前时间'}
                className={'icon-btn'}
                onClick={($event: any) => {
                  reference.value = stamp()
                }}
              >
                <Clock3 data-ui-81eda0b5={''} size={16} />
              </button>
            </div>
            <p data-ui-81eda0b5={''} className={'muted'}>
              {'只计算参考时间之后的执行计划。调整时区可对照同一表达式在各地的执行时间。不会创建任务。'}
            </p>
          </div>
          <section data-ui-81eda0b5={''} className={'cron-results'}>
            <div data-ui-81eda0b5={''} className={'cron-heading'}>
              <CalendarDays data-ui-81eda0b5={''} size={16} />
              <h2 data-ui-81eda0b5={''}>{'下次执行'}</h2>
              <select
                data-ui-81eda0b5={''}
                value={count.value ?? ''}
                aria-label={'执行次数'}
                className={'input'}
                onChange={($event: any) => {
                  count.value = deskUI.numberInput($event.target.value)
                }}
              >
                {deskUI.entries([5, 10, 20]).map(([n], $index3) => (
                  <option data-ui-81eda0b5={''} key={n} value={n}>
                    {deskUI.text(n)}
                    {' 次'}
                  </option>
                ))}
              </select>
              <div data-ui-81eda0b5={''} className={'spacer'} />
              <button
                data-ui-81eda0b5={''}
                disabled={!result.value.runs}
                className={'btn sm'}
                onClick={($event: any) => {
                  copy(true)
                }}
              >
                <Copy data-ui-81eda0b5={''} size={14} />
                {'复制时间表'}
              </button>
            </div>
            {result.value.runs ? (
              <ol data-ui-81eda0b5={''}>
                {deskUI.entries(result.value.runs).map(([row, index], $index4) => (
                  <li data-ui-81eda0b5={''} key={row.utc}>
                    <span data-ui-81eda0b5={''}>{deskUI.text(String(index + 1).padStart(2, '0'))}</span>
                    <div data-ui-81eda0b5={''}>
                      <p data-ui-81eda0b5={''}>
                        <code data-ui-81eda0b5={''}>{deskUI.text(row.local)}</code> {deskUI.text(row.weekday)}
                      </p>
                      <small data-ui-81eda0b5={''}>
                        {deskUI.text(row.utc)}
                        {' UTC'}
                      </small>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p data-ui-81eda0b5={''} className={'muted'}>
                {'修正输入后自动更新预览。'}
              </p>
            )}
          </section>
        </div>
      </section>
    </>
  )
})
