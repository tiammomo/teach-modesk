import {views as deskViews} from './views.js'
import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import {
  Boxes,
  Box,
  Layers,
  Search,
  Container,
  ChevronDown,
  ChevronRight,
  Server,
  Database,
  Activity,
  RefreshCw,
  Play,
  Square,
  RotateCw,
  RotateCcw,
  CircleAlert,
  X,
  Monitor,
  Radio,
  Globe,
  Workflow,
  Network,
  ScrollText,
  List,
  Cable,
  Unplug,
  Clipboard,
  Maximize2,
  Minimize2,
  HardDrive,
  Stethoscope,
  ArrowLeft,
} from 'lucide-react'
import Shell from '../../packages/dev/Shell.tsx'
import DockLogs from './DockLogs.tsx'
import DockStats from './DockStats.tsx'
import DockDiagnostic from './DockDiagnostic.tsx'
import ComposeActions from './ComposeActions'
import ComposeContainers from './ComposeContainers.tsx'
import { issueFor, projectRows, projectServices } from './compose.mjs'
import { api, notify, closeSidebar } from '../../packages/shared/client'
import { actionsFor, groupProjects, imageMatches, reference, states, verbs } from './docker.mjs'
import { demo, simulate, demoHeartbeat } from './demo.mjs'

export default deskUI.view('App', ($input, $send) => {
  const nav = [
    {
      id: 'containers',
      label: '容器',
      icon: Container,
    },
    {
      id: 'images',
      label: '镜像',
      icon: Layers,
    },
    {
      id: 'projects',
      label: '项目',
      icon: Boxes,
    },
    {
      id: 'networks',
      label: '网络',
      icon: Network,
    },
    {
      id: 'volumes',
      label: '数据卷',
      icon: HardDrive,
    },
  ]
  const icons = {
    start: Play,
    stop: Square,
    restart: RotateCw,
  }
  function iconFor(c) {
    const name = c.image.toLowerCase()
    if (/postgres|mysql|mongo/.test(name)) return Database
    if (/redis|memcached/.test(name)) return Layers
    if (/worker/.test(name)) return Workflow
    if (/nginx|caddy/.test(name)) return Globe
    if (/grafana|prometheus/.test(name)) return Activity
    return Server
  }
  const data = deskUI.cell(demo())
  const panel = deskUI.cell('containers')
  const local = deskUI.cell(false)
  const busy = deskUI.cell(false)
  const detail = deskUI.cell('logs')
  const focus = deskUI.cell(false)
  const selectedId = deskUI.cell(data.value.containers[0].id)
  const revision = deskUI.cell(0)
  const generation = deskUI.cell(0)
  const sideQuery = deskUI.cell('')
  const query = deskUI.cell('')
  const state = deskUI.cell('all')
  const project = deskUI.cell('')
  const service = deskUI.cell(null)
  const priority = deskUI.cell(true)
  const image = deskUI.cell(null)
  const updated = deskUI.cell(new Date())
  const failure = deskUI.cell('')
  const dialog = deskUI.cell(null)
  const transition = deskUI.cell(null)
  const dialogError = deskUI.cell('')
  const connecting = deskUI.cell(false)
  const controlling = deskUI.cell(false)
  const projects = deskUI.derive(() => groupProjects(data.value.containers))
  const groups = deskUI.derive(() =>
    [
      ...projects.value,
      {
        name: '',
        members: data.value.containers.filter((c) => !c.project),
      },
    ]
      .filter((g) => g.members.length)
      .map((g) => ({
        ...g,
        members: g.members.filter((c) =>
          match([c.name, c.id, c.image, c.project, c.service], sideQuery.value),
        ),
      }))
      .filter((g) => g.members.length),
  )
  const collapsed = deskUI.cell(new Set())
  const scoped = deskUI.derive(() =>
    data.value.containers.filter(
      (c) =>
        (!project.value || project.value === c.project) && (!image.value || imageMatches(image.value, c)),
    ),
  )
  const services = deskUI.derive(() => projectServices(scoped.value))
  const projectEntries = deskUI.derive(() =>
    projectRows(services.value, {
      service: service.value,
      state: state.value,
      query: query.value,
      priority: priority.value,
    }),
  )
  deskUI.track(services, (current) => {
    if (service.value !== null && !current.some((g) => g.name === service.value)) service.value = null
  })
  const filters = deskUI.derive(() => {
    const members =
      service.value === null ? scoped.value : scoped.value.filter((c) => c.service === service.value)
    const all = members.length
    const running = members.filter((c) => c.state === 'running').length
    return [
      {
        value: 'all',
        label: '全部',
        count: all,
      },
      {
        value: 'up',
        label: '运行中',
        count: running,
      },
      {
        value: 'off',
        label: '未运行',
        count: all - running,
      },
      ...(project.value
        ? [
            {
              value: 'issue',
              label: '异常',
              count: members.filter(issueFor).length,
            },
          ]
        : []),
    ]
  })
  function match(fields, needle) {
    return fields.some((f) => f.toLowerCase().includes(needle.trim().toLowerCase()))
  }
  const rows = deskUI.derive(() =>
    project.value
      ? projectEntries.value.map((entry) => entry.c)
      : scoped.value.filter(
          (c) =>
            (state.value === 'all' || (c.state === 'running') === (state.value === 'up')) &&
            match([c.name, c.image, c.id, c.project, c.ports, c.service, c.state], query.value),
        ),
  )
  const selected = deskUI.derive(() => rows.value.find((c) => c.id === selectedId.value) || rows.value[0])
  const imageRows = deskUI.derive(() =>
    data.value.images.map((i) => ({
      ...i,
      count: data.value.containers.filter((c) => imageMatches(i, c)).length,
    })),
  )
  const imageFilter = (needle) => imageRows.value.filter((i) => match([reference(i), i.id], needle))
  const projectList = deskUI.derive(() =>
    projects.value
      .filter((g) => match([g.name, ...g.members.flatMap((c) => [c.name, c.service])], query.value))
      .map((g) => ({
        ...g,
        issues: g.members.filter(issueFor).length,
        services: projectServices(g.members)
          .map((s) => s.name || '无服务标签')
          .join(' · '),
      }))
      .sort((a, b) => b.issues - a.issues),
  )
  const counts = deskUI.derive(() => ({
    containers: data.value.containers.length,
    images: data.value.images.length,
    projects: projects.value.length,
    networks: data.value.networks?.length,
    volumes: data.value.volumes?.length,
  }))
  const resourceTab = deskUI.derive(() => ['networks', 'volumes'].includes(panel.value))
  const category = deskUI.derive(() => nav.find((n) => n.id === panel.value))
  const resourcesPending = deskUI.cell(false)
  const resourceError = deskUI.cell('')
  const resourceKey = deskUI.cell('')
  const linked = deskUI.cell(null)
  const resources = (needle) => (data.value[panel.value] || []).filter((r) => match(Object.values(r), needle))
  const visibleResources = deskUI.derive(() =>
    resources(query.value).filter((r) => !linked.value || r.name === linked.value.name),
  )
  const resource = deskUI.derive(
    () => visibleResources.value.find((r) => r.name === resourceKey.value) || visibleResources.value[0],
  )
  let resourcesRequest
  function stopResources() {
    resourcesRequest?.abort()
    resourcesRequest = undefined
    resourcesPending.value = false
  }
  async function loadResources() {
    stopResources()
    resourceError.value = ''
    if (!local.value || !resourceTab.value) return
    const type = panel.value
    const task = new AbortController()
    resourcesRequest = task
    resourcesPending.value = true
    const signal = AbortSignal.any([task.signal, AbortSignal.timeout(15000)])
    try {
      const result = await api(
        '/api/docker/' + type,
        {},
        {
          signal,
        },
      )
      signal.throwIfAborted()
      data.value[type] = result.items
    } catch (error) {
      if (!task.signal.aborted)
        resourceError.value = signal.aborted ? '读取超时，请刷新重试。' : error.message
    } finally {
      if (resourcesRequest === task) stopResources()
    }
  }
  deskUI.track(panel, loadResources)
  async function inspectResource(type, name) {
    const origin = {
      id: selected.value.id,
      name,
      focus: focus.value,
    }
    switchTab(type)
    linked.value = origin
    await deskUI.afterPaint()
    document.querySelector<HTMLElement>('.back-diagnostic')?.focus()
  }
  async function backToDiagnostic() {
    const origin = linked.value
    const target = data.value.containers.find((c) => c.id === origin.id)
    if (!target) return notify('原容器已不在列表中，请刷新后重试。', 'error')
    await showContainer(target)
    focus.value = origin.focus
    detail.value = 'diagnostic'
    await deskUI.afterPaint()
    document.querySelector<HTMLElement>('.diagnostic')?.focus()
  }
  function pickResource(item) {
    linked.value = null
    query.value = ''
    resourceKey.value = item.name
    closeSidebar()
  }
  async function copyResource() {
    try {
      await navigator.clipboard.writeText(resource.value.name)
      notify('已复制资源名称')
    } catch {
      notify('无法写入剪贴板，请在详情里手动选择。', 'error')
    }
  }
  const tabs = deskUI.derive(() =>
    nav.map((n) => ({
      ...n,
      active: panel.value === n.id,
      run: () => switchTab(n.id),
    })),
  )
  const commands = deskUI.derive(() => [
    {
      id: 'connect',
      label: local.value ? '返回本地演示' : '连接本机 Docker',
      icon: Cable,
      run: chooseHost,
      disabled: busy.value,
    },
    {
      id: 'refresh',
      label: local.value ? '刷新 Docker 数据' : '重置订单演示',
      icon: RefreshCw,
      run: refresh,
      disabled: busy.value,
    },
    ...data.value.containers.map((c) => ({
      id: 'container-' + c.id,
      label: '查看容器 ' + c.name,
      alias: c.project + ' ' + c.image,
      icon: Box,
      run: () => showContainer(c),
    })),
  ])
  function clearFilters() {
    focus.value = false
    query.value = sideQuery.value = project.value = resourceKey.value = ''
    image.value = null
    linked.value = null
    service.value = null
    priority.value = true
    state.value = 'all'
  }
  deskUI.track(panel, clearFilters, {
    flush: 'sync',
  })
  deskUI.track(
    () => selected.value?.id,
    () => {
      if (local.value) detail.value = 'detail'
    },
  )
  function switchTab(id) {
    panel.value = id
    clearFilters()
    closeSidebar()
  }
  async function showContainer(c) {
    switchTab('containers')
    selectedId.value = c.id
    await deskUI.afterPaint()
    document.querySelector<HTMLElement>('.container-list .picked')?.scrollIntoView({
      block: 'nearest',
    })
  }
  async function showProject(g) {
    // Project navigation uses the existing list only. Never re-open an old
    // log, diagnostics or monitoring tab on behalf of a new selection.
    detail.value = 'detail'
    switchTab('containers')
    project.value = g.name
    selectedId.value = projectEntries.value[0]?.c.id || ''
    await deskUI.afterPaint()
    document.querySelector<HTMLElement>('.project-toolbar select')?.focus()
  }
  function selectMember(id) {
    detail.value = 'detail'
    selectedId.value = id
  }
  async function backToProjects() {
    const name = project.value
    switchTab('projects')
    await deskUI.afterPaint()
    const row = Array.from(document.querySelectorAll<HTMLElement>('button.project-row')).find(
      (el) => el.dataset.project === name,
    )
    row?.focus()
  }
  function showImage(i) {
    switchTab('containers')
    image.value = i
  }
  function toggle(name) {
    if (collapsed.value.has(name)) collapsed.value.delete(name)
    else collapsed.value.add(name)
  }
  function reset(next, real) {
    stopResources()
    generation.value++
    local.value = real
    data.value = next
    selectedId.value = next.containers[0]?.id
    failure.value = ''
    collapsed.value.clear()
    switchTab('containers')
    updated.value = new Date()
    detail.value = real ? 'detail' : 'logs'
  }
  function chooseHost() {
    if (import.meta.env.MODE === 'classroom') return notify('当前使用离线示例。请在 MoDesk 完整版打开 DockDesk，连接本机 Docker。', 'info')
    if (controlling.value || connecting.value) return
    if (local.value) {
      cancelList()
      return reset(demo(), false)
    }
    transition.value = null
    dialogError.value = ''
    dialog.value.showModal()
  }
  let listRequest
  function cancelList() {
    listRequest?.abort()
    listRequest = undefined
    busy.value = connecting.value = false
  }
  function closeConnect() {
    if (connecting.value) cancelList()
    dialog.value.close()
  }
  deskUI.cleanupEffect(() => {
    stopResources()
    cancelList()
  })
  async function readList(first = false) {
    const request = new AbortController()
    listRequest = request
    busy.value = true
    connecting.value = first
    dialogError.value = ''
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(27000)])
    try {
      const result = await api(
        '/api/docker/list',
        {},
        {
          signal,
        },
      )
      signal.throwIfAborted()
      if (first) {
        reset(result, true)
        dialog.value.close()
      } else {
        data.value = result
        updated.value = new Date()
        failure.value = ''
        revision.value++
        if (resourceTab.value) loadResources()
      }
    } catch (error) {
      if (request.signal.aborted) return
      const message = signal.aborted ? '获取列表超时，请重试。' : error.message
      if (first) dialogError.value = message
      else failure.value = '当前为上次快照。' + message
    } finally {
      if (request === listRequest) cancelList()
    }
  }
  async function refresh() {
    if (busy.value) return
    if (!local.value) {
      reset(demo(), false)
      return notify('订单演示已重置')
    }
    if (resourceTab.value) return loadResources()
    return readList()
  }
  function ask(c, action) {
    if (busy.value || failure.value || !data.value.control) return
    const { id, name, state } = c
    transition.value = {
      id,
      name,
      state,
      action,
    }
    dialogError.value = ''
    dialog.value.showModal()
  }
  async function confirm() {
    if (busy.value) return
    if (!transition.value) return readList(true)
    controlling.value = busy.value = true
    dialog.value.close()
    const request = transition.value
    try {
      if (local.value) {
        await api('/api/docker/control', {
          ...request,
          confirm: true,
        })
      } else {
        simulate(
          data.value.containers.find((c) => c.id === request.id),
          request.action,
        )
        updated.value = new Date()
      }
      notify(request.name + ' 已' + verbs[request.action])
    } catch (err) {
      notify(err.message, 'error')
    } finally {
      if (local.value) await readList()
      controlling.value = busy.value = false
    }
  }
  async function copyId() {
    try {
      await navigator.clipboard.writeText(selected.value.id)
      notify('已复制容器 ID')
    } catch {
      notify('无法写入剪贴板，请在详情里手动复制。', 'error')
    }
  }
  function statusColor(c) {
    return c.state === 'running' ? 'up' : c.state === 'exited' ? 'off' : 'other'
  }
  function short(id) {
    return id.replace(/^sha256:/, '').slice(0, 12)
  }
  return () => (
    <>
      <Shell views={deskViews}
        {...deskUI.attributeProps($input)}
        panel={panel.value}
        onUpdatePanel={($value: any) => {
          panel.value = $value
        }}
        nav={nav}
        actions={commands.value}
        openTabs={tabs.value}
        tools={
          <>
            <button
              disabled={connecting.value || controlling.value}
              onClick={chooseHost}
              className={'btn sm host'}
            >
              <deskUI.Dynamic as={local.value ? Unplug : Cable} size={15} />
              {deskUI.text(local.value ? '返回演示' : '连接 Docker')}
            </button>
          </>
        }
        sidebar={
          <>
            <div className={'side-head'}>
              <span>{'资源管理器'}</span>
              <button
                disabled={busy.value}
                aria-label={local.value ? '刷新' : '重置演示'}
                title={local.value ? '刷新' : '重置演示'}
                onClick={refresh}
                className={'icon-btn'}
              >
                <deskUI.Dynamic as={local.value ? RefreshCw : RotateCcw} size={16} />
              </button>
            </div>
            <label className={'side-search'}>
              <Search size={14} />
              <input
                value={sideQuery.value ?? ''}
                type={'search'}
                aria-label={'搜索侧栏资源'}
                placeholder={'搜索资源…'}
                onChange={($event: any) => {
                  sideQuery.value = $event.target.value
                }}
              />
            </label>
            <div className={'tree'}>
              <button
                className={deskUI.classes('tree-row all', {
                  active: !project.value && !image.value,
                })}
                onClick={($event: any) => {
                  switchTab(panel.value)
                }}
              >
                <List size={16} />
                {'全部'}
                {deskUI.text(nav.find((n) => n.id === panel.value).label)} <span className={'spacer'} />
                {deskUI.text(counts.value[panel.value] ?? '—')}
              </button>
              {resourceTab.value ? (
                <React.Fragment>
                  <div className={'group-heading'}>{deskUI.text(category.value.label)}</div>
                  {deskUI.entries(resources(sideQuery.value)).map(([r], $index0) => (
                    <button
                      key={r.id || r.name}
                      className={deskUI.classes('tree-row', {
                        active: r === resource.value,
                      })}
                      onClick={($event: any) => {
                        pickResource(r)
                      }}
                    >
                      <deskUI.Dynamic as={category.value.icon} size={15} />
                      <span className={'truncate'}>{deskUI.text(r.name)}</span>
                    </button>
                  ))}
                  {!resourcesPending.value && !resources(sideQuery.value).length ? (
                    <p className={'empty'}>{'没有匹配的资源'}</p>
                  ) : null}
                </React.Fragment>
              ) : panel.value !== 'images' ? (
                <React.Fragment>
                  <div className={'group-heading'}>{'Compose 项目'}</div>
                  {deskUI.entries(groups.value).map(([g], $index1) => (
                    <div key={g.name} className={'group'}>
                      {panel.value === 'containers' ? (
                        <button
                          aria-expanded={!collapsed.value.has(g.name)}
                          className={'tree-row group-button'}
                          onClick={($event: any) => {
                            toggle(g.name)
                          }}
                        >
                          <deskUI.Dynamic
                            as={collapsed.value.has(g.name) ? ChevronRight : ChevronDown}
                            size={14}
                          />
                          <Boxes size={16} />
                          <span className={'truncate'}>{deskUI.text(g.name || '独立容器')}</span>
                          <span className={'spacer'} />
                          {deskUI.text(g.members.length)}
                        </button>
                      ) : g.name ? (
                        <button
                          className={'tree-row'}
                          onClick={($event: any) => {
                            showProject(g)
                          }}
                        >
                          <Boxes size={16} />
                          <span className={'truncate'}>{deskUI.text(g.name)}</span>
                        </button>
                      ) : null}
                      {panel.value === 'containers' && !collapsed.value.has(g.name) ? (
                        <React.Fragment>
                          {deskUI.entries(g.members).map(([c], $index2) => (
                            <button
                              key={c.id}
                              className={deskUI.classes('tree-row item', {
                                active: selected.value?.id === c.id,
                              })}
                              onClick={($event: any) => {
                                showContainer(c)
                              }}
                            >
                              <Box size={15} />
                              <span className={'truncate'}>{deskUI.text(c.name)}</span>
                              <span className={'spacer'} />
                              <span
                                title={states[c.state] || c.state}
                                className={deskUI.classes('state-dot', statusColor(c))}
                              />
                            </button>
                          ))}
                        </React.Fragment>
                      ) : null}
                    </div>
                  ))}
                  {!groups.value.some((g) => g.name || panel.value === 'containers') ? (
                    <p className={'empty'}>{'没有匹配的资源'}</p>
                  ) : null}
                </React.Fragment>
              ) : (
                <React.Fragment>
                  <div className={'group-heading'}>{'本地镜像'}</div>
                  {deskUI.entries(imageFilter(sideQuery.value)).map(([i], $index3) => (
                    <button
                      key={i.id + reference(i)}
                      className={'tree-row'}
                      onClick={($event: any) => {
                        showImage(i)
                      }}
                    >
                      <Layers size={15} />
                      <span className={'truncate'}>{deskUI.text(reference(i))}</span>
                    </button>
                  ))}
                  {!imageFilter(sideQuery.value).length ? (
                    <p className={'empty'}>{'没有匹配的镜像'}</p>
                  ) : null}
                </React.Fragment>
              )}
            </div>
            <div className={'host-info'}>
              <Monitor size={18} />
              <div>
                <strong>{deskUI.text(local.value ? '本机 Docker' : '订单系统演示')}</strong>
                <p>
                  {deskUI.text(
                    local.value ? (data.value.control ? '可控制容器' : '只读连接') : '离线样例 · 可重置',
                  )}
                </p>
              </div>
            </div>
          </>
        }
        status={
          <>
            <Radio size={13} />
            <span>
              {deskUI.text(
                local.value
                  ? data.value.control
                    ? '本机 Docker · 可控制'
                    : '本机 Docker · 只读'
                  : '本地演示',
              )}
            </span>
            <span className={'optional'}>
              {deskUI.text(local.value ? data.value.host : '订单系统')}
              {' · '}
              {deskUI.text(updated.value.toLocaleTimeString('zh-CN'))}
              {' 更新'}
            </span>
          </>
        }
        help={
          <>
            {
              '选择容器，在日志中跟随或按级别筛选。资源监控可暂停采样。诊断可核对健康状态与关联资源。点击镜像或 Compose 项目筛选容器，网络和数据卷通过项目标签查找同项目容器。'
            }
          </>
        }
      >
        <nav aria-label={'资源类别'} className={'tabbar'}>
          {deskUI.entries(tabs.value).map(([tab], $index4) => (
            <button
              key={tab.id}
              aria-pressed={tab.active}
              onClick={tab.run}
              className={deskUI.classes('tab', {
                active: tab.active,
              })}
            >
              <deskUI.Dynamic as={tab.icon} size={15} />
              {deskUI.text(tab.id === 'projects' ? 'Compose' : tab.label)}{' '}
              {counts.value[tab.id] != null ? (
                <span className={'total'}>{deskUI.text(counts.value[tab.id])}</span>
              ) : null}
            </button>
          ))}
        </nav>
        <div className={'dock'}>
          {failure.value ? (
            <div role={'alert'} className={'alert'}>
              <CircleAlert size={16} />
              {deskUI.text(failure.value)}
            </div>
          ) : null}
          <div className={'tools'}>
            {panel.value === 'containers' ? (
              <div
                className={deskUI.classes('filters', {
                  'project-filters': project.value,
                })}
              >
                {deskUI.entries(filters.value).map(([f], $index5) => (
                  <button
                    key={f.value}
                    aria-pressed={state.value === f.value}
                    onClick={($event: any) => {
                      state.value = f.value
                    }}
                  >
                    {deskUI.text(f.label)} <strong>{deskUI.text(f.count)}</strong>
                  </button>
                ))}
              </div>
            ) : (
              <h1>
                {deskUI.text(
                  panel.value === 'images'
                    ? '本地镜像'
                    : panel.value === 'projects'
                      ? 'Compose 项目'
                      : category.value.label,
                )}
              </h1>
            )}
            <div className={'spacer'} />
            <label className={'input query'}>
              <Search size={15} />
              <input
                type={'search'}
                value={query.value ?? ''}
                placeholder={panel.value === 'containers' ? '筛选名称、镜像、端口…' : '筛选当前列表…'}
                aria-label={'筛选当前列表'}
                onChange={($event: any) => {
                  query.value = $event.target.value
                }}
              />
            </label>
            <button
              disabled={busy.value}
              title={local.value ? '刷新数据' : '重置演示数据'}
              aria-label={local.value ? '刷新数据' : '重置演示数据'}
              onClick={refresh}
              className={'btn refresh'}
            >
              <deskUI.Dynamic as={local.value ? RefreshCw : RotateCcw} size={14} />
              <span>{deskUI.text(busy.value ? '请稍候' : local.value ? '刷新' : '重置演示')}</span>
            </button>
          </div>
          {image.value ? (
            <div className={'constraint'}>
              <button onClick={clearFilters} className={'btn sm'}>
                <span className={'truncate'}>
                  {'镜像 · '}
                  {deskUI.text(reference(image.value))}
                </span>
                <X size={14} />
              </button>
            </div>
          ) : null}
          {project.value ? (
            <ComposeContainers
              project={project.value}
              management={local.value && data.value.control ? (
                <ComposeActions
                  key={JSON.stringify([project.value,service.value])}
                  project={project.value}
                  service={service.value}
                  disabled={busy.value || !!failure.value}
                  lock={(value) => { controlling.value = busy.value = value }}
                  refresh={() => readList()}
                />
              ) : null}
              groups={services.value}
              entries={projectEntries.value}
              selected={selected.value?.id}
              focus={focus.value}
              service={service.value}
              onUpdateService={($value: any) => {
                service.value = $value
              }}
              priority={priority.value}
              onUpdatePriority={($value: any) => {
                priority.value = $value
              }}
              onBack={backToProjects}
              onClear={clearFilters}
              onSelect={selectMember}
            />
          ) : panel.value === 'containers' ? (
            <section
              aria-label={'容器列表'}
              tabIndex={0}
              className={deskUI.classes('container-list', {
                full: !selected.value,
              })}
              style={deskUI.styles(!focus.value || !selected.value ? {} : { display: 'none' })}
            >
              <div className={'row heading'}>
                <span>{'容器名称'}</span>
                <span>{'状态'}</span>
                <span className={'image-col'}>{'镜像'}</span>
                <span className={'port-col'}>{'端口'}</span>
                <span className={'duration-col'}>{'运行状态'}</span>
              </div>
              {deskUI.entries(rows.value).map(([c], $index6) => (
                <button
                  key={c.id}
                  aria-pressed={c.id === selected.value?.id}
                  className={deskUI.classes('row', {
                    picked: c.id === selected.value?.id,
                  })}
                  onClick={($event: any) => {
                    selectedId.value = c.id
                  }}
                >
                  <span className={'name'}>
                    <span className={deskUI.classes('symbol', statusColor(c))}>
                      <deskUI.Dynamic as={iconFor(c)} size={17} />
                    </span>
                    <span className={'truncate'}>
                      {deskUI.text(c.name)}
                      <small className={'mono'}>{deskUI.text(short(c.id))}</small>
                    </span>
                  </span>
                  <span className={deskUI.classes('state', statusColor(c))}>
                    <span className={'state-dot'} />
                    {deskUI.text(states[c.state] || c.state)}
                  </span>
                  <span title={c.image} className={'image-col truncate'}>
                    {deskUI.text(c.image)}
                  </span>
                  <span title={c.ports} className={'port-col mono truncate'}>
                    {deskUI.text(c.ports || '—')}
                  </span>
                  <span title={c.status} className={'duration-col truncate'}>
                    {deskUI.text(c.status)}
                  </span>
                </button>
              ))}
              {!selected.value ? (
                <div className={'empty'}>
                  {'没有匹配的容器 '}
                  <button onClick={clearFilters} className={'btn sm'}>
                    {'清空筛选'}
                  </button>
                </div>
              ) : null}
            </section>
          ) : null}
          {panel.value === 'containers' && selected.value ? (
            <React.Fragment>
              <header className={'inspector'}>
                <strong className={'truncate'}>{deskUI.text(selected.value.name)}</strong>
                <button
                  title={'复制容器 ID'}
                  aria-label={'复制容器 ID'}
                  onClick={copyId}
                  className={'icon-btn'}
                >
                  <Clipboard size={15} />
                </button>
                <div className={'spacer'} />
                <button
                  title={focus.value ? '显示列表' : '展开面板'}
                  aria-label={focus.value ? '显示列表' : '展开面板'}
                  className={'icon-btn'}
                  onClick={($event: any) => {
                    focus.value = !focus.value
                  }}
                >
                  <deskUI.Dynamic as={focus.value ? Minimize2 : Maximize2} size={15} />
                </button>
                {!data.value.control ? (
                  <span className={'muted'}>{'只读'}</span>
                ) : (
                  deskUI.entries(actionsFor(selected.value.state)).map(([a], $index7) => (
                    <button
                      key={a}
                      disabled={busy.value || !!failure.value}
                      className={deskUI.classes('btn sm', {
                        stop: a === 'stop',
                        primary: a === 'start',
                      })}
                      onClick={($event: any) => {
                        ask(selected.value, a)
                      }}
                    >
                      <deskUI.Dynamic as={icons[a]} size={13} />
                      {deskUI.text(verbs[a])}
                    </button>
                  ))
                )}
              </header>
              <div className={'inspect-tabs'}>
                <button
                  aria-pressed={detail.value === 'logs'}
                  onClick={($event: any) => {
                    detail.value = 'logs'
                  }}
                >
                  <ScrollText size={15} />
                  {'日志'}
                </button>
                <button
                  aria-pressed={detail.value === 'stats'}
                  onClick={($event: any) => {
                    detail.value = 'stats'
                  }}
                >
                  <Activity size={15} />
                  {'资源监控'}
                </button>
                <button
                  aria-pressed={detail.value === 'diagnostic'}
                  onClick={($event: any) => {
                    detail.value = 'diagnostic'
                  }}
                >
                  <Stethoscope size={15} />
                  {'诊断'}
                </button>
                <button
                  aria-pressed={detail.value === 'detail'}
                  onClick={($event: any) => {
                    detail.value = 'detail'
                  }}
                >
                  <Network size={15} />
                  {'详情'}
                </button>
              </div>
              {detail.value === 'logs' ? (
                <DockLogs
                  key={generation.value + selected.value.id}
                  container={selected.value}
                  local={local.value}
                  revision={revision.value}
                  onTick={($event: any) => {
                    demoHeartbeat(selected.value, data.value.containers)
                  }}
                />
              ) : detail.value === 'stats' ? (
                <React.Fragment>
                  {selected.value.state === 'running' ? (
                    <DockStats
                      key={generation.value + selected.value.id}
                      container={selected.value}
                      local={local.value}
                      revision={revision.value}
                    />
                  ) : (
                    <p className={'empty'}>{'当前容器未运行。运行中的容器才提供实时采样。'}</p>
                  )}
                </React.Fragment>
              ) : detail.value === 'diagnostic' ? (
                <DockDiagnostic
                  key={generation.value + selected.value.id}
                  container={selected.value}
                  local={local.value}
                  revision={revision.value}
                  onResource={inspectResource}
                />
              ) : (
                <dl className={'container-info'}>
                  <dt>{'容器 ID'}</dt>
                  <dd className={'mono'}>{deskUI.text(selected.value.id)}</dd>
                  <dt>{'状态'}</dt>
                  <dd>{deskUI.text(selected.value.status)}</dd>
                  <dt>{'镜像'}</dt>
                  <dd>{deskUI.text(selected.value.image)}</dd>
                  <dt>{'端口'}</dt>
                  <dd>{deskUI.text(selected.value.ports || '—')}</dd>
                  <dt>{'项目'}</dt>
                  <dd>{deskUI.text(selected.value.project || '—')}</dd>
                  <dt>{'服务'}</dt>
                  <dd>{deskUI.text(selected.value.service || '—')}</dd>
                </dl>
              )}
            </React.Fragment>
          ) : null}
          {resourceTab.value ? (
            <React.Fragment>
              {linked.value ? (
                <div className={'constraint linked'}>
                  <button onClick={backToDiagnostic} className={'btn sm back-diagnostic'}>
                    <ArrowLeft size={14} />
                    {'返回容器诊断'}
                  </button>
                  <button
                    aria-label={'取消资源限定'}
                    className={'btn sm'}
                    onClick={($event: any) => {
                      linked.value = null
                    }}
                  >
                    <span className={'truncate'}>{deskUI.text(linked.value.name)}</span>
                    <X size={14} />
                  </button>
                </div>
              ) : null}
              {resourceError.value ? (
                <p role={'alert'} className={'alert'}>
                  {deskUI.text(resourceError.value)}{' '}
                  {deskUI.text(data.value[panel.value] ? '保留上次快照。' : '')}
                </p>
              ) : null}
              {resourcesPending.value ? (
                <p role={'status'} className={'resource-pending'}>
                  {'正在读取'}
                  {deskUI.text(category.value.label)}
                  {'…'}
                </p>
              ) : null}
              <section aria-label={category.value.label + '列表'} tabIndex={0} className={'resource-list'}>
                <div className={'row resource-row heading'}>
                  <span>{'名称'}</span>
                  <span>{'驱动'}</span>
                  <span className={'scope-col'}>{'作用域'}</span>
                  <span className={'project-col'}>{'Compose 项目'}</span>
                </div>
                {deskUI.entries(visibleResources.value).map(([r], $index8) => (
                  <button
                    key={r.id || r.name}
                    aria-pressed={resource.value === r}
                    className={deskUI.classes('row resource-row', {
                      picked: resource.value === r,
                    })}
                    onClick={($event: any) => {
                      resourceKey.value = r.name
                    }}
                  >
                    <span className={'name'}>
                      <span className={'symbol'}>
                        <deskUI.Dynamic as={category.value.icon} size={16} />
                      </span>
                      <span title={r.name} className={'truncate'}>
                        {deskUI.text(r.name)}
                        {r.id ? <small className={'mono'}>{deskUI.text(short(r.id))}</small> : null}
                      </span>
                    </span>
                    <span className={'truncate'}>{deskUI.text(r.driver)}</span>
                    <span className={'scope-col truncate'}>{deskUI.text(r.scope)}</span>
                    <span className={'project-col truncate'}>{deskUI.text(r.project || '—')}</span>
                  </button>
                ))}
                {!resource.value && !resourcesPending.value && !resourceError.value ? (
                  <p className={'empty'}>
                    {'没有匹配的'}
                    {deskUI.text(category.value.label)}
                    {'。'}
                    {deskUI.text(linked.value ? '请核对资源是否仍存在，或取消资源限定。' : '')}
                  </p>
                ) : null}
              </section>
              {resource.value ? (
                <React.Fragment>
                  <div className={'inspector'}>
                    <strong>
                      {deskUI.text(category.value.label)}
                      {'详情'}
                    </strong>
                    <button
                      aria-label={'复制资源名称'}
                      title={'复制资源名称'}
                      onClick={copyResource}
                      className={'icon-btn'}
                    >
                      <Clipboard size={15} />
                    </button>
                    <div className={'spacer'} />
                    {resource.value.project ? (
                      <button
                        className={'btn sm'}
                        onClick={($event: any) => {
                          showProject({
                            name: resource.value.project,
                          })
                        }}
                      >
                        {'查看同项目容器'}
                      </button>
                    ) : null}
                  </div>
                  <dl className={'container-info resource-detail'}>
                    <dt>{'名称'}</dt>
                    <dd>{deskUI.text(resource.value.name)}</dd>
                    {resource.value.id ? <dt>{'网络 ID'}</dt> : null}
                    {resource.value.id ? <dd className={'mono'}>{deskUI.text(resource.value.id)}</dd> : null}
                    <dt>{'驱动'}</dt>
                    <dd>{deskUI.text(resource.value.driver)}</dd>
                    <dt>{'作用域'}</dt>
                    <dd>{deskUI.text(resource.value.scope)}</dd>
                    <dt>{'项目标签'}</dt>
                    <dd>{deskUI.text(resource.value.project || '—')}</dd>
                  </dl>
                </React.Fragment>
              ) : null}
            </React.Fragment>
          ) : null}
          {panel.value === 'images' ? (
            <section aria-label={'镜像列表'} tabIndex={0} className={'list'}>
              <div className={'row image-row heading'}>
                <span>{'镜像 / 标签'}</span>
                <span>{'关联容器'}</span>
                <span className={'size-col'}>{'大小'}</span>
                <span className={'age-col'}>{'创建时间'}</span>
              </div>
              {deskUI.entries(imageFilter(query.value)).map(([i], $index9) => (
                <button
                  key={i.id + reference(i)}
                  className={'row image-row'}
                  onClick={($event: any) => {
                    showImage(i)
                  }}
                >
                  <span className={'name'}>
                    <span className={'symbol'}>
                      <Layers size={16} />
                    </span>
                    <span title={reference(i)} className={'truncate'}>
                      {deskUI.text(reference(i))}
                      <small className={'mono'}>{deskUI.text(short(i.id))}</small>
                    </span>
                  </span>
                  <span>
                    {deskUI.text(i.count)}
                    {' 个容器'}
                  </span>
                  <span className={'size-col'}>{deskUI.text(i.size)}</span>
                  <span className={'age-col'}>{deskUI.text(i.age)}</span>
                </button>
              ))}
              {!imageFilter(query.value).length ? <p className={'empty'}>{'没有匹配的镜像'}</p> : null}
            </section>
          ) : null}
          {panel.value === 'projects' ? (
            <section aria-label={'Compose 项目列表'} tabIndex={0} className={'list'}>
              <div className={'row project-row heading'}>
                <span>{'项目名称'}</span>
                <span>{'运行容器'}</span>
                <span>{'异常'}</span>
                <span className={'services'}>{'服务'}</span>
              </div>
              {deskUI.entries(projectList.value).map(([g], $index10) => (
                <button
                  key={g.name}
                  data-project={g.name}
                  className={'row project-row'}
                  onClick={($event: any) => {
                    showProject(g)
                  }}
                >
                  <span className={'name truncate'}>
                    <span className={'symbol'}>
                      <Boxes size={18} />
                    </span>
                    {deskUI.text(g.name)}
                  </span>
                  <span className={deskUI.classes('state', g.running === g.members.length ? 'up' : 'other')}>
                    {deskUI.text(g.running)}
                    {' / '}
                    {deskUI.text(g.members.length)}
                  </span>
                  <span
                    className={deskUI.classes('issue-count', {
                      warn: g.issues,
                    })}
                  >
                    {g.issues ? <CircleAlert size={13} /> : null}
                    {deskUI.text(g.issues)}
                  </span>
                  <span className={'services truncate'}>{deskUI.text(g.services)}</span>
                </button>
              ))}
              {!projectList.value.length ? <p className={'empty'}>{'没有匹配的 Compose 项目'}</p> : null}
            </section>
          ) : null}
        </div>
      </Shell>
      <dialog
        {...deskUI.attributeProps($input)}
        ref={deskUI.attach(dialog)}
        aria-labelledby={'ask-title'}
        className={'modal dock-dialog'}
        onCancel={($event: any) => {
          connecting.value && cancelList()
        }}
      >
        <h2 id={'ask-title'}>
          {deskUI.text(
            transition.value ? '确认' + verbs[transition.value.action] + '容器' : '连接本机 Docker',
          )}
        </h2>
        {transition.value ? (
          <React.Fragment>
            <p>
              <strong>{deskUI.text(transition.value.name)}</strong>
              {' · '}
              <code>{deskUI.text(short(transition.value.id))}</code>
            </p>
            {!local.value ? (
              <p>{'此操作仅影响当前页面的演示数据，可随时重置。'}</p>
            ) : (
              <p>
                {'将在 '}
                <code>{deskUI.text(data.value.host)}</code>
                {' 对真实容器执行'}
                {deskUI.text(verbs[transition.value.action])}
                {'。操作可能影响服务或写入数据，请核对目标及权限。'}
              </p>
            )}
          </React.Fragment>
        ) : (
          <React.Fragment>
            <p>
              {
                '使用本机 Docker CLI 读取容器、镜像和 Compose 项目。日志、资源监控、诊断、网络和数据卷按需读取。默认只读。'
              }
            </p>
            <p>{'仅连接本机默认 Docker 套接字或 Windows 命名管道。请确认当前用户有访问权限。取消后可查看离线示例。'}</p>
            {dialogError.value ? (
              <p role={'alert'} className={'alert'}>
                {deskUI.text(dialogError.value)}
              </p>
            ) : null}
          </React.Fragment>
        )}
        <div className={'dialog-actions'}>
          <button autoFocus={true} onClick={closeConnect} className={'btn'}>
            {'取消'}
          </button>
          <button disabled={connecting.value} onClick={confirm} className={'btn primary'}>
            {deskUI.text(
              transition.value
                ? '确认' + verbs[transition.value.action]
                : connecting.value
                  ? '连接中…'
                  : '确认连接',
            )}
          </button>
        </div>
      </dialog>
    </>
  )
})
