import { useState, useRef } from 'react'
import { observer } from 'mobx-react-lite'
import type { Props } from './store'
import { Button } from './components'
import { kind, speedText } from './format'
import { parseReadings } from './import'
import type { Dialog, Device } from './types'

const router = (
  <a href="http://192.168.31.1/" target="_blank" rel="noopener noreferrer">
    小米路由器后台 ↗
  </a>
)

export const ImportDevices = observer(function ImportDevices({ desk }: Props) {
  const [raw, setRaw] = useState('')
  const [preview, setPreview] = useState<Device[] | null>(null)
  const added = preview?.filter((row) => !desk.devices.some((d) => d.mac === row.mac)).length
  function change(value: string) {
    setRaw(value)
    setPreview(null)
    desk.clearError()
  }
  function pick(file?: File) {
    if (!file) return
    change('')
    void desk.run(async () => {
      if (file.size > 262144) throw Error('文件不能超过 256 KiB')
      setRaw(await file.text())
    })
  }
  function submit() {
    const active = desk.modal
    void desk.run(async () => {
      if (!preview) {
        setPreview(await desk.api<Device[]>('preview', { raw }))
        return
      }
      const result = await desk.api<{ total: number; added: number }>('import', { raw })
      if (desk.modal === active) {
        desk.close()
        desk.resetFilters()
      }
      await desk.sync()
      desk.notice(`已合并 ${result.total} 条记录，新增 ${result.added} 台`)
    })
  }
  return (
    <>
      <p>
        登录 {router}
        ，在终端设备页面选中设备列表并复制到下方。只粘贴设备行，请勿粘贴密码、会话链接或完整网页源码。
      </p>
      <label>
        设备列表
        <textarea
          id="raw"
          rows={5}
          disabled={desk.busy}
          value={raw}
          onChange={(e) => change(e.target.value)}
          placeholder={'名称,MAC,IP,归属人,分组,备注\n会议室电视,02:00:00:00:10:01,192.168.31.30,行政,办公,'}
        />
      </label>
      <label>
        或选择 UTF-8 文件
        <input
          type="file"
          accept=".csv,.tsv,.txt"
          id="file"
          disabled={desk.busy}
          onChange={(e) => pick(e.target.files?.[0])}
        />
      </label>
      <small>每条需有 MAC 地址。支持 192.168.31.2–254 或留空。最多 512 台，文件上限 256 KiB。</small>
      <div id="preview">
        {preview && (
          <>
            <div className="tip">
              识别 {preview.length} 台，新增 {added} 台。按 MAC 合并，只补充空白资料。请核对名称、地址和归属。
            </div>
            <div className="preview">
              {preview.map((d) => (
                <div key={d.mac}>
                  {d.name || '未命名'} · {d.mac} · {d.ip || '—'} {d.owner} {d.group} {d.note}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      <div className="rowActions">
        <Button name="close" onClick={desk.close}>
          取消
        </Button>
        <button className="primary" id="submitImport" disabled={desk.busy} onClick={submit}>
          {preview ? `确认导入 ${preview.length} 台` : '预览清单'}
        </button>
      </div>
    </>
  )
})

export const Join = observer(function Join({ desk }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null)
  function header() {
    if (!ref.current) return
    ref.current.value = '名称\tMAC\tIP\t节点\t连接\t在线\t下载Mbps\t上传Mbps\n'
    ref.current.focus()
  }
  function review() {
    void desk.run(async () =>
      desk.preview({ source: 'manual', rows: parseReadings(ref.current?.value || '') }),
    )
  }
  return (
    <>
      <p>在同一个 Chrome 或 Edge 窗口中打开本机工作台与 {router}。扩展只读取可见表格，不需要提供密码。</p>
      <div className="detail">
        <h3>浏览器扩展同步</h3>
        <p>
          先确认工作台端口是 4314 或
          14314。从本机交付目录加载「extension」文件夹，刷新本页。点开启接收，再在已登录的终端列表页点击扩展。第一次须预览确认，之后可选择自动合并。
        </p>
        {desk.receivingUntil ? (
          <Button name="stopReceive" icon="close" onClick={desk.stopReceiving}>
            停止接收
          </Button>
        ) : (
          <Button name="allow" icon="wifi" css="primary" onClick={desk.listenRouter}>
            开启接收 30 分钟
          </Button>
        )}
      </div>
      <h3>手动录入快照</h3>
      <p>
        支持从表格粘贴带表头的数据，或粘贴 JSON 数组。仅 MAC 必填。速率用
        Mbps，未报告的值留空。简易清单可用「导入设备」。
      </p>
      <label>
        制表符分隔的快照
        <textarea
          ref={ref}
          rows={4}
          id="telemetry"
          disabled={desk.busy}
          placeholder="粘贴终端快照，不要粘贴密码或会话信息"
        />
      </label>
      <small>
        可使用以下列名。名称、MAC、IP、节点、连接、在线、下载Mbps、上传Mbps。连接可填有线、无线、2.4G、5G、6G。
      </small>
      <div className="rowActions">
        <Button name="header" disabled={desk.busy} css="link" onClick={header}>
          填入表头
        </Button>
        <Button name="review" icon="enter" css="primary" disabled={desk.busy} onClick={review}>
          预览快照
        </Button>
      </div>
    </>
  )
})

export const Preview = observer(function Preview({
  desk,
  dialog,
}: Props & { dialog: Extract<Dialog, { id: 'preview' }> }) {
  const [keep, setKeep] = useState(false)
  const v = dialog.preview
  return (
    <>
      <p>
        共 {v.total} 台，新增 {v.added} 台。只合并本次明确上报的字段，已有备注和归属会保留。
      </p>
      <div className="preview">
        {v.rows.map((r) => (
          <div key={r.mac}>
            <strong>{r.name || '未命名'}</strong>　{r.mac}　{r.ip}
            <br />
            {r.node || '节点未知'} · {kind(r.link)} ·{' '}
            {r.online === true ? '在线' : r.online === false ? '离线' : '状态未知'} · ↓{' '}
            {speedText(r.downMbps)} / ↑ {speedText(r.upMbps)} Mbps
          </div>
        ))}
      </div>
      {dialog.input.source === 'browser' && (
        <label className="checkline">
          <input id="ongoing" type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          本次接收期间自动合并后续快照
        </label>
      )}
      <div className="rowActions">
        <Button name="close" onClick={desk.close}>
          取消
        </Button>
        <button
          id="commitSnap"
          className="primary"
          disabled={desk.busy}
          onClick={() => desk.run(() => desk.commit(dialog, keep))}
        >
          确认同步 {v.total} 台
        </button>
      </div>
    </>
  )
})

export const Profiles = observer(function Profiles({ desk }: Props) {
  const [label, setLabel] = useState('')
  function change(name: string, create = false) {
    const active = desk.modal
    void desk.run(async () => {
      desk.endReceiving()
      await desk.api('site', { name, create })
      if (desk.modal === active) desk.close()
      await desk.sync()
    })
  }
  const { access } = desk.data
  return (
    <>
      <p>按网关分别保存资料。每次只读取当前连接的物理网络，其他工作区可查看上次保存的台账。</p>
      {access?.sites?.map((site) => (
        <div className="profile" key={site.name}>
          <div>
            <strong>{site.name || '默认网络'}</strong>
            <small>
              {' '}
              {site.count} 台 · {site.pending} 台待确认
            </small>
          </div>
          {site.name === access.site ? (
            <span className="chip">当前</span>
          ) : (
            <button
              className="minor"
              disabled={desk.busy}
              data-action="useSite"
              data-label={site.name}
              onClick={() => change(site.name)}
            >
              查看
            </button>
          )}
        </div>
      ))}
      {desk.read ? (
        <p>当前为只读观察模式。</p>
      ) : (
        <>
          <h3>绑定另一台路由器</h3>
          <p>连接到另一台网关同为 192.168.31.1 的授权路由器后，可按其物理地址建立独立工作区。</p>
          <label>
            工作区名称
            <input
              id="siteName"
              maxLength={24}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="例如 办公室"
            />
          </label>
          <div className="rowActions">
            <Button
              name="createSite"
              disabled={desk.busy}
              css="primary"
              icon="add"
              onClick={() => change(label, true)}
            >
              识别并绑定
            </Button>
          </div>
        </>
      )}
    </>
  )
})
