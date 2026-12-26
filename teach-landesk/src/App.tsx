import { useEffect, useLayoutEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Button, Icon } from './components'
import { auditExport } from './export'
import { paths, time } from './format'
import { Home } from './Home'
import { Inventory, Events } from './Inventory'
import { Quality } from './Quality'
import { Advisor } from './Advisor'
import { Topology } from './Topology'
import { Modal } from './Modal'
import type { Tab } from './types'
import type { Props } from './store'

const tabs = Object.keys(paths) as Tab[]
const views = {
  home: Home,
  devices: Inventory,
  topology: Topology,
  quality: Quality,
  events: Events,
  advisor: Advisor,
}

const Rail = observer(function Rail({ desk }: Props) {
  const { demo, data, pending } = desk
  const exit = demo ? '重置演示' : '退出应用'
  return (
    <>
      <div id="shade" hidden={!desk.drawer} onClick={desk.closeNav} />
      <aside className="rail" id="rail">
        <button
          className="brand"
          data-jump="home"
          aria-label="LanDesk 主页"
          onClick={() => desk.navigate('home')}
        >
          <img alt="" src="mark.svg" width="36" height="36" />
          <strong>LanDesk</strong>
        </button>
        <button
          id="mode"
          data-action="profiles"
          title={demo ? '查看课堂练习' : '管理网络工作区'}
          onClick={() => desk.show({ id: demo ? 'help' : 'profiles' })}
        >
          <i className="workIcon">
            <Icon name="globe" />
          </i>
          <span>
            <b>{demo ? '课堂实验室' : data.access?.site || '默认网络'}</b>
            <small>{demo ? '教学演示' : desk.read ? '只读观察' : '本地工作区'}</small>
          </span>
          <Icon name="more" />
        </button>
        <nav aria-label="主菜单">
          {tabs.flatMap((id, i) => [
            i % 3 === 0 ? (
              <span key={i} className="sectionLabel">
                {i ? '分析' : '监控'}
              </span>
            ) : null,
            <button
              key={id}
              data-tab={id}
              title={paths[id]}
              aria-label={paths[id]}
              className={desk.tab === id ? 'current' : ''}
              aria-current={desk.tab === id ? 'page' : undefined}
              onClick={() => desk.navigate(id)}
            >
              <Icon name={id} />
              <span>{paths[id]}</span>
              {id === 'devices' && (
                <b id="pendingBadge" hidden={!pending}>
                  {pending}
                </b>
              )}
            </button>,
          ])}
        </nav>
        <div className="railFoot">
          <button
            id="settings"
            title="显示设置"
            data-action="settings"
            onClick={() => desk.show({ id: 'settings' })}
          >
            <Icon name="gear" />
            <span>显示设置</span>
          </button>
          <button id="help" title="使用说明" onClick={() => desk.show({ id: 'help' })}>
            <Icon name="info" />
            <span>使用说明</span>
          </button>
          <div className="platformLine">
            <div id="platform">
              <i className={'dot' + (data.problem ? ' off' : '')} />
              <span>
                {demo ? '演示环境' : data.platform === 'linux' ? 'Linux' : 'Windows'}{' '}
                <small>v{data.version}</small>
              </span>
            </div>
            <button
              className="square"
              id="exit"
              title={exit}
              aria-label={exit}
              onClick={() => desk.show({ id: 'exit' })}
            >
              <Icon name={demo ? 'update' : 'exit'} />
            </button>
          </div>
        </div>
      </aside>
    </>
  )
})

const TopBar = observer(function TopBar({ desk }: Props) {
  return (
    <header className="topbar">
      <button
        className="square"
        id="hamburger"
        aria-label="切换菜单"
        data-action="toggleNav"
        onClick={desk.toggleNav}
      >
        <Icon name="panel" />
      </button>
      <div id="crumb">
        <span>工作台</span>
        <b> / </b>
        <strong>{paths[desk.tab]}</strong>
      </div>
      <button
        className="spotlight"
        data-action="spot"
        aria-label="搜索功能或设备"
        onClick={() => desk.show({ id: 'spot' })}
      >
        <Icon name="search" />
        <span>搜索设备或功能</span>
        <kbd>Ctrl K</kbd>
      </button>
      <button
        className="square"
        id="theme"
        data-action="theme"
        aria-label="切换主题"
        title={desk.dark ? '切换到浅色' : '切换到深色'}
        onClick={desk.toggleTheme}
      >
        <Icon name={desk.dark ? 'sun' : 'moon'} />
      </button>
      <button
        className={'square' + (desk.pending ? ' withDot' : '')}
        id="alerts"
        data-action="showPending"
        aria-label="待确认设备"
        title={desk.pending + ' 台待确认设备'}
        onClick={() => desk.showDevices('pending')}
      >
        <Icon name="bell" />
      </button>
      <button
        id="identity"
        title="工作区设置"
        data-action="settings"
        onClick={() => desk.show({ id: 'settings' })}
      >
        {desk.demo ? '教' : '本'}
      </button>
    </header>
  )
})

const Connection = observer(function Connection({ desk }: Props) {
  const { tab, demo, read, data, receivingUntil } = desk
  if (demo || read || !['topology', 'devices'].includes(tab)) return null
  const last = data.router?.last
  return (
    <div id="connectionBar">
      {receivingUntil ? (
        <>
          <span className="syncMode">
            <i className="dot" /> {desk.approved ? '自动接收中' : '等待首次预览'} ·{' '}
            {time(Math.floor(receivingUntil / 1000), false)} 结束
          </span>
          <Button name="stopReceive" icon="close" css="link" onClick={desk.stopReceiving}>
            停止接收
          </Button>
        </>
      ) : (
        <>
          <span>
            {last
              ? `上次快照 ${time(last)} · ${data.router?.count} 台 · ${desk.active({ at: last }) ? '90 秒内' : '已过期'}`
              : '尚未收到路由器快照，仅有缓存和已导入的资料'}
          </span>
          {tab !== 'topology' && (
            <Button name="gotoTopology" icon="external" css="link" onClick={() => desk.navigate('topology')}>
              查看节点与带宽
            </Button>
          )}
        </>
      )}
    </div>
  )
})

const Actions = observer(function Actions({ desk }: Props) {
  const { data, demo, tab, read } = desk
  const profiles = (
    <Button name="profiles" icon="server" onClick={() => desk.show({ id: 'profiles' })}>
      网络工作区
    </Button>
  )
  const join = (
    <Button
      name="join"
      icon="wifi"
      css="primary"
      disabled={!!data.problem}
      onClick={() => desk.show({ id: 'join' })}
    >
      接入路由器
    </Button>
  )
  const refresh = (
    <Button name="refresh" icon="update" onClick={() => desk.sync(true)}>
      刷新
    </Button>
  )
  const test = (
    <Button
      name={tab === 'quality' ? 'test' : 'quickTest'}
      css="primary"
      icon="pulse"
      disabled={!!(data.problem || data.testing)}
      onClick={() => desk.command('test')}
    >
      {data.testing ? '正在检测…' : tab === 'quality' ? '开始检测' : '快速检测'}
    </Button>
  )
  if (tab === 'advisor')
    return (
      <Button name="guide" icon="info" onClick={() => desk.show({ id: 'help' })}>
        使用说明
      </Button>
    )
  if (read) return profiles
  switch (tab) {
    case 'home':
      return (
        <>
          {refresh}
          {test}
        </>
      )
    case 'quality':
      return test
    case 'events':
      return (
        <>
          {refresh}
          <Button name="audit" icon="enter" onClick={() => auditExport(data.events || [])}>
            导出全部记录
          </Button>
        </>
      )
    case 'devices':
      return (
        <>
          {refresh}
          {demo ? (
            <Button name="discover" icon="add" css="primary" onClick={() => desk.command('discover')}>
              模拟新设备
            </Button>
          ) : (
            <>
              <Button
                name="import"
                icon="enter"
                disabled={!!data.problem}
                onClick={() => desk.show({ id: 'import' })}
              >
                导入设备
              </Button>
              {join}
            </>
          )}
        </>
      )
    case 'topology':
      return demo ? (
        <Button name="load" icon="pulse" css="primary" onClick={() => desk.command('load')}>
          模拟高负载
        </Button>
      ) : (
        <>
          {profiles}
          {join}
        </>
      )
  }
})

const Header = observer(function Header({ desk }: Props) {
  const { data, demo, tab, read } = desk
  const stamp = time(data.checked, false) + ' 更新'
  const sub = {
    home: read
      ? '只读观察 · 已暂停采集'
      : (demo ? '课堂演练 · 数据均为模拟' : '本机采样 · 每 5 秒刷新') + '　·　' + stamp,
    devices: read
      ? '只读工作区 · 已暂停采集和写入'
      : (demo ? '合成设备 · 刷新页面可重置' : '本机记录与导入清单') + '　·　' + stamp,
    topology: '选择接入节点筛选设备，点击终端查看详情与速率',
    quality: '对比网关与公网的往返延迟，保留最近 30 次检测',
    events: '查看设备变化和操作历史，最多保留 500 条',
    advisor: '根据本地样本和已保存的检测结果排查网络问题',
  }[tab]
  const status = demo ? '模拟网络' : read ? '只读模式' : data.problem ? '暂停采集' : '采集中'
  const warning = [desk.error, data.problem, data.storage].filter(Boolean).join(' ')
  return (
    <>
      <div id="warning" role="status" hidden={!warning}>
        {warning}
      </div>
      <div className="heading">
        <div>
          <div className="lineTitle">
            <h1 id="pageTitle">{paths[tab]}</h1>
            <span id="stateLabel" hidden={tab !== 'home'}>
              <span className={'status ' + (data.problem ? 'unknown' : 'online')}>{status}</span>
            </span>
          </div>
          <p id="sub">{sub}</p>
        </div>
        <div className="actions" id="actions">
          <Actions desk={desk} />
        </div>
      </div>
      <Connection desk={desk} />
    </>
  )
})

// Preserve filters and zoom on visited pages. Changing network discards all per-site state.
const Pages = observer(function Pages({ desk }: Props) {
  const [visited, setVisited] = useState<Tab[]>([desk.tab])
  const current = desk.tab
  if (!visited.includes(current)) setVisited([...visited, current])
  return visited.map((id) => {
    const View = views[id]
    return (
      <section key={id} id={id} hidden={id !== current}>
        <View desk={desk} key={id === 'quality' ? desk.trialVersion : id} />
      </section>
    )
  })
})

export const App = observer(function App({ desk }: Props) {
  useLayoutEffect(() => {
    document.title = paths[desk.tab] + ' · LanDesk'
    document.documentElement.dataset.theme = desk.dark ? 'dark' : 'light'
    document.documentElement.dataset.density = desk.tight ? 'tight' : 'regular'
    document.body.classList.toggle('slim', desk.slim)
    document.body.classList.toggle('drawerOpen', desk.drawer)
  }, [desk.tab, desk.dark, desk.tight, desk.slim, desk.drawer])
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (!desk.ready || desk.stopped || e.isComposing) return
      if (e.key === 'Escape') {
        e.preventDefault()
        if (desk.modal) desk.close()
        else desk.closeNav()
        return
      }
      if (desk.modal) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        desk.show({ id: 'spot' })
      }
      if (e.altKey && /^[1-6]$/.test(e.key)) {
        e.preventDefault()
        desk.navigate(tabs[+e.key - 1])
      }
    }
    function resize() {
      if (innerWidth > 900) desk.closeNav()
    }
    window.addEventListener('keydown', shortcut)
    window.addEventListener('resize', resize)
    if (!desk.demo) window.addEventListener('message', desk.onSnapshot)
    return () => {
      window.removeEventListener('keydown', shortcut)
      window.removeEventListener('resize', resize)
      window.removeEventListener('message', desk.onSnapshot)
      desk.stop()
    }
  }, [desk])
  if (desk.stopped)
    return (
      <main className="wrap">
        <section className="card summary">
          <h2>LanDesk 已退出</h2>
          <p>可以关闭此页面。需要再次使用时，重新启动 LanDesk。</p>
        </section>
      </main>
    )
  if (!desk.ready)
    return (
      <main className="wrap">
        <section className="card summary" role="status">
          {desk.error || '正在同步工作区…'}
        </section>
      </main>
    )
  return (
    <>
      <Rail desk={desk} />
      <main id="main">
        <TopBar desk={desk} />
        <div className="wrap">
          <Header desk={desk} />
          <Pages desk={desk} key={desk.siteVersion} />
        </div>
      </main>
      {desk.modal && <Modal key={desk.modal.id} desk={desk} dialog={desk.modal} />}
      <div id="toast" role="status" hidden={!desk.toast}>
        {desk.toast}
      </div>
    </>
  )
})
