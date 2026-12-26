import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowUpToLine,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Copy,
  FileText,
  ListFilter,
  LoaderCircle,
  Pause,
  Play,
  Search,
  TableProperties,
  X,
} from 'lucide-react'
import { demoFiles } from './ssh-demo-files.js'
import { formatBytes, timeout } from './ssh-files.js'
import { logLines, logMatches, tailChange } from './ssh-logs.js'
import './ssh-logs.module-view.css'

export default deskUI.view(
  'ssh-logs',
  ($input, $send) => {
    const props = $input
    const emit = $send
    const area = deskUI.cell(null)
    const field = deskUI.cell(null)
    const view = deskUI.cell(null)
    const term = deskUI.cell('')
    const selected = deskUI.cell('all')
    const cursor = deskUI.cell(0)
    const tail = deskUI.handle(null)
    const following = deskUI.cell(false)
    const busy = deskUI.cell(false)
    const error = deskUI.cell('')
    const notice = deskUI.cell('')
    const status = deskUI.cell('')
    const copied = deskUI.cell('')
    const refreshed = deskUI.cell('')
    const interval = 2000
    const labels = {
      all: '全部',
      info: 'INFO',
      warn: 'WARN',
      error: 'ERROR',
      debug: 'DEBUG',
      other: '其他',
    }
    const frame = deskUI.derive(() => tail.value ?? props.source)
    const lines = deskUI.derive(() => logLines(frame.value.text, !!tail.value))
    const matches = deskUI.derive(() => logMatches(lines.value.rows, term.value, selected.value))
    const range = deskUI.derive(() => {
      const sample = frame.value
      if (!tail.value) return sample.truncated ? '开头 64 KiB' : '完整预览'
      if (!sample.size) return '空文件'
      const positions =
        sample.end > sample.start
          ? (sample.start + 1).toLocaleString() + '–' + sample.end.toLocaleString()
          : '0'
      return '末尾 · 字节 ' + positions + ' / ' + sample.size.toLocaleString()
    })
    const lineRange = deskUI.derive(() => {
      const { rows, total } = lines.value
      if (!total) return '0 行'
      const prefix = tail.value?.start ? '片段行号 ' : '行号 '
      return prefix + rows[0].number + '–' + rows.at(-1).number + (total > rows.length ? ' / ' + total : '')
    })
    let activeId, poll, deadline, copyTimer
    let tick = 0
    let previous =
      !props.source.truncated && Number.isSafeInteger(props.source.size)
        ? {
            ...props.source,
            start: 0,
            end: props.source.size,
          }
        : null
    function pause(message = '') {
      clearTimeout(poll)
      clearTimeout(deadline)
      following.value = false
      busy.value = false
      status.value = message
      if (activeId && !props.demo)
        props.send({
          type: 'files',
          action: 'cancel',
          id: activeId,
        })
      activeId = null
    }
    function leave() {
      pause()
      emit('close')
    }
    function focus() {
      field.value?.focus({
        preventScroll: true,
      })
    }
    // Keep keyboard navigation in the reader when its focused action disappears.
    let hadFocus = false
    deskUI.beforeCommit(() => {
      hadFocus = area.value?.contains(document.activeElement)
    })
    deskUI.afterCommit(() => {
      if (hadFocus && props.active && document.activeElement === document.body) focus()
    })
    function closeOrPause(event) {
      if (event.isComposing) return
      if (following.value || busy.value) pause('已暂停')
      else if (term.value) {
        term.value = ''
        focus()
      } else leave()
    }
    function suspend() {
      if (following.value || busy.value) pause('已暂停，返回后可手动继续')
    }
    function visibility() {
      if (document.hidden) suspend()
    }
    function focusChanged(event) {
      if (area.value && !area.value.closest('.ssh-pane')?.contains(event.target)) suspend()
    }
    function receive(result) {
      if (!activeId || result.id !== activeId) return
      clearTimeout(deadline)
      activeId = null
      busy.value = false
      if (result.error || typeof result.text !== 'string') {
        pause()
        error.value = result.error || '读取失败，请重试。'
        return
      }
      const change = tailChange(previous, result)
      if (change) notice.value = change
      previous = result
      refreshed.value = new Date().toLocaleTimeString('zh-CN', {
        hour12: false,
      })
      // Do not move a user's selected hit or viewport on an unchanged poll.
      const current = tail.value
      if (
        !current ||
        current.start !== result.start ||
        current.end !== result.end ||
        current.text !== result.text ||
        current.size !== result.size
      ) {
        tail.value = result
        cursor.value = Math.max(0, matches.value.length - 1)
        deskUI.afterPaint(() => {
          if (view.value) view.value.scrollTop = view.value.scrollHeight
        })
      }
      if (following.value) poll = setTimeout(load, interval)
    }
    function load() {
      if (!props.active || document.hidden) return suspend()
      if (activeId) return
      busy.value = true
      const wait = props.reserveTail()
      if (wait > 0) {
        poll = setTimeout(load, wait)
        return
      }
      const id = (activeId = crypto.randomUUID())
      const job = {
        type: 'files',
        action: 'tail',
        id,
        path: props.source.path,
      }
      if (props.demo) {
        if (following.value) tick++
        receive({
          id,
          ...demoFiles({
            ...job,
            tick,
          }),
        })
        return
      }
      deadline = setTimeout(() => {
        pause()
        error.value = '等待网关超时，已停止读取。'
      }, timeout + 3000)
      if (!props.send(job))
        receive({
          id,
          error: '本机通道未连接。',
        })
    }
    function start(follow) {
      if (!props.active || document.hidden) return
      pause()
      error.value = ''
      following.value = follow
      load()
    }
    function showStart() {
      pause()
      error.value = notice.value = refreshed.value = ''
      tail.value = null
      cursor.value = 0
      if (view.value) view.value.scrollTop = 0
    }
    function find(step) {
      const n = matches.value.length
      if (!n) return
      cursor.value = (cursor.value + step + n) % n
      view.value?.children[cursor.value]?.scrollIntoView({
        block: 'nearest',
      })
    }
    function matchText() {
      return matches.value.map((row) => row.text).join('\n')
    }
    async function copy() {
      try {
        await navigator.clipboard.writeText(matchText())
        copied.value = '已复制匹配行'
      } catch {
        copied.value = '无法复制，请选择文本手动复制。'
      }
      clearTimeout(copyTimer)
      copyTimer = setTimeout(() => {
        copied.value = ''
      }, 2200)
    }
    function inspect() {
      if (following.value || busy.value) pause('已暂停')
      window.dispatchEvent(
        new CustomEvent('desk-inspect', {
          detail: {
            text: matchText(),
            label: '日志匹配行',
            format: 'lines',
          },
        }),
      )
    }
    function shortcut(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f' && !event.isComposing) {
        event.preventDefault()
        event.stopPropagation()
        field.value?.select()
      }
    }
    deskUI.track([term, selected], () => {
      cursor.value = 0
      if (view.value) view.value.scrollTop = 0
    })
    deskUI.track(
      () => props.active,
      (active) => {
        if (!active) suspend()
      },
    )
    deskUI.mountEffect(() => {
      focus()
      document.addEventListener('visibilitychange', visibility)
      document.addEventListener('focusin', focusChanged)
      window.addEventListener('pagehide', suspend)
    })
    deskUI.cleanupEffect(() => {
      pause()
      clearTimeout(copyTimer)
      document.removeEventListener('visibilitychange', visibility)
      document.removeEventListener('focusin', focusChanged)
      window.removeEventListener('pagehide', suspend)
    })
    deskUI.publish({
      receive,
      focus,
    })
    return () => (
      <>
        <section
          {...deskUI.attributeProps($input)}
          data-ui-78400a2a={''}
          ref={deskUI.attach(area)}
          aria-label={'日志阅读器'}
          className={'sf-log'}
          onKeyDown={($event: any) => {
            deskUI.invoke(shortcut, $event)
            if ($event.key === 'Escape') {
              $event.stopPropagation()
              $event.preventDefault()
              deskUI.invoke(closeOrPause, $event)
            }
          }}
        >
          <header data-ui-78400a2a={''}>
            <button data-ui-78400a2a={''} title={'返回文件预览'} onClick={leave} className={'tool'}>
              <ArrowLeft data-ui-78400a2a={''} size={17} />
            </button>
            <FileText data-ui-78400a2a={''} size={17} className={'file-icon'} />
            <strong data-ui-78400a2a={''} title={$input.source.name} className={'truncate mono'}>
              {deskUI.text($input.source.name)}
            </strong>
            <span data-ui-78400a2a={''} className={'origin'}>
              {deskUI.text($input.demo ? '本地演示' : 'SFTP')}
              {' · 只读'}
            </span>
            <span data-ui-78400a2a={''} className={'spacer'} />
            {tail.value ? (
              <button
                data-ui-78400a2a={''}
                title={'回到打开时的文件预览'}
                onClick={showStart}
                className={'tool head'}
              >
                <ArrowUpToLine data-ui-78400a2a={''} size={15} />
                <span data-ui-78400a2a={''}>{'开头'}</span>
              </button>
            ) : null}
            <button
              data-ui-78400a2a={''}
              disabled={busy.value || following.value}
              title={'查看末尾'}
              className={'tool read'}
              onClick={($event: any) => {
                start(false)
              }}
            >
              <ArrowDownToLine data-ui-78400a2a={''} size={15} />
              <span data-ui-78400a2a={''}>{'查看末尾'}</span>
            </button>
            {busy.value && !following.value ? (
              <button
                data-ui-78400a2a={''}
                className={'action'}
                onClick={($event: any) => {
                  pause('已取消读取')
                }}
              >
                <X data-ui-78400a2a={''} size={14} />
                {'取消读取'}
              </button>
            ) : (
              <button
                data-ui-78400a2a={''}
                title={following.value ? '暂停跟随' : '每 2 秒检查一次日志末尾'}
                className={deskUI.classes('action', {
                  live: following.value,
                })}
                onClick={($event: any) => {
                  following.value ? pause('已暂停') : start(true)
                }}
              >
                <deskUI.Dynamic
                  data-ui-78400a2a={''}
                  as={following.value ? Pause : Play}
                  size={13}
                  fill={'currentColor'}
                />
                {deskUI.text(following.value ? '暂停跟随' : '开始跟随')}
              </button>
            )}
          </header>
          <div data-ui-78400a2a={''} className={'tools'}>
            <label data-ui-78400a2a={''} className={'query'}>
              <Search data-ui-78400a2a={''} size={15} />
              <input
                data-ui-78400a2a={''}
                type={'search'}
                ref={deskUI.attach(field)}
                value={term.value ?? ''}
                spellCheck={'false'}
                autoComplete={'off'}
                maxLength={200}
                placeholder={'搜索当前片段'}
                aria-label={'搜索日志'}
                onChange={($event: any) => {
                  term.value = $event.target.value
                }}
                onKeyDown={($event: any) => {
                  if ($event.key === 'Enter') {
                    $event.preventDefault()
                    find($event.shiftKey ? -1 : 1)
                  }
                }}
              />
              {term.value ? (
                <span data-ui-78400a2a={''}>
                  {deskUI.text(matches.value.length ? cursor.value + 1 : 0)}
                  {'/'}
                  {deskUI.text(matches.value.length)}
                </span>
              ) : null}
            </label>
            <button
              data-ui-78400a2a={''}
              title={'上一匹配行 (Shift + Enter)'}
              disabled={!term.value || !matches.value.length}
              className={'tool'}
              onClick={($event: any) => {
                find(-1)
              }}
            >
              <ChevronUp data-ui-78400a2a={''} size={16} />
            </button>
            <button
              data-ui-78400a2a={''}
              title={'下一匹配行 (Enter)'}
              disabled={!term.value || !matches.value.length}
              className={'tool'}
              onClick={($event: any) => {
                find(1)
              }}
            >
              <ChevronDown data-ui-78400a2a={''} size={16} />
            </button>
            <span data-ui-78400a2a={''} className={'spacer'} />
            <button
              data-ui-78400a2a={''}
              title={'复制匹配行'}
              disabled={!matches.value.length}
              onClick={copy}
              className={'tool'}
            >
              <Copy data-ui-78400a2a={''} size={15} />
              <span data-ui-78400a2a={''}>{'复制匹配行'}</span>
            </button>
            <button
              data-ui-78400a2a={''}
              title={'在数据查看器中打开匹配行'}
              disabled={!matches.value.length}
              onClick={inspect}
              className={'tool'}
            >
              <TableProperties data-ui-78400a2a={''} size={16} />
              <span data-ui-78400a2a={''}>{'数据查看器'}</span>
            </button>
          </div>
          <div data-ui-78400a2a={''} role={'group'} aria-label={'日志级别'} className={'levels'}>
            <ListFilter data-ui-78400a2a={''} size={15} />
            {deskUI.entries(labels).map(([label, key], $index0) => (
              <React.Fragment key={key}>
                {key !== 'other' || lines.value.counts.other || selected.value === 'other' ? (
                  <button
                    data-ui-78400a2a={''}
                    aria-pressed={selected.value === key}
                    aria-label={'筛选 ' + label}
                    className={deskUI.classes(key)}
                    onClick={($event: any) => {
                      selected.value = key
                    }}
                  >
                    {key !== 'all' ? <i data-ui-78400a2a={''} /> : null}
                    {deskUI.text(label)}
                    <b data-ui-78400a2a={''}>{deskUI.text(lines.value.counts[key])}</b>
                  </button>
                ) : null}
              </React.Fragment>
            ))}
          </div>
          <div
            data-ui-78400a2a={''}
            role={'status'}
            className={deskUI.classes('strip', {
              live: following.value,
            })}
          >
            {busy.value ? (
              <LoaderCircle data-ui-78400a2a={''} size={13} className={'spin'} />
            ) : (
              <i data-ui-78400a2a={''} />
            )}
            <span data-ui-78400a2a={''}>
              {deskUI.text(
                copied.value ||
                  status.value ||
                  (busy.value ? '读取中…' : following.value ? '跟随中 · 每 2 秒' : '静态快照'),
              )}
            </span>
            <span data-ui-78400a2a={''} className={'spacer'} />
            {refreshed.value ? (
              <span data-ui-78400a2a={''} className={'stamp mono'}>
                {deskUI.text(refreshed.value)}
              </span>
            ) : null}
            <span data-ui-78400a2a={''}>
              {deskUI.text(matches.value.length)}
              {' / '}
              {deskUI.text(lines.value.counts.all)}
              {' 行'}
            </span>
          </div>
          {error.value || notice.value ? (
            <div data-ui-78400a2a={''} role={'alert'} className={'alert'}>
              <CircleAlert data-ui-78400a2a={''} size={15} />
              {deskUI.text(error.value || notice.value)}
              <span data-ui-78400a2a={''} className={'spacer'} />
              {error.value ? (
                <button
                  data-ui-78400a2a={''}
                  className={'tool'}
                  onClick={($event: any) => {
                    start(false)
                  }}
                >
                  {'重试'}
                </button>
              ) : null}
              <button
                data-ui-78400a2a={''}
                title={'关闭日志提示'}
                className={'tool'}
                onClick={($event: any) => {
                  error.value = notice.value = ''
                }}
              >
                <X data-ui-78400a2a={''} size={14} />
              </button>
            </div>
          ) : null}
          <div
            data-ui-78400a2a={''}
            tabIndex={0}
            ref={deskUI.attach(view)}
            role={'region'}
            aria-label={'日志文本'}
            className={'log-body mono'}
          >
            {deskUI.entries(matches.value).map(([row, i], $index1) => (
              <div
                data-ui-78400a2a={''}
                key={row.number}
                className={deskUI.classes('line', [
                  row.level,
                  {
                    current: term.value && i === cursor.value,
                  },
                ])}
              >
                <span data-ui-78400a2a={''} aria-hidden={'true'} className={'ln'}>
                  {deskUI.text(row.number)}
                </span>
                <span data-ui-78400a2a={''} className={'content'}>
                  {deskUI.entries(row.parts).map(([part, j], $index2) => (
                    <React.Fragment key={j}>
                      {part.mark ? (
                        <mark data-ui-78400a2a={''}>{deskUI.text(part.text)}</mark>
                      ) : part.tone ? (
                        <b data-ui-78400a2a={''}>{deskUI.text(part.text)}</b>
                      ) : (
                        <React.Fragment>{deskUI.text(part.text)}</React.Fragment>
                      )}
                    </React.Fragment>
                  ))}
                </span>
              </div>
            ))}
            {!matches.value.length ? (
              <div data-ui-78400a2a={''} className={'empty'}>
                {deskUI.text(lines.value.total ? '没有匹配的日志行' : '文件为空')}{' '}
                {term.value || selected.value !== 'all' ? (
                  <button
                    data-ui-78400a2a={''}
                    className={'tool'}
                    onClick={($event: any) => {
                      term.value = ''
                      selected.value = 'all'
                    }}
                  >
                    {'重置筛选'}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
          <footer data-ui-78400a2a={''}>
            <span data-ui-78400a2a={''}>{deskUI.text(range.value)}</span>
            {tail.value?.start ? <span data-ui-78400a2a={''}>{'首行可能不完整'}</span> : null}
            {tail.value && tail.value.end < tail.value.size ? (
              <span data-ui-78400a2a={''}>{'末尾字符待写完'}</span>
            ) : null}
            <span data-ui-78400a2a={''} className={'spacer'} />
            <span data-ui-78400a2a={''}>{deskUI.text(lineRange.value)}</span>
            {!tail.value ? (
              <span data-ui-78400a2a={''}>{deskUI.text(formatBytes(frame.value.size))}</span>
            ) : null}
          </footer>
        </section>
      </>
    )
  },
  () => ({ demo: false, active: false }),
)
