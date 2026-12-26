import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { Search, RefreshCw, Copy, WrapText, Download, Play, Pause } from 'lucide-react'
import { api, notify } from '../../packages/shared/client'
import { parseLogs } from './docker.mjs'
import { usePoll } from './poll'

export default deskUI.view(
  'DockLogs',
  ($input, $send) => {
    const props = $input
    const emit = $send
    const query = deskUI.cell('')
    const output = deskUI.cell(null)
    function scrollToLatest() {
      if (output.value) output.value.scrollTop = output.value.scrollHeight
    }
    const tail = deskUI.cell(200)
    const level = deskUI.cell('all')
    const wrap = deskUI.cell(true)
    const raw = deskUI.cell('')
    const source = deskUI.derive(() =>
      props.local ? raw.value : props.container.lines.slice(-tail.value).join('\n'),
    )
    deskUI.track(source, scrollToLatest, {
      flush: 'post',
    })
    const rows = deskUI.derive(() => parseLogs(source.value))
    const visible = deskUI.derive(() => {
      const needle = query.value.trim().toLowerCase()
      return rows.value.filter(
        (row) =>
          (level.value === 'all' || row.severity === level.value) && row.line.toLowerCase().includes(needle),
      )
    })
    const { pending, failure, following, refresh } = usePoll(
      (signal) =>
        props.local
          ? api(
              '/api/docker/logs',
              {
                id: props.container.id,
                tail: tail.value,
              },
              {
                signal,
              },
            )
          : null,
      (result) => {
        if (props.local) raw.value = result.text
        else if (following.value) emit('tick')
      },
      {
        delay: 3000,
        initial: props.local,
      },
    )
    deskUI.track([() => props.revision, tail], () => {
      if (props.local) {
        raw.value = ''
        refresh()
      }
    })
    deskUI.track(
      () => props.container.state,
      (state) => {
        if (state !== 'running') following.value = false
      },
    )
    deskUI.mountEffect(scrollToLatest)
    const lines = () => visible.value.map((row) => row.line).join('\n')
    async function copy() {
      try {
        await navigator.clipboard.writeText(lines())
        notify('已复制当前筛选的日志')
      } catch {
        notify('无法写入剪贴板，请手动选择日志。', 'error')
      }
    }
    function download() {
      const url = URL.createObjectURL(
        new Blob([lines() + '\n'], {
          type: 'text/plain;charset=utf-8',
        }),
      )
      const link = document.createElement('a')
      link.href = url
      link.download = 'dockdesk-' + props.container.id.slice(0, 12) + '-' + level.value + '.log'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
    return () => (
      <>
        <div {...deskUI.attributeProps($input)} className={'log-tools'}>
          <label className={'log-search'}>
            <Search size={14} />
            <input
              value={query.value ?? ''}
              type={'search'}
              placeholder={'搜索日志…'}
              aria-label={'搜索日志'}
              onChange={($event: any) => {
                query.value = $event.target.value
              }}
            />
          </label>
          <select
            value={level.value ?? ''}
            aria-label={'日志级别'}
            className={'input'}
            onChange={($event: any) => {
              level.value = $event.target.value
            }}
          >
            <option value={'all'}>{'全部级别'}</option>
            <option value={'error'}>{'ERROR'}</option>
            <option value={'warn'}>{'WARN'}</option>
            <option value={'info'}>{'INFO'}</option>
            <option value={'debug'}>{'DEBUG'}</option>
            <option value={'other'}>{'无级别'}</option>
          </select>
          <span className={'optional muted'}>
            {deskUI.text(visible.value.length)}
            {' / '}
            {deskUI.text(rows.value.length)}
            {' 行'}
          </span>
          <div className={'spacer'} />
          <select
            value={tail.value ?? ''}
            aria-label={'日志尾部行数'}
            className={'input'}
            onChange={($event: any) => {
              tail.value = deskUI.numberInput($event.target.value)
            }}
          >
            {deskUI.entries([50, 200, 500]).map(([n], $index0) => (
              <option key={n} value={n}>
                {'最近 '}
                {deskUI.text(n)}
                {' 行'}
              </option>
            ))}
          </select>
          <button
            aria-pressed={following.value}
            disabled={$input.container.state !== 'running'}
            title={$input.container.state === 'running' ? '每次读取后等待 3 秒' : '仅运行中的容器可跟随'}
            className={'btn sm follow'}
            onClick={($event: any) => {
              following.value = !following.value
            }}
          >
            <deskUI.Dynamic as={following.value ? Pause : Play} size={13} />
            {deskUI.text(following.value ? '暂停跟随' : '跟随')}
          </button>
          <button
            title={'自动换行'}
            aria-label={'自动换行'}
            aria-pressed={wrap.value}
            className={'icon-btn'}
            onClick={($event: any) => {
              wrap.value = !wrap.value
            }}
          >
            <WrapText size={16} />
          </button>
          {$input.local ? (
            <button
              title={'重新读取日志'}
              aria-label={'重新读取日志'}
              disabled={pending.value}
              onClick={refresh}
              className={'icon-btn'}
            >
              <RefreshCw size={15} />
            </button>
          ) : null}
          <button
            title={'复制筛选日志'}
            aria-label={'复制筛选日志'}
            disabled={!visible.value.length}
            onClick={copy}
            className={'icon-btn'}
          >
            <Copy size={15} />
          </button>
          <button
            title={'保存筛选日志'}
            aria-label={'保存筛选日志'}
            disabled={!visible.value.length}
            onClick={download}
            className={'icon-btn'}
          >
            <Download size={15} />
          </button>
        </div>
        {failure.value ? (
          <p {...deskUI.attributeProps($input)} role={'alert'} className={'alert'}>
            {deskUI.text(failure.value)} {deskUI.text(raw.value ? '保留上次快照。' : '')}
          </p>
        ) : null}
        <section
          {...deskUI.attributeProps($input)}
          ref={deskUI.attach(output)}
          aria-label={'日志输出'}
          tabIndex={0}
          className={deskUI.classes('log-view mono', {
            wrap: wrap.value,
          })}
        >
          {!failure.value && !visible.value.length ? (
            <p role={'status'}>
              {deskUI.text(
                pending.value ? '正在读取…' : rows.value.length ? '没有匹配的日志' : '容器尚未输出日志',
              )}
            </p>
          ) : null}
          {deskUI.entries(visible.value).map(([line, i], $index1) => (
            <div key={i} className={deskUI.classes('log-line', line.severity)}>
              {line.time ? (
                <time title={line.iso} dateTime={line.iso}>
                  {deskUI.text(line.time)}
                  {'Z'}
                </time>
              ) : null}
              <span>{deskUI.text(line.content)}</span>
            </div>
          ))}
        </section>
      </>
    )
  },
  () => ({ local: false }),
)
