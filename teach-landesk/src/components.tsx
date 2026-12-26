import type { ReactNode } from 'react'
import { observer } from 'mobx-react-lite'
import { icons } from './icons'
import { graphPath, deviceIcon, label, statusNames, time, age, logKinds } from './format'
import type { Device, Entry, Rate, Sample } from './types'
import type { Props } from './store'

export function Icon({ name }: { name: string }) {
  return (
    <svg aria-hidden="true" className="i" viewBox="0 0 24 24">
      <path d={icons[name] || icons.box} />
    </svg>
  )
}
export function Button({
  name,
  onClick,
  icon,
  children,
  css = 'minor',
  disabled = false,
  value,
}: {
  name: string
  onClick: () => void
  icon?: string
  children: ReactNode
  css?: string
  disabled?: boolean
  value?: string | number
}) {
  return (
    <button
      type="button"
      data-action={name}
      className={css}
      disabled={disabled}
      data-value={value}
      onClick={onClick}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  )
}
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <Icon name="box" />
      <span>{children}</span>
    </div>
  )
}
export function Badge({ device }: { device: Device }) {
  const [ic, c] = deviceIcon(device)
  return (
    <span className={'tile ' + c}>
      <Icon name={ic} />
    </span>
  )
}
export function DeviceTitle({ device, sub }: { device: Device; sub?: string }) {
  return (
    <div className="device">
      <Badge device={device} />
      <div>
        <strong title={label(device)}>{label(device)}</strong>
        <small>{sub ?? (device.ip || '未记录 IP')}</small>
      </div>
    </div>
  )
}
export const Status = observer(function Status({ desk, device: d }: Props & { device: Device }) {
  const c = desk.client(d)
  return (
    <span className={'status ' + (c ? desk.onlineKind(d) : d.status === 'record' ? 'historical' : d.status)}>
      {c ? desk.reported(c) : statusNames[d.status]}
    </span>
  )
})
export function Pager({
  prefix,
  page,
  total,
  onChange,
}: {
  prefix: string
  page: number
  total: number
  onChange: (index: number) => void
}) {
  const n = Math.max(1, Math.ceil(total / 12))
  return (
    <div className="pager">
      <button
        aria-label="上一页"
        data-action={prefix + 'Prev'}
        disabled={page === 0}
        onClick={() => onChange(page - 1)}
      >
        <Icon name="left" />
      </button>
      <span>
        {page + 1} / {n}
      </span>
      <button
        aria-label="下一页"
        data-action={prefix + 'Next'}
        disabled={page + 1 >= n}
        onClick={() => onChange(page + 1)}
      >
        <Icon name="right" />
      </button>
    </div>
  )
}
const logIcons: Record<string, string> = {
  new: 'box',
  online: 'check',
  offline: 'exit',
  change: 'swap',
  edit: 'edit',
  node: 'topology',
  alert: 'alert',
  site: 'folder',
  import: 'enter',
  test: 'pulse',
}
const logColors: Record<string, string> = {
  alert: 'amber',
  new: 'amber',
  offline: 'rose',
  online: 'teal',
  test: 'blue',
  edit: 'blue',
}
export function Timeline({ entries, short = false }: { entries: Entry[]; short?: boolean }) {
  return (
    <div className="timeline">
      {entries.length ? (
        entries.map((e, i) => (
          <div key={e.at + '-' + i} className="event">
            <span className={'tile ' + (logColors[e.kind] || '')}>
              <Icon name={logIcons[e.kind] || 'clock'} />
            </span>
            <div>
              <div className="logTitle">
                <strong>{logKinds[e.kind] || '记录'}</strong>
                <small title={time(e.at)}>{short ? age(e.at) : time(e.at)}</small>
              </div>
              <p>{e.text}</p>
            </div>
          </div>
        ))
      ) : (
        <Empty>{short ? '暂无事件' : '没有匹配的事件'}</Empty>
      )}
    </div>
  )
}
export function Spark({ samples, rate }: { samples?: Sample[]; rate: Rate }) {
  const values = (samples || [])
    .slice(-25)
    .map((s) => s[rate])
    .filter((v): v is number => Number.isFinite(v))
  if (values.length < 2) return null
  const max = Math.max(0.05, ...values)
  const shape = graphPath(values.map((v, i) => [(i * 104) / (values.length - 1), 25 - (22 * v) / max]))
  return (
    <svg
      className="spark"
      role="img"
      aria-label={`最近 ${values.length} 条有效速率样本`}
      viewBox="0 0 104 28"
    >
      <path d={shape + 'V28H0Z'} fill="currentColor" opacity=".12" />
      <path d={shape} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}
