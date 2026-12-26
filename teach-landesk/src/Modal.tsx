import { useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Button, Icon, Empty } from './components'
import { Help } from './help'
import { deviceIcon, label, paths } from './format'
import { BulkEdit, EditDevice, RemoveDevice } from './DeviceForms'
import { ImportDevices, Join, Preview, Profiles } from './ImportForms'
import type { Dialog, Tab } from './types'
import type { Props } from './store'

const Spotlight = observer(function Spotlight({ desk }: Props) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const active = useRef<HTMLButtonElement>(null)
  const term = query.trim().toLowerCase()
  const items = [
    ...(Object.keys(paths) as Tab[])
      .filter((k) => (paths[k] + k).toLowerCase().includes(term))
      .map((key) => ({ key, icon: key, title: paths[key], run: () => desk.navigate(key) })),
    ...desk.devices
      .filter((d) => [d.ip, d.mac, label(d), d.owner, d.group, d.note].join(' ').toLowerCase().includes(term))
      .slice(0, 16)
      .map((d) => ({
        key: d.mac,
        icon: deviceIcon(d)[0],
        title: label(d) + ' · ' + (d.ip || d.mac),
        run: () => desk.edit(d),
      })),
  ]
  const selected = Math.min(items.length - 1, index)
  useLayoutEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  return (
    <>
      <label className="search big">
        <Icon name="search" />
        <input
          id="spotQ"
          type="search"
          autoComplete="off"
          placeholder="输入页面名称、设备、IP 或备注"
          aria-label="全局搜索"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setIndex(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !items.length) return
            if (e.key === 'Enter') {
              e.preventDefault()
              items[selected].run()
            }
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault()
              setIndex((selected + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length)
            }
          }}
        />
      </label>
      <div id="choices">
        {items.length ? (
          items.map(({ key, title, icon, run }, i) => (
            <button
              key={key}
              ref={i === selected ? active : null}
              className={'shortcut' + (i === selected ? ' highlight' : '')}
              onClick={run}
            >
              <Icon name={icon} />
              <span>{title}</span>
              <Icon name="right" />
            </button>
          ))
        ) : (
          <Empty>没有匹配的设备或页面</Empty>
        )}
      </div>
      <small>↑ ↓ 选择　Enter 打开　Esc 关闭</small>
    </>
  )
})

const Settings = observer(function Settings({ desk }: Props) {
  const { demo, data } = desk
  return (
    <>
      <h3>外观</h3>
      <p>偏好保存在当前浏览器。</p>
      <div className="settingsRow">
        <span>深色模式</span>
        <Button name="theme" icon="moon" onClick={desk.toggleTheme}>
          切换主题
        </Button>
      </div>
      <div className="settingsRow">
        <label htmlFor="density">表格间距</label>
        <select
          id="density"
          value={desk.tight ? 'tight' : 'regular'}
          onChange={(e) => desk.setDensity(e.target.value === 'tight')}
        >
          <option value="regular">标准</option>
          <option value="tight">紧凑</option>
        </select>
      </div>
      <div className="settingsRow">
        <span>程序版本</span>
        <b>
          {demo ? '静态教学版' : data.platform} · {data.version}
        </b>
      </div>
      <h3>快捷键</h3>
      <p>
        Ctrl / ⌘ + K 快速查找设备或页面
        <br />
        Alt + 1 至 6 切换页面
        <br />
        Esc 关闭面板
      </p>
      {demo ? (
        <p>教学数据只保留在当前页面。</p>
      ) : (
        <p>
          {desk.read ? '观察模式只显示已保存的记录。' : '局域网数据仅保存在本机。'}
          <br />
          {data.platform === 'linux'
            ? '默认数据目录为 ~/.local/share/landesk'
            : '数据目录为 %LOCALAPPDATA%\\LanDesk'}
        </p>
      )}
    </>
  )
})

type ModalProps = Props & { dialog: Dialog }
const Body = observer(function Body({ desk, dialog }: ModalProps) {
  switch (dialog.id) {
    case 'spot':
      return <Spotlight desk={desk} />
    case 'settings':
      return <Settings desk={desk} />
    case 'help':
      return <Help demo={desk.demo} />
    case 'edit':
      return <EditDevice desk={desk} device={dialog.device} />
    case 'remove':
      return <RemoveDevice desk={desk} device={dialog.device} />
    case 'bulk':
      return <BulkEdit desk={desk} />
    case 'profiles':
      return <Profiles desk={desk} />
    case 'import':
      return <ImportDevices desk={desk} />
    case 'join':
      return <Join desk={desk} />
    case 'preview':
      return <Preview desk={desk} dialog={dialog} />
    case 'exit': {
      const command = desk.demo ? 'reset' : 'quit'
      return (
        <>
          <p>
            {desk.demo
              ? '当前演练数据将恢复到初始状态。'
              : '将停止本机采集并关闭本地服务。已保存的设备资料会保留。'}
          </p>
          <div className="rowActions">
            <Button name="close" onClick={desk.close}>
              取消
            </Button>
            <Button name={command} disabled={desk.busy} css="primary" onClick={() => desk.command(command)}>
              {desk.demo ? '重置演示' : '退出应用'}
            </Button>
          </div>
        </>
      )
    }
  }
})

export const Modal = observer(function Modal({ desk, dialog }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const title = {
    edit: desk.read ? '查看设备' : '管理设备',
    remove: '移除这条记录？',
    bulk: '批量编辑',
    spot: '快速查找',
    help: desk.demo ? '课堂练习' : '使用说明',
    settings: '显示设置',
    exit: desk.demo ? '重置演示？' : '退出 LanDesk？',
    profiles: '网络工作区',
    import: '从路由器导入设备',
    join: '接入路由器',
    preview: '核对终端快照',
  }[dialog.id]
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    el.querySelector<HTMLInputElement>('#spotQ')?.focus()
    return () => el.close()
  }, [])
  return (
    <dialog
      className={dialog.id === 'edit' ? 'sheet' : undefined}
      ref={ref}
      id="modal"
      aria-labelledby="modalTitle"
      onCancel={desk.close}
    >
      <div id="body">
        <div className="title">
          <h2 id="modalTitle">{title}</h2>
          <button aria-label="关闭" className="square" data-action="close" onClick={desk.close}>
            <Icon name="close" />
          </button>
        </div>
        <Body desk={desk} dialog={dialog} />
        <div className="error" role="alert" id="formError">
          {desk.formError}
        </div>
      </div>
    </dialog>
  )
})
