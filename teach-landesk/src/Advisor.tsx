import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Icon, Button } from './components'
import { time, nowSeconds, label } from './format'
import type { Props } from './store'

const prompts = [
  '谁在占用上传带宽？',
  '网络卡顿怎么排查？',
  '有哪些待确认设备？',
  '哪些设备已经离线？',
  '最近发生了什么变化？',
  '网络可以怎么优化？',
]
const LocalModel = observer(function LocalModel({ desk }: Props) {
  const [models, setModels] = useState<string[] | null>(null)
  const [model, choose] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(load: boolean) {
    setBusy(true)
    try {
      if (load) {
        const result = await desk.api<{ models: string[] }>('ollama/models')
        setModels(result.models)
        choose(result.models[0] || '')
        setMessage('')
      } else {
        setMessage('正在生成…')
        const result = await desk.api<{ text: string }>('ollama/interpret', { model })
        setMessage('模型建议，请核对实际数据。\n' + result.text)
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '请求未完成')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="card notebook">
      <h3>本机 AI 解读</h3>
      <p>
        可选 Ollama。只向本机 11434 端口提交汇总数字，不传设备标识、备注和问题原文。只使用可信的本机离线模型。
      </p>
      <Button name="models" icon="server" disabled={busy} onClick={() => run(true)}>
        查找已安装模型
      </Button>
      <div id="models">
        {models &&
          (models.length ? (
            <>
              <select
                id="localModel"
                aria-label="本地模型"
                value={model}
                onChange={(e) => choose(e.target.value)}
              >
                {models.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
              <Button name="infer" css="primary" icon="pulse" disabled={busy} onClick={() => run(false)}>
                解读汇总数据
              </Button>
            </>
          ) : (
            '没有可用的本机模型'
          ))}
      </div>
      <div id="interpret" className="answerText">
        {message}
      </div>
    </div>
  )
})
export const Advisor = observer(function Advisor({ desk }: Props) {
  const [question, setQuestion] = useState(prompts[1])
  const ask = (value: string) => ({
    question: value,
    at: nowSeconds(),
    answer: desk.host.ask(
      desk.read ? { ...desk.data, problem: '当前为观察模式，仅展示历史数据' } : desk.data,
      value,
    ),
  })
  const [result, setResult] = useState(() => ask(question))
  function submit(value: string) {
    if (!value.trim()) return
    setQuestion(value.trim())
    setResult(ask(value.trim()))
  }
  const r = result.answer
  const rows = r.macs
    .map((mac) => desk.devices.find((d) => d.mac === mac))
    .filter((d) => d !== undefined)
    .slice(0, 10)
  return (
    <div className="adviceLayout">
      <div className="card assistantCard">
        <div className="sectionHead">
          <h2>问问当前网络</h2>
          <span className="chip">本地规则</span>
        </div>
        <form
          id="askForm"
          onSubmit={(e) => {
            e.preventDefault()
            submit(question)
          }}
        >
          <input
            maxLength={120}
            required
            id="question"
            aria-label="网络问题"
            placeholder="例如，哪台设备下载最多？"
            autoComplete="off"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <button className="primary">查询</button>
        </form>
        <div className="promptList">
          {prompts.map((q) => (
            <button key={q} data-action="suggest" data-q={q} onClick={() => submit(q)}>
              {q}
            </button>
          ))}
        </div>
        <div id="answer">
          <div className="answerHead">
            <strong>{r.title}</strong>
            <small>{time(result.at, false)} 的结果</small>
          </div>
          <p className="answerText">{r.answer}</p>
          <div className="match">
            {rows.map((d) => (
              <button key={d.mac} data-action="look" data-key={d.mac} onClick={() => desk.edit(d)}>
                {label(d)} <Icon name="external" />
              </button>
            ))}
          </div>
          {!!r.evidence.length && (
            <>
              <h3>依据</h3>
              <ul>
                {r.evidence.map((v, i) => (
                  <li key={i}>{v}</li>
                ))}
              </ul>
            </>
          )}
          {!!r.suggestions.length && (
            <>
              <h3>下一步</h3>
              <ol>
                {r.suggestions.map((v, i) => (
                  <li key={i}>{v}</li>
                ))}
              </ol>
            </>
          )}
          <div>
            <Button name="repeat" icon="update" css="link" onClick={() => submit(result.question)}>
              重新查询
            </Button>
          </div>
        </div>
      </div>
      <aside>
        <div className="card notebook">
          <span className="tile teal">
            <Icon name="pulse" />
          </span>
          <h3>判断依据</h3>
          <p>查询只读取当前工作区。问答会列出依据和可复查的操作，不会更改配置。</p>
          <p>
            {desk.demo
              ? '演示使用合成数据。可在网络拓扑中模拟高负载后重新提问。'
              : '速率依据最近 90 秒的终端快照。未接入路由器时，只能分析本机数据。'}
          </p>
        </div>
        {!desk.demo && !desk.read && <LocalModel desk={desk} />}
      </aside>
    </div>
  )
})
