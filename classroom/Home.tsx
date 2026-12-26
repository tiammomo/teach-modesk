import * as React from 'react'
import * as deskUI from '../packages/web/state'
import {
  LayoutGrid,
  Star,
  History,
  Sun,
  Moon,
  ArrowRight,
  ChevronRight,
  GraduationCap,
  CircleHelp,
  Search,
  X,
  Menu,
  Check,
  CircleCheck,
  Clock3,
  BookOpen,
  CloudOff,
  ChartNoAxesColumn,
  Upload,
  Download,
  RotateCcw,
  List,
  SlidersHorizontal,
  Play,
  FileCheck2,
  Info,
  ChevronDown,
  CheckCheck,
} from 'lucide-react'
import { courses, byId, tracks, trackMinutes, routeFor } from './catalog.mjs'
import { downloadReport, mergeReport, nextTask } from './progress.mjs'
import Diagram from './Diagram.tsx'
import Symbol from './Symbol.tsx'
import './Home.module-view.css'

export default deskUI.view('Home', ($input, $send) => {
  const props = $input
  const emit = $send
  const menus = [
    {
      id: 'all',
      label: '全部工具',
      icon: LayoutGrid,
    },
    {
      id: 'stars',
      label: '我的收藏',
      icon: Star,
    },
    {
      id: 'recent',
      label: '最近使用',
      icon: History,
    },
  ]
  const view = deskUI.cell('all'),
    query = deskUI.cell(''),
    mode = deskUI.cell('card'),
    filter = deskUI.cell(''),
    input = deskUI.cell(null),
    drawer = deskUI.cell(false)
  const drawerToggle = deskUI.cell(null),
    drawerClose = deskUI.cell(null)
  const mobile = matchMedia('(max-width:850px)')
  const dialog = deskUI.cell(),
    panel = deskUI.cell(''),
    error = deskUI.cell(''),
    importFile = deskUI.cell()
  const activeTrack = deskUI.derive(() => tracks.find((t) => t.id === props.progress.track) || tracks[0])
  const currentTask = deskUI.derive(() => nextTask(activeTrack.value, props.progress.done))
  const count = (track) => track.list.filter((id) => props.progress.done.includes(id)).length
  const total = deskUI.derive(() => courses.length)
  const done = deskUI.derive(() => props.progress.done.length)
  const isTrack = deskUI.derive(() => tracks.some((t) => t.id === view.value))
  const title = deskUI.derive(() =>
    query.value.trim() ? '搜索结果' : menus.find((m) => m.id === view.value)?.label || activeTrack.value.name,
  )
  const visible = deskUI.derive(() => {
    const text = query.value.trim().toLowerCase()
    const list =
      text || view.value === 'all'
        ? courses
        : (isTrack.value ? activeTrack.value.list : props.progress[view.value]).map((id) => byId[id])
    return list.filter((item) => {
      if (filter.value && (filter.value === 'done') !== props.progress.done.includes(item.id)) return false
      const keywords = [
        item.name,
        item.title,
        item.tag,
        item.summary,
        item.goal,
        routeFor(item.id).name,
        ...item.steps,
      ]
        .join(' ')
        .toLowerCase()
      return text.split(/\s+/).every((word) => keywords.includes(word))
    })
  })
  function switchView(key) {
    view.value = key
    filter.value = query.value = ''
    if (isTrack.value)
      emit('update', {
        ...props.progress,
        track: key,
      })
    drawer.value = false
    window.scrollTo(0, 0)
  }
  function favorite(id) {
    const stars = props.progress.stars
    emit('update', {
      ...props.progress,
      stars: stars.includes(id) ? stars.filter((key) => key !== id) : [id, ...stars],
    })
  }
  function open(name) {
    error.value = ''
    panel.value = name
    dialog.value.showModal()
  }
  function exportReport() {
    downloadReport(props.progress)
  }
  async function loadReport(e) {
    const file = e.target.files[0]
    if (!file) return
    e.target.value = ''
    error.value = ''
    try {
      if (file.size > 16384) throw Error()
      const next = {
        ...props.progress,
      }
      mergeReport(next, await file.text())
      emit('update', next)
      dialog.value.close()
      emit('notice', '学习记录与收藏已合并')
    } catch {
      error.value = '读取失败，请选择实训室导出的 JSON 学习记录。'
    }
  }
  function reset() {
    emit('update', {
      ...props.progress,
      done: [],
      recent: [],
    })
    panel.value = 'records'
    switchView('all')
  }
  function layout() {
    if (!mobile.matches) drawer.value = false
  }
  deskUI.track(
    drawer,
    (open) => {
      if (open) drawerClose.value?.focus()
      else if (mobile.matches) drawerToggle.value?.focus()
    },
    {
      flush: 'post',
    },
  )
  async function keys(e) {
    if (dialog.value?.open || e.isComposing) return
    if (e.key === 'Escape') {
      if (drawer.value) drawer.value = false
      else {
        query.value = ''
        input.value.blur()
      }
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      drawer.value = false
      await deskUI.afterPaint()
      input.value.focus()
      input.value.select()
    }
  }
  function first() {
    if (visible.value[0]) location.assign('/' + visible.value[0].id + '/')
  }
  deskUI.mountEffect(() => {
    window.addEventListener('keydown', keys)
    mobile.addEventListener('change', layout)
  })
  deskUI.cleanupEffect(() => {
    window.removeEventListener('keydown', keys)
    mobile.removeEventListener('change', layout)
  })
  return () => (
    <>
      <div {...deskUI.attributeProps($input)} data-ui-70f8bb9a={''} className={'dashboard'}>
        {drawer.value ? (
          <div
            data-ui-70f8bb9a={''}
            aria-hidden={'true'}
            className={'scrim'}
            onClick={($event: any) => {
              drawer.value = false
            }}
          />
        ) : null}
        <aside
          data-ui-70f8bb9a={''}
          id={'home-navigation'}
          aria-label={'实训室导航'}
          className={deskUI.classes({
            open: drawer.value,
          })}
        >
          {drawer.value ? (
            <button
              data-ui-70f8bb9a={''}
              ref={deskUI.attach(drawerClose)}
              aria-label={'收起菜单'}
              className={'close-nav iconbtn'}
              onClick={($event: any) => {
                drawer.value = false
              }}
            >
              <X data-ui-70f8bb9a={''} size={17} />
            </button>
          ) : null}
          <a data-ui-70f8bb9a={''} href={'/'} className={'logo'} aria-label={'返回 MoDesk 工作台'} title={'返回 MoDesk 工作台'}>
            <img data-ui-70f8bb9a={''} src={'/icon.svg'} alt={''} width={'36'} height={'36'} />
            <div data-ui-70f8bb9a={''}>
              {'墨圆实训室'}
              <small data-ui-70f8bb9a={''}>{'← MoDesk 工作台'}</small>
            </div>
          </a>
          <nav data-ui-70f8bb9a={''} aria-label={'工具导航'}>
            {deskUI.entries(menus).map(([m], $index0) => (
              <button
                data-ui-70f8bb9a={''}
                key={m.id}
                className={deskUI.classes({
                  on: view.value === m.id,
                })}
                onClick={($event: any) => {
                  switchView(m.id)
                }}
              >
                <deskUI.Dynamic data-ui-70f8bb9a={''} as={m.icon} size={18} />
                {deskUI.text(m.label)}
                <small data-ui-70f8bb9a={''}>
                  {deskUI.text(m.id === 'all' ? total.value : $input.progress[m.id].length)}
                </small>
              </button>
            ))}
          </nav>
          <div data-ui-70f8bb9a={''} className={'sep'} />
          <h3 data-ui-70f8bb9a={''}>{'学习路线'}</h3>
          <nav data-ui-70f8bb9a={''} aria-label={'学习路线'}>
            {deskUI.entries(tracks).map(([track], $index1) => (
              <button
                data-ui-70f8bb9a={''}
                key={track.id}
                className={deskUI.classes({
                  on: view.value === track.id,
                })}
                onClick={($event: any) => {
                  switchView(track.id)
                }}
              >
                <Symbol data-ui-70f8bb9a={''} name={track.icon} size={18} />
                {deskUI.text(track.name)}
                <small data-ui-70f8bb9a={''}>
                  {deskUI.text(count(track))}
                  {'/'}
                  {deskUI.text(track.list.length)}
                </small>
              </button>
            ))}
          </nav>
          <div data-ui-70f8bb9a={''} className={'push'} />
          <button
            data-ui-70f8bb9a={''}
            className={'progress'}
            onClick={($event: any) => {
              open('records')
            }}
          >
            <span data-ui-70f8bb9a={''}>
              <ChartNoAxesColumn data-ui-70f8bb9a={''} size={16} />
              {'练习进度'}
              <ChevronRight data-ui-70f8bb9a={''} size={15} />
            </span>
            <div data-ui-70f8bb9a={''}>
              <b data-ui-70f8bb9a={''}>{deskUI.text(done.value)}</b>
              {' / '}
              {deskUI.text(total.value)}
              {' 项已完成'}
            </div>
            <div data-ui-70f8bb9a={''} className={'meter'}>
              <i
                data-ui-70f8bb9a={''}
                style={deskUI.styles({
                  width: (done.value / total.value) * 100 + '%',
                })}
              />
            </div>
          </button>
          <button
            data-ui-70f8bb9a={''}
            className={'help'}
            onClick={($event: any) => {
              open('help')
            }}
          >
            <CircleHelp data-ui-70f8bb9a={''} size={18} />
            {'使用指南'}
          </button>
        </aside>
        <main data-ui-70f8bb9a={''} inert={drawer.value}>
          <header data-ui-70f8bb9a={''}>
            <button
              data-ui-70f8bb9a={''}
              ref={deskUI.attach(drawerToggle)}
              aria-label={'展开菜单'}
              aria-controls={'home-navigation'}
              aria-expanded={drawer.value}
              className={'navtoggle iconbtn'}
              onClick={($event: any) => {
                drawer.value = true
              }}
            >
              <Menu data-ui-70f8bb9a={''} size={20} />
            </button>
            <div data-ui-70f8bb9a={''} className={'crumb'}>
              <GraduationCap data-ui-70f8bb9a={''} size={19} />
              {'学员工作台'}
              <ChevronRight data-ui-70f8bb9a={''} size={15} />
              <b data-ui-70f8bb9a={''}>{deskUI.text(title.value)}</b>
            </div>
            <label data-ui-70f8bb9a={''} className={'search'}>
              <Search data-ui-70f8bb9a={''} size={16} />
              <input
                data-ui-70f8bb9a={''}
                ref={deskUI.attach(input)}
                type={'search'}
                value={query.value ?? ''}
                placeholder={'搜索工具、技能或练习'}
                aria-label={'搜索工具、技能或练习'}
                onChange={($event: any) => {
                  query.value = $event.target.value
                }}
                onKeyDown={($event: any) => {
                  if ($event.key === 'Enter') {
                    !$event.isComposing && first()
                  }
                }}
              />
              {!query.value ? <kbd data-ui-70f8bb9a={''}>{'Ctrl K'}</kbd> : null}
            </label>
            <button
              data-ui-70f8bb9a={''}
              title={'切换主题'}
              aria-label={'切换主题'}
              className={'iconbtn'}
              onClick={($event: any) => {
                emit('toggle')
              }}
            >
              <deskUI.Dynamic data-ui-70f8bb9a={''} as={$input.theme === 'dark' ? Sun : Moon} size={18} />
            </button>
            <button
              data-ui-70f8bb9a={''}
              className={'records'}
              onClick={($event: any) => {
                open('records')
              }}
            >
              <FileCheck2 data-ui-70f8bb9a={''} size={16} />
              {'学习记录'}
            </button>
          </header>
          <div data-ui-70f8bb9a={''} className={'content'}>
            {!query.value && (view.value === 'all' || isTrack.value) ? (
              <div data-ui-70f8bb9a={''} className={'hero'}>
                <Diagram data-ui-70f8bb9a={''} track={activeTrack.value.id} />
                <div data-ui-70f8bb9a={''} className={'intro'}>
                  <div data-ui-70f8bb9a={''} className={'eyebrow'}>
                    <span data-ui-70f8bb9a={''}>
                      <BookOpen data-ui-70f8bb9a={''} size={15} />
                      {deskUI.text(isTrack.value ? '学习路线' : '推荐实训')}
                    </span>
                    <i data-ui-70f8bb9a={''} />
                    {deskUI.text(activeTrack.value.list.length)}
                    {' 个练习'}
                    <i data-ui-70f8bb9a={''} />
                    {'约 '}
                    {deskUI.text(trackMinutes(activeTrack.value))}
                    {' 分钟'}
                  </div>
                  <h1 data-ui-70f8bb9a={''}>{deskUI.text(activeTrack.value.title)}</h1>
                  <p data-ui-70f8bb9a={''}>{deskUI.text(activeTrack.value.lead)}</p>
                  <a
                    data-ui-70f8bb9a={''}
                    href={'/' + currentTask.value + '/?lesson=1'}
                    className={'primary'}
                  >
                    {deskUI.text(
                      count(activeTrack.value) === activeTrack.value.list.length
                        ? '重新练习'
                        : count(activeTrack.value)
                          ? '继续实训'
                          : '开始实训',
                    )}
                    <ArrowRight data-ui-70f8bb9a={''} size={16} />
                  </a>
                  <span data-ui-70f8bb9a={''} className={'path'}>
                    {deskUI.entries(activeTrack.value.list).map(([step, index], $index2) => (
                      <React.Fragment key={step}>
                        {index ? <ChevronRight data-ui-70f8bb9a={''} size={12} /> : null}
                        <a data-ui-70f8bb9a={''} href={'/' + step + '/?lesson=1'}>
                          {deskUI.text(byId[step].name)}
                        </a>
                      </React.Fragment>
                    ))}
                  </span>
                </div>
              </div>
            ) : null}
            <div data-ui-70f8bb9a={''} className={'toolbar'}>
              <h2 data-ui-70f8bb9a={''}>{deskUI.text(title.value)}</h2>
              <span data-ui-70f8bb9a={''} aria-live={'polite'} className={'amount'}>
                {deskUI.text(visible.value.length)}
              </span>
              <span data-ui-70f8bb9a={''} className={'push'} />
              <label data-ui-70f8bb9a={''} className={'filter'}>
                <SlidersHorizontal data-ui-70f8bb9a={''} size={15} />
                <span data-ui-70f8bb9a={''}>
                  {deskUI.text(filter.value ? (filter.value === 'done' ? '已完成' : '未完成') : '全部进度')}
                </span>
                <ChevronDown data-ui-70f8bb9a={''} size={13} />
                <select
                  data-ui-70f8bb9a={''}
                  value={filter.value ?? ''}
                  aria-label={'筛选练习进度'}
                  onChange={($event: any) => {
                    filter.value = $event.target.value
                  }}
                >
                  <option data-ui-70f8bb9a={''} value={''}>
                    {'全部进度'}
                  </option>
                  <option data-ui-70f8bb9a={''} value={'todo'}>
                    {'未完成'}
                  </option>
                  <option data-ui-70f8bb9a={''} value={'done'}>
                    {'已完成'}
                  </option>
                </select>
              </label>
              <div data-ui-70f8bb9a={''} className={'views'}>
                <button
                  data-ui-70f8bb9a={''}
                  title={'卡片视图'}
                  aria-label={'卡片视图'}
                  aria-pressed={mode.value === 'card'}
                  onClick={($event: any) => {
                    mode.value = 'card'
                  }}
                >
                  <LayoutGrid data-ui-70f8bb9a={''} size={16} />
                </button>
                <button
                  data-ui-70f8bb9a={''}
                  title={'列表视图'}
                  aria-label={'列表视图'}
                  aria-pressed={mode.value === 'list'}
                  onClick={($event: any) => {
                    mode.value = 'list'
                  }}
                >
                  <List data-ui-70f8bb9a={''} size={17} />
                </button>
              </div>
            </div>
            {visible.value.length ? (
              <section
                data-ui-70f8bb9a={''}
                aria-label={'实训工具'}
                className={deskUI.classes('grid', {
                  list: mode.value === 'list',
                })}
              >
                {deskUI.entries(visible.value).map(([c], $index3) => (
                  <article
                    data-ui-70f8bb9a={''}
                    key={c.id}
                    style={deskUI.styles({
                      '--color': c.color,
                    })}
                  >
                    <a
                      data-ui-70f8bb9a={''}
                      href={'/' + c.id + '/'}
                      aria-label={'打开 ' + c.name}
                      className={'openapp'}
                    >
                      <span data-ui-70f8bb9a={''} className={'mark'}>
                        <Symbol data-ui-70f8bb9a={''} name={c.icon} size={23} />
                      </span>
                      <div data-ui-70f8bb9a={''} className={'name'}>
                        <strong data-ui-70f8bb9a={''}>{deskUI.text(c.name)}</strong>
                        <small data-ui-70f8bb9a={''}>{deskUI.text(c.title)}</small>
                      </div>
                      <p data-ui-70f8bb9a={''}>{deskUI.text(c.summary)}</p>
                    </a>
                    <button
                      data-ui-70f8bb9a={''}
                      aria-label={($input.progress.stars.includes(c.id) ? '取消收藏 ' : '收藏 ') + c.name}
                      aria-pressed={$input.progress.stars.includes(c.id)}
                      className={'fav'}
                      onClick={($event: any) => {
                        favorite(c.id)
                      }}
                    >
                      <Star
                        data-ui-70f8bb9a={''}
                        size={17}
                        fill={$input.progress.stars.includes(c.id) ? 'currentColor' : 'none'}
                      />
                    </button>
                    <footer data-ui-70f8bb9a={''}>
                      <span data-ui-70f8bb9a={''} className={'tag'}>
                        {deskUI.text(c.tag)}
                      </span>
                      {$input.progress.done.includes(c.id) ? (
                        <small data-ui-70f8bb9a={''} className={'passed'}>
                          <CircleCheck data-ui-70f8bb9a={''} size={13} />
                          {'已完成'}
                        </small>
                      ) : null}
                      <a
                        data-ui-70f8bb9a={''}
                        href={'/' + c.id + '/?lesson=1'}
                        aria-label={'打开 ' + c.name + ' 练习'}
                        className={'lesson'}
                      >
                        <Clock3 data-ui-70f8bb9a={''} size={13} />
                        {deskUI.text(c.minutes)}
                        {' 分钟练习'}
                        <ChevronRight data-ui-70f8bb9a={''} size={14} />
                      </a>
                    </footer>
                  </article>
                ))}
              </section>
            ) : (
              <section data-ui-70f8bb9a={''} className={'empty'}>
                <Search data-ui-70f8bb9a={''} size={30} />
                <h2 data-ui-70f8bb9a={''}>
                  {deskUI.text(
                    query.value || filter.value
                      ? '没有匹配的工具'
                      : view.value === 'stars'
                        ? '还没有收藏'
                        : '还没有使用记录',
                  )}
                </h2>
                <p data-ui-70f8bb9a={''}>
                  {deskUI.text(
                    query.value || filter.value
                      ? '试试 SQL、日志或 Git，也可以清除筛选。'
                      : view.value === 'stars'
                        ? '点击工具卡片上的星标即可收藏。'
                        : '打开工作台后，它会出现在这里。',
                  )}
                </p>
                <button
                  data-ui-70f8bb9a={''}
                  className={'primary'}
                  onClick={($event: any) => {
                    switchView('all')
                  }}
                >
                  {'查看全部工具'}
                </button>
              </section>
            )}
            <p data-ui-70f8bb9a={''} className={'bottom'}>
              <CloudOff data-ui-70f8bb9a={''} size={14} />
              {'课堂示例可离线使用，学习记录仅保存在当前浏览器。'}
            </p>
          </div>
        </main>
      </div>
      <dialog
        {...deskUI.attributeProps($input)}
        data-ui-70f8bb9a={''}
        ref={deskUI.attach(dialog)}
        aria-labelledby={'panel-heading'}
        onClick={($event: any) => {
          if ($event.target === $event.currentTarget) {
            dialog.value.close()
          }
        }}
      >
        <div data-ui-70f8bb9a={''} className={'dialogbody'}>
          <h2 data-ui-70f8bb9a={''} id={'panel-heading'}>
            {deskUI.text(
              panel.value === 'help' ? '使用指南' : panel.value === 'reset' ? '清除练习进度？' : '学习记录',
            )}
            <button
              data-ui-70f8bb9a={''}
              aria-label={'关闭'}
              className={'iconbtn'}
              onClick={($event: any) => {
                dialog.value.close()
              }}
            >
              <X data-ui-70f8bb9a={''} size={18} />
            </button>
          </h2>
          {panel.value === 'records' ? (
            <React.Fragment>
              <p data-ui-70f8bb9a={''}>
                {'已完成 '}
                {deskUI.text(done.value)}
                {' / '}
                {deskUI.text(total.value)}
                {' 项。点击任意一项可打开对应练习。'}
              </p>
              <div data-ui-70f8bb9a={''} className={'meter'}>
                <i
                  data-ui-70f8bb9a={''}
                  style={deskUI.styles({
                    width: (done.value / total.value) * 100 + '%',
                  })}
                />
              </div>
              <div data-ui-70f8bb9a={''} className={'recordlist'}>
                {deskUI.entries(courses).map(([item], $index4) => (
                  <a data-ui-70f8bb9a={''} key={item.id} href={'/' + item.id + '/?lesson=1'}>
                    <Symbol data-ui-70f8bb9a={''} name={item.icon} size={16} />
                    {deskUI.text(item.name)}
                    <span data-ui-70f8bb9a={''}>{deskUI.text(item.title)}</span>
                    {$input.progress.done.includes(item.id) ? (
                      <CircleCheck
                        data-ui-70f8bb9a={''}
                        size={16}
                        aria-label={'已完成'}
                        className={'passed'}
                      />
                    ) : (
                      <small data-ui-70f8bb9a={''}>{'待练习'}</small>
                    )}
                  </a>
                ))}
              </div>
              {error.value ? (
                <p data-ui-70f8bb9a={''} role={'alert'}>
                  {deskUI.text(error.value)}
                </p>
              ) : null}
              <div data-ui-70f8bb9a={''} className={'actions'}>
                <button
                  data-ui-70f8bb9a={''}
                  onClick={($event: any) => {
                    panel.value = 'reset'
                  }}
                >
                  <RotateCcw data-ui-70f8bb9a={''} size={14} />
                  {'清除进度'}
                </button>
                <input
                  data-ui-70f8bb9a={''}
                  hidden={true}
                  type={'file'}
                  accept={'.json'}
                  ref={deskUI.attach(importFile)}
                  onChange={loadReport}
                />
                <button
                  data-ui-70f8bb9a={''}
                  onClick={($event: any) => {
                    importFile.value.click()
                  }}
                >
                  <Upload data-ui-70f8bb9a={''} size={15} />
                  {'合并记录'}
                </button>
                <button data-ui-70f8bb9a={''} onClick={exportReport} className={'primary'}>
                  <Download data-ui-70f8bb9a={''} size={15} />
                  {'导出记录'}
                </button>
              </div>
            </React.Fragment>
          ) : panel.value === 'reset' ? (
            <React.Fragment>
              <p data-ui-70f8bb9a={''}>
                {'清除本浏览器的练习完成记录与最近使用列表，保留收藏和界面设置。若需恢复，请先导出记录。'}
              </p>
              <div data-ui-70f8bb9a={''} className={'actions'}>
                <button
                  data-ui-70f8bb9a={''}
                  onClick={($event: any) => {
                    panel.value = 'records'
                  }}
                >
                  {'取消'}
                </button>
                <button data-ui-70f8bb9a={''} onClick={reset} className={'primary'}>
                  {'确认清除'}
                </button>
              </div>
            </React.Fragment>
          ) : (
            <React.Fragment>
              <h4 data-ui-70f8bb9a={''}>{'按路线练习'}</h4>
              <p data-ui-70f8bb9a={''}>
                {
                  '先从推荐实训开始，或选择一条学习路线。点击工具卡片可直接操作。点击卡片右下角的练习入口可同时查看步骤。'
                }
              </p>
              <h4 data-ui-70f8bb9a={''}>{'核对学习结果'}</h4>
              <p data-ui-70f8bb9a={''}>
                {
                  '在练习任务中核对答案。LogDesk、CacheDesk、QueueDesk 和七个进阶工作台会自动验收。基础课各个工具独立运行。TrainDesk 导出的模型可以手动导入 VisionDesk。'
                }
              </p>
              <h4 data-ui-70f8bb9a={''}>{'保存和迁移'}</h4>
              <p data-ui-70f8bb9a={''}>
                {
                  '切换页面前请先下载想保留的草稿。学习记录只保存进度和收藏等偏好。导出后的 JSON 可以在其他浏览器合并，不包含编辑内容。'
                }
              </p>
              <h4 data-ui-70f8bb9a={''}>{'阅读源码'}</h4>
              <p data-ui-70f8bb9a={''}>
                {
                  '每个任务底部标注了源码路径。GPU 与机器学习、星团模拟会运行本机计算。首次使用请在项目目录执行 npm run setup:compute。没有 NVIDIA 显卡也能选 CPU。图像、视频实验可直接在浏览器运行。'
                }
              </p>
            </React.Fragment>
          )}
        </div>
      </dialog>
    </>
  )
})
