import {views as deskViews} from './views.js'
import {exercises as deskExercises} from './exercises.js'
import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { Star, LayoutGrid, History, Search, X, LockKeyhole, PanelsTopLeft } from 'lucide-react'
import Shell from '../../packages/dev/Shell.tsx'
import { closeSidebar, notify } from '../../packages/shared/client'
import ToolSets from './ToolSets.tsx'
import { knownTools, loadList } from './tool-sets.mjs'
import { tools } from './catalog.js'
import TextTool from './TextTool.tsx'

export default deskUI.view('App', ($input, $send) => {
  const QrTool = deskUI.lazyView(() => import('./QrTool.tsx'))
  const ImageTool = deskUI.lazyView(() => import('./ImageTool.tsx'))
  const components = {
    tree: deskUI.lazyView(() => import('./JsonTreeTool.tsx')),
    types: deskUI.lazyView(() => import('./TypesTool.tsx')),
    link: deskUI.lazyView(() => import('./UrlTool.tsx')),
    stats: deskUI.lazyView(() => import('./StatsTool.tsx')),
    qr: QrTool,
    image: ImageTool,
    sheet: deskUI.lazyView(() => import('./SheetTool.tsx')),
    mock: deskUI.lazyView(() => import('./MockTool.tsx')),
    color: deskUI.lazyView(() => import('./ColorTool.tsx')),
    cron: deskUI.lazyView(() => import('./CronTool.tsx')),
  }
  const nav = [
    {
      id: 'tools',
      label: '工具',
      icon: LayoutGrid,
    },
    {
      id: 'star',
      label: '收藏',
      icon: Star,
    },
    {
      id: 'history',
      label: '最近',
      icon: History,
    },
  ]
  const byId = Object.fromEntries(tools.map((tool) => [tool.id, tool]))
  const panel = deskUI.cell('tools')
  const active = deskUI.cell('json')
  const recent = deskUI.cell(['json'])
  const opened = deskUI.cell(['json'])
  const favoriteKey = 'DevDesk.favorites.v1'
  const favorites = deskUI.cell(loadList(favoriteKey, knownTools))
  const sets = deskUI.cell(null)
  const revision = deskUI.cell(0)
  const search = deskUI.cell('')
  const tabbar = deskUI.cell()
  const showActiveTab = () =>
    tabbar.value?.querySelector('.active')?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
    })
  const tabResize = new ResizeObserver(showActiveTab)
  function syncFavorites(event) {
    if (event.key === favoriteKey || event.key === null) favorites.value = loadList(favoriteKey, knownTools)
  }
  deskUI.mountEffect(() => {
    tabResize.observe(tabbar.value)
    window.addEventListener('storage', syncFavorites)
  })
  deskUI.cleanupEffect(() => {
    tabResize.disconnect()
    window.removeEventListener('storage', syncFavorites)
  })
  const selected = deskUI.derive(() => byId[active.value])
  const filtered = deskUI.derive(() => {
    const query = search.value.trim().toLowerCase()
    const list =
      panel.value === 'tools'
        ? tools
        : (panel.value === 'star' ? favorites.value : recent.value).map((id) => byId[id])
    return list.filter((t) => (t.label + ' ' + t.alias + ' ' + t.id).toLowerCase().includes(query))
  })
  function openTool(id) {
    if (!opened.value.includes(id)) opened.value.push(id)
    recent.value = [id, ...recent.value.filter((value) => value !== id)]
    active.value = id
    closeSidebar()
    deskUI.afterPaint(showActiveTab)
  }
  function hideTab(id) {
    opened.value = opened.value.filter((value) => value !== id)
    if (active.value === id)
      openTool(recent.value.find((value) => opened.value.includes(value)) || opened.value[0])
  }
  function toggleFavorite(id) {
    if (favorites.value.includes(id)) favorites.value = favorites.value.filter((value) => value !== id)
    else favorites.value.push(id)
    try {
      localStorage.setItem(favoriteKey, JSON.stringify(favorites.value))
    } catch {
      notify('无法保存收藏，本次修改只在本页生效。', 'info')
    }
  }
  function selectGroup(group) {
    search.value = ''
    panel.value = 'tools'
    opened.value = [...group.tabs]
    openTool(group.active)
  }
  function reset() {
    revision.value++
    recent.value = []
    selectGroup({
      tabs: ['json'],
      active: 'json',
    })
    notify('已恢复示例并清空本页草稿')
  }
  const action = (t) => ({
    ...t,
    run: () => openTool(t.id),
  })
  const tabs = deskUI.derive(() =>
    opened.value.map((id) => ({
      ...action(byId[id]),
      active: id === active.value,
    })),
  )
  const actions = deskUI.derive(() => [
    {
      id: 'tool-sets',
      label: '工具组',
      icon: PanelsTopLeft,
      alias: '保存标签 清空本页草稿',
      run: () => sets.value.open(),
    },
    ...tools.filter((t) => !opened.value.includes(t.id)).map(action),
  ])
  return () => (
    <>
      <Shell views={deskViews} exercises={deskExercises}
        {...deskUI.attributeProps($input)}
        nav={nav}
        panel={panel.value}
        onUpdatePanel={($value: any) => {
          panel.value = $value
        }}
        actions={actions.value}
        openTabs={tabs.value}
        tools={
          <>
            <button
              aria-label={'工具组'}
              title={'工具组'}
              className={'btn'}
              onClick={($event: any) => {
                sets.value.open()
              }}
            >
              <PanelsTopLeft size={15} />
              <span className={'optional'}>{'工具组'}</span>
            </button>
          </>
        }
        sidebar={
          <>
            <div className={'side-head'}>
              <span>
                {deskUI.text(
                  panel.value === 'tools' ? '开发者工具' : panel.value === 'star' ? '本机收藏' : '最近使用',
                )}
              </span>
              <span className={'tools-count'}>{deskUI.text(filtered.value.length)}</span>
            </div>
            <div className={'side-search'}>
              <Search size={15} />
              <input
                value={search.value ?? ''}
                type={'search'}
                placeholder={'搜索工具或格式'}
                aria-label={'搜索工具'}
                onChange={($event: any) => {
                  search.value = $event.target.value
                }}
                onKeyDown={($event: any) => {
                  if ($event.key === 'Enter') {
                    filtered.value[0] && openTool(filtered.value[0].id)
                  }
                }}
              />
            </div>
            <div className={'tree'}>
              {deskUI.entries(filtered.value).map(([tool, index], $index0) => (
                <React.Fragment key={tool.id}>
                  {panel.value === 'tools' && filtered.value[index - 1]?.group !== tool.group ? (
                    <h2 className={'dev-group'}>{deskUI.text(tool.group)}</h2>
                  ) : null}
                  <div className={'tool-item'}>
                    <button
                      aria-pressed={active.value === tool.id}
                      className={deskUI.classes('tree-row', {
                        active: active.value === tool.id,
                      })}
                      onClick={($event: any) => {
                        openTool(tool.id)
                      }}
                    >
                      <deskUI.Dynamic as={tool.icon} size={16} />
                      <span className={'truncate'}>{deskUI.text(tool.label)}</span>
                    </button>
                    <button
                      aria-label={'收藏' + tool.label}
                      aria-pressed={favorites.value.includes(tool.id)}
                      title={favorites.value.includes(tool.id) ? '取消收藏' : '本机收藏'}
                      className={'icon-btn fav'}
                      onClick={($event: any) => {
                        toggleFavorite(tool.id)
                      }}
                    >
                      <Star size={14} fill={favorites.value.includes(tool.id) ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                </React.Fragment>
              ))}
              {!filtered.value.length ? (
                <p className={'dev-empty'}>
                  {deskUI.text(
                    panel.value === 'star' && !favorites.value.length
                      ? '点击工具旁的星标，添加到本机收藏。'
                      : '没有匹配的工具。',
                  )}
                </p>
              ) : null}
            </div>
            <div className={'dev-privacy'}>
              <LockKeyhole size={14} />
              {'内容仅在浏览器内处理'}
            </div>
          </>
        }
        status={
          <>
            <span>{deskUI.text(selected.value.label)}</span>
            <span className={'optional'}>{'草稿仅保留在本页'}</span>
          </>
        }
        help={
          <>
            {' 选择工具后输入或打开文件，结果自动更新。切换工具、隐藏标签会保留本页草稿，刷新后清除。'}
            <br />
            {
              ' 编辑器内按 Ctrl / ⌘ + F 查找。单份 UTF-8 文本最多 512 KiB。配置转换丢弃注释，导出前请核对结果。 '
            }
          </>
        }
      >
        <div ref={deskUI.attach(tabbar)} className={'tabbar'}>
          {deskUI.entries(tabs.value).map(([tab], $index1) => (
            <div
              key={tab.id}
              className={deskUI.classes('tab dev-tab', {
                active: tab.active,
              })}
            >
              <button
                aria-label={'切换到' + tab.label}
                aria-pressed={tab.active}
                onClick={($event: any) => {
                  openTool(tab.id)
                }}
              >
                <deskUI.Dynamic as={tab.icon} size={16} />
                {deskUI.text(tab.label)}
              </button>
              {tabs.value.length > 1 ? (
                <button
                  title={'隐藏标签，保留草稿'}
                  aria-label={'隐藏' + tab.label}
                  className={'icon-btn'}
                  onClick={($event: any) => {
                    hideTab(tab.id)
                  }}
                >
                  <X size={14} />
                </button>
              ) : null}
            </div>
          ))}
        </div>
        <div className={'dev-work'}>
          <deskUI.CachedTabs key={revision.value}>
            <deskUI.Dynamic
              {...(components[active.value]
                ? {}
                : {
                    tool: selected.value,
                  })}
              as={components[active.value] || TextTool}
              key={active.value}
            />
          </deskUI.CachedTabs>
        </div>
      </Shell>
      <ToolSets
        {...deskUI.attributeProps($input)}
        ref={deskUI.attach(sets)}
        tabs={opened.value}
        active={active.value}
        onSelect={selectGroup}
        onReset={reset}
      />
    </>
  )
})
