import * as React from 'react'
import * as deskUI from '../classroom/desk/state'
import {
  Cpu,
  Gpu,
  Activity,
  MemoryStick,
  Thermometer,
  Zap,
  Play,
  Pause,
  Download,
  ChartNoAxesColumn,
  Settings2,
  CheckCircle2,
} from 'lucide-react'
import Lab from '../accelerator/Lab.tsx'
import { useLab } from '../accelerator/lab'
import './App.module-view.css'

export default deskUI.view('App', ($input, $send) => {
  const lab = useLab('gpu')
  const status = deskUI.derive(() => lab.status)
  const card = deskUI.derive(() => status.value?.gpu)
  const config = deskUI.store({
    size: 1048576,
    steps: 32,
    seconds: 0,
  })
  const paused = deskUI.cell(false),
    samples = deskUI.cell([]),
    trials = deskUI.cell([]),
    tab = deskUI.cell('bench')
  const metric = deskUI.cell('util')
  const last = deskUI.derive(() => trials.value[0])
  const clock = (t) =>
    new Date(t).toLocaleTimeString('zh-CN', {
      hour12: false,
    })
  const sizes = [262144, 1048576, 4194304]
  const names = {
    train: 'TrainDesk',
    gpu: 'GPUDesk',
    video: 'VideoDesk 转写',
    vector: 'VectorDesk',
    llm: 'LLMDesk',
    orbit: 'OrbitDesk',
  }
  const states = {
    done: '完成',
    cancelled: '取消',
    error: '失败',
  }
  const fmt = (x, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : '—')
  const mib = (bytes) => bytes / 1048576
  function values(s) {
    return {
      at: s.at,
      util: s.gpu?.util,
      mem: s.gpu?.total ? (s.gpu.used / s.gpu.total) * 100 : null,
      host: (1 - s.cpu.free / s.cpu.total) * 100,
      power: s.gpu?.power,
      temperature: s.gpu?.temperature,
    }
  }
  const measures = deskUI.derive(() => {
    const m = status.value ? values(status.value) : {}
    const list = [
      {
        id: 'util',
        name: 'GPU 利用率',
        icon: Activity,
        unit: '%',
        max: 100,
      },
      {
        id: 'mem',
        name: '显存占用',
        icon: MemoryStick,
        unit: '%',
        max: 100,
      },
      {
        id: 'power',
        name: '整卡功耗',
        icon: Zap,
        unit: 'W',
        max: card.value?.limit || 400,
      },
      {
        id: 'temperature',
        name: '核心温度',
        icon: Thermometer,
        unit: '°C',
        max: 100,
      },
      {
        id: 'host',
        name: '系统内存占用',
        icon: Cpu,
        unit: '%',
        max: 100,
      },
    ]
    return list
      .filter((d) => Number.isFinite(m[d.id]))
      .map((d) => ({
        ...d,
        value: m[d.id],
      }))
  })
  const selected = deskUI.derive(() => measures.value.find((m) => m.id === metric.value) || measures.value[0])
  let timer
  function poll() {
    if (!document.hidden && !paused.value) lab.refresh()
  }
  deskUI.mountEffect(() => {
    timer = setInterval(poll, 1100)
    document.addEventListener('visibilitychange', poll)
  })
  deskUI.cleanupEffect(() => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', poll)
  })
  deskUI.track(status, (s) => {
    if (!s || paused.value) return
    samples.value = [...samples.value.slice(-59), values(s)]
  })
  const points = deskUI.derive(() => {
    if (!selected.value) return []
    const { id, max } = selected.value
    const history = samples.value
    return history.flatMap((s, i) =>
      Number.isFinite(s[id])
        ? [
            {
              x: Math.round(800 * (1 - (history.length - 1 - i) / Math.max(9, history.length - 1))),
              y: 136 - Math.round(Math.min(s[id] / max, 1) * 132),
              value: s[id],
            },
          ]
        : [],
    )
  })
  const path = deskUI.derive(() => points.value.map((p, i) => (i ? 'L' : 'M') + p.x + ' ' + p.y).join(' '))
  const peak = deskUI.derive(() =>
    points.value.length ? Math.max(...points.value.map((p) => p.value)) : null,
  )
  const timings = deskUI.derive(() => {
    const r = last.value
    if (!r) return []
    return [
      {
        name: 'CPU',
        ms: r.cpuMs,
      },
      {
        name: 'CUDA 含传输',
        ms: r.gpuMs,
      },
      {
        name: '显存驻留',
        ms: r.residentMs,
      },
    ]
      .filter((item) => item.ms != null)
      .map((item) => ({
        ...item,
        ratio: item.ms / Math.max(r.cpuMs, r.gpuMs || 0, r.residentMs || 0),
      }))
  })
  const achieved = deskUI.derive(() =>
    trials.value.some((x, i, all) =>
      all.some((y) => x.device === y.device && x.size === y.size && x.steps !== y.steps),
    ),
  )
  async function run() {
    const output = await lab.run({
      ...config,
    })
    if (!output) return
    tab.value = 'bench'
    trials.value = [
      {
        ...output,
        at: Date.now(),
        wallMs: lab.last.ms,
      },
      ...trials.value.slice(0, 19),
    ]
    if (achieved.value) lab.finish()
  }
  function save() {
    const link = document.createElement('a')
    const data = {
      name: card.value?.name || status.value?.cpu.name,
      driver: card.value?.driver,
      samples: samples.value,
      results: trials.value,
    }
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      }),
    )
    link.download = 'gpudesk-' + Date.now() + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  return () => (
    <>
      <Lab
        {...deskUI.attributeProps($input)}
        data-ui-5f8193a1={''}
        lab={lab}
        title={'设备与性能'}
        subtitle={'观察本机资源变化，找出数据传输和计算各自花了多少时间。'}
      >
        <div data-ui-5f8193a1={''} className={'lab-grid'}>
          <form
            data-ui-5f8193a1={''}
            className={'lab-panel lab-fields'}
            onSubmit={($event: any) => {
              $event.preventDefault()
              deskUI.invoke(run, $event)
            }}
          >
            <h2 data-ui-5f8193a1={''} className={'lab-row'}>
              <Settings2 data-ui-5f8193a1={''} size={17} />
              {'基准测试'}
            </h2>
            <label data-ui-5f8193a1={''} className={'lab-field'}>
              {'数组长度 '}
              <select
                data-ui-5f8193a1={''}
                value={config.size ?? ''}
                disabled={lab.busy}
                onChange={($event: any) => {
                  config.size = deskUI.numberInput($event.target.value)
                }}
              >
                {deskUI.entries(sizes).map(([n], $index0) => (
                  <option data-ui-5f8193a1={''} key={n} value={n}>
                    {deskUI.text(n.toLocaleString('en-US'))}
                    {' 个浮点数'}
                  </option>
                ))}
              </select>
            </label>
            <div data-ui-5f8193a1={''}>
              <span data-ui-5f8193a1={''} className={'small'}>
                {'每个元素的迭代次数'}
              </span>
              <div
                data-ui-5f8193a1={''}
                role={'group'}
                aria-label={'每个元素的迭代次数'}
                className={'choices'}
              >
                {deskUI.entries([1, 32, 128]).map(([n], $index1) => (
                  <button
                    data-ui-5f8193a1={''}
                    key={n}
                    type={'button'}
                    disabled={lab.busy}
                    aria-pressed={n === config.steps}
                    onClick={($event: any) => {
                      config.steps = n
                    }}
                  >
                    {deskUI.text(n)}
                    {' 次'}
                  </button>
                ))}
              </div>
            </div>
            <label data-ui-5f8193a1={''} className={'lab-field'}>
              {'附加连续负载 '}
              <select
                data-ui-5f8193a1={''}
                value={config.seconds ?? ''}
                disabled={lab.busy}
                onChange={($event: any) => {
                  config.seconds = deskUI.numberInput($event.target.value)
                }}
              >
                <option data-ui-5f8193a1={''} value={0}>
                  {'仅测延迟'}
                </option>
                <option data-ui-5f8193a1={''} value={2}>
                  {'持续 2 秒'}
                </option>
                <option data-ui-5f8193a1={''} value={5}>
                  {'持续 5 秒'}
                </option>
              </select>
            </label>
            <div data-ui-5f8193a1={''} className={'formula'}>
              <code data-ui-5f8193a1={''}>{'x ← 0.984375 x + 0.0078125'}</code>
              <span data-ui-5f8193a1={''}>
                {'FP32 · 输入和输出共 '}
                {deskUI.text(mib(config.size * 8))}
                {' MiB'}
              </span>
            </div>
            <button
              data-ui-5f8193a1={''}
              type={'submit'}
              disabled={!status.value?.ready || lab.busy || !lab.online}
              className={'lab-button primary'}
            >
              <Play data-ui-5f8193a1={''} size={15} fill={'currentColor'} />
              {deskUI.text(lab.busy ? '实验进行中…' : '运行基准测试')}
            </button>
            <p data-ui-5f8193a1={''} className={'lab-tip'}>
              {deskUI.text(
                config.seconds
                  ? '连续负载会提高设备功耗。CUDA 模式下会重复计算显存中的同一数组。'
                  : '预热后取多次运行的中位数。CUDA 模式同时执行 CPU 对照。',
              )}
            </p>
            <hr data-ui-5f8193a1={''} />
            {achieved.value ? (
              <div data-ui-5f8193a1={''} className={'lab-row pass'}>
                <CheckCircle2 data-ui-5f8193a1={''} size={16} />
                {'已比较两种迭代次数'}
              </div>
            ) : (
              <p data-ui-5f8193a1={''} className={'lab-tip'}>
                {deskUI.text(
                  last.value
                    ? '保持数组长度和设备不变，换一种迭代次数再测一次。'
                    : '先运行一次，记录结果，再改变迭代次数。',
                )}
              </p>
            )}
          </form>
          <div data-ui-5f8193a1={''} className={'lab-fields'}>
            <section data-ui-5f8193a1={''} aria-label={'设备监控'} className={'lab-panel monitor'}>
              <div data-ui-5f8193a1={''} className={'lab-row'}>
                <div data-ui-5f8193a1={''} className={'mark'}>
                  <deskUI.Dynamic data-ui-5f8193a1={''} as={card.value ? Gpu : Cpu} size={23} />
                </div>
                <div data-ui-5f8193a1={''} className={'heading'}>
                  <h2 data-ui-5f8193a1={''}>
                    {deskUI.text(
                      card.value?.name || status.value?.name || status.value?.cpu?.name || '正在检测设备',
                    )}
                  </h2>
                  {card.value ? (
                    <p data-ui-5f8193a1={''} className={'lab-tip'}>
                      {'驱动 '}
                      {deskUI.text(card.value.driver)}
                      {' · '}
                      {deskUI.text(fmt(card.value.free / 1024, 1))}
                      {' / '}
                      {deskUI.text(fmt(card.value.total / 1024, 1))}
                      {' GiB 显存可用'}
                      {status.value.capability ? (
                        <span data-ui-5f8193a1={''}>
                          {' · 计算能力 '}
                          {deskUI.text(status.value.capability)}
                        </span>
                      ) : null}
                    </p>
                  ) : status.value ? (
                    <p data-ui-5f8193a1={''} className={'lab-tip'}>
                      {'系统内存 '}
                      {deskUI.text(fmt(status.value.cpu.total / 2 ** 30, 1))}
                      {' GiB · '}
                      {deskUI.text(status.value.cpu.threads)}
                      {' 个逻辑处理器 · 无整卡监测数据'}
                    </p>
                  ) : null}
                </div>
                <button
                  data-ui-5f8193a1={''}
                  className={'lab-button'}
                  onClick={($event: any) => {
                    paused.value = !paused.value
                    poll()
                  }}
                >
                  <deskUI.Dynamic data-ui-5f8193a1={''} as={paused.value ? Play : Pause} size={14} />
                  {deskUI.text(paused.value ? '继续采样' : '暂停采样')}
                </button>
              </div>
              <div data-ui-5f8193a1={''} aria-label={'监测指标'} className={'metrics'}>
                {deskUI.entries(measures.value).map(([m], $index2) => (
                  <button
                    data-ui-5f8193a1={''}
                    key={m.id}
                    aria-pressed={m.id === selected.value.id}
                    onClick={($event: any) => {
                      metric.value = m.id
                    }}
                  >
                    <span data-ui-5f8193a1={''}>
                      <deskUI.Dynamic data-ui-5f8193a1={''} as={m.icon} size={14} />
                      {deskUI.text(m.name)}
                    </span>
                    <b data-ui-5f8193a1={''}>
                      {deskUI.text(fmt(m.value, m.unit === '%' ? 0 : 1))}
                      <small data-ui-5f8193a1={''}>{deskUI.text(m.unit)}</small>
                    </b>
                  </button>
                ))}
              </div>
              {selected.value ? (
                <div data-ui-5f8193a1={''} className={'chart'}>
                  <div data-ui-5f8193a1={''} className={'legend'}>
                    <b data-ui-5f8193a1={''}>{deskUI.text(selected.value.name)}</b>
                    <span data-ui-5f8193a1={''}>
                      {'峰值 '}
                      {deskUI.text(fmt(peak.value, 1))} {deskUI.text(selected.value.unit)}
                    </span>
                    <span data-ui-5f8193a1={''} className={'push'}>
                      {deskUI.text(paused.value ? '已暂停' : lab.online ? '实时采样' : '连接中断')}
                      {' · '}
                      {deskUI.text(samples.value.length)}
                      {' 个样本'}
                    </span>
                  </div>
                  <div data-ui-5f8193a1={''} className={'plot'}>
                    <div data-ui-5f8193a1={''} className={'scale'}>
                      {deskUI.entries([4, 3, 2, 1, 0]).map(([n], $index3) => (
                        <span data-ui-5f8193a1={''} key={n}>
                          {deskUI.text(fmt((n * selected.value.max) / 4))}
                        </span>
                      ))}
                    </div>
                    <svg
                      data-ui-5f8193a1={''}
                      viewBox={'0 0 800 140'}
                      preserveAspectRatio={'none'}
                      role={'img'}
                      aria-label={selected.value.name + '变化曲线'}
                    >
                      <defs data-ui-5f8193a1={''}>
                        <linearGradient
                          data-ui-5f8193a1={''}
                          id={'curve-fill'}
                          x1={'0'}
                          x2={'0'}
                          y1={'0'}
                          y2={'1'}
                        >
                          <stop data-ui-5f8193a1={''} stopColor={'currentColor'} stopOpacity={'.28'} />
                          <stop
                            data-ui-5f8193a1={''}
                            offset={'1'}
                            stopColor={'currentColor'}
                            stopOpacity={'.01'}
                          />
                        </linearGradient>
                      </defs>
                      {deskUI.entries([0, 1, 2, 3, 4]).map(([n], $index4) => (
                        <path
                          data-ui-5f8193a1={''}
                          key={n}
                          d={'M0 ' + (4 + 33 * n) + 'H800'}
                          stroke={'var(--line)'}
                          strokeDasharray={'4,5'}
                        />
                      ))}
                      {points.value.length ? (
                        <React.Fragment>
                          <path
                            data-ui-5f8193a1={''}
                            d={path.value + 'V136 H' + points.value[0].x + ' Z'}
                            fill={'url(#curve-fill)'}
                          />
                          <path
                            data-ui-5f8193a1={''}
                            d={path.value}
                            fill={'none'}
                            stroke={'currentColor'}
                            strokeWidth={'2.5'}
                            strokeLinejoin={'round'}
                            vectorEffect={'non-scaling-stroke'}
                          />
                          <circle
                            data-ui-5f8193a1={''}
                            cx={points.value.at(-1).x}
                            cy={points.value.at(-1).y}
                            r={'4'}
                            fill={'currentColor'}
                          />
                        </React.Fragment>
                      ) : null}
                    </svg>
                  </div>
                  <div data-ui-5f8193a1={''} className={'axis'}>
                    <span data-ui-5f8193a1={''}>
                      {deskUI.text(samples.value.length ? clock(samples.value[0].at) : '')}
                    </span>
                    <span data-ui-5f8193a1={''}>{'最近 60 次采样 · 包含其他程序'}</span>
                    <span data-ui-5f8193a1={''}>
                      {deskUI.text(samples.value.length ? clock(samples.value.at(-1).at) : '')}
                    </span>
                  </div>
                </div>
              ) : null}
            </section>
            <section data-ui-5f8193a1={''} className={'lab-panel'}>
              <div data-ui-5f8193a1={''} className={'lab-row tabs'}>
                <button
                  data-ui-5f8193a1={''}
                  aria-pressed={tab.value === 'bench'}
                  onClick={($event: any) => {
                    tab.value = 'bench'
                  }}
                >
                  {'测试记录 '}
                  <span data-ui-5f8193a1={''}>{deskUI.text(trials.value.length)}</span>
                </button>
                <button
                  data-ui-5f8193a1={''}
                  aria-pressed={tab.value === 'jobs'}
                  onClick={($event: any) => {
                    tab.value = 'jobs'
                  }}
                >
                  {'计算队列 '}
                  <span data-ui-5f8193a1={''}>
                    {deskUI.text((status.value?.waiting || 0) + (status.value?.active ? 1 : 0))}
                  </span>
                </button>
                {tab.value === 'bench' ? (
                  <button
                    data-ui-5f8193a1={''}
                    disabled={!trials.value.length}
                    onClick={save}
                    className={'lab-button push'}
                  >
                    <Download data-ui-5f8193a1={''} size={14} />
                    {'导出'}
                  </button>
                ) : null}
              </div>
              {tab.value === 'bench' ? (
                <React.Fragment>
                  {!last.value ? (
                    <div data-ui-5f8193a1={''} className={'empty'}>
                      <ChartNoAxesColumn data-ui-5f8193a1={''} size={28} />
                      <strong data-ui-5f8193a1={''}>{'等待第一次测试'}</strong>
                      <p data-ui-5f8193a1={''}>{'运行后可在这里比较各阶段耗时和校验误差。'}</p>
                    </div>
                  ) : (
                    <React.Fragment>
                      {deskUI.entries(timings.value).map(([t], $index5) => (
                        <div data-ui-5f8193a1={''} key={t.name} className={'times'}>
                          <span data-ui-5f8193a1={''}>{deskUI.text(t.name)}</span>
                          <i data-ui-5f8193a1={''}>
                            <b
                              data-ui-5f8193a1={''}
                              style={deskUI.styles({
                                width: t.ratio * 100 + '%',
                              })}
                            />
                          </i>
                          <code data-ui-5f8193a1={''}>
                            {deskUI.text(fmt(t.ms, 3))}
                            {' ms'}
                          </code>
                        </div>
                      ))}
                      <p data-ui-5f8193a1={''} role={'status'} className={'summary'}>
                        {'最大绝对误差 '}
                        {deskUI.text(last.value.maxError.toExponential(2))}
                        {last.value.gpuMs ? (
                          <span data-ui-5f8193a1={''}>
                            {' · 含传输比值 CPU / CUDA 为 '}
                            {deskUI.text(fmt(last.value.cpuMs / last.value.gpuMs, 2))}
                          </span>
                        ) : null}
                        {last.value.iterations ? (
                          <span data-ui-5f8193a1={''}>
                            {' · 连续运行 '}
                            {deskUI.text(last.value.iterations)}
                            {' 轮，每秒处理 '}
                            {deskUI.text(fmt(last.value.elementsPerSecond / 1e6, 1))}
                            {' 百万元素'}
                          </span>
                        ) : null}
                      </p>
                      <div data-ui-5f8193a1={''} className={'scroll'}>
                        <table data-ui-5f8193a1={''}>
                          <thead data-ui-5f8193a1={''}>
                            <tr data-ui-5f8193a1={''}>
                              <th data-ui-5f8193a1={''}>{'时间'}</th>
                              <th data-ui-5f8193a1={''}>{'输入 + 输出'}</th>
                              <th data-ui-5f8193a1={''}>{'迭代'}</th>
                              <th data-ui-5f8193a1={''}>{'CPU'}</th>
                              <th data-ui-5f8193a1={''}>{'CUDA 含传输'}</th>
                              <th data-ui-5f8193a1={''}>{'显存驻留'}</th>
                            </tr>
                          </thead>
                          <tbody data-ui-5f8193a1={''}>
                            {deskUI.entries(trials.value).map(([r], $index6) => (
                              <tr data-ui-5f8193a1={''} key={r.at}>
                                <td data-ui-5f8193a1={''}>{deskUI.text(clock(r.at))}</td>
                                <td data-ui-5f8193a1={''}>
                                  {deskUI.text(mib(r.bytes))}
                                  {' MiB'}
                                </td>
                                <td data-ui-5f8193a1={''}>{deskUI.text(r.steps)}</td>
                                <td data-ui-5f8193a1={''}>{deskUI.text(fmt(r.cpuMs, 3))}</td>
                                <td data-ui-5f8193a1={''}>{deskUI.text(fmt(r.gpuMs, 3))}</td>
                                <td data-ui-5f8193a1={''}>{deskUI.text(fmt(r.residentMs, 3))}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <p data-ui-5f8193a1={''} className={'lab-tip'}>
                        {
                          '表内耗时单位为毫秒。显存驻留含内核提交和同步。CPU 使用 NumPy 分步乘加，CUDA 使用融合乘加，数字代表两种实现的实测差异。'
                        }
                      </p>
                    </React.Fragment>
                  )}
                </React.Fragment>
              ) : (
                <React.Fragment>
                  <div data-ui-5f8193a1={''} className={'summary'}>
                    {deskUI.text(
                      status.value?.active ? names[status.value.active.id] + ' 正在计算' : '当前计算槽空闲',
                    )}
                    {' · '}
                    {deskUI.text(status.value?.waiting || 0)}
                    {' 项等待'}
                  </div>
                  <p data-ui-5f8193a1={''} className={'lab-tip'}>
                    {
                      '记录此课堂进程最近 20 次 Python 任务。每次运行一个任务，浏览器内的图像和视频处理独立运行。'
                    }
                  </p>
                  {status.value?.history.length ? (
                    <div data-ui-5f8193a1={''} className={'scroll'}>
                      <table data-ui-5f8193a1={''}>
                        <thead data-ui-5f8193a1={''}>
                          <tr data-ui-5f8193a1={''}>
                            <th data-ui-5f8193a1={''}>{'开始'}</th>
                            <th data-ui-5f8193a1={''}>{'工作台'}</th>
                            <th data-ui-5f8193a1={''}>{'设备'}</th>
                            <th data-ui-5f8193a1={''}>{'等待'}</th>
                            <th data-ui-5f8193a1={''}>{'进程用时'}</th>
                            <th data-ui-5f8193a1={''}>{'状态'}</th>
                          </tr>
                        </thead>
                        <tbody data-ui-5f8193a1={''}>
                          {deskUI.entries(status.value.history).map(([job], $index7) => (
                            <tr data-ui-5f8193a1={''} key={job.at}>
                              <td data-ui-5f8193a1={''}>{deskUI.text(clock(job.at))}</td>
                              <td data-ui-5f8193a1={''}>{deskUI.text(names[job.id])}</td>
                              <td data-ui-5f8193a1={''}>{deskUI.text(job.device.toUpperCase())}</td>
                              <td data-ui-5f8193a1={''}>
                                {deskUI.text(job.waitMs)}
                                {' ms'}
                              </td>
                              <td data-ui-5f8193a1={''}>
                                {deskUI.text(job.ms)}
                                {' ms'}
                              </td>
                              <td data-ui-5f8193a1={''}>{deskUI.text(states[job.state])}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                </React.Fragment>
              )}
            </section>
          </div>
        </div>
      </Lab>
    </>
  )
})
