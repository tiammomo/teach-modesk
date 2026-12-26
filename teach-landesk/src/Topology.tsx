import { useRef, useState, type CSSProperties } from 'react'
import { observer } from 'mobx-react-lite'
import { pageSize, type Props } from './store'
import { Badge, Icon, Empty, Status, Spark, DeviceTitle, Button, Pager } from './components'
import { icons } from './icons'
import { deviceIcon, elide, label, speedText, kind, statusNames } from './format'
import type { Rate, Device } from './types'

const rates = ['downMbps', 'upMbps'] as const
export const DirectionPair = observer(function DirectionPair({
  desk,
  device: d,
}: Props & { device: Device }) {
  return (
    <div className="ratePair">
      {rates.map((k, i) => (
        <div key={k}>
          <small>{i ? '上传' : '下载'} Mbps</small>
          <strong>{speedText(desk.mux(d, k))}</strong>
          <Spark samples={desk.client(d)?.samples} rate={k} />
        </div>
      ))}
    </div>
  )
})
type MapNode = {
  x: number
  y: number
  w: number
  title: string
  detail: string
  icon: string
  style: string
  node?: string
  mac?: string
  select?: () => void
}
function Box({ x, y, w, title, detail, icon, style, node, mac, select }: MapNode) {
  return (
    <g
      transform={`translate(${x} ${y - 21})`}
      className={'mapItem ' + style}
      tabIndex={select ? 0 : undefined}
      role={select ? 'button' : undefined}
      aria-label={select ? title : undefined}
      data-node={node}
      data-endpoint={mac}
      onClick={select}
      onKeyDown={(e) => {
        if (select && ['Enter', ' '].includes(e.key)) {
          e.preventDefault()
          select()
        }
      }}
    >
      <title>
        {title} · {detail}
      </title>
      <rect className="nodeBg" width={w} height="42" rx="10" />
      <rect className="nodeIcon" x="7" y="7" width="28" height="28" rx="8" />
      <g className="mapIcon" transform="translate(12.5 12.5) scale(.7)">
        <path d={icons[icon] || icons.box} />
      </g>
      <text x="43" y="17.5">
        {elide(title, Math.floor((w - 51) / 7))}
      </text>
      <text x="43" y="32.5" className="nodeInfo">
        {elide(detail, Math.floor((w - 50) / 6))}
      </text>
    </g>
  )
}
const Endpoint = observer(function Endpoint({ desk, device: d }: Props & { device?: Device }) {
  if (!d) return <Empty>暂无记录</Empty>
  const facts = [
    ['所在节点', desk.node(d)],
    ['接入方式', kind(desk.client(d)?.link)],
    ['IP 地址', d.ip],
    ['归属人', d.owner],
  ]
  return (
    <>
      <Badge device={d} />
      <div className="endpointName">
        <strong>{label(d)}</strong>
        <Status desk={desk} device={d} />
      </div>
      <dl className="facts">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v || '—'}</dd>
          </div>
        ))}
      </dl>
      <DirectionPair desk={desk} device={d} />
      <button className="minor fill" data-action="look" data-key={d.mac} onClick={() => desk.edit(d)}>
        设备详情 <Icon name="arrow" />
      </button>
    </>
  )
})
export const Topology = observer(function Topology({ desk }: Props) {
  const { devices: all, nodes, data } = desk
  const [target, setTarget] = useState('')
  const [picked, pick] = useState('')
  const [page, setPage] = useState(0)
  const [scale, zoom] = useState(1)
  const [sort, setSort] = useState<Rate>('downMbps')
  const [limit, show] = useState(30)
  const board = useRef<HTMLDivElement>(null)
  const active = nodes.includes(target) ? target : ''
  const scoped = all.filter((d) => !active || desk.node(d) === active)
  const ranking = scoped
    .slice()
    .sort(
      (a, b) =>
        (desk.mux(b, sort) ?? -1) - (desk.mux(a, sort) ?? -1) || label(a).localeCompare(label(b), 'zh-CN'),
    )
  const index = page * pageSize >= scoped.length ? 0 : page
  const list = scoped.slice(index * pageSize, (index + 1) * pageSize)
  const focus = list.find((d) => d.mac === picked) || ranking.find((d) => list.includes(d))
  const counts = new Map<string, number>()
  for (const d of all) {
    const node = desk.node(d)
    counts.set(node, (counts.get(node) || 0) + 1)
  }
  const changePage = (i: number) => {
    setPage(i)
    pick('')
  }
  function choose(key: string) {
    setTarget(active === key ? '' : key)
    changePage(0)
    show(30)
  }
  const buckets = nodes
    .map((node) => ({ node, items: list.filter((d) => desk.node(d) === node) }))
    .filter((b) => b.items.length)
  const content = list.length * 52 + buckets.length * 14
  const h = Math.max(312, 22 + content)
  const center = Math.round(h / 2)
  let y = (h - content) / 2
  const lines: React.ReactNode[] = []
  function line(x1: number, y1: number, x2: number, y2: number, state: string) {
    lines.push(
      <path
        key={lines.length}
        className={'track ' + state}
        d={`M${x1} ${y1} C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2} ${y2}`}
      />,
    )
  }
  const boxes: MapNode[] = [
    {
      x: 22,
      y: center,
      w: 169,
      title: data.access?.site || (desk.demo ? '课堂实验室' : '网络出口'),
      detail: data.network.gateway || '无活动网关',
      icon: 'server',
      style: 'gateway',
    },
  ]
  for (const { node, items } of buckets) {
    const ny = y + items.length * 26
    line(191, center, 288, ny, active === node ? 'active' : '')
    boxes.push({
      x: 288,
      y: ny,
      w: 171,
      title: node,
      detail: counts.get(node) + ' 台记录',
      icon: 'wifi',
      style: active === node ? 'chosen' : '',
      node,
      select: () => choose(node),
    })
    for (const d of items) {
      const yy = y + 26,
        state = desk.onlineKind(d),
        rate = desk.mux(d, sort),
        c = desk.client(d)
      const focused = focus?.mac === d.mac
      line(459, ny, 584, yy, focused ? 'active' : state)
      boxes.push({
        x: 584,
        y: yy,
        w: 211,
        title: label(d),
        detail: `${c ? desk.reported(c) : statusNames[d.status]} · ${rate == null ? kind(c?.link) : speedText(rate) + ' Mbps'}`,
        icon: deviceIcon(d)[0],
        style: focused ? 'chosen' : state,
        mac: d.mac,
        select: () => pick(d.mac),
      })
      y += 52
    }
    y += 14
  }
  return (
    <>
      <div className="card graph">
        <div className="tools">
          <div className="filters">
            <Button name="allNodes" css={!active ? 'active' : ''} onClick={() => choose('')}>
              查看全部
            </Button>
            {nodes.map((k) => (
              <button
                key={k}
                className={'branch ' + (active === k ? 'active' : '')}
                data-action="node"
                data-label={k}
                onClick={() => choose(k)}
              >
                {k} <b>{counts.get(k)}</b>
              </button>
            ))}
          </div>
          <div className="mapControls">
            <button aria-label="缩小" data-action="zoomOut" onClick={() => zoom(Math.max(0.8, scale - 0.2))}>
              <Icon name="minus" />
            </button>
            <button
              aria-label="适应画布"
              data-action="fit"
              onClick={() => {
                zoom(1)
                board.current?.scrollTo(0, 0)
              }}
            >
              {Math.round(scale * 100)}%
            </button>
            <button aria-label="放大" data-action="zoomIn" onClick={() => zoom(Math.min(2, scale + 0.2))}>
              <Icon name="add" />
            </button>
          </div>
        </div>
        <div className="treeLayout">
          <div className="board" tabIndex={0} ref={board}>
            <svg
              className="map"
              viewBox={`0 0 820 ${h}`}
              width={scale * 100 + '%'}
              style={{ '--scale': scale } as CSSProperties}
              role="group"
              aria-label="网关、接入节点与终端的连接图"
            >
              {lines}
              {boxes.map((b) => (
                <Box key={b.node ? 'node:' + b.node : b.mac || 'gateway'} {...b} />
              ))}
            </svg>
          </div>
          <aside className="endpoint">
            <Endpoint desk={desk} device={focus} />
          </aside>
        </div>
        <div className="foot">
          <span className="legendLine">
            <i />
            报告在线 <i />
            离线或未确认 · 按终端上报归属连线
          </span>
          <Pager prefix="map" page={index} total={scoped.length} onChange={changePage} />
        </div>
      </div>
      <section className="card traffic">
        <div className="tools">
          <h2>
            终端速率 <small>{ranking.length} 台</small>
          </h2>
          <div className="segment">
            {rates.map((k, i) => (
              <Button
                key={k}
                name={i ? 'byUp' : 'byDown'}
                css={sort === k ? 'active' : ''}
                onClick={() => setSort(k)}
              >
                {i ? '上传' : '下载'}排序
              </Button>
            ))}
          </div>
        </div>
        <div className="rateRow head">
          <span>设备 / 节点</span>
          <span>状态</span>
          <span>下载 Mbps</span>
          <span>上传 Mbps</span>
          <span>操作</span>
        </div>
        {ranking.length ? (
          ranking.slice(0, limit).map((d) => (
            <div className="rateRow" key={d.mac}>
              <DeviceTitle device={d} sub={desk.node(d)} />
              <div>
                <Status desk={desk} device={d} />
              </div>
              {rates.map((k, i) => (
                <div className="metric" key={k}>
                  <small>{i ? '上传' : '下载'}</small>
                  {speedText(desk.mux(d, k))}
                  {sort === k && <Spark samples={desk.client(d)?.samples} rate={k} />}
                </div>
              ))}
              <div className="rowBtns">
                {desk.demo && d.status !== 'self' && (
                  <button
                    className="link"
                    data-action="toggleDemo"
                    data-key={d.mac}
                    onClick={() => desk.command('disconnect', { mac: d.mac })}
                  >
                    {desk.client(d)?.online ? '模拟离线' : '模拟上线'}
                  </button>
                )}
                <button className="link" data-action="look" data-key={d.mac} onClick={() => desk.edit(d)}>
                  详情
                </button>
              </div>
            </div>
          ))
        ) : (
          <Empty>等待设备记录</Empty>
        )}
        <div className="foot">
          仅展示最近 90 秒内有效的快照速率。
          {ranking.length > limit && (
            <Button name="moreRates" css="link" onClick={() => show(limit + 30)}>
              显示更多
            </Button>
          )}
        </div>
      </section>
    </>
  )
})
