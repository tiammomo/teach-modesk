import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Button } from './components'
import { DirectionPair } from './Topology'
import { kind, label, speedText, statusNames, time } from './format'
import type { Props } from './store'
import type { Device } from './types'

type DeviceProps = Props & { device: Device }

const RecordPanel = observer(function RecordPanel({ desk, device }: DeviceProps) {
  const client = desk.client(device)
  if (!client) return null
  const samples = (client.samples || []).slice(-12).reverse()
  return (
    <details className="record">
      <summary>
        {client.node || '节点未知'} · {kind(client.link)} · {desk.reported(client)}
      </summary>
      <p>最近快照 {time(client.at)} · 速率单位 Mbps</p>
      {samples.length ? (
        <table>
          <thead>
            <tr>
              <th>采样时间</th>
              <th>下载</th>
              <th>上传</th>
            </tr>
          </thead>
          <tbody>
            {samples.map((s, i) => (
              <tr key={i}>
                <td>{time(s.at, false)}</td>
                <td>{speedText(s.downMbps)}</td>
                <td>{speedText(s.upMbps)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        '暂无速率样本'
      )}
    </details>
  )
})

export const EditDevice = observer(function EditDevice({ desk, device: d }: DeviceProps) {
  if (desk.read)
    return (
      <>
        <div className="detail">
          {label(d)} · {d.mac}
          <p>
            {d.ip || '未记录 IP'} · {d.owner || '未指定'} · {d.group || '未分组'}
          </p>
          <p>{d.note}</p>
        </div>
        <RecordPanel desk={desk} device={d} />
        <p>观察模式保留历史读数，不更新真实网络。</p>
      </>
    )
  const choices = new Set(['办公', '个人', '智能家居', '访客', ...desk.groups.filter((g) => g !== '未分组')])
  function save(form: HTMLFormElement) {
    const fields = new FormData(form)
    const active = desk.modal
    void desk.run(async () => {
      await desk.api('edit', {
        mac: d.mac,
        ...Object.fromEntries(fields),
        known: d.status === 'self' || fields.has('known'),
      })
      if (desk.modal === active) desk.close()
      await desk.sync()
      desk.notice('设备资料已保存')
    })
  }
  return (
    <>
      <div className="detail">
        {d.ip || '未记录 IP'}　·　{d.mac}
        <p>
          {statusNames[d.status]}　·　首次记录 {time(d.first)}
        </p>
        {d.imported ? <p>最近导入 {time(d.imported)}</p> : null}
      </div>
      {desk.client(d) && <DirectionPair desk={desk} device={d} />}
      <RecordPanel desk={desk} device={d} />
      <form
        id="edit"
        onSubmit={(e) => {
          e.preventDefault()
          save(e.currentTarget)
        }}
      >
        <label>
          设备名称
          <input name="name" defaultValue={d.name} placeholder="例如，书房的打印机" maxLength={80} />
        </label>
        <div className="two">
          <label>
            归属人
            <input name="owner" defaultValue={d.owner} maxLength={48} placeholder="姓名或部门" />
          </label>
          <label>
            分组
            <input
              name="group"
              defaultValue={d.group}
              list="suggest"
              maxLength={48}
              placeholder="选择或输入"
            />
            <datalist id="suggest">
              {[...choices].map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </label>
        </div>
        <label>
          备注
          <textarea name="note" rows={3} maxLength={300} defaultValue={d.note} />
        </label>
        <label className="checkline">
          <input type="checkbox" name="known" defaultChecked={d.known} disabled={d.status === 'self'} />
          已确认设备归属
        </label>
        <p>确认标签只保存在本机，不会修改上网权限。</p>
        <div className="rowActions">
          {d.status !== 'self' && (
            <Button
              name="askRemove"
              css="danger"
              disabled={desk.busy}
              onClick={() => desk.show({ id: 'remove', device: d })}
            >
              移除记录
            </Button>
          )}
          <Button name="close" onClick={desk.close}>
            取消
          </Button>
          <button disabled={desk.busy} className="primary">
            保存修改
          </button>
        </div>
      </form>
    </>
  )
})

export const RemoveDevice = observer(function RemoveDevice({ desk, device }: DeviceProps) {
  function remove() {
    const active = desk.modal
    void desk.run(async () => {
      await desk.api('remove', { mac: device.mac })
      if (desk.modal === active) desk.close()
      await desk.sync()
      desk.notice('已移除记录')
    })
  }
  return (
    <>
      <p>{label(device)} 的本地资料将被移除。设备仍能上网，若它留在本机缓存中，下次读取时可能再次出现。</p>
      <div className="rowActions">
        <Button name="close" onClick={desk.close}>
          取消
        </Button>
        <Button name="remove" css="primary" disabled={desk.busy} onClick={remove}>
          确认移除
        </Button>
      </div>
    </>
  )
})

export const BulkEdit = observer(function BulkEdit({ desk }: Props) {
  const [enabled, setEnabled] = useState<Record<string, boolean>>({})
  const [keys] = useState(() => [...desk.selected])
  function apply(form: HTMLFormElement) {
    const active = desk.modal
    const fields = new FormData(form)
    const payload: Record<string, unknown> = { macs: keys }
    for (const key of ['owner', 'group']) if (fields.has(key)) payload[key] = String(fields.get(key)).trim()
    if (fields.get('known')) payload.known = fields.get('known') === 'y'
    void desk.run(async () => {
      if (Object.keys(payload).length === 1) throw Error('请先选择至少一项修改')
      const result = await desk.api<{ changed: number }>('bulk', payload)
      if (desk.modal === active) {
        desk.clearSelection()
        desk.close()
      }
      await desk.sync()
      desk.notice(`已更新 ${result.changed} 台设备`)
    })
  }
  return (
    <>
      <p>将修改选中的 {keys.length} 台设备。只有勾选的字段会更改，勾选后留空可清除原值。</p>
      <form
        id="multi"
        onSubmit={(e) => {
          e.preventDefault()
          apply(e.currentTarget)
        }}
      >
        {[
          ['owner', '归属人'],
          ['group', '分组'],
        ].map(([k, t]) => (
          <div key={k}>
            <label className="checkline">
              <input
                type="checkbox"
                name={k + 'On'}
                checked={!!enabled[k]}
                onChange={(e) => {
                  const target = e.currentTarget
                  setEnabled({ ...enabled, [k]: target.checked })
                  if (target.checked)
                    requestAnimationFrame(() =>
                      target.form?.querySelector<HTMLInputElement>('[name="' + k + '"]')?.focus(),
                    )
                }}
              />
              修改{t}
            </label>
            <input
              disabled={!enabled[k]}
              name={k}
              aria-label={'新' + t}
              maxLength={48}
              placeholder={'输入' + t}
            />
          </div>
        ))}
        <label>
          确认状态
          <select name="known">
            <option value="">保持不变</option>
            <option value="y">已确认</option>
            <option value="n">待确认（本机除外）</option>
          </select>
        </label>
        <div className="rowActions">
          <Button name="close" onClick={desk.close}>
            取消
          </Button>
          <button disabled={desk.busy} className="primary">
            应用更改
          </button>
        </div>
      </form>
    </>
  )
})
