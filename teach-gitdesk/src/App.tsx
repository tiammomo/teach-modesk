import {views as deskViews} from './views.js'
import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import {
  Search,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  FolderOpen,
  Network,
  Files,
  Tags,
  History,
  GitCompareArrows,
  RefreshCw,
  X,
  BookOpen,
  FolderGit2,
  LockKeyhole,
  ChevronDown,
  Check,
  Cloud,
  ArrowLeft,
  Pin,
} from 'lucide-react'
import Shell from '../../packages/dev/Shell.tsx'
import RecentRepositories from './RecentRepositories.tsx'
import Changes from './Changes.tsx'
import TextMerge from './TextMerge.tsx'
import Compare from './Compare.tsx'
import { demoOverview, demoStage } from './demo.mjs'
import { graph, emptyFilters, filterCommits } from './history.mjs'
import HistoryFilter, { describeFilters } from './HistoryFilter'
import { api, closeSidebar, notify } from '../../packages/shared/client'
import './App.module-view.css'

const RemoteActions = React.lazy(() => import('./RemoteActions'))
const LocalActions = React.lazy(() => import('./LocalActions'))

export default deskUI.view('App', ($input, $send) => {
  const repo = deskUI.cell(''),
    panel = deskUI.cell('refs'),
    mode = deskUI.cell('history'),
    refId = deskUI.cell('')
  const data = deskUI.cell(demoOverview())
  const demoChanges = deskUI.cell(data.value.changes)
  const selected = deskUI.cell(data.value.tip),
    search = deskUI.cell(''),
    filter = deskUI.cell('')
  const dialog = deskUI.cell(),
    input = deskUI.cell(null),
    folder = deskUI.cell(''),
    error = deskUI.cell(''),
    busy = deskUI.cell(false)
  const collapsed = deskUI.cell(new Set())
  const timeline = deskUI.cell(),
    focused = deskUI.cell(null),
    refreshId = deskUI.cell(0)
  const nav = [
    {
      id: 'refs',
      label: '分支',
      icon: GitBranch,
    },
    {
      id: 'files',
      label: '变更',
      icon: Files,
    },
    {
      id: 'repos',
      label: '仓库',
      icon: FolderGit2,
    },
  ]
  const tabs = deskUI.derive(() =>
    [
      {
        id: 'history',
        label: '提交历史',
        icon: History,
      },
      {
        id: 'compare',
        label: '比较版本',
        icon: GitCompareArrows,
      },
      {
        id: 'work',
        label: '工作区',
        icon: Files,
      },
      {
        id: 'lab',
        label: '文本合并',
        icon: GitMerge,
      },
    ].map((t) => ({
      ...t,
      active: t.id === mode.value,
      run: () => {
        mode.value = t.id
      },
    })),
  )
  const actions = [
    {
      id: 'open',
      label: '打开本机仓库',
      icon: FolderOpen,
      run: showDialog,
    },
    {
      id: 'refresh',
      label: '刷新仓库',
      icon: RefreshCw,
      run: refresh,
    },
    {
      id: 'sample',
      label: '打开订单示例',
      icon: BookOpen,
      run: () => load(''),
    },
  ]
  const labels = {
    heads: '本地分支',
    remotes: '远程跟踪分支',
    tags: '标签',
  }
  const icons = {
    heads: GitBranch,
    remotes: Cloud,
    tags: Tags,
  }
  const colors = ['var(--brand)', 'var(--blue)', 'var(--green)', '#9464d8', '#378798']
  const includes = (value, needle) => value.toLowerCase().includes(needle.trim().toLowerCase())
  const groups = deskUI.derive(() =>
    Object.keys(labels)
      .map((type) => ({
        type,
        rows: data.value.refs.filter((r) => r.type === type && includes(r.name, filter.value)),
      }))
      .filter((group) => group.rows.length),
  )
  const focus = deskUI.derive(() => data.value.refs.find((r) => r.id === refId.value))
  const worklist = deskUI.derive(() => data.value.changes.filter((f) => includes(f.path, filter.value)))
  const history = deskUI.derive(() => graph(data.value.commits))
  const graphWidth = deskUI.derive(() =>
    Math.min(150, Math.max(60, 20 + 15 * Math.max(0, ...history.value.map((c) => c.lanes)))),
  )
  const conditions = deskUI.handle(emptyFilters)
  const summary = deskUI.derive(() => describeFilters(conditions.value))
  const filtering = deskUI.derive(() => !!(search.value.trim() || summary.value))
  const baseline = deskUI.cell('')
  const pinned = deskUI.derive(() => history.value.find(c => c.hash === baseline.value))
  const visible = deskUI.derive(() =>
    filterCommits(history.value, data.value.refs, search.value, conditions.value),
  )
  const current = deskUI.derive(
    () => visible.value.find((c) => c.hash === selected.value) || visible.value[0],
  )
  const changesLabel = deskUI.derive(() => data.value.changes.length + (data.value.moreChanges ? '+' : ''))
  const badges = deskUI.derive(() => {
    const map = new Map()
    for (const r of data.value.refs) {
      const list = map.get(r.hash) || []
      list.push(r)
      map.set(r.hash, list)
    }
    return map
  })
  const headName = deskUI.derive(() => data.value.branch)
  const names = {
    work: '未暂存',
    staged: '已暂存',
    conflict: '有冲突',
    untracked: '未跟踪',
  }
  deskUI.track(panel, () => {
    filter.value = ''
  })
  deskUI.track([search, conditions], () => {
    if (timeline.value) timeline.value.scrollTop = 0
  })
  function compareSelected() {
    if (!pinned.value || !current.value || current.value.hash === baseline.value) return
    // Keep the exact commits even if a named branch moves before the comparison reopens.
    const side = hash => ({ hash, name: hash })
    selected.value = current.value.hash
    comparePair.value = { left: side(baseline.value), right: side(current.value.hash) }
    mode.value = 'compare'
  }
  function toggle(type) {
    if (collapsed.value.has(type)) collapsed.value.delete(type)
    else collapsed.value.add(type)
  }
  function showDialog() {
    if (import.meta.env.MODE === 'classroom') return notify('当前使用离线示例。请在 MoDesk 完整版打开 GitDesk，连接本机仓库。', 'info')
    cancel()
    closeSidebar()
    error.value = ''
    folder.value = repo.value
    dialog.value.showModal()
    deskUI.afterPaint(() => input.value.select())
  }
  // Only remember successful opens for this page. Keep locations, never file contents.
  const limit = 8
  const recent = deskUI.cell([]),
    comparePair = deskUI.cell(null),
    switching = deskUI.cell(''),
    switchIssue = deskUI.cell('')
  function here() {
    return {
      path: repo.value,
      name: data.value.name,
      mode: mode.value,
      ref: refId.value,
      selected: current.value?.hash || selected.value,
      label: focus.value?.name || '全部提交',
      pair: comparePair.value,
    }
  }
  const entries = deskUI.derive(() => recent.value.map((item) => (item.path === repo.value ? here() : item)))
  let pending
  function stop() {
    pending?.abort()
    busy.value = false
    switching.value = ''
  }
  deskUI.cleanupEffect(stop)
  function forget(path?: string) {
    if (switching.value && (!path || switching.value === path)) stop()
    recent.value = path ? recent.value.filter((item) => item.path !== path) : []
    switchIssue.value = ''
    notify(path ? '已移除此条记录，当前工作区保持不变。' : '已清空清单，当前工作区保持不变。', 'info')
  }
  function openRepo(path, fromList = false) {
    if (!path || (busy.value && dialog.value.open)) return
    if (fromList) closeSidebar()
    if (path.startsWith('/')) path = path.replace(/\/+$/, '') || '/'
    const saved = entries.value.find((item) => item.path === path)
    return load(path, {
      saved,
      remember: true,
      fromList,
    })
  }
  function refresh() {
    return load(repo.value, {
      saved: here(),
      keep: true,
    })
  }
  async function updateStage(change) {
    if (repo.value) {
      const loaded = await refresh()
      if (!loaded) return
    } else {
      demoChanges.value = demoStage(demoChanges.value, change)
      data.value.changes = demoChanges.value
    }
    focused.value = data.value.changes.find((f) => f.path === change.path) || null
  }
  async function load(
    target,
    { reference = '', saved = undefined, remember = false, fromList = false, keep = false } = {},
  ) {
    stop()
    pending = new AbortController()
    const signal = pending.signal
    busy.value = true
    switching.value = fromList ? target : ''
    switchIssue.value = error.value = ''
    let activeRef = saved?.ref || reference
    const read = (ref) =>
      api(
        '/api/git/overview',
        {
          repo: target,
          ref,
        },
        {
          signal,
        },
      )
    let warning = ''
    try {
      let result
      try {
        result = target ? await read(activeRef) : demoOverview(activeRef)
      } catch (err) {
        // Only retry a vanished saved reference. A failed repository read must
        // leave the visible project, its selection and the recent list untouched.
        if (!saved?.ref || signal.aborted || err.status !== 400 || !err.message.includes('找不到该引用'))
          throw err
        result = await read('')
        activeRef = ''
        warning = '上次的分支或标签已不存在，已返回全部提交。'
      }
      if (signal.aborted) return false
      const previous = saved?.selected
      const available = result.commits.some((c) => c.hash === previous)
      if (previous && !available && !warning) {
        warning = result.commits.length
          ? '上次的提交不在当前列表中，已选中首条提交。'
          : '该仓库目前没有可查看的提交。'
      }
      const list = entries.value
      if (remember) {
        recent.value = [
          {
            path: target,
            name: result.name,
          },
          ...list.filter((item) => item.path !== target),
        ].slice(0, limit)
      } else if (repo.value !== target) recent.value = list
      repo.value = target
      if (!target) result.changes = demoChanges.value
      data.value = result
      focused.value = null
      refreshId.value++
      refId.value = activeRef
      comparePair.value = saved?.pair || null
      selected.value = available ? previous : result.commits[0]?.hash
      if (!keep || !pinned.value || (saved?.ref && !activeRef)) baseline.value = ''
      if (!keep || (saved?.ref && !activeRef)) conditions.value = emptyFilters
      if (!keep) {
        mode.value = saved?.mode || 'history'
        panel.value = fromList ? 'repos' : 'refs'
        search.value = filter.value = ''
      }
      if (dialog.value.open) dialog.value.close()
      folder.value = ''
      if (warning) notify(warning, 'info')
      else if (keep) notify('已刷新仓库')
      deskUI.afterPaint(() => {
        if (signal.aborted || !timeline.value) return
        const row = timeline.value.querySelector('button[aria-pressed=true]')
        if (saved && row)
          row.scrollIntoView({
            block: 'center',
            inline: 'nearest',
          })
        else timeline.value.scrollTop = 0
      })
      return true
    } catch (err) {
      if (signal.aborted) return false
      if (dialog.value.open) error.value = err.message
      else if (fromList) switchIssue.value = '切换失败，已保留当前仓库。' + err.message
      else notify(err.message, 'error')
      return false
    } finally {
      if (!signal.aborted) {
        busy.value = false
        switching.value = ''
      }
    }
  }
  function cancel() {
    stop()
    dialog.value.close()
    folder.value = ''
  }
  function dateTime(value) {
    return value.slice(5, 10).replace('-', '/') + ' ' + value.slice(11, 16)
  }
  return () => (
    <>
      <Shell views={deskViews}
        {...deskUI.attributeProps($input)}
        data-ui-2ffc32c5={''}
        panel={panel.value}
        onUpdatePanel={($value: any) => {
          panel.value = $value
        }}
        nav={nav}
        actions={actions}
        openTabs={tabs.value}
        tools={
          <>
            {import.meta.env.MODE !== 'classroom' && repo.value && data.value.allowRemote && (
              <React.Suspense fallback={null}>
                <RemoteActions
                  key={repo.value}
                  repo={repo.value}
                  head={data.value.tip}
                  branch={headName.value}
                  disabled={busy.value}
                  refresh={refresh}
                />
              </React.Suspense>
            )}
            {import.meta.env.MODE !== 'classroom' && repo.value && data.value.allowLocal && (
              <React.Suspense fallback={null}>
                <LocalActions
                  key={repo.value}
                  repo={repo.value}
                  head={data.value.tip}
                  branch={headName.value}
                  disabled={busy.value}
                  refresh={refresh}
                />
              </React.Suspense>
            )}
            {repo.value ? (
              <button
                data-ui-2ffc32c5={''}
                className={'btn ghost optional'}
                onClick={($event: any) => {
                  load('')
                }}
              >
                <ArrowLeft data-ui-2ffc32c5={''} size={14} />
                {'返回示例'}
              </button>
            ) : null}
            <button data-ui-2ffc32c5={''} onClick={showDialog} className={'btn primary'}>
              <FolderOpen data-ui-2ffc32c5={''} size={15} />
              {'打开仓库'}
            </button>
          </>
        }
        sidebar={
          <>
            <div data-ui-2ffc32c5={''} className={'side-head'}>
              <FolderGit2 data-ui-2ffc32c5={''} size={17} className={'repo-icon'} />
              <span data-ui-2ffc32c5={''} title={repo.value || '订单示例'} className={'truncate'}>
                {deskUI.text(data.value.name)}
              </span>
              <span data-ui-2ffc32c5={''} className={'repo-tag'}>
                {deskUI.text(repo.value ? (data.value.allowStage ? '可暂存' : data.value.allowRemote ? '可同步' : '只读') : '示例')}
              </span>
            </div>
            <label data-ui-2ffc32c5={''} className={'side-search'}>
              <Search data-ui-2ffc32c5={''} size={14} />
              <input
                data-ui-2ffc32c5={''}
                value={filter.value ?? ''}
                aria-label={'搜索侧栏内容'}
                placeholder={
                  panel.value === 'refs'
                    ? '搜索分支与标签'
                    : panel.value === 'files'
                      ? '搜索变更文件'
                      : '搜索仓库'
                }
                onChange={($event: any) => {
                  filter.value = $event.target.value
                }}
              />
              {filter.value ? (
                <button
                  data-ui-2ffc32c5={''}
                  aria-label={'清空侧栏搜索'}
                  onClick={($event: any) => {
                    filter.value = ''
                  }}
                >
                  <X data-ui-2ffc32c5={''} size={13} />
                </button>
              ) : null}
            </label>
            <div data-ui-2ffc32c5={''} className={'tree'}>
              {panel.value === 'refs' ? (
                <React.Fragment>
                  <button
                    data-ui-2ffc32c5={''}
                    className={deskUI.classes('tree-row', {
                      active: !refId.value && mode.value === 'history',
                    })}
                    onClick={($event: any) => {
                      load(repo.value)
                    }}
                  >
                    <Network data-ui-2ffc32c5={''} size={15} />
                    {'全部提交 '}
                  </button>
                  <button
                    data-ui-2ffc32c5={''}
                    className={deskUI.classes('tree-row', {
                      active: mode.value === 'work',
                    })}
                    onClick={($event: any) => {
                      mode.value = 'work'
                    }}
                  >
                    <Files data-ui-2ffc32c5={''} size={15} />
                    {'工作区变更 '}
                    <span data-ui-2ffc32c5={''} className={'spacer'} />
                    <span data-ui-2ffc32c5={''} className={'counter'}>
                      {deskUI.text(changesLabel.value)}
                    </span>
                  </button>
                  {deskUI.entries(groups.value).map(([group], $index0) => (
                    <section data-ui-2ffc32c5={''} key={group.type} className={'ref-group'}>
                      <button
                        data-ui-2ffc32c5={''}
                        aria-expanded={!collapsed.value.has(group.type)}
                        className={'tree-row header'}
                        onClick={($event: any) => {
                          toggle(group.type)
                        }}
                      >
                        <ChevronDown data-ui-2ffc32c5={''} size={13} />
                        {deskUI.text(labels[group.type])} <span data-ui-2ffc32c5={''} className={'spacer'} />
                        {deskUI.text(group.rows.length)}
                      </button>
                      {!collapsed.value.has(group.type) ? (
                        <React.Fragment>
                          {deskUI.entries(group.rows).map(([r], $index1) => (
                            <button
                              data-ui-2ffc32c5={''}
                              key={r.id}
                              title={r.name}
                              className={deskUI.classes('tree-row ref-row', {
                                active: refId.value === r.id && mode.value === 'history',
                              })}
                              onClick={($event: any) => {
                                load(repo.value, {
                                  reference: r.id,
                                })
                              }}
                            >
                              <deskUI.Dynamic data-ui-2ffc32c5={''} as={icons[group.type]} size={14} />
                              <span data-ui-2ffc32c5={''} className={'truncate'}>
                                {deskUI.text(r.name)}
                              </span>
                              {r.type === 'heads' && headName.value === r.name ? (
                                <React.Fragment>
                                  <span data-ui-2ffc32c5={''} className={'spacer'} />
                                  <Check
                                    data-ui-2ffc32c5={''}
                                    size={14}
                                    aria-label={'当前分支'}
                                    className={'current'}
                                  />
                                </React.Fragment>
                              ) : null}
                            </button>
                          ))}
                        </React.Fragment>
                      ) : null}
                    </section>
                  ))}
                  {!groups.value.length ? (
                    <p data-ui-2ffc32c5={''} className={'empty'}>
                      {'没有匹配的分支或标签'}
                    </p>
                  ) : null}
                </React.Fragment>
              ) : null}
              {panel.value === 'files' ? (
                <React.Fragment>
                  {deskUI.entries(worklist.value).map(([item], $index2) => (
                    <button
                      data-ui-2ffc32c5={''}
                      key={item.group + item.path}
                      title={item.path}
                      className={'tree-row'}
                      onClick={($event: any) => {
                        mode.value = 'work'
                        focused.value = {
                          ...item,
                        }
                      }}
                    >
                      <span data-ui-2ffc32c5={''} className={'truncate'}>
                        {deskUI.text(item.path)}
                      </span>
                      <span data-ui-2ffc32c5={''} className={'spacer'} />
                      <small data-ui-2ffc32c5={''}>{deskUI.text(names[item.group])}</small>
                    </button>
                  ))}
                  {!worklist.value.length ? (
                    <p data-ui-2ffc32c5={''} className={'empty'}>
                      {'没有匹配的变更'}
                    </p>
                  ) : null}
                </React.Fragment>
              ) : null}
              {panel.value === 'repos' ? (
                <RecentRepositories
                  data-ui-2ffc32c5={''}
                  entries={entries.value}
                  query={filter.value}
                  current={repo.value}
                  limit={limit}
                  switching={switching.value}
                  onOpen={showDialog}
                  onForget={forget}
                  onSwitch={($event: any) => {
                    openRepo($event, true)
                  }}
                  onSample={($event: any) => {
                    load('')
                  }}
                  onClear={($event: any) => {
                    forget()
                  }}
                />
              ) : null}
            </div>
            <div data-ui-2ffc32c5={''} className={'side-footer'}>
              <LockKeyhole data-ui-2ffc32c5={''} size={13} />
              {deskUI.text(data.value.allowRemote ? '已授权远程协作' : data.value.allowLocal ? '本地提交与分支' : data.value.allowStage ? '允许逐文件暂存' : '只读浏览')}
              {' · 保持当前分支'}
            </div>
          </>
        }
        status={
          <>
            <GitBranch data-ui-2ffc32c5={''} size={13} />
            <span data-ui-2ffc32c5={''}>{deskUI.text(headName.value)}</span>
            <span data-ui-2ffc32c5={''} className={'optional'}>
              {'·'}
            </span>
            <span data-ui-2ffc32c5={''} className={'optional'}>
              {deskUI.text(repo.value ? (data.value.allowLocal ? '允许本地写入' : data.value.allowStage ? '允许暂存' : '本机仓库') : '本地示例')}
            </span>
            {busy.value ? (
              <span data-ui-2ffc32c5={''} className={'optional'}>
                {'读取中…'}
              </span>
            ) : null}
          </>
        }
        help={
          <>
            {' 选择分支或标签查看可达的提交，浏览不会触发检出。合并提交对比第一父提交。'}
            <br data-ui-2ffc32c5={''} />
            {' 「比较版本」可对调基准和目标并导出全部差异。'}
            <br data-ui-2ffc32c5={''} />
            {' 点击文件查看差异，切换「仅看改动」或「自动换行」。'}
            <br data-ui-2ffc32c5={''} />
            {' 「文本合并」支持对照两个版本并导出结果，草稿仅保留在本页。 '}
          </>
        }
      >
        {switching.value || switchIssue.value ? (
          <div data-ui-2ffc32c5={''} role={'status'} className={'switch-notice'}>
            {switching.value ? (
              <span data-ui-2ffc32c5={''} className={'truncate'}>
                {'正在切换到 '}
                {deskUI.text(switching.value)}
              </span>
            ) : (
              <span data-ui-2ffc32c5={''}>{deskUI.text(switchIssue.value)}</span>
            )}
            {switching.value ? (
              <button data-ui-2ffc32c5={''} onClick={stop} className={'btn sm'}>
                {'取消切换'}
              </button>
            ) : (
              <button
                data-ui-2ffc32c5={''}
                aria-label={'关闭切换提示'}
                className={'icon-btn'}
                onClick={($event: any) => {
                  switchIssue.value = ''
                }}
              >
                <X data-ui-2ffc32c5={''} size={15} />
              </button>
            )}
          </div>
        ) : null}
        <div data-ui-2ffc32c5={''} className={'tabbar'}>
          {deskUI.entries(tabs.value).map(([tab], $index3) => (
            <button
              data-ui-2ffc32c5={''}
              key={tab.id}
              aria-pressed={tab.active}
              onClick={tab.run}
              className={deskUI.classes('tab', {
                active: tab.active,
              })}
            >
              <deskUI.Dynamic data-ui-2ffc32c5={''} as={tab.icon} size={15} />
              {deskUI.text(tab.label)}{' '}
              {tab.id === 'work' ? (
                <span data-ui-2ffc32c5={''} className={'counter optional'}>
                  {deskUI.text(changesLabel.value)}
                </span>
              ) : null}
            </button>
          ))}
          <span data-ui-2ffc32c5={''} className={'spacer'} />
          <button
            data-ui-2ffc32c5={''}
            disabled={busy.value}
            aria-label={'刷新仓库'}
            title={'刷新仓库'}
            onClick={refresh}
            className={'icon-btn refresh optional'}
          >
            <RefreshCw data-ui-2ffc32c5={''} size={15} />
          </button>
        </div>
        {mode.value === 'history' ? (
          <React.Fragment>
            <div data-ui-2ffc32c5={''} className={'history-head'}>
              <strong
                data-ui-2ffc32c5={''}
                title={focus.value?.name || data.value.name}
                className={'truncate'}
              >
                <GitBranch data-ui-2ffc32c5={''} size={16} />
                <span data-ui-2ffc32c5={''} className={'truncate'}>
                  {deskUI.text(focus.value?.name || '全部提交')}
                </span>
              </strong>
              <span data-ui-2ffc32c5={''} className={'optional muted'}>
                {deskUI.text(visible.value.length)}
                {deskUI.text(data.value.more && !filtering.value ? '+' : '')}
                {' 条'}
              </span>
              <span data-ui-2ffc32c5={''} className={'spacer'} />
              <label data-ui-2ffc32c5={''} className={'side-search'}>
                <Search data-ui-2ffc32c5={''} size={14} />
                <input
                  data-ui-2ffc32c5={''}
                  value={search.value ?? ''}
                  aria-label={'查找提交'}
                  placeholder={'搜索提交、作者、哈希'}
                  onChange={($event: any) => {
                    search.value = $event.target.value
                  }}
                />
                {search.value ? (
                  <button
                    data-ui-2ffc32c5={''}
                    aria-label={'清空搜索'}
                    onClick={($event: any) => {
                      search.value = ''
                    }}
                  >
                    <X data-ui-2ffc32c5={''} size={14} />
                  </button>
                ) : null}
              </label>
              <HistoryFilter
                key={refreshId.value}
                filters={conditions.value}
                query={search.value}
                commits={data.value.commits}
                refs={data.value.refs}
                more={data.value.more}
                onApply={filters => { conditions.value = filters }}
              />
              <button type="button" className="btn sm history-tool" title="将选中提交设为比较基准"
                aria-label="设为比较基准" disabled={!current.value || current.value.hash === baseline.value}
                onClick={() => { baseline.value = current.value.hash }}>
                <Pin size={14} /><span>设为基准</span>
              </button>
            </div>
            {filtering.value && (
              <div className="history-summary">
                <span role="status">{visible.value.length} / {history.value.length} 条{data.value.more && '已加载'}</span>
                <span className="truncate" title={summary.value}>{summary.value}</span>
                <button type="button" onClick={() => {
                  search.value = ''
                  conditions.value = emptyFilters
                }}><X size={13} />清空筛选</button>
              </div>
            )}
            {pinned.value && (
              <div className="history-baseline">
                <Pin size={14} />
                <span>基准 <code>{baseline.value.slice(0,8)}</code></span>
                <span className="truncate" title={pinned.value.subject}>{pinned.value.subject}</span>
                <button type="button" className="btn sm" aria-label="比较选中提交"
                  title="选择另一条提交与基准比较" onClick={compareSelected}
                  disabled={!current.value || current.value.hash === baseline.value}>
                  <GitCompareArrows size={14} />
                  {!current.value || current.value.hash === baseline.value ? '请选择另一条' : '比较 ' + current.value.hash.slice(0,8)}
                </button>
                <button type="button" className="icon-btn" aria-label="移除比较基准" title="移除比较基准"
                  onClick={() => { baseline.value = '' }}><X size={15} /></button>
              </div>
            )}
            {!visible.value.length ? (
              <div data-ui-2ffc32c5={''} className={'empty'}>
                {deskUI.text(filtering.value ? '没有匹配的提交' : '仓库暂无提交')}
              </div>
            ) : (
              <React.Fragment>
                <div
                  data-ui-2ffc32c5={''}
                  ref={deskUI.attach(timeline)}
                  className={'timeline'}
                  style={deskUI.styles({
                    '--graph': graphWidth.value + 'px',
                  })}
                >
                  <div data-ui-2ffc32c5={''} className={'commit-row heading'}>
                    <span data-ui-2ffc32c5={''}>{'图谱'}</span>
                    <span data-ui-2ffc32c5={''}>{'提交信息'}</span>
                    <span data-ui-2ffc32c5={''} className={'author'}>
                      {'作者'}
                    </span>
                    <span data-ui-2ffc32c5={''} className={'date'}>
                      {'提交时间'}
                    </span>
                    <span data-ui-2ffc32c5={''} className={'sha'}>
                      {'哈希'}
                    </span>
                  </div>
                  {deskUI.entries(visible.value).map(([item], $index4) => (
                    <button
                      data-ui-2ffc32c5={''}
                      key={item.hash}
                      title={item.subject + ' · ' + item.author + ' · ' + item.time}
                      aria-pressed={item.hash === current.value?.hash}
                      className={deskUI.classes('commit-row', { 'is-baseline': baseline.value === item.hash })}
                      onClick={($event: any) => {
                        selected.value = item.hash
                        comparePair.value = null
                      }}
                    >
                      {!filtering.value && item.at < 9 ? (
                        <svg
                          data-ui-2ffc32c5={''}
                          aria-hidden={'true'}
                          width={graphWidth.value}
                          height={'38'}
                          className={'links'}
                        >
                          {deskUI.entries(item.edges).map(([edge, i], $index5) => (
                            <path
                              data-ui-2ffc32c5={''}
                              key={i}
                              d={edge.d}
                              stroke={colors[edge.color % colors.length]}
                              strokeWidth={'2'}
                              fill={'none'}
                            />
                          ))}
                          <circle
                            data-ui-2ffc32c5={''}
                            cx={14 + 15 * item.at}
                            cy={'19'}
                            r={item.parents.length > 1 ? 6 : 4.5}
                            stroke={colors[item.at % colors.length]}
                            strokeWidth={'2'}
                            fill={'var(--surface)'}
                          />
                          {item.hash === current.value?.hash || item.parents.length > 1 ? (
                            <circle
                              data-ui-2ffc32c5={''}
                              cx={14 + 15 * item.at}
                              cy={'19'}
                              r={'2.5'}
                              fill={colors[item.at % colors.length]}
                            />
                          ) : null}
                        </svg>
                      ) : (
                        <GitCommitHorizontal data-ui-2ffc32c5={''} size={17} />
                      )}
                      <span data-ui-2ffc32c5={''} className={'subject'}>
                        {badges.value.has(item.hash) ? (
                          <span
                            data-ui-2ffc32c5={''}
                            title={badges.value
                              .get(item.hash)
                              .map((r) => r.name)
                              .join(' · ')}
                            className={deskUI.classes('ref-label', badges.value.get(item.hash)[0].type)}
                          >
                            <deskUI.Dynamic
                              data-ui-2ffc32c5={''}
                              as={icons[badges.value.get(item.hash)[0].type]}
                              size={12}
                            />
                            <span data-ui-2ffc32c5={''} className={'truncate'}>
                              {deskUI.text(badges.value.get(item.hash)[0].name)}
                            </span>
                          </span>
                        ) : null}
                        <span data-ui-2ffc32c5={''} className={'truncate'}>
                          {deskUI.text(item.subject || '无标题提交')}
                        </span>
                      </span>
                      <span data-ui-2ffc32c5={''} className={'author'}>
                        <span
                          data-ui-2ffc32c5={''}
                          className={'avatar'}
                          style={deskUI.styles({
                            color: colors[(item.author.codePointAt(0) || 0) % colors.length],
                          })}
                        >
                          {deskUI.text(Array.from(item.author)[0])}
                        </span>
                        <span data-ui-2ffc32c5={''} className={'truncate'}>
                          {deskUI.text(item.author)}
                        </span>
                      </span>
                      <span data-ui-2ffc32c5={''} className={'date'}>
                        {deskUI.text(dateTime(item.time))}
                      </span>
                      <code data-ui-2ffc32c5={''} className={'sha'}>
                        {deskUI.text(item.hash.slice(0, 8))}
                      </code>
                    </button>
                  ))}
                </div>
                {current.value ? (
                  <Changes
                    data-ui-2ffc32c5={''}
                    repo={repo.value}
                    oid={current.value.hash}
                    subject={current.value.subject}
                    key={refreshId.value}
                  />
                ) : null}
              </React.Fragment>
            )}
          </React.Fragment>
        ) : mode.value === 'compare' ? (
          <Compare
            data-ui-2ffc32c5={''}
            repo={repo.value}
            data={data.value}
            selected={current.value}
            key={refreshId.value}
            restore={comparePair.value}
            onCompared={($event: any) => {
              comparePair.value = $event
            }}
          />
        ) : mode.value === 'work' ? (
          <Changes
            data-ui-2ffc32c5={''}
            key={repo.value}
            allowStage={!repo.value || data.value.allowStage}
            branch={headName.value}
            onUpdated={updateStage}
            repo={repo.value}
            changes={data.value.changes}
            moreChanges={data.value.moreChanges}
            focused={focused.value}
            subject={'当前工作区 · ' + headName.value}
          />
        ) : null}
        <TextMerge
          data-ui-2ffc32c5={''}
          style={deskUI.styles(mode.value === 'lab' ? {} : { display: 'none' })}
        />
      </Shell>
      <dialog
        {...deskUI.attributeProps($input)}
        data-ui-2ffc32c5={''}
        ref={deskUI.attach(dialog)}
        aria-labelledby={'open-title'}
        className={'modal repo-dialog'}
        onCancel={($event: any) => {
          $event.preventDefault()
          deskUI.invoke(cancel, $event)
        }}
      >
        <form
          data-ui-2ffc32c5={''}
          onSubmit={($event: any) => {
            $event.preventDefault()
            openRepo(folder.value.trim())
          }}
        >
          <header data-ui-2ffc32c5={''}>
            <h2 data-ui-2ffc32c5={''} id={'open-title'}>
              {'打开本机仓库'}
            </h2>
            <button
              data-ui-2ffc32c5={''}
              type={'button'}
              aria-label={'关闭'}
              onClick={cancel}
              className={'icon-btn'}
            >
              <X data-ui-2ffc32c5={''} size={18} />
            </button>
          </header>
          <label data-ui-2ffc32c5={''}>
            {'仓库根目录的绝对路径'}
            <input
              data-ui-2ffc32c5={''}
              ref={deskUI.attach(input)}
              placeholder={'/home/user/projects/app'}
              value={folder.value ?? ''}
              readOnly={busy.value}
              spellCheck={'false'}
              required={true}
              autoComplete={'off'}
              className={'input mono'}
              onChange={($event: any) => {
                folder.value = $event.target.value
              }}
            />
          </label>
          <p data-ui-2ffc32c5={''}>
            {'请输入运行 GitDesk 的电脑上受信任的仓库路径。浏览时不会切换分支或写入文件。'}
            {!repo.value && '取消后可使用离线示例或文本合并。'}
          </p>
          {error.value ? (
            <p data-ui-2ffc32c5={''} role={'alert'}>
              {deskUI.text(error.value)}
            </p>
          ) : null}
          <footer data-ui-2ffc32c5={''}>
            <button data-ui-2ffc32c5={''} type={'button'} onClick={cancel} className={'btn'}>
              {'取消'}
            </button>
            <button
              data-ui-2ffc32c5={''}
              type={'submit'}
              disabled={busy.value || !folder.value.trim()}
              className={'btn primary'}
            >
              {deskUI.text(busy.value ? '正在读取…' : '只读打开')}
            </button>
          </footer>
        </form>
      </dialog>
    </>
  )
})
