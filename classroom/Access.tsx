import { useEffect, useState, useRef } from 'react'
import { ShieldCheck, LockKeyhole, Download, RefreshCw, FileClock, Check, Minus } from 'lucide-react'
import { queryLocal } from './queryLocal'
import './access.css'
const roles = {
  local: '个人工作台',
  viewer: '只读成员',
  developer: '开发成员',
  operator: '运维成员',
  auditor: '审计员',
  admin: '管理员',
}
const grants = {
  'api.send': '发送接口请求',
  'data.read': '查询数据库',
  'data.edit': '编辑 SQLite',
  'git.read': '浏览本地仓库',
  'git.write': '暂存与提交',
  'git.remote': '远程同步',
  'dock.read': '查看容器',
  'dock.control': '管理容器',
  'shell.connect': 'SSH 与 SFTP',
  'ops.read': '查询运维服务',
  'team.read': '读取团队组合',
  'team.publish': '发布团队组合',
  'audit.read': '查看持久审计',
}
const actions = {
  ...grants,
  'data.connect': '连接数据库',
  'data.schema': '数据库结构',
  'data.query': '执行只读查询',
  'data.plan': '查询计划',
  'data.import-preview': '预览导入',
  'data.import-commit': '导入新表',
  'data.rows': '读取可编辑数据',
  'data.preview': '预览事务',
  'data.commit': '提交事务',
  'shell.connect': 'SSH 会话通道',
  'shell.upload': '上传文件',
  'shell.download': '下载文件',
  'git.stage': '暂存变更',
  'git.prepare': '预览本地变更',
  'git.local': '本地提交或分支',
  'git.remote-preview': '预览远程同步',
  'git.remote-apply': '执行远程同步',
  'dock.compose-preview': '预览 Compose 操作',
  'dock.compose-apply': '执行 Compose 操作',
  'ops.cache': 'Redis 查询',
  'ops.queue': '队列查询',
  'ops.kube': 'Kubernetes 查询',
  'ops.loki': 'Loki 查询',
  'team.list': '团队组合列表',
}
type Entry = {
  id: string
  at: number
  actor: string
  role: string
  action: string
  status: number
  ms: number
}
type Snapshot = {
  managed: boolean
  enabled: boolean
  actor: string
  role: string
  grants: string[]
  day: string
  items: Entry[]
  next: number
  skipped: number
}
const dayUTC = () => new Date().toISOString().slice(0, 10)
export default function Access() {
  const [day, date] = useState(dayUTC)
  const [data, set] = useState<Snapshot>(null)
  const [error, fail] = useState('')
  const [busy, load] = useState(false)
  const [filter, choose] = useState('all')
  const [text, search] = useState('')
  const [offsets, page] = useState<number[]>([0])
  const task = useRef<AbortController>(null)
  async function read(target = day, history = [0]) {
    task.current?.abort()
    const ctrl = new AbortController()
    task.current = ctrl
    fail('')
    load(true)
    try {
      const result = await queryLocal<Snapshot>(
        'access',
        { day: target, before: history.at(-1) },
        ctrl.signal,
      )
      if (ctrl.signal.aborted) return
      set(result)
      date(result.day)
      page(history)
    } catch (e) {
      if (!ctrl.signal.aborted) {
        set(null)
        fail(e.message)
      }
    } finally {
      if (!ctrl.signal.aborted) load(false)
    }
  }
  useEffect(() => {
    void read()
    return () => task.current?.abort()
  }, [])
  const rows = (data?.items || []).filter((e) => {
    const matches = (e.actor + ' ' + e.action + ' ' + actions[e.action] + ' ' + e.id + ' ' + e.status)
      .toLowerCase()
      .includes(text.trim().toLowerCase())
    return (
      matches &&
      (filter === 'all' ||
        (filter === 'errors'
          ? e.status >= 400
          : filter === 'start'
            ? e.status === 0
            : e.status > 0 && e.status < 400))
    )
  })
  function download() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(
      new Blob([rows.map((e) => JSON.stringify(e) + '\n').join('')], { type: 'application/x-ndjson' }),
    )
    a.download = 'MoDesk-audit-' + data.day + '-' + offsets.length + '.jsonl'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1500)
  }
  if (!data)
    return (
      <section className="ops-card ops-form">
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button className="md-light" onClick={() => read()}>
              重新读取
            </button>
          </>
        ) : (
          <p>正在读取本机权限…</p>
        )}
      </section>
    )
  const visible = data.grants.includes('audit.read')
  return (
    <div className="ops-layout access-layout">
      <section className="ops-card ops-form">
        <div className="access-member">
          <span>
            <ShieldCheck size={23} />
          </span>
          <div>
            <h3>{data.managed ? data.actor : '本机用户'}</h3>
            <p>
              {roles[data.role]} · {data.managed ? '系统账号映射' : '未启用团队策略'}
            </p>
          </div>
        </div>
        <div className="access-grants">
          {Object.entries(grants).map(([key, label]) => {
            const enabled = data.grants.includes(key)
            return (
              <div key={key} data-on={enabled}>
                {enabled ? <Check size={14} /> : <Minus size={14} />}
                <span className="access-sr">{enabled ? '允许' : '未授权'}</span>
                {label}
              </div>
            )
          })}
        </div>
        <p>勾选项表示角色允许的范围。写入、远程同步和发布仍需开启对应的服务开关，并由操作者确认。</p>
        <details>
          <summary>管理团队策略</summary>
          <p>
            启动前指定 MODESK_POLICY_FILE 和
            MODESK_AUDIT_DIR。策略按系统账号分配，修改后重启整个工作台。个人使用可单独开启审计。
          </p>
        </details>
      </section>
      <section className="ops-card ops-form" aria-busy={busy}>
        <div className="ops-flex">
          <h3>
            持久审计<small>{data.enabled ? '已启用' : '未启用'}</small>
          </h3>
          <button className="md-light" disabled={busy} onClick={() => read()}>
            <RefreshCw size={14} />
            刷新
          </button>
        </div>
        {!data.enabled || !visible ? (
          <div className="ops-empty">
            <LockKeyhole size={26} />
            <strong>{!data.enabled ? '仅保留会话操作记录' : '审计查看受限'}</strong>
            <p>
              {!data.enabled
                ? '使用 MODESK_AUDIT_DIR 指定已有的专用目录，重启后即可记录受管操作。可在「操作记录」查看当前会话。'
                : '角色允许执行的受管操作会记录在审计目录，只有管理员和审计员可以查看。'}
            </p>
          </div>
        ) : (
          <>
            <div className="access-filters">
              <label>
                日期 · UTC
                <input
                  type="date"
                  value={day}
                  disabled={busy}
                  onChange={(e) => {
                    if (e.target.value) void read(e.target.value)
                  }}
                />
              </label>
              <label>
                本页筛选
                <input
                  type="search"
                  placeholder="成员、操作、编号"
                  value={text}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              <label>
                状态
                <select value={filter} onChange={(e) => choose(e.target.value)}>
                  <option value="all">全部</option>
                  <option value="start">开始</option>
                  <option value="ok">完成</option>
                  <option value="errors">失败或拒绝</option>
                </select>
              </label>
            </div>
            <p>同一操作的开始和结果共用编号。每页最多 200 条，按写入时间倒序显示。仅记录元数据。</p>
            <div className="ops-flex">
              <strong>匹配 {rows.length} 条</strong>
              <button disabled={busy || !rows.length} className="md-light" onClick={download}>
                <Download size={14} />
                导出本页 JSONL
              </button>
            </div>
            {data.skipped > 0 && <p role="alert">有 {data.skipped} 行记录不完整，已跳过。请检查日志文件。</p>}
            <div className="access-scroll" tabIndex={0} aria-label="审计明细">
              {rows.length === 0 ? (
                <div className="ops-empty">
                  <FileClock size={22} />
                  <p>当前日期和筛选条件下暂无记录。</p>
                </div>
              ) : (
                rows.map((e, i) => (
                  <div key={e.id + i} className="access-entry">
                    <time>{new Date(e.at).toISOString().slice(11, 19)}</time>
                    <div>
                      <b>{actions[e.action]}</b>
                      <small>
                        {e.actor} · {roles[e.role]}
                      </small>
                    </div>
                    <span className={e.status >= 400 ? 'ops-alarm' : 'access-state'}>
                      {e.status === 0
                        ? '开始'
                        : e.status === 403
                          ? '拒绝'
                          : e.status >= 400
                            ? '失败'
                            : '完成'}{' '}
                      {e.status || ''}
                      <small>{e.status ? e.ms + ' ms' : '—'}</small>
                    </span>
                    <code title={e.id}>#{e.id.slice(0, 8)}</code>
                  </div>
                ))
              )}
            </div>
            <div className="ops-flex">
              <button
                className="md-light"
                disabled={busy || offsets.length === 1}
                onClick={() => read(day, offsets.slice(0, -1))}
              >
                上一页
              </button>
              <small>第 {offsets.length} 页</small>
              <button
                disabled={busy || !data.next}
                className="md-light"
                onClick={() => read(day, [...offsets, data.next])}
              >
                下一页
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
