import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import {
  X,
  History,
  Copy,
  Download,
  ArrowUpRight,
  FileDiff,
  GitCommitHorizontal,
  WrapText,
  Search,
} from 'lucide-react'
import { api } from '../../packages/shared/client'
import { demoHistory } from './demo.mjs'
import { download } from './history.mjs'
import './FileHistory.module-view.css'

export default deskUI.view('FileHistory', ($input, $send) => {
  const dialog = deskUI.cell(null),
    pane = deskUI.cell(null),
    query = deskUI.cell(''),
    feedback = deskUI.cell('')
  const entries = deskUI.handle([]),
    more = deskUI.cell(false),
    target = deskUI.handle({}),
    revision = deskUI.handle(null)
  const loading = deskUI.cell(false),
    issue = deskUI.cell(''),
    content = deskUI.handle(null),
    patch = deskUI.cell(false)
  const position = deskUI.cell(1),
    jump = deskUI.cell(1),
    wrap = deskUI.cell(false)
  let request, timer
  const kind = {
    M: '修改',
    A: '新增',
    R: '重命名',
    C: '复制',
    D: '删除',
    T: '类型变化',
    '=': '起点',
  }
  const short = (hash) => hash?.slice(0, 8)
  const matches = deskUI.derive(() =>
    entries.value.filter((c) =>
      [c.subject, c.author, c.hash, c.path]
        .join(' ')
        .toLowerCase()
        .includes(query.value.trim().toLowerCase()),
    ),
  )
  const text = deskUI.derive(() => content.value?.text || '')
  const lines = deskUI.derive(() => {
    if (!text.value) return []
    return text.value
      .replace(/\n$/, '')
      .split('\n', 2501)
      .map((line, i) => {
        const info = content.value.origins?.[i]
        return {
          line: line.replace(/\r$/, ''),
          info,
          meta: content.value.commits?.[info?.hash],
        }
      })
  })
  const selected = deskUI.derive(() => lines.value[position.value - 1])
  const fileLabel = deskUI.derive(() => revision.value?.path || target.value.path)
  function reset() {
    request?.abort()
    clearTimeout(timer)
    entries.value = []
    more.value = false
    query.value = issue.value = feedback.value = ''
    revision.value = content.value = null
    target.value = {}
  }
  function begin() {
    request?.abort()
    request = new AbortController()
    issue.value = feedback.value = ''
    loading.value = true
    content.value = null
    return request.signal
  }
  async function show(repo, path, oid) {
    reset()
    target.value = {
      repo,
      path,
      oid,
    }
    wrap.value = window.matchMedia('(max-width:580px)').matches
    dialog.value.showModal()
    const signal = begin()
    try {
      const result = repo
        ? await api('/api/git/file-log', target.value, {
            signal,
          })
        : demoHistory(path, oid)
      if (signal.aborted) return
      entries.value = result.items
      more.value = !!result.more
      if (result.items.length) await choose(result.items[0], result.items[0].status === 'D')
      else loading.value = false
    } catch (err) {
      if (!signal.aborted) {
        issue.value = err.message
        loading.value = false
      }
    }
  }
  async function choose(item, asPatch = false, n = 1, focus = false) {
    const signal = begin()
    const body = {
      repo: target.value.repo,
      path: item.path,
      oid: item.hash,
    }
    revision.value = item
    patch.value = asPatch
    position.value = jump.value = 1
    try {
      let result
      if (!body.repo) {
        const sample = demoHistory(body.path, body.oid)
        result = asPatch
          ? {
              text: sample.diff,
            }
          : sample
      } else if (asPatch) {
        const delta = await api(
          '/api/git/patch',
          {
            ...body,
            group: 'commit',
          },
          {
            signal,
          },
        )
        result = {
          text: delta.diff,
        }
      } else
        result = await api('/api/git/file-revision', body, {
          signal,
        })
      if (signal.aborted) return
      content.value = result
    } catch (err) {
      if (!signal.aborted) issue.value = err.message
    } finally {
      if (!signal.aborted) {
        loading.value = false
        await deskUI.afterPaint()
        if (!signal.aborted) {
          if (pane.value) pane.value.scrollTop = pane.value.scrollLeft = 0
          if (!asPatch && lines.value.length) move(n, focus)
        }
      }
    }
  }
  function move(n, focus = true) {
    const pos = Math.min(lines.value.length, Math.max(1, Math.floor(Number(n) || 1)))
    position.value = jump.value = pos
    if (!focus) return
    deskUI.afterPaint(() => {
      const row = pane.value?.querySelector('[data-row="' + pos + '"]')
      row?.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
      })
      row?.focus({
        preventScroll: true,
      })
    })
  }
  function trace() {
    const { info, meta } = selected.value
    if (!meta?.path || !info) return
    let item = entries.value.find((c) => c.hash === info.hash && c.path === meta.path)
    if (!item) {
      item = {
        ...meta,
        status: 'source',
      }
      entries.value = [...entries.value, item]
    }
    query.value = ''
    choose(item, false, info.line, true)
    deskUI.afterPaint(() =>
      dialog.value.querySelector('.item[aria-pressed=true]')?.scrollIntoView({
        block: 'nearest',
      }),
    )
  }
  async function copy(value) {
    clearTimeout(timer)
    try {
      await navigator.clipboard.writeText(value)
      feedback.value = '已复制'
    } catch {
      feedback.value = '复制失败，请手动选择。'
    }
    timer = setTimeout(() => {
      feedback.value = ''
    }, 2500)
  }
  function save() {
    const name = fileLabel.value.split('/').pop()
    download(text.value, name + '.' + short(revision.value.hash) + (patch.value ? '.diff' : '.txt'))
  }
  deskUI.cleanupEffect(reset)
  deskUI.publish({
    show,
  })
  return () => (
    <>
      <dialog
        {...deskUI.attributeProps($input)}
        data-ui-5fe9e91d={''}
        ref={deskUI.attach(dialog)}
        aria-label={'文件历史'}
        onClose={reset}
        className={'file-log'}
        onClick={($event: any) => {
          if ($event.target === $event.currentTarget) {
            dialog.value.close()
          }
        }}
      >
        <section data-ui-5fe9e91d={''}>
          <header data-ui-5fe9e91d={''}>
            <History data-ui-5fe9e91d={''} size={18} />
            <h2 data-ui-5fe9e91d={''}>{'文件历史'}</h2>
            <code data-ui-5fe9e91d={''} title={target.value.path} className={'truncate'}>
              {deskUI.text(target.value.path)}
            </code>
            <span data-ui-5fe9e91d={''} className={'spacer'} />
            {target.value.path ? (
              <small data-ui-5fe9e91d={''} className={'optional'}>
                {deskUI.text(target.value.oid ? '选定版本' : '从 HEAD 追溯')}
                {' · 只读'}
              </small>
            ) : null}
            <button
              data-ui-5fe9e91d={''}
              aria-label={'关闭文件历史'}
              title={'关闭文件历史 (Esc)'}
              className={'icon-btn'}
              onClick={($event: any) => {
                dialog.value.close()
              }}
            >
              <X data-ui-5fe9e91d={''} size={18} />
            </button>
          </header>
          <div data-ui-5fe9e91d={''} className={'layout'}>
            <aside data-ui-5fe9e91d={''}>
              <label data-ui-5fe9e91d={''} className={'search'}>
                <Search data-ui-5fe9e91d={''} size={14} />
                <input
                  data-ui-5fe9e91d={''}
                  value={query.value ?? ''}
                  autoFocus={true}
                  aria-label={'筛选文件历史'}
                  placeholder={'作者、哈希或标题'}
                  onChange={($event: any) => {
                    query.value = $event.target.value
                  }}
                />
                <small data-ui-5fe9e91d={''}>
                  {deskUI.text(matches.value.length)}
                  {deskUI.text(more.value ? '+' : '')}
                </small>
              </label>
              <div data-ui-5fe9e91d={''} className={'revisions'}>
                {deskUI.entries(matches.value).map(([item], $index0) => (
                  <button
                    data-ui-5fe9e91d={''}
                    key={item.hash + ' ' + item.path}
                    aria-pressed={item === revision.value}
                    title={item.path + ' · ' + item.subject}
                    className={'item'}
                    onClick={($event: any) => {
                      choose(item, patch.value || item.status === 'D')
                    }}
                  >
                    <strong data-ui-5fe9e91d={''} className={'truncate'}>
                      {deskUI.text(item.subject || '无标题提交')}
                    </strong>
                    <span data-ui-5fe9e91d={''}>
                      <code data-ui-5fe9e91d={''}>{deskUI.text(short(item.hash))}</code>
                      <span data-ui-5fe9e91d={''} className={'truncate'}>
                        {deskUI.text(item.author)}
                      </span>
                      <small data-ui-5fe9e91d={''}>{deskUI.text(kind[item.status] || '来源')}</small>
                    </span>
                    <small data-ui-5fe9e91d={''} className={'truncate'}>
                      {deskUI.text(item.time?.slice(0, 10))}{' '}
                      {deskUI.text(item.from ? ' · ' + item.from + ' → ' + item.path : '')}
                    </small>
                  </button>
                ))}
                {query.value && !matches.value.length ? (
                  <p data-ui-5fe9e91d={''} className={'tip'}>
                    {'没有匹配的版本'}
                  </p>
                ) : null}
              </div>
            </aside>
            <div data-ui-5fe9e91d={''} className={'reader'}>
              {revision.value ? (
                <React.Fragment>
                  <div data-ui-5fe9e91d={''} className={'commands'}>
                    <button
                      data-ui-5fe9e91d={''}
                      aria-pressed={!patch.value}
                      className={'toggle'}
                      onClick={($event: any) => {
                        patch.value && choose(revision.value)
                      }}
                    >
                      <GitCommitHorizontal data-ui-5fe9e91d={''} size={15} />
                      {'逐行追溯'}
                    </button>
                    <button
                      data-ui-5fe9e91d={''}
                      aria-pressed={patch.value}
                      className={'toggle'}
                      onClick={($event: any) => {
                        !patch.value && choose(revision.value, true)
                      }}
                    >
                      <FileDiff data-ui-5fe9e91d={''} size={15} />
                      {'此次差异'}
                    </button>
                    <span data-ui-5fe9e91d={''} className={'spacer'} />
                    <button
                      data-ui-5fe9e91d={''}
                      aria-label={'折行显示'}
                      title={'折行显示'}
                      aria-pressed={wrap.value}
                      className={'icon-btn'}
                      onClick={($event: any) => {
                        wrap.value = !wrap.value
                      }}
                    >
                      <WrapText data-ui-5fe9e91d={''} size={15} />
                    </button>
                    <button
                      data-ui-5fe9e91d={''}
                      aria-label={'复制当前内容'}
                      title={'复制当前内容'}
                      disabled={!text.value}
                      className={'icon-btn'}
                      onClick={($event: any) => {
                        copy(text.value)
                      }}
                    >
                      <Copy data-ui-5fe9e91d={''} size={15} />
                    </button>
                    <button
                      data-ui-5fe9e91d={''}
                      aria-label={'下载当前内容'}
                      title={'下载当前内容'}
                      disabled={!text.value || text.value.includes('\uFFFD')}
                      onClick={save}
                      className={'icon-btn'}
                    >
                      <Download data-ui-5fe9e91d={''} size={15} />
                    </button>
                  </div>
                  <div data-ui-5fe9e91d={''} className={'version'}>
                    <button
                      data-ui-5fe9e91d={''}
                      title={revision.value.hash}
                      aria-label={'复制当前提交标识'}
                      className={'mono'}
                      onClick={($event: any) => {
                        copy(revision.value.hash)
                      }}
                    >
                      {deskUI.text(short(revision.value.hash))}
                    </button>
                    <code data-ui-5fe9e91d={''} title={fileLabel.value} className={'truncate'}>
                      {deskUI.text(fileLabel.value)}
                    </code>
                    <span data-ui-5fe9e91d={''} className={'spacer'} />
                    {feedback.value ? (
                      <small data-ui-5fe9e91d={''} role={'status'}>
                        {deskUI.text(feedback.value)}
                      </small>
                    ) : null}
                    {!patch.value && lines.value.length ? (
                      <form
                        data-ui-5fe9e91d={''}
                        onSubmit={($event: any) => {
                          $event.preventDefault()
                          move(jump.value)
                        }}
                      >
                        <input
                          data-ui-5fe9e91d={''}
                          value={jump.value ?? ''}
                          type={'number'}
                          aria-label={'行号'}
                          min={'1'}
                          max={lines.value.length}
                          required={true}
                          onChange={($event: any) => {
                            jump.value = deskUI.numberInput($event.target.value)
                          }}
                        />
                        <small data-ui-5fe9e91d={''}>
                          {'/ '}
                          {deskUI.text(lines.value.length)}
                        </small>
                        <button data-ui-5fe9e91d={''}>{'定位'}</button>
                      </form>
                    ) : null}
                  </div>
                </React.Fragment>
              ) : null}
              {loading.value ? (
                <p data-ui-5fe9e91d={''} role={'status'} className={'tip'}>
                  {'读取中…'}
                </p>
              ) : issue.value ? (
                <p data-ui-5fe9e91d={''} role={'alert'} className={'tip'}>
                  {deskUI.text(issue.value)}
                </p>
              ) : !revision.value ? (
                <p data-ui-5fe9e91d={''} className={'tip'}>
                  {'此路径在所选版本中没有提交历史。工作区只追溯已提交的内容。'}
                </p>
              ) : content.value?.missing ? (
                <p data-ui-5fe9e91d={''} className={'tip'}>
                  {'此版本中已无该文件，请选择较早的版本或查看此次差异。'}
                </p>
              ) : !text.value ? (
                <p data-ui-5fe9e91d={''} className={'tip'}>
                  {deskUI.text(patch.value ? '该版本与第一父提交之间没有此文件的差异。' : '此文件为空。')}
                </p>
              ) : (
                <React.Fragment>
                  {content.value?.warning ? (
                    <p data-ui-5fe9e91d={''} className={'tip'}>
                      {deskUI.text(content.value.warning)}
                    </p>
                  ) : null}
                  <div
                    data-ui-5fe9e91d={''}
                    ref={deskUI.attach(pane)}
                    tabIndex={0}
                    role={'region'}
                    aria-label={patch.value ? '版本差异' : '文件逐行来源'}
                    className={deskUI.classes([
                      'scroll',
                      {
                        wrap: wrap.value,
                      },
                    ])}
                  >
                    {patch.value ? (
                      <div data-ui-5fe9e91d={''} className={'grid changeset'}>
                        {deskUI.entries(lines.value.slice(0, 2500)).map(([{ line }, i], $index1) => (
                          <code
                            data-ui-5fe9e91d={''}
                            key={i}
                            className={deskUI.classes(
                              line.startsWith('+')
                                ? 'add'
                                : line.startsWith('-')
                                  ? 'remove'
                                  : line.startsWith('@@')
                                    ? 'hunk'
                                    : '',
                            )}
                          >
                            {deskUI.text(line || ' ')}
                          </code>
                        ))}
                        {lines.value.length > 2500 ? (
                          <p data-ui-5fe9e91d={''} className={'tip'}>
                            {'仅预览前 2500 行，下载可查看全部。'}
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <div data-ui-5fe9e91d={''} className={'grid'}>
                        {deskUI.entries(lines.value).map(([{ meta, line }, i], $index2) => (
                          <div
                            data-ui-5fe9e91d={''}
                            key={i}
                            className={deskUI.classes('code-row', {
                              selected: position.value === i + 1,
                            })}
                            onClick={($event: any) => {
                              move(i + 1, false)
                            }}
                          >
                            <button
                              data-ui-5fe9e91d={''}
                              data-row={i + 1}
                              tabIndex={position.value === i + 1 ? 0 : -1}
                              aria-pressed={position.value === i + 1}
                              aria-label={'第 ' + (i + 1) + ' 行 ' + (meta?.author || '')}
                              title={meta?.subject}
                              onKeyDown={($event: any) => {
                                if ($event.key === 'ArrowUp') {
                                  $event.preventDefault()
                                  move(i)
                                }
                                if ($event.key === 'ArrowDown') {
                                  $event.preventDefault()
                                  move(i + 2)
                                }
                                if ($event.key === 'Home') {
                                  $event.preventDefault()
                                  move(1)
                                }
                                if ($event.key === 'End') {
                                  $event.preventDefault()
                                  move(lines.value.length)
                                }
                              }}
                            >
                              <code data-ui-5fe9e91d={''}>{deskUI.text(short(meta?.hash))}</code>
                              <span data-ui-5fe9e91d={''} className={'truncate'}>
                                {deskUI.text(meta?.author)}
                              </span>
                              <b data-ui-5fe9e91d={''}>{deskUI.text(i + 1)}</b>
                            </button>
                            <code data-ui-5fe9e91d={''}>{deskUI.text(line || ' ')}</code>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  {!patch.value && selected.value?.info && selected.value?.meta ? (
                    <footer data-ui-5fe9e91d={''}>
                      <div data-ui-5fe9e91d={''}>
                        <strong
                          data-ui-5fe9e91d={''}
                          title={selected.value.meta.subject}
                          className={'truncate'}
                        >
                          {deskUI.text(selected.value.meta.subject || '无标题提交')}
                        </strong>
                        <span data-ui-5fe9e91d={''} className={'truncate'}>
                          {deskUI.text(selected.value.meta.author)}
                          {' · '}
                          {deskUI.text(selected.value.meta.time?.slice(0, 10))}
                          {' · '}
                          {deskUI.text(short(selected.value.info.hash))}
                          {' · 原始行 '}
                          {deskUI.text(selected.value.info.line)}
                        </span>
                      </div>
                      <button
                        data-ui-5fe9e91d={''}
                        aria-label={'复制来源提交标识'}
                        title={'复制来源提交标识'}
                        className={'icon-btn'}
                        onClick={($event: any) => {
                          copy(selected.value.info.hash)
                        }}
                      >
                        <Copy data-ui-5fe9e91d={''} size={14} />
                      </button>
                      <button
                        data-ui-5fe9e91d={''}
                        disabled={!selected.value.meta.path}
                        onClick={trace}
                        className={'btn sm'}
                      >
                        {'定位来源提交'}
                        <ArrowUpRight data-ui-5fe9e91d={''} size={14} />
                      </button>
                    </footer>
                  ) : null}
                </React.Fragment>
              )}
            </div>
          </div>
        </section>
      </dialog>
    </>
  )
})
