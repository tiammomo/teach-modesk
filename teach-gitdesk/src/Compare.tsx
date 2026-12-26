import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { ArrowLeftRight, Download, GitCompareArrows } from 'lucide-react'
import Changes from './Changes.tsx'
import { api, notify } from '../../packages/shared/client'
import { demoCompare } from './demo.mjs'
import { download } from './history.mjs'
import './Compare.module-view.css'

export default deskUI.view('Compare', ($input, $send) => {
  const props = $input
  const emit = $send
  const head = props.selected || props.data.commits[0]
  const start = head?.parents[0] || props.data.commits.find((c) => c.hash !== head?.hash)?.hash
  const options = deskUI.derive(() => {
    const names = new Map()
    for (const item of props.data.refs) names.set(item.name, (names.get(item.name) || 0) + 1)
    // A ref named like a full object ID must not shadow a pinned history snapshot.
    const commits = new Set(props.data.commits.map(c => c.hash))
    return [
      ...props.data.refs.map((r) => ({
        id: r.id,
        name: names.get(r.name) > 1 || commits.has(r.name) || /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(r.name)
          ? r.id
          : r.name,
        hash: r.hash,
        hint: r.hash.slice(0, 8),
      })),
      ...props.data.commits.map((c) => ({
        name: c.hash,
        hint: c.subject,
        hash: c.hash,
      })),
    ]
  })
  const label = (hash) => options.value.find((r) => r.hash === hash)?.name || hash || ''
  const left = deskUI.cell(label(start)),
    right = deskUI.cell(label(head?.hash))
  const notice = deskUI.cell('')
  function remember(input, hash) {
    return {
      name: input.trim(),
      id: options.value.find((r) => r.name === input.trim())?.id,
      hash,
    }
  }
  function restored(side) {
    if (side.id) return options.value.find((r) => r.id === side.id)?.name
    return options.value.some((r) => r.name === side.name && r.hash === side.hash) ? side.name : side.hash
  }
  function resetComparison() {
    left.value = label(start)
    right.value = label(head?.hash)
    notice.value = '上次比较的分支、标签或提交已失效，已恢复默认版本。'
    emit('compared', null)
  }
  const selection = deskUI.cell(null),
    error = deskUI.cell(''),
    loading = deskUI.cell(false),
    saving = deskUI.cell(false)
  const valid = deskUI.derive(() => left.value.trim() && right.value.trim())
  let request
  function resolve(value) {
    const key = value.trim()
    const match = options.value.find((r) => r.name === key)
    if (match) return match.hash
    if (props.repo && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(key)) return key
    if (/^[0-9a-f]{4,}$/.test(key)) {
      const matches = new Set(options.value.filter((r) => r.hash.startsWith(key)).map((r) => r.hash))
      if (matches.size === 1) return [...matches][0]
    }
    throw new Error('请选择已有分支、标签或唯一的提交标识。')
  }
  function clear() {
    request?.abort()
    selection.value = null
    loading.value = saving.value = false
    error.value = ''
  }
  deskUI.track([left, right], clear, {
    flush: 'sync',
  })
  deskUI.cleanupEffect(clear)
  function swap() {
    const old = left.value
    left.value = right.value
    right.value = old
    if (valid.value) run()
  }
  async function run(restoring = false) {
    clear()
    request = new AbortController()
    const signal = request.signal
    loading.value = true
    try {
      const base = resolve(left.value),
        oid = resolve(right.value)
      const result = props.repo
        ? await api(
            '/api/git/compare',
            {
              repo: props.repo,
              base,
              oid,
            },
            {
              signal,
            },
          )
        : demoCompare(base, oid)
      if (!signal.aborted) {
        selection.value = {
          ...result,
          base,
          oid,
        }
        emit('compared', {
          left: remember(left.value, base),
          right: remember(right.value, oid),
        })
      }
    } catch (err) {
      if (signal.aborted) return
      if (restoring === true && err.status === 400) {
        resetComparison()
        if (valid.value) return run()
      }
      error.value = err.message
    } finally {
      if (!signal.aborted) loading.value = false
    }
  }
  async function save() {
    const { base, oid, files } = selection.value
    const signal = request.signal
    saving.value = true
    try {
      const content = props.repo
        ? (
            await api(
              '/api/git/compare',
              {
                repo: props.repo,
                base,
                oid,
                download: true,
              },
              {
                signal,
              },
            )
          ).diff
        : files.map((f) => f.diff).join('')
      if (!signal.aborted) download(content, base.slice(0, 8) + '..' + oid.slice(0, 8) + '.diff')
    } catch (err) {
      if (!signal.aborted) notify(err.message, 'error')
    } finally {
      if (!signal.aborted) saving.value = false
    }
  }
  if (props.restore) {
    const a = restored(props.restore.left),
      b = restored(props.restore.right)
    if (a && b) {
      left.value = a
      right.value = b
    } else resetComparison()
  }
  if (valid.value) run(!!props.restore && !notice.value)
  return () => (
    <>
      <form
        {...deskUI.attributeProps($input)}
        data-ui-4b178258={''}
        className={'compare-bar'}
        onSubmit={($event: any) => {
          $event.preventDefault()
          notice.value = ''
          run()
        }}
      >
        <label data-ui-4b178258={''}>
          {'基准'}
          <input
            data-ui-4b178258={''}
            value={left.value ?? ''}
            list={'git-refs'}
            spellCheck={'false'}
            placeholder={'分支或哈希'}
            className={'mono input'}
            onChange={($event: any) => {
              left.value = $event.target.value
            }}
            onFocus={($event: any) => {
              $event.target.select()
            }}
          />
        </label>
        <button
          data-ui-4b178258={''}
          type={'button'}
          title={'交换比较方向'}
          aria-label={'交换比较方向'}
          onClick={swap}
          className={'icon-btn'}
        >
          <ArrowLeftRight data-ui-4b178258={''} size={16} />
        </button>
        <label data-ui-4b178258={''}>
          {'目标'}
          <input
            data-ui-4b178258={''}
            value={right.value ?? ''}
            list={'git-refs'}
            spellCheck={'false'}
            placeholder={'分支或哈希'}
            className={'mono input'}
            onChange={($event: any) => {
              right.value = $event.target.value
            }}
            onFocus={($event: any) => {
              $event.target.select()
            }}
          />
        </label>
        <button data-ui-4b178258={''} disabled={loading.value || !valid.value} className={'btn primary'}>
          <GitCompareArrows data-ui-4b178258={''} size={15} />
          {'比较'}
        </button>
        <datalist data-ui-4b178258={''} id={'git-refs'}>
          {deskUI.entries(options.value).map(([item], $index0) => (
            <option data-ui-4b178258={''} key={item.name} value={item.name}>
              {deskUI.text(item.hint)}
            </option>
          ))}
        </datalist>
      </form>
      {notice.value ? (
        <p
          {...deskUI.attributeProps($input)}
          data-ui-4b178258={''}
          role={'status'}
          className={'compare-note'}
        >
          {deskUI.text(notice.value)}
        </p>
      ) : null}
      {error.value ? (
        <p {...deskUI.attributeProps($input)} data-ui-4b178258={''} role={'alert'} className={'empty'}>
          {deskUI.text(error.value)}
        </p>
      ) : loading.value ? (
        <p {...deskUI.attributeProps($input)} data-ui-4b178258={''} className={'empty'}>
          {'正在读取两个版本…'}
        </p>
      ) : !selection.value ? (
        <p {...deskUI.attributeProps($input)} data-ui-4b178258={''} className={'empty'}>
          {'选择两个分支、标签或提交进行比较。也可以粘贴完整提交哈希。'}
        </p>
      ) : (
        <React.Fragment>
          <div data-ui-4b178258={''} className={'stats'}>
            <span data-ui-4b178258={''}>
              {deskUI.text(selection.value.total)}
              {' 个文件'}
            </span>
            <b data-ui-4b178258={''} className={'added'}>
              {'+'}
              {deskUI.text(selection.value.added)}
            </b>
            <b data-ui-4b178258={''} className={'removed'}>
              {'−'}
              {deskUI.text(selection.value.removed)}
            </b>
            {selection.value.binary ? (
              <span data-ui-4b178258={''}>
                {deskUI.text(selection.value.binary)}
                {' 个二进制文件'}
              </span>
            ) : null}
            <span data-ui-4b178258={''} className={'spacer'} />
            {selection.value.total ? (
              <button data-ui-4b178258={''} disabled={saving.value} onClick={save} className={'btn sm'}>
                <Download data-ui-4b178258={''} size={14} />
                {'导出全部差异'}
              </button>
            ) : null}
          </div>
          {!selection.value.total ? (
            <p data-ui-4b178258={''} className={'empty'}>
              {'两个版本没有文件差异。'}
            </p>
          ) : (
            <Changes
              data-ui-4b178258={''}
              repo={$input.repo}
              compare={selection.value}
              changes={selection.value.files}
              moreChanges={selection.value.more}
              subject={selection.value.base.slice(0, 8) + ' → ' + selection.value.oid.slice(0, 8)}
            />
          )}
        </React.Fragment>
      )}
    </>
  )
})
