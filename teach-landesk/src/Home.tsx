import { Fragment, useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { Props } from './store'
import { Icon, Button, Timeline, DeviceTitle, Status, Spark, Empty } from './components'
import { graphPath, age, speedText, time } from './format'
import { GatewayArt } from './GatewayArt'
import type { Point, Rate } from './types'

const directions = ['down', 'up'] as const
function Chart({ points }: { points: Point[] }) {
  const [cursor, setCursor] = useState<number | null>(null)
  const [left, setLeft] = useState(0)
  const n = points.length
  const peak = Math.max(0.01, ...points.flatMap((p) => [p.down, p.up]))
  const base = 10 ** Math.floor(Math.log10(peak))
  const cap =
    [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12].map((m) => m * base).find((m) => m >= peak * 1.08) ||
    12 * base
  const x = (i: number) => (i * 660) / (n - 1)
  const y = (v: number) => 142 - (v * 137) / cap
  const number = (v: number) => (v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(+v.toFixed(3)))
  function focus(i: number, width: number) {
    const current = Math.min(n - 1, Math.max(0, i))
    setCursor(current)
    setLeft(Math.max(0, Math.min(width - 120, (width * x(current)) / 660 - 59)))
  }
  const current = cursor != null ? points[cursor] : undefined
  const count = Math.min(n, 6)
  return (
    <div className="plot">
      <div className="axisY">
        {[4, 3, 2, 1, 0].map((t) => (
          <span key={t} data-peak={cap}>
            {number((cap * t) / 4)}
          </span>
        ))}
      </div>
      <svg
        className="wave"
        viewBox="0 0 660 145"
        preserveAspectRatio="none"
        aria-label="上传与下载速率曲线"
        role="img"
        tabIndex={0}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          focus(Math.round(((e.clientX - r.left) / r.width) * (n - 1)), r.width)
        }}
        onPointerLeave={() => setCursor(null)}
        onBlur={() => setCursor(null)}
        onFocus={(e) => focus(cursor ?? n - 1, e.currentTarget.getBoundingClientRect().width)}
        onKeyDown={(e) => {
          if (['ArrowRight', 'ArrowLeft'].includes(e.key)) {
            e.preventDefault()
            focus(
              (cursor ?? n - 1) + (e.key === 'ArrowRight' ? 1 : -1),
              e.currentTarget.getBoundingClientRect().width,
            )
          }
        }}
      >
        <defs>
          {directions.map((k) => (
            <linearGradient key={k} id={'gradient' + k} x2="0" y2="1">
              <stop className={k} stopColor="currentColor" stopOpacity=".37" />
              <stop className={k} offset="1" stopColor="currentColor" stopOpacity=".01" />
            </linearGradient>
          ))}
        </defs>
        {[0, 1, 2, 3, 4].map((i) => (
          <path key={i} d={`M0 ${5 + i * 34.25}h660`} stroke="#ffffff26" strokeDasharray="4 5" />
        ))}
        {directions.map((k) => {
          const path = graphPath(points.map((p, i) => [x(i), y(p[k])]))
          return (
            <Fragment key={k}>
              <path d={path + ' L660 143H0Z'} fill={`url(#gradient${k})`} />
              <path
                d={path}
                className={k + ' stroke'}
                vectorEffect="non-scaling-stroke"
                strokeWidth="2.3"
                fill="none"
              />
              <circle cx="660" cy={y(points[n - 1][k])} r="4" className={k + ' dotFill'} />
            </Fragment>
          )
        })}
        {current && (
          <g className="cursor" transform={`translate(${x(cursor ?? 0)})`}>
            <path d="M0 0v145" stroke="#ffffffab" strokeDasharray="3 3" />
            {directions.map((k) => (
              <circle key={k} className={k + ' dotFill'} r="5" cy={y(current[k])} />
            ))}
          </g>
        )}
      </svg>
      <div className="axisX">
        {Array.from({ length: count }, (_, i) => (
          <span key={i}>{time(points[Math.round((i * (n - 1)) / (count - 1))].at, false)}</span>
        ))}
      </div>
      <div id="hoverBox" hidden={!current} style={{ left }}>
        {current && (
          <>
            <b>{time(current.at, false)}</b>
            <span className="down">↓ {speedText(current.down)} Mbps</span>
            <span className="up">↑ {speedText(current.up)} Mbps</span>
          </>
        )}
      </div>
    </div>
  )
}
const Traffic = observer(function Traffic({ desk }: Props) {
  const [size, setSize] = useState(60)
  const points = (desk.data.points || []).slice(-size)
  const latest = points.at(-1)
  return (
    <section className="trafficHero">
      <div className="line">
        <h2>
          实时流量 <small>{desk.demo ? '教学样本' : '本机网卡'}</small>
        </h2>
        <div className="segment">
          {[12, 36, 60].map((s) => (
            <button
              key={s}
              aria-pressed={size === s}
              data-action="period"
              data-value={s}
              onClick={() => setSize(s)}
            >
              {s / 12} 分
            </button>
          ))}
        </div>
      </div>
      <div className="heroRates">
        {directions.map((k, i) => (
          <div className={k} key={k}>
            <span>
              <Icon name={k} />
              {i ? '上传' : '下载'}
            </span>
            <b>{speedText(latest?.[k])}</b>
            <small>Mbps</small>
          </div>
        ))}
      </div>
      {points.length < 2 ? (
        <div className="waiting">
          <Icon name="quality" />
          {desk.read
            ? '观察模式不采集流量'
            : desk.data.problem
              ? '等待本机连接'
              : '正在接收网卡计数，等待下一次采样'}
        </div>
      ) : (
        <Chart points={points} key={size} />
      )}
    </section>
  )
})
const Stats = observer(function Stats({ desk }: Props) {
  const { devices, pending } = desk
  const n = desk.nodes.filter((k) => !['本机接口', '未报告节点'].includes(k)).length
  const last = desk.data.tests?.[0]?.results?.[0]
  const cards = [
    ['devices', '设备总数', devices.length, '台', `${devices.length - pending} 台已确认`, 'all', 'blue'],
    ['shield', '待确认', pending, '台', pending ? '需要核对归属' : '暂无待办', 'pending', 'amber'],
    [
      'topology',
      '接入节点',
      n || '—',
      n ? '个' : '',
      n ? `${devices.filter((d) => desk.onlineKind(d) === 'online').length} 台报告在线` : '等待终端快照',
      'topology',
      'purple',
    ],
    [
      'pulse',
      '网关延迟',
      last?.received ? last.avg.toFixed(1) : '—',
      last?.received ? 'ms' : '',
      last ? `收到 ${last.received} / ${last.sent} 次响应` : '尚未检测',
      'quality',
      'teal',
    ],
  ] as const
  return (
    <div className="stats">
      {cards.map(([ic, label, value, unit, sub, t, color]) => (
        <button
          key={t}
          className="stat card"
          data-action="stat"
          data-value={t}
          onClick={() => (t === 'quality' || t === 'topology' ? desk.navigate(t) : desk.showDevices(t))}
        >
          <span className={'tile ' + color}>
            <Icon name={ic} />
          </span>
          <span>
            <span className="statValue">
              {value}
              <small>{unit}</small>
            </span>
            <span className="statName">{label}</span>
          </span>
          <span className="statFoot">{sub}</span>
          <Icon name="right" />
        </button>
      ))}
    </div>
  )
})
export const Home = observer(function Home({ desk }: Props) {
  const [rank, setRank] = useState<Rate>('downMbps')
  const { data, demo, read } = desk
  const n = data.network
  const connected = n.gateway && !data.problem && !read
  const link = n.linkMbps
    ? n.linkMbps >= 1000
      ? n.linkMbps / 1000 + ' Gbps'
      : n.linkMbps + ' Mbps'
    : '未报告'
  const active = data.devices.some((d) => desk.mux(d, rank) != null)
  const list = data.devices
    .slice()
    .sort((a, b) => (active ? (desk.mux(b, rank) ?? -1) - (desk.mux(a, rank) ?? -1) : b.last - a.last))
    .slice(0, 5)
  return (
    <>
      <div className="heroPair">
        <Traffic desk={desk} />
        <div className="card gate">
          <div className="line">
            <h2>网关信息</h2>
            {demo ? (
              <button className="link" data-jump="topology" onClick={() => desk.navigate('topology')}>
                查看拓扑 <Icon name="arrow" />
              </button>
            ) : (
              n.gateway && (
                <a target="_blank" href="http://192.168.31.1/" rel="noopener noreferrer">
                  路由器后台 <Icon name="external" />
                </a>
              )
            )}
          </div>
          <div className="artWrap">
            <GatewayArt />
          </div>
          <div className="gateNote">
            <div>
              <h3>{demo ? '实验室网关' : !n.gateway ? '当前网关' : data.access?.site || '局域网网关'}</h3>
              <p>{n.gateway || '未连接目标网关'}</p>
            </div>
            <span className={'status ' + (connected ? 'online' : 'unknown')}>
              {read ? '历史记录' : connected ? '已连接' : '未连接'}
            </span>
          </div>
          <div className="gateData">
            <span>
              <Icon name="wire" />
              {n.name || '—'}
            </span>
            <span>{link}</span>
          </div>
        </div>
      </div>
      <Stats desk={desk} />
      <div className="homeColumns">
        <section className="card shortList">
          <div className="tools">
            <h2>{active ? '终端带宽排行' : '最近记录的设备'}</h2>
            <button className="link" data-jump="devices" onClick={() => desk.navigate('devices')}>
              全部设备
              <Icon name="right" />
            </button>
          </div>
          <div className="smallDevice tableHeader">
            <span>设备名称</span>
            <span className="homeCol">连接记录</span>
            <span className="sparkCol">{active ? '近期趋势' : '归属'}</span>
            {active ? (
              <button
                className="rankBtn"
                data-action="rank"
                onClick={() => setRank(rank === 'downMbps' ? 'upMbps' : 'downMbps')}
              >
                {rank === 'downMbps' ? '下载' : '上传'} Mbps <Icon name="swap" />
              </button>
            ) : (
              <span>记录时间</span>
            )}
            <span />
          </div>
          {list.length ? (
            list.map((d) => (
              <button
                key={d.mac}
                className="smallDevice"
                data-action="look"
                data-key={d.mac}
                onClick={() => desk.edit(d)}
              >
                <DeviceTitle device={d} />
                <div className="homeCol">
                  <Status desk={desk} device={d} />
                </div>
                <div className="sparkCol">
                  {active ? <Spark samples={desk.client(d)?.samples} rate={rank} /> : d.owner || '未指定'}
                </div>
                <div className="unitCol">{active ? speedText(desk.mux(d, rank)) : age(d.last)}</div>
                <Icon name="right" />
              </button>
            ))
          ) : (
            <Empty>暂无设备记录</Empty>
          )}
          {!active && !read && !demo && (
            <div className="foot">
              <span>接入终端快照后可查看设备速率。</span>
              <Button name="join" css="link" onClick={() => desk.show({ id: 'join' })}>
                接入路由器
              </Button>
            </div>
          )}
        </section>
        <section className="card quickLog">
          <div className="tools">
            <h2>近期动态</h2>
            <button className="link" data-jump="events" onClick={() => desk.navigate('events')}>
              全部事件
              <Icon name="right" />
            </button>
          </div>
          <Timeline entries={(data.events || []).slice(0, 4)} short />
        </section>
      </div>
    </>
  )
})
