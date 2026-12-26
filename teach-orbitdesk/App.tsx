import * as React from 'react'
import * as deskUI from '../classroom/desk/state'
import { Activity, Play, Pause, RotateCcw, ZoomIn, ZoomOut, Orbit, ArrowRight } from 'lucide-react'
import Lab from '../accelerator/Lab.tsx'
import { useLab } from '../accelerator/lab'
import { layout, paint, unpack } from './sky.mjs'
import './App.module-view.css'

export default deskUI.view('App', ($input, $send) => {
  const lab = useLab('orbit')
  const scenes = {
    merger: '双星团',
    disk: '旋转盘',
    collapse: '坍缩云',
  }
  const form = deskUI.store({
    scene: 'merger',
    count: 1024,
    dt: 0.024,
    steps: 96,
    spin: 0.86,
    epsilon: 0.06,
  })
  const counts = [256, 512, 1024, 2048, 4096, 8192, 16384]
  const limit = deskUI.derive(() => (lab.device === 'cuda' ? 16384 : 2048))
  deskUI.track(limit, (value) => {
    form.count = Math.min(form.count, value)
  })
  const view = deskUI.cell(null)
  const result = deskUI.handle(null)
  const history = deskUI.cell([])
  const playing = deskUI.cell(false)
  const speed = deskUI.cell(1)
  const zoom = deskUI.cell(1)
  const tilt = deskUI.cell(32)
  const trails = deskUI.cell(true)
  const index = deskUI.cell(0)
  const active = deskUI.derive(() => result.value || form)
  const modified = deskUI.derive(
    () =>
      result.value &&
      (result.value.device !== lab.device || Object.keys(form).some((k) => form[k] !== result.value[k])),
  )
  const frames = deskUI.derive(
    () => result.value?.frames.map((f) => f.points) || [layout(form.scene, form.count)],
  )
  const current = deskUI.derive(() => result.value?.frames[Math.round(index.value)])
  const drift = deskUI.derive(() => current.value && current.value.energy - result.value.frames[0].energy)
  const countText = (n) => n.toLocaleString('en-US')
  const time = (ms) => ms.toFixed(ms >= 100 ? 1 : 3)
  const energy = deskUI.derive(() => {
    if (!result.value) return null
    const e = result.value.frames.map((f) => f.energy)
    const lo = Math.min(...e),
      hi = Math.max(...e)
    const point = (i) => [(100 * i) / (e.length - 1), 27 - (24 * (e[i] - lo)) / Math.max(1e-12, hi - lo)]
    const [x, y] = point(Math.round(index.value))
    return {
      x,
      y,
      points: e.map((_, i) => point(i).join(',')).join(' '),
      lo,
      hi,
    }
  })
  let observer, request, lastTick
  function draw() {
    if (view.value)
      paint(view.value, {
        scene: active.value.scene,
        frames: frames.value,
        index: index.value,
        zoom: zoom.value,
        tilt: tilt.value,
        trails: trails.value,
      })
  }
  function stop() {
    playing.value = false
    cancelAnimationFrame(request)
  }
  function tick(now) {
    if (!playing.value) return
    index.value = Math.min(
      frames.value.length - 1,
      index.value + Math.min(100, now - lastTick) * 0.015 * speed.value,
    )
    lastTick = now
    if (index.value >= frames.value.length - 1) stop()
    else request = requestAnimationFrame(tick)
  }
  function toggle() {
    if (playing.value) return stop()
    if (index.value >= frames.value.length - 1) index.value = 0
    playing.value = true
    lastTick = performance.now()
    request = requestAnimationFrame(tick)
  }
  function reset() {
    stop()
    index.value = 0
  }
  async function run() {
    stop()
    const data = await lab.run({
      ...form,
    })
    if (!data) return
    for (const f of data.frames) {
      f.points = unpack(f)
      delete f.positions
    }
    const { frames: _, ...summary } = data
    history.value = [summary, ...history.value.slice(0, 5)]
    index.value = 0
    zoom.value = 1
    result.value = data
    if (view.value?.getBoundingClientRect().top > window.innerHeight / 2) {
      view.value.scrollIntoView({
        block: 'start',
      })
    }
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) toggle()
    if (history.value.some((h) => h.count !== data.count && h.device === data.device)) lab.finish()
  }
  deskUI.track([index, frames, zoom, tilt, trails], draw, {
    flush: 'post',
  })
  deskUI.mountEffect(() => {
    observer = new ResizeObserver(draw)
    observer.observe(view.value)
    draw()
  })
  deskUI.cleanupEffect(() => {
    stop()
    observer?.disconnect()
  })
  return () => (
    <>
      <Lab
        {...deskUI.attributeProps($input)}
        data-ui-916d4b25={''}
        lab={lab}
        title={'星团引力模拟'}
        subtitle={'调整星团初态和积分步长，对比每轮引力计算的耗时与轨道稳定性。'}
      >
        <div data-ui-916d4b25={''} className={'lab-grid os'}>
          <section data-ui-916d4b25={''} className={'lab-panel'}>
            <h2 data-ui-916d4b25={''}>
              <Orbit data-ui-916d4b25={''} size={17} />
              {' 初始条件'}
            </h2>
            <form
              data-ui-916d4b25={''}
              className={'lab-fields'}
              onSubmit={($event: any) => {
                $event.preventDefault()
                deskUI.invoke(run, $event)
              }}
            >
              <label data-ui-916d4b25={''} className={'lab-field'}>
                {'星团布局 '}
                <select
                  data-ui-916d4b25={''}
                  value={form.scene ?? ''}
                  onChange={($event: any) => {
                    form.scene = $event.target.value
                  }}
                >
                  {deskUI.entries(scenes).map(([label, k], $index0) => (
                    <option data-ui-916d4b25={''} key={k} value={k}>
                      {deskUI.text(label)}
                    </option>
                  ))}
                </select>
              </label>
              <label data-ui-916d4b25={''} className={'lab-field'}>
                {'粒子数 '}
                <select
                  data-ui-916d4b25={''}
                  value={Number.isNaN(form.count) ? '' : (form.count ?? '')}
                  onChange={($event: any) => {
                    form.count = deskUI.numberInput($event.target.value)
                  }}
                >
                  {deskUI.entries(counts).map(([n], $index1) => (
                    <option data-ui-916d4b25={''} key={n} value={n} disabled={n > limit.value}>
                      {deskUI.text(countText(n))} {deskUI.text(n > limit.value ? '· 需 CUDA' : '')}
                    </option>
                  ))}
                </select>
              </label>
              <div data-ui-916d4b25={''} className={'lab-tip pair'}>
                {'有向相互作用 / 轮 '}
                <b data-ui-916d4b25={''}>{deskUI.text(countText(form.count * (form.count - 1)))}</b>
              </div>
              <label data-ui-916d4b25={''} className={'lab-field'}>
                {'积分步数 '}
                <select
                  data-ui-916d4b25={''}
                  value={Number.isNaN(form.steps) ? '' : (form.steps ?? '')}
                  onChange={($event: any) => {
                    form.steps = deskUI.numberInput($event.target.value)
                  }}
                >
                  {deskUI.entries([48, 96, 192]).map(([n], $index2) => (
                    <option data-ui-916d4b25={''} key={n} value={n}>
                      {deskUI.text(n)}
                      {' 步'}
                    </option>
                  ))}
                </select>
              </label>
              <label data-ui-916d4b25={''} className={'lab-field'}>
                <span data-ui-916d4b25={''}>
                  {'时间步长 Δt '}
                  <output data-ui-916d4b25={''}>{deskUI.text(form.dt.toFixed(3))}</output>
                </span>
                <input
                  data-ui-916d4b25={''}
                  type={'range'}
                  min={'.005'}
                  max={'.05'}
                  step={'.001'}
                  value={Number.isNaN(form.dt) ? '' : (form.dt ?? '')}
                  onChange={($event: any) => {
                    form.dt = deskUI.numberInput($event.target.value)
                  }}
                />
              </label>
              <label data-ui-916d4b25={''} className={'lab-field'}>
                <span data-ui-916d4b25={''}>
                  {'旋转系数 '}
                  <output data-ui-916d4b25={''}>{deskUI.text(form.spin.toFixed(2))}</output>
                </span>
                <input
                  data-ui-916d4b25={''}
                  type={'range'}
                  min={'0'}
                  max={'1.5'}
                  step={'.01'}
                  value={Number.isNaN(form.spin) ? '' : (form.spin ?? '')}
                  onChange={($event: any) => {
                    form.spin = deskUI.numberInput($event.target.value)
                  }}
                />
              </label>
              <label data-ui-916d4b25={''} className={'lab-field'}>
                <span data-ui-916d4b25={''}>
                  {'软化长度 ε '}
                  <output data-ui-916d4b25={''}>{deskUI.text(form.epsilon.toFixed(2))}</output>
                </span>
                <input
                  data-ui-916d4b25={''}
                  type={'range'}
                  min={'.02'}
                  max={'.2'}
                  step={'.01'}
                  value={Number.isNaN(form.epsilon) ? '' : (form.epsilon ?? '')}
                  onChange={($event: any) => {
                    form.epsilon = deskUI.numberInput($event.target.value)
                  }}
                />
              </label>
              <button data-ui-916d4b25={''} disabled={lab.busy} className={'lab-button primary'}>
                <Play data-ui-916d4b25={''} size={15} />
                {deskUI.text(lab.busy ? '正在计算…' : '运行模拟')}
              </button>
              {modified.value ? (
                <p data-ui-916d4b25={''} className={'lab-tip'}>
                  {'参数已调整。再次运行后，回放将使用新参数。'}
                </p>
              ) : null}
              <p data-ui-916d4b25={''} className={'lab-tip'}>
                {'总质量和引力常数均设为 1。增大软化长度，可减弱近距离相遇时的加速度峰值。'}
              </p>
            </form>
          </section>
          <div data-ui-916d4b25={''} className={'right'}>
            <section data-ui-916d4b25={''} className={'scope'}>
              <div data-ui-916d4b25={''} className={'sky'}>
                <canvas
                  data-ui-916d4b25={''}
                  ref={deskUI.attach(view)}
                  role={'img'}
                  aria-label={scenes[active.value.scene] + '三维投影，' + active.value.count + ' 个粒子'}
                />
                <div data-ui-916d4b25={''} className={'overlay'}>
                  <span data-ui-916d4b25={''}>
                    {deskUI.text(scenes[active.value.scene])}
                    {' · '}
                    {deskUI.text(countText(active.value.count))}
                    {' 粒子'}
                  </span>
                  <span data-ui-916d4b25={''}>
                    {deskUI.text(result.value ? result.value.device.toUpperCase() + ' 回放' : '布局预览')}
                  </span>
                </div>
                <div data-ui-916d4b25={''} className={'zooms'}>
                  <button
                    data-ui-916d4b25={''}
                    aria-label={'缩小'}
                    disabled={zoom.value <= 0.4}
                    onClick={($event: any) => {
                      zoom.value = Math.max(0.4, zoom.value - 0.2)
                    }}
                  >
                    <ZoomOut data-ui-916d4b25={''} size={16} />
                  </button>
                  <button
                    data-ui-916d4b25={''}
                    aria-label={'放大'}
                    disabled={zoom.value >= 3}
                    onClick={($event: any) => {
                      zoom.value = Math.min(3, zoom.value + 0.2)
                    }}
                  >
                    <ZoomIn data-ui-916d4b25={''} size={16} />
                  </button>
                </div>
                {active.value.scene === 'merger' ? (
                  <div data-ui-916d4b25={''} className={'legend'}>
                    <i data-ui-916d4b25={''} />
                    {'星团 A '}
                    <i data-ui-916d4b25={''} />
                    {'星团 B'}
                  </div>
                ) : null}
              </div>
              <div data-ui-916d4b25={''} className={'playback'}>
                <button
                  data-ui-916d4b25={''}
                  aria-label={playing.value ? '暂停' : '播放'}
                  disabled={!result.value}
                  onClick={toggle}
                  className={'start'}
                >
                  <deskUI.Dynamic data-ui-916d4b25={''} as={playing.value ? Pause : Play} size={16} />
                </button>
                <button
                  data-ui-916d4b25={''}
                  aria-label={'回到起点'}
                  onClick={reset}
                  disabled={!result.value}
                >
                  <RotateCcw data-ui-916d4b25={''} size={16} />
                </button>
                <input
                  data-ui-916d4b25={''}
                  aria-label={'回放进度'}
                  type={'range'}
                  min={'0'}
                  max={Math.max(frames.value.length - 1, 1)}
                  step={'1'}
                  value={index.value ?? ''}
                  disabled={!result.value}
                  onChange={($event: any) => {
                    deskUI.invoke(($event: any) => {
                      index.value = deskUI.numberInput($event.target.value)
                    }, $event)
                    deskUI.invoke(stop, $event)
                  }}
                />
                <code data-ui-916d4b25={''}>
                  {deskUI.text(current.value?.step ?? 0)}
                  {' / '}
                  {deskUI.text(active.value.steps)}
                </code>
                <select
                  data-ui-916d4b25={''}
                  aria-label={'播放速度'}
                  value={Number.isNaN(speed.value) ? '' : (speed.value ?? '')}
                  onChange={($event: any) => {
                    speed.value = deskUI.numberInput($event.target.value)
                  }}
                >
                  {deskUI.entries([0.5, 1, 2]).map(([s], $index3) => (
                    <option data-ui-916d4b25={''} key={s} value={s}>
                      {deskUI.text(s)}
                      {'×'}
                    </option>
                  ))}
                </select>
              </div>
              <div data-ui-916d4b25={''} className={'lab-row axes'}>
                <label data-ui-916d4b25={''}>
                  {'俯仰 '}
                  {deskUI.text(tilt.value)}
                  {'°'}
                  <input
                    data-ui-916d4b25={''}
                    aria-label={'俯仰角'}
                    type={'range'}
                    min={'0'}
                    max={'82'}
                    value={Number.isNaN(tilt.value) ? '' : (tilt.value ?? '')}
                    onChange={($event: any) => {
                      tilt.value = deskUI.numberInput($event.target.value)
                    }}
                  />
                </label>
                <label data-ui-916d4b25={''}>
                  <input
                    data-ui-916d4b25={''}
                    type={'checkbox'}
                    checked={!!trails.value}
                    onChange={($event: any) => {
                      trails.value = $event.target.checked
                    }}
                  />
                  {' 轨迹'}
                </label>
                <span data-ui-916d4b25={''} className={'lab-tip'}>
                  {'t = '}
                  {deskUI.text(((current.value?.step ?? 0) * active.value.dt).toFixed(3))}
                </span>
              </div>
            </section>
            {result.value ? (
              <section data-ui-916d4b25={''} className={'lab-panel'}>
                <h3 data-ui-916d4b25={''}>
                  <Activity data-ui-916d4b25={''} size={17} />
                  {' 演化记录'}
                </h3>
                <div data-ui-916d4b25={''} className={'readings'}>
                  <div data-ui-916d4b25={''}>
                    {'总能量 E'}
                    <b data-ui-916d4b25={''}>{deskUI.text(current.value.energy.toFixed(6))}</b>
                  </div>
                  <div data-ui-916d4b25={''}>
                    {'能量变化 ΔE'}
                    <b data-ui-916d4b25={''}>{deskUI.text(drift.value.toExponential(2))}</b>
                  </div>
                  <div data-ui-916d4b25={''}>
                    {'均方根半径'}
                    <b data-ui-916d4b25={''}>{deskUI.text(current.value.rms.toFixed(3))}</b>
                  </div>
                </div>
                <div data-ui-916d4b25={''} className={'trace'}>
                  <svg
                    data-ui-916d4b25={''}
                    viewBox={'0 0 100 30'}
                    preserveAspectRatio={'none'}
                    role={'img'}
                    aria-label={'总能量随积分步数变化'}
                  >
                    <polyline
                      data-ui-916d4b25={''}
                      points={energy.value.points}
                      fill={'none'}
                      stroke={'var(--accent)'}
                      strokeWidth={'1.6'}
                      vectorEffect={'non-scaling-stroke'}
                    />
                    <line
                      data-ui-916d4b25={''}
                      x1={energy.value.x}
                      x2={energy.value.x}
                      y1={'0'}
                      y2={'30'}
                      stroke={'var(--orange)'}
                      strokeWidth={'2'}
                      vectorEffect={'non-scaling-stroke'}
                    />
                  </svg>
                  <code data-ui-916d4b25={''}>
                    {deskUI.text(energy.value.hi.toFixed(6))}
                    <span data-ui-916d4b25={''}>{deskUI.text(energy.value.lo.toFixed(6))}</span>
                  </code>
                </div>
                <p data-ui-916d4b25={''} className={'lab-tip'}>
                  {'积分与回放数据生成共 '}
                  {deskUI.text(time(result.value.simulationMs))}
                  {' ms。曲线纵轴按本次总能量范围缩放，ΔE 相对第 0 步计算。'}
                </p>
              </section>
            ) : (
              <div data-ui-916d4b25={''} className={'lab-panel introduction'}>
                <h3 data-ui-916d4b25={''}>{'速度 Verlet 积分'}</h3>
                <div data-ui-916d4b25={''}>
                  {'半步加速 '}
                  <ArrowRight data-ui-916d4b25={''} size={16} />
                  {' 更新位置 '}
                  <ArrowRight data-ui-916d4b25={''} size={16} />
                  {' 重算引力 '}
                  <ArrowRight data-ui-916d4b25={''} size={16} />
                  {' 半步加速'}
                </div>
                <p data-ui-916d4b25={''} className={'lab-tip'}>
                  {'当前仅展示初始布局示意。运行模拟后可逐帧观察全部粒子的轨道，并核对能量变化。'}
                </p>
              </div>
            )}
          </div>
        </div>
        {history.value.length ? (
          <section data-ui-916d4b25={''} className={'lab-panel records'}>
            <h3 data-ui-916d4b25={''}>{'初始力场 · 每轮耗时'}</h3>
            <div data-ui-916d4b25={''} className={'table'}>
              <table data-ui-916d4b25={''}>
                <thead data-ui-916d4b25={''}>
                  <tr data-ui-916d4b25={''}>
                    <th data-ui-916d4b25={''}>{'场景'}</th>
                    <th data-ui-916d4b25={''}>{'粒子数'}</th>
                    <th data-ui-916d4b25={''}>{'有向相互作用'}</th>
                    <th data-ui-916d4b25={''}>{'CPU'}</th>
                    <th data-ui-916d4b25={''}>{'CUDA'}</th>
                    <th data-ui-916d4b25={''}>{'加速度相对误差'}</th>
                  </tr>
                </thead>
                <tbody data-ui-916d4b25={''}>
                  {deskUI.entries(history.value).map(([r, i], $index4) => (
                    <tr data-ui-916d4b25={''} key={i}>
                      <td data-ui-916d4b25={''}>{deskUI.text(scenes[r.scene])}</td>
                      <td data-ui-916d4b25={''}>{deskUI.text(countText(r.count))}</td>
                      <td data-ui-916d4b25={''}>{deskUI.text(countText(r.directedPairs))}</td>
                      <td data-ui-916d4b25={''}>
                        {deskUI.text(time(r.cpuMs))}
                        {' ms'}
                      </td>
                      <td data-ui-916d4b25={''}>{deskUI.text(r.gpuMs ? time(r.gpuMs) + ' ms' : '未运行')}</td>
                      <td data-ui-916d4b25={''}>{deskUI.text(r.relativeError?.toExponential(2) ?? '—')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p data-ui-916d4b25={''} className={'lab-tip'}>
              {
                '同一初态，CPU 使用分块 NumPy，4,096 粒子及以下取 3 次中位数，更大规模测 1 次。CUDA 取 5 次中位数，计入上传坐标和取回加速度与势能的耗时。相对误差按 L2 范数计算。'
              }
            </p>
          </section>
        ) : null}
      </Lab>
    </>
  )
})
