import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import FileHistory from './FileHistory.tsx'
import StageButton from './StageButton.tsx'
import ConflictLab from './ConflictLab.tsx'
import { Copy, Download, History, GitMerge, X, FileCode2, WrapText, FileDiff, ListFilter } from 'lucide-react'
import { api, notify } from '../../packages/shared/client'
import { parseDiff, download } from './history.mjs'
import { demoFiles } from './demo.mjs'
import './Changes.module-view.css'

export default deskUI.view(
  'Changes',
  ($input, $send) => {
    const emit = $send
    const props = $input
    const groups = {
      compare: '版本变更',
      commit: '变更文件',
      work: '未暂存',
      staged: '已暂存',
      conflict: '冲突 · 对比当前分支',
      untracked: '未跟踪',
    }
    const files = deskUI.cell([]),
      current = deskUI.cell(null),
      diff = deskUI.cell(''),
      more = deskUI.cell(false)
    const wrap = deskUI.cell(false),
      only = deskUI.cell(false),
      error = deskUI.cell(''),
      busy = deskUI.cell(false)
    const grouped = deskUI.derive(() =>
      Object.keys(groups)
        .map((id) => ({
          id,
          items: files.value.filter((f) => f.group === id),
        }))
        .filter((g) => g.items.length),
    )
    const view = deskUI.derive(() => parseDiff(diff.value))
    const rows = deskUI.derive(() => view.value.rows.filter((row) => !only.value || row.kind !== 'same'))
    const canSave = deskUI.derive(() => !!diff.value && !diff.value.includes('\uFFFD'))
    const scroller = deskUI.cell(null),
      modal = deskUI.cell(),
      snapshot = deskUI.cell(null)
    const chosen = (file) => file.path === props.focused?.path && file.group === props.focused?.group
    const loadingSides = deskUI.cell(false),
      fileHistory = deskUI.cell(null)
    function openHistory() {
      const oid = props.compare
        ? current.value.status === 'D'
          ? props.compare.base
          : props.compare.oid
        : props.oid
      fileHistory.value.show(props.repo, current.value.path, oid)
    }
    async function inspect() {
      const file = current.value,
        signal = request.signal
      loadingSides.value = true
      try {
        const versions = await api(
          '/api/git/conflict',
          {
            repo: props.repo,
            path: file.path,
          },
          {
            signal,
          },
        )
        if (signal.aborted) return
        snapshot.value = {
          path: file.path,
          ...versions,
        }
        await deskUI.afterPaint()
        modal.value.showModal()
      } catch (err) {
        if (!signal.aborted) notify(err.message, 'error')
      } finally {
        loadingSides.value = false
      }
    }
    let request
    function begin() {
      request?.abort()
      request = new AbortController()
      busy.value = true
      diff.value = error.value = ''
      return request.signal
    }
    async function select(file) {
      const signal = begin()
      current.value = file
      if (scroller.value) scroller.value.scrollTop = scroller.value.scrollLeft = 0
      try {
        if (!file || file.group === 'untracked') return
        const result = props.repo
          ? await api(
              '/api/git/patch',
              {
                repo: props.repo,
                oid: props.compare?.oid || props.oid,
                base: props.compare?.base,
                group: file.group,
                path: file.path,
              },
              {
                signal,
              },
            )
          : file
        if (!signal.aborted) diff.value = result.diff
      } catch (err) {
        if (!signal.aborted) error.value = err.message
      } finally {
        if (!signal.aborted) busy.value = false
      }
    }
    deskUI.track(
      () => [props.repo, props.oid, props.changes],
      async (_, __, cleanup) => {
        const signal = begin()
        cleanup(() => request?.abort())
        files.value = []
        current.value = null
        more.value = false
        try {
          const result = props.changes
            ? {
                files: props.changes,
                more: props.moreChanges,
              }
            : !props.repo
              ? {
                  files: demoFiles(props.oid),
                }
              : await api(
                  '/api/git/files',
                  {
                    repo: props.repo,
                    oid: props.oid,
                  },
                  {
                    signal,
                  },
                )
          if (signal.aborted) return
          files.value = result.files
          more.value = result.more
          await select(files.value.find(chosen) || grouped.value[0]?.items[0])
        } catch (err) {
          if (!signal.aborted) {
            error.value = err.message
            busy.value = false
          }
        }
      },
      {
        immediate: true,
      },
    )
    deskUI.track(
      () => props.focused,
      () => {
        const file = files.value.find(chosen)
        if (file) select(file)
      },
    )
    async function copy() {
      try {
        await navigator.clipboard.writeText(props.oid)
        notify('已复制提交标识')
      } catch {
        notify('复制失败，请手动选择。', 'error')
      }
    }
    return () => (
      <>
        <section {...deskUI.attributeProps($input)} data-ui-1cf2bb2c={''} className={'changes'}>
          <header data-ui-1cf2bb2c={''} className={'summary'}>
            <FileDiff data-ui-1cf2bb2c={''} size={16} />
            <strong data-ui-1cf2bb2c={''} title={$input.subject} className={'truncate'}>
              {deskUI.text($input.subject)}
            </strong>
            <span data-ui-1cf2bb2c={''} className={'spacer'} />
            {more.value ? (
              <span data-ui-1cf2bb2c={''} className={'muted'}>
                {'仅前 500 项'}
              </span>
            ) : null}
            {$input.allowStage &&
            current.value &&
            current.value.group !== 'conflict' &&
            !busy.value &&
            !error.value ? (
              <StageButton
                data-ui-1cf2bb2c={''}
                repo={$input.repo}
                file={current.value}
                diff={diff.value}
                key={current.value.group + current.value.path}
                branch={$input.branch}
                onUpdated={($event: any) => {
                  emit('updated', $event)
                }}
              />
            ) : null}
            {$input.oid ? (
              <button
                data-ui-1cf2bb2c={''}
                onClick={copy}
                title={'复制提交标识'}
                aria-label={'复制提交标识 ' + $input.oid}
                className={'hash mono'}
              >
                {deskUI.text($input.oid.slice(0, 8))} <Copy data-ui-1cf2bb2c={''} size={13} />
              </button>
            ) : null}
          </header>
          <div data-ui-1cf2bb2c={''} className={'body'}>
            {files.value.length ? (
              <div data-ui-1cf2bb2c={''} className={'files'}>
                {deskUI.entries(grouped.value).map(([group], $index0) => (
                  <div data-ui-1cf2bb2c={''} key={group.id} className={'group'}>
                    <h3 data-ui-1cf2bb2c={''}>
                      {deskUI.text(groups[group.id])}{' '}
                      <span data-ui-1cf2bb2c={''}>{deskUI.text(group.items.length)}</span>
                    </h3>
                    {deskUI.entries(group.items).map(([file], $index1) => (
                      <button
                        data-ui-1cf2bb2c={''}
                        key={file.path}
                        title={file.path}
                        aria-pressed={current.value === file}
                        className={deskUI.classes('tree-row', {
                          active: current.value === file,
                        })}
                        onClick={($event: any) => {
                          select(file)
                        }}
                      >
                        <FileCode2 data-ui-1cf2bb2c={''} size={15} />
                        <span data-ui-1cf2bb2c={''} className={'truncate'}>
                          {deskUI.text(file.path)}
                        </span>
                        {file.group === 'compare' && file.added !== undefined ? (
                          <small data-ui-1cf2bb2c={''} className={'counts'}>
                            <span data-ui-1cf2bb2c={''} className={'added'}>
                              {'+'}
                              {deskUI.text(file.added)}
                            </span>{' '}
                            <span data-ui-1cf2bb2c={''} className={'removed'}>
                              {'−'}
                              {deskUI.text(file.removed)}
                            </span>
                          </small>
                        ) : null}
                        <b data-ui-1cf2bb2c={''} className={deskUI.classes('badge ' + file.status)}>
                          {deskUI.text(file.status)}
                        </b>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            ) : null}
            <div data-ui-1cf2bb2c={''} className={'patch'}>
              {current.value ? (
                <div data-ui-1cf2bb2c={''} className={'tools'}>
                  <code data-ui-1cf2bb2c={''} title={current.value.path} className={'truncate'}>
                    {deskUI.text(current.value.path)}
                  </code>
                  <span data-ui-1cf2bb2c={''} className={'spacer'} />
                  {current.value.group !== 'untracked' ? (
                    <button
                      data-ui-1cf2bb2c={''}
                      title={'文件历史'}
                      aria-label={'文件历史'}
                      onClick={openHistory}
                      className={'history-trigger'}
                    >
                      <History data-ui-1cf2bb2c={''} size={15} />
                      <span data-ui-1cf2bb2c={''}>{'文件历史'}</span>
                    </button>
                  ) : null}
                  {diff.value ? (
                    <React.Fragment>
                      <span data-ui-1cf2bb2c={''} className={'added'}>
                        {'+'}
                        {deskUI.text(view.value.added)}
                      </span>
                      <span data-ui-1cf2bb2c={''} className={'removed'}>
                        {'−'}
                        {deskUI.text(view.value.removed)}
                      </span>
                      <button
                        data-ui-1cf2bb2c={''}
                        aria-label={'仅看改动'}
                        title={'仅看改动'}
                        aria-pressed={only.value}
                        className={'icon-btn'}
                        onClick={($event: any) => {
                          only.value = !only.value
                        }}
                      >
                        <ListFilter data-ui-1cf2bb2c={''} size={15} />
                      </button>
                      <button
                        data-ui-1cf2bb2c={''}
                        aria-label={'自动换行'}
                        title={'自动换行'}
                        aria-pressed={wrap.value}
                        className={'icon-btn'}
                        onClick={($event: any) => {
                          wrap.value = !wrap.value
                        }}
                      >
                        <WrapText data-ui-1cf2bb2c={''} size={15} />
                      </button>
                      <button
                        data-ui-1cf2bb2c={''}
                        aria-label={'下载差异文本'}
                        title={'下载差异文本'}
                        disabled={!canSave.value}
                        className={'icon-btn'}
                        onClick={($event: any) => {
                          download(diff.value, current.value.path.split('/').pop() + '.diff')
                        }}
                      >
                        <Download data-ui-1cf2bb2c={''} size={15} />
                      </button>
                    </React.Fragment>
                  ) : null}
                </div>
              ) : null}
              {current.value?.group === 'conflict' ? (
                <button
                  data-ui-1cf2bb2c={''}
                  disabled={loadingSides.value}
                  onClick={inspect}
                  className={'btn sm resolve'}
                >
                  <GitMerge data-ui-1cf2bb2c={''} size={14} />
                  {'对照双方并编辑副本 '}
                </button>
              ) : null}
              {busy.value ? (
                <p data-ui-1cf2bb2c={''} className={'empty'}>
                  {'正在读取变更…'}
                </p>
              ) : error.value ? (
                <p data-ui-1cf2bb2c={''} role={'alert'} className={'empty'}>
                  {deskUI.text(error.value)}
                </p>
              ) : !current.value ? (
                <p data-ui-1cf2bb2c={''} className={'empty'}>
                  {deskUI.text(
                    $input.oid ? '该提交相对第一父提交没有文件改动。' : '工作区干净，没有待处理的更改。',
                  )}
                </p>
              ) : current.value.group === 'untracked' ? (
                <p data-ui-1cf2bb2c={''} className={'empty'}>
                  {deskUI.text(
                    $input.allowStage
                      ? '此文件尚未加入版本管理。点击暂存文件以核对路径。'
                      : '未跟踪的文件仅列出路径。',
                  )}
                </p>
              ) : !diff.value ? (
                <p data-ui-1cf2bb2c={''} className={'empty'}>
                  {'未找到文本差异，请尝试刷新。'}
                </p>
              ) : !view.value.rows.length ? (
                <pre data-ui-1cf2bb2c={''} className={'raw'}>
                  {deskUI.text(diff.value)}
                </pre>
              ) : (
                <div
                  data-ui-1cf2bb2c={''}
                  ref={deskUI.attach(scroller)}
                  tabIndex={0}
                  aria-label={'文件差异'}
                  role={'region'}
                  className={deskUI.classes('raw mono', {
                    wrap: wrap.value,
                  })}
                >
                  <div data-ui-1cf2bb2c={''} className={'lines'}>
                    {deskUI.entries(rows.value.slice(0, 2500)).map(([row, i], $index2) => (
                      <div data-ui-1cf2bb2c={''} key={i} className={deskUI.classes(['line', row.kind])}>
                        <span data-ui-1cf2bb2c={''}>{deskUI.text(row.old)}</span>
                        <span data-ui-1cf2bb2c={''}>{deskUI.text(row.next)}</span>
                        <code data-ui-1cf2bb2c={''}>{deskUI.text(row.line)}</code>
                      </div>
                    ))}
                  </div>
                  {rows.value.length > 2500 ? (
                    <p data-ui-1cf2bb2c={''} className={'empty'}>
                      {'预览仅显示前 2500 行。'}
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </section>
        <FileHistory
          {...deskUI.attributeProps($input)}
          data-ui-1cf2bb2c={''}
          ref={deskUI.attach(fileHistory)}
        />
        <dialog
          {...deskUI.attributeProps($input)}
          data-ui-1cf2bb2c={''}
          aria-label={'合并冲突副本'}
          ref={deskUI.attach(modal)}
          className={'modal merge-modal'}
          onClose={($event: any) => {
            snapshot.value = null
          }}
        >
          <button
            data-ui-1cf2bb2c={''}
            aria-label={'关闭并丢弃副本'}
            title={'关闭并丢弃副本'}
            className={'icon-btn close-merge'}
            onClick={($event: any) => {
              modal.value.close()
            }}
          >
            <X data-ui-1cf2bb2c={''} size={17} />
          </button>
          {snapshot.value ? <ConflictLab data-ui-1cf2bb2c={''} source={snapshot.value} /> : null}
        </dialog>
      </>
    )
  },
  () => ({ allowStage: false, moreChanges: false }),
)
