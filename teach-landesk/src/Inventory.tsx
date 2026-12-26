import { observer } from 'mobx-react-lite'
import { useState } from 'react'
import { pageSize, type Props } from './store'
import { Button, Icon, Pager, DeviceTitle, Empty, Timeline } from './components'
import { kind, label, time, logKinds, nowSeconds, statusNames } from './format'
import { exportList } from './export'

export const Inventory = observer(function Inventory({ desk }: Props) {
  const { inventory: list, selected, read, page, devices, pending, filter } = desk
  const rows = list.slice(page * pageSize, (page + 1) * pageSize)
  const all = rows.every((d) => selected.has(d.mac))
  const action = read ? '查看' : '管理'
  const columns = [
    ['name', '设备名称'],
    ['ip', '网络地址'],
    ['owner', '归属与分组'],
    ['status', '连接记录'],
    ['last', '最近记录'],
  ] as const
  const filters = [
    ['all', '全部设备', devices.length],
    ['pending', '待确认', pending],
    ['known', '已确认', devices.length - pending],
  ] as const
  return (
    <>
      <div id="inventorySummary" />
      <div className="card panel">
        <div className="tools">
          <div className="filters" id="filters">
            {filters.map(([id, title, n]) => (
              <button
                key={id}
                data-filter={id}
                className={filter === id ? 'active' : ''}
                aria-pressed={filter === id}
                onClick={() => desk.changeFilter('filter', id)}
              >
                {title} <b>{n}</b>
              </button>
            ))}
          </div>
          <div className="controls">
            <label className="search" id="searchBox">
              <Icon name="search" />
              <input
                id="search"
                type="search"
                placeholder="搜索名称、IP、归属人"
                aria-label="搜索设备"
                value={desk.query}
                onChange={(e) => desk.changeFilter('query', e.target.value)}
              />
            </label>
            <select
              id="group"
              aria-label="分组筛选"
              value={desk.group}
              onChange={(e) => desk.changeFilter('group', e.target.value)}
            >
              <option value="">全部分组</option>
              {desk.groups.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
            <select
              id="connection"
              aria-label="连接状态"
              value={desk.connection}
              onChange={(e) => desk.changeFilter('connection', e.target.value)}
            >
              <option value="">全部状态</option>
              <option value="online">报告在线</option>
              <option value="offline">报告离线</option>
              <option value="unknown">状态未知</option>
            </select>
          </div>
        </div>
        <div id="selection" hidden={read || !selected.size}>
          <b>已选 {selected.size} 台</b>
          <div>
            <Button name="bulk" icon="edit" css="primary" onClick={() => desk.show({ id: 'bulk' })}>
              批量编辑
            </Button>
            <Button
              name="selectedCSV"
              icon="enter"
              onClick={() =>
                exportList(
                  devices.filter((d) => selected.has(d.mac)),
                  desk.demo,
                )
              }
            >
              导出所选
            </Button>
            <Button name="unselect" css="link" onClick={desk.clearSelection}>
              清空
            </Button>
          </div>
        </div>
        <div id="rows">
          {list.length ? (
            <table className="inventory">
              <thead>
                <tr>
                  <th>
                    {!read && (
                      <input
                        type="checkbox"
                        aria-label="选择本页"
                        id="allOnPage"
                        checked={all}
                        ref={(el) => {
                          if (el) el.indeterminate = !all && rows.some((d) => selected.has(d.mac))
                        }}
                        onChange={(e) => desk.selection(rows, e.target.checked)}
                      />
                    )}
                  </th>
                  {columns.map(([id, title]) => (
                    <th
                      key={id}
                      aria-sort={desk.sort !== id ? 'none' : desk.desc ? 'descending' : 'ascending'}
                    >
                      <button data-action="sort" data-value={id} onClick={() => desk.changeSort(id)}>
                        {title}
                        <Icon name={desk.sort === id ? (desk.desc ? 'down' : 'up') : 'sort'} />
                      </button>
                    </th>
                  ))}
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => {
                  const c = desk.client(d)
                  return (
                    <tr
                      key={d.mac}
                      data-mac={d.mac}
                      className={selected.has(d.mac) ? 'selected' : ''}
                      onClick={() => desk.edit(d)}
                    >
                      <td>
                        {!read && (
                          <input
                            className="pick"
                            aria-label={'选择 ' + label(d)}
                            type="checkbox"
                            checked={selected.has(d.mac)}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => desk.selection([d], e.target.checked)}
                          />
                        )}
                      </td>
                      <td>
                        <DeviceTitle device={d} sub={d.known ? '已确认' : '待确认'} />
                      </td>
                      <td>
                        <span className="addr">{d.ip || '—'}</span>
                        <small className="addr">{d.mac}</small>
                      </td>
                      <td>
                        {d.owner || '未指定'}
                        <small>{d.group || '未分组'}</small>
                      </td>
                      <td>
                        {c ? (
                          <>
                            <span
                              className={'chip ' + (desk.active(c) && c.online === true ? '' : 'neutral')}
                            >
                              {desk.reported(c)}
                            </span>
                            <small>
                              {c.node || kind(c.link)} · {time(c.at, false)}
                            </small>
                          </>
                        ) : (
                          <>
                            <span
                              className={'chip ' + (['stale', 'record'].includes(d.status) ? 'neutral' : '')}
                            >
                              {statusNames[d.status]}
                            </span>
                            <small>
                              {d.imported ? '已导入清单' : d.status === 'self' ? '本地网卡' : '邻居缓存'}
                            </small>
                          </>
                        )}
                      </td>
                      <td>{time(d.last)}</td>
                      <td>
                        <button aria-label={action + ' ' + label(d)} className="link">
                          {action}
                          <Icon name="right" />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          ) : (
            <>
              <Empty>{devices.length ? '未找到匹配的设备' : '尚无设备记录'}</Empty>
              {!!devices.length && (
                <div style={{ textAlign: 'center' }}>
                  <Button name="clear" css="link" onClick={desk.resetFilters}>
                    重置筛选
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
        <div className="foot">
          <span id="explain">
            共 {list.length} 台 · {desk.demo ? '合成数据' : '缓存记录不代表在线'}
          </span>
          <div id="pager">
            <Pager prefix="page" page={page} total={list.length} onChange={desk.setPage} />
          </div>
          <button className="link" id="export" hidden={read} onClick={() => exportList(list, desk.demo)}>
            <Icon name="enter" />
            导出清单
          </button>
        </div>
      </div>
    </>
  )
})

export const Events = observer(function Events({ desk }: Props) {
  const [query, setQuery] = useState('')
  const [period, setPeriod] = useState(0)
  const [filter, setFilter] = useState('all')
  const [size, setSize] = useState(30)
  const term = query.toLowerCase().trim()
  const list = (desk.data.events || []).filter(
    (e) =>
      (filter === 'all' || filter === e.kind) &&
      (!period || nowSeconds() - e.at <= period) &&
      [e.text, logKinds[e.kind]].join(' ').toLowerCase().includes(term),
  )
  return (
    <div className="card panel">
      <div className="tools">
        <label className="search" id="logLabel">
          <Icon name="search" />
          <input
            id="logQuery"
            aria-label="搜索事件"
            type="search"
            placeholder="搜索事件内容"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setSize(30)
            }}
          />
        </label>
        <select
          id="logPeriod"
          aria-label="事件时间范围"
          value={period}
          onChange={(e) => {
            setPeriod(+e.target.value)
            setSize(30)
          }}
        >
          <option value="0">全部时间</option>
          <option value="3600">最近一小时</option>
          <option value="86400">最近一天</option>
          <option value="604800">最近七天</option>
        </select>
      </div>
      <div id="logs">
        <div className="filters">
          {Object.entries(logKinds).map(([k, v]) => (
            <button
              key={k}
              className={filter === k ? 'active' : ''}
              data-event={k}
              aria-pressed={filter === k}
              onClick={() => {
                setFilter(k)
                setSize(30)
              }}
            >
              {v}
            </button>
          ))}
        </div>
        <Timeline entries={list.slice(0, size)} />
        <div className="foot">
          共 {list.length} 条
          {list.length > size && (
            <Button name="moreLogs" css="link" onClick={() => setSize(size + 30)}>
              加载更多
            </Button>
          )}
        </div>
      </div>
    </div>
  )
})
