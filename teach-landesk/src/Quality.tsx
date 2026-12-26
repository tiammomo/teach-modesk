import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { Props } from './store'
import type { Result } from './types'
import { time } from './format'
import { Empty, Icon } from './components'

function SampleBars({ result, base }: { result?: Result; base?: Result }) {
  const samples = result?.samples || []
  if (!samples.length) return <div className="noTrial">{result?.error || '等待采样'}</div>
  const max = Math.max(...samples, base?.avg || 0, 1)
  const y = 60 - ((base?.avg || 0) * 51) / max
  const step = 280 / samples.length
  return (
    <svg
      className="sampleBars"
      role="img"
      aria-label="逐次延迟，红色为未响应"
      viewBox="0 0 280 64"
      preserveAspectRatio="none"
    >
      {samples.map((v, i) => {
        const h = v < 0 ? 4 : Math.max(3, (v * 51) / max)
        return (
          <rect
            key={i}
            x={(i + 0.16) * step}
            y={60 - h}
            height={h}
            width={step * 0.68}
            rx="3"
            className={v < 0 ? 'loss' : ''}
          >
            <title>{`第 ${i + 1} 次 · ${v < 0 ? '无响应' : v + ' ms'}`}</title>
          </rect>
        )
      })}
      {!!base?.received && (
        <path d={`M0 ${y}H280`} stroke="currentColor" strokeWidth="1.6" strokeDasharray="4 4" />
      )}
    </svg>
  )
}
function ResultCard({
  title,
  target,
  result: r,
  base: b,
}: {
  title: string
  target: string
  result?: Result
  base?: Result
}) {
  const diff = r?.received && b?.received ? +(r.avg - b.avg).toFixed(1) : null
  const times = r?.samples?.filter((v) => v >= 0).sort((a, b) => a - b) || []
  const p95 = times[Math.ceil(times.length * 0.95) - 1]
  return (
    <section className="card result">
      <div className="line">
        <h2>{title}</h2>
        <small>{r?.target || target}</small>
      </div>
      <div className="resultValue">
        <b>{r?.received ? r.avg.toFixed(1) : '—'}</b> ms{' '}
        {diff != null && (
          <span className={'delta ' + (diff > 0 ? 'rise' : diff < 0 ? 'fall' : '')}>
            {diff > 0 ? '+' : ''}
            {diff.toFixed(1)} ms
          </span>
        )}
      </div>
      <SampleBars result={r} base={b} />
      <div className="resultStats">
        <span>
          响应<b>{r ? `${r.received}/${r.sent}` : '—'}</b>
        </span>
        <span>
          P95<b>{p95 != null ? p95 + ' ms' : '—'}</b>
        </span>
        <span>
          峰值<b>{r?.received ? r.max + ' ms' : '—'}</b>
        </span>
      </div>
      {r?.error && !!r.samples?.length && <p>{r.error}</p>}
    </section>
  )
}
export const Quality = observer(function Quality({ desk }: Props) {
  const { data, demo } = desk
  const tests = data.tests || [],
    n = data.network
  const [focus, setFocus] = useState(0)
  const [compare, setCompare] = useState(tests.length > 1 ? 1 : -1)
  const main = tests[focus],
    base = tests[compare]
  function choose(i: number) {
    if (compare === i) setCompare(focus)
    setFocus(i)
  }
  function baseline(i: number) {
    if (i === focus && compare >= 0) setFocus(compare)
    setCompare(i === focus && compare < 0 ? -1 : i)
  }
  const guide = data.testing
    ? '正在采集新样本，完成后将自动切换到本次结果。'
    : !main
      ? '先在空闲时测一次，然后在上传大文件时复测。对比两次的网关和公网延迟。'
      : main.results.some((r) => !r.received || r.error)
        ? '部分目标没有有效应答。目标可能限制 ICMP，请结合实际应用的连接情况判断。'
        : main.results[0].received < main.results[0].sent
          ? '网关有未响应样本。建议检查本机连接，换用网线复测，再与公网目标对比。'
          : main.results.some((r) => r.received < r.sent)
            ? '网关响应完整，部分公网请求未收到应答。请在不同时段重复检测，单次未响应不足以确定故障。'
            : '本轮三个目标均完整响应。如果只有两个公网目标的延迟一起升高，建议对比空闲与上传时段的结果，检查带宽占用和代理路径。'
  const options = tests.length ? (
    tests.map((t, i) => (
      <option key={i} value={i}>
        第 {tests.length - i} 次 · {time(t.at)}
      </option>
    ))
  ) : (
    <option value="0">暂无记录</option>
  )
  return (
    <>
      <div className="compareHead">
        <label>
          查看结果
          <select
            id="focusRun"
            disabled={tests.length < 2}
            value={focus}
            onChange={(e) => choose(+e.target.value)}
          >
            {options}
          </select>
        </label>
        <label>
          对比基准
          <select
            id="baseline"
            disabled={tests.length < 2}
            value={compare}
            onChange={(e) => baseline(+e.target.value)}
          >
            {options}
            <option value="-1">不对比</option>
          </select>
        </label>
        <small>柱高为单次延迟，虚线为基准均值</small>
      </div>
      <div className="qualityGrid">
        {['本地网关', '公网 A', '公网 B'].map((title, i) => (
          <ResultCard
            key={title}
            title={title}
            target={['192.168.31.1', '223.5.5.5', '1.1.1.1'][i]}
            result={main?.results[i]}
            base={base?.results[i]}
          />
        ))}
      </div>
      <section className="card summary">
        <span className="tile blue">
          <Icon name="pulse" />
        </span>
        <div>
          <h3>{data.testing ? '正在检测' : '诊断建议'}</h3>
          <p>{guide}</p>
          <p>
            {demo
              ? '离线示例采用合成样本。'
              : `仅向三个固定目标各发送 10 次 ping。${n.tunnel ? '检测到虚拟网卡 ' + n.tunnel + '，公网结果可能受代理影响。' : ''}`}
          </p>
          <p className="sysNote">
            网卡 {n.adapter || n.name || '—'}　·　本机 {n.ip || '—'}　·　累计错误 {n.errors ?? '—'}
            　·　累计丢弃 {n.discards ?? '—'}
          </p>
        </div>
      </section>
      <section className="card history">
        <div className="tools">
          <h2>检测历史</h2>
          <small>最近 {tests.length} 次</small>
        </div>
        {tests.length ? (
          <table>
            <thead>
              <tr>
                <th>检测时间</th>
                <th>网关均值</th>
                <th>公网 A</th>
                <th>公网 B</th>
              </tr>
            </thead>
            <tbody>
              {tests.map((t, i) => (
                <tr key={i} className={i === focus ? 'selected' : ''}>
                  <td>
                    <button
                      className="link"
                      data-action="trial"
                      data-value={i}
                      onClick={() => {
                        choose(i)
                        window.scrollTo(0, 0)
                      }}
                    >
                      {time(t.at)}
                    </button>
                    <small>
                      {i === focus
                        ? '当前结果'
                        : i === compare
                          ? '对比基准'
                          : '第 ' + (tests.length - i) + ' 次'}
                    </small>
                  </td>
                  {t.results.map((r, j) => (
                    <td key={j}>
                      {r.received ? r.avg.toFixed(1) + ' ms' : '—'}
                      <small>
                        响应 {r.received}/{r.sent}
                      </small>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty>{desk.read ? '未保存检测记录' : '点击「开始检测」，记录第一组延迟样本。'}</Empty>
        )}
      </section>
    </>
  )
})
