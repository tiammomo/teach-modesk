import * as React from 'react'
import * as deskUI from '../classroom/desk/state'
import { ChartNoAxesColumn, Database, Play, ChevronDown } from 'lucide-react'
import Lab from '../accelerator/Lab.tsx'
import { useLab } from '../accelerator/lab'
import Gallery from './Gallery.tsx'
import './App.module-view.css'

export default deskUI.view('App', ($input, $send) => {
  const lab = useLab('vector')
  const form = deskUI.store({
    rows: 100000,
    batch: 32,
    noise: 0.04,
    continuous: false,
  })
  const result = deskUI.handle(null)
  const output = deskUI.cell(null)
  const interval = deskUI.cell(1)
  const history = deskUI.cell([])
  const current = deskUI.derive(() => result.value?.results.at(-1))
  const wait = deskUI.derive(() => (current.value.batch - 1) * interval.value)
  const peak = deskUI.derive(() =>
    Math.max(...result.value.results.flatMap((r) => [r.cpuQps, r.gpuQps || 0])),
  )
  const rows = deskUI.derive(() =>
    result.value.results.flatMap((r) => [
      {
        device: 'CPU',
        batch: r.batch,
        qps: r.cpuQps,
        ms: r.cpuMs,
      },
      ...(r.gpuMs
        ? [
            {
              device: 'CUDA',
              batch: r.batch,
              qps: r.gpuQps,
              ms: r.gpuMs,
            },
          ]
        : []),
    ]),
  )
  const fmt = (n) => Math.round(n).toLocaleString('en-US')
  const mib = (bytes) => (bytes / 1048576).toFixed(1)
  const ms = (v) => v.toFixed(3)
  async function run() {
    const data = await lab.run({
      ...form,
    })
    if (!data) return
    result.value = data
    const last = data.results.at(-1)
    history.value.unshift({
      rows: data.rows,
      device: data.device,
      batch: data.batch,
      noise: data.noise,
      hits: data.hits,
      qps: last.gpuQps || last.cpuQps,
      ms: last.gpuMs || last.cpuMs,
    })
    if (history.value.length > 6) history.value.pop()
    await deskUI.afterPaint()
    if (output.value?.getBoundingClientRect().top > window.innerHeight / 2) {
      output.value.scrollIntoView({
        block: 'start',
      })
    }
    if (
      data.batch > 1 &&
      history.value.some((r) => r.rows === data.rows && r.batch === data.batch && r.noise !== data.noise)
    ) {
      lab.finish()
    }
  }
  return () => (
    <>
      <Lab
        {...deskUI.attributeProps($input)}
        data-ui-d33512b8={''}
        lab={lab}
        title={'商品相似检索'}
        subtitle={'从图片查重到百万级向量库，比较单条查询与批量检索的速度和首位命中率。'}
      >
        <div data-ui-d33512b8={''} className={'lab-grid'}>
          <section data-ui-d33512b8={''} className={'lab-panel'}>
            <h2 data-ui-d33512b8={''}>
              <Database data-ui-d33512b8={''} size={17} />
              {' 全库检索实验'}
            </h2>
            <form
              data-ui-d33512b8={''}
              className={'lab-fields'}
              onSubmit={($event: any) => {
                $event.preventDefault()
                deskUI.invoke(run, $event)
              }}
            >
              <label data-ui-d33512b8={''} className={'lab-field'}>
                {'向量库容量 '}
                <select
                  data-ui-d33512b8={''}
                  value={Number.isNaN(form.rows) ? '' : (form.rows ?? '')}
                  onChange={($event: any) => {
                    form.rows = deskUI.numberInput($event.target.value)
                  }}
                >
                  {deskUI.entries([10000, 100000, 1000000]).map(([n], $index0) => (
                    <option data-ui-d33512b8={''} key={n} value={n}>
                      {deskUI.text(n / 10000)}
                      {' 万条'}
                    </option>
                  ))}
                </select>
              </label>
              <label data-ui-d33512b8={''} className={'lab-field'}>
                {'每批查询数 '}
                <select
                  data-ui-d33512b8={''}
                  value={Number.isNaN(form.batch) ? '' : (form.batch ?? '')}
                  onChange={($event: any) => {
                    form.batch = deskUI.numberInput($event.target.value)
                  }}
                >
                  {deskUI.entries([1, 8, 16, 32]).map(([n], $index1) => (
                    <option data-ui-d33512b8={''} key={n} value={n}>
                      {deskUI.text(n)}
                      {' 条'}
                    </option>
                  ))}
                </select>
              </label>
              <label data-ui-d33512b8={''} className={'lab-field'}>
                <span data-ui-d33512b8={''}>
                  {'噪声标准差 '}
                  <output data-ui-d33512b8={''}>{deskUI.text(form.noise.toFixed(2))}</output>
                </span>
                <input
                  data-ui-d33512b8={''}
                  type={'range'}
                  min={'0'}
                  max={'.4'}
                  step={'.01'}
                  value={Number.isNaN(form.noise) ? '' : (form.noise ?? '')}
                  onChange={($event: any) => {
                    form.noise = deskUI.numberInput($event.target.value)
                  }}
                />
              </label>
              <p data-ui-d33512b8={''} className={'lab-tip'}>
                {'抽取源商品，给每个向量分量加入高斯噪声，归一化后按余弦相似度找回排名第一的商品。'}
              </p>
              <div data-ui-d33512b8={''} className={'size'}>
                <span data-ui-d33512b8={''}>
                  {'数据类型 '}
                  <code data-ui-d33512b8={''}>{'FP32 × 512'}</code>
                </span>
                <span data-ui-d33512b8={''}>
                  {'向量库大小 '}
                  <code data-ui-d33512b8={''}>
                    {deskUI.text(mib(form.rows * 2048))}
                    {' MiB'}
                  </code>
                </span>
                <span data-ui-d33512b8={''}>
                  {'单批相似度矩阵 '}
                  <code data-ui-d33512b8={''}>
                    {deskUI.text(mib(form.rows * form.batch * 4))}
                    {' MiB'}
                  </code>
                </span>
              </div>
              <label data-ui-d33512b8={''} className={'lab-row continuous'}>
                <input
                  data-ui-d33512b8={''}
                  type={'checkbox'}
                  checked={!!form.continuous}
                  onChange={($event: any) => {
                    form.continuous = $event.target.checked
                  }}
                />
                {' 连续检索 4 秒'}
              </label>
              <button data-ui-d33512b8={''} disabled={lab.busy} className={'lab-button primary'}>
                <Play data-ui-d33512b8={''} size={15} />
                {'运行检索'}
              </button>
              <p data-ui-d33512b8={''} className={'lab-tip'}>
                {'计时使用固定种子的合成向量，与「相似图片」的用户图库分开。'}
                {deskUI.text(lab.device === 'cuda' ? 'CUDA 模式同时测量 CPU 基线。' : '')}
              </p>
              {form.rows === 1000000 ? (
                <p data-ui-d33512b8={''} className={'lab-tip caution'}>
                  {'百万库需要约 2.1 GiB 工作内存，CUDA 还需相近大小的可用显存。生成向量可能需十几秒。'}
                </p>
              ) : null}
            </form>
          </section>
          <div data-ui-d33512b8={''} className={'views'}>
            {result.value ? (
              <section data-ui-d33512b8={''} ref={deskUI.attach(output)} className={'lab-panel results'}>
                <div data-ui-d33512b8={''} className={'lab-row title'}>
                  <h2 data-ui-d33512b8={''}>
                    <ChartNoAxesColumn data-ui-d33512b8={''} size={18} />
                    {' 检索结果'}
                  </h2>
                  <span data-ui-d33512b8={''} className={'lab-tip'}>
                    {deskUI.text(result.value.rows / 10000)}
                    {' 万条 · 批量 '}
                    {deskUI.text(result.value.batch)}
                    {' · 噪声 '}
                    {deskUI.text(result.value.noise.toFixed(2))}
                  </span>
                </div>
                <div data-ui-d33512b8={''} role={'status'} className={'metrics'}>
                  <div data-ui-d33512b8={''}>
                    {'源商品命中'}
                    <b data-ui-d33512b8={''}>
                      {deskUI.text(result.value.hits)}
                      {' / '}
                      {deskUI.text(result.value.batch)}
                    </b>
                  </div>
                  <div data-ui-d33512b8={''}>
                    {deskUI.text(result.value.device.toUpperCase())}
                    {' 吞吐量'}
                    <b data-ui-d33512b8={''}>
                      {deskUI.text(fmt(current.value.gpuQps || current.value.cpuQps))}{' '}
                      <small data-ui-d33512b8={''}>{'条/秒'}</small>
                    </b>
                  </div>
                  {current.value.gpuMs ? (
                    <div data-ui-d33512b8={''}>
                      {'CPU / CUDA 一致数'}
                      <b data-ui-d33512b8={''}>
                        {deskUI.text(current.value.agree)}
                        {' / '}
                        {deskUI.text(current.value.batch)}
                      </b>
                    </div>
                  ) : null}
                  {current.value.gpuMs ? (
                    <div data-ui-d33512b8={''}>
                      {'加速比'}
                      <b data-ui-d33512b8={''}>
                        {deskUI.text(current.value.speedup.toFixed(2))}
                        {'×'}
                      </b>
                    </div>
                  ) : null}
                </div>
                <div data-ui-d33512b8={''} className={'bars'}>
                  <div data-ui-d33512b8={''} className={'line legend'}>
                    <span data-ui-d33512b8={''}>{'查询批量'}</span>
                    <span data-ui-d33512b8={''}>{'吞吐量（条/秒）'}</span>
                    <span data-ui-d33512b8={''}>{'每批耗时'}</span>
                  </div>
                  {deskUI.entries(rows.value).map(([row], $index2) => (
                    <div data-ui-d33512b8={''} key={row.device + row.batch} className={'line'}>
                      <span data-ui-d33512b8={''}>
                        {deskUI.text(row.device)}
                        {' × '}
                        {deskUI.text(row.batch)}
                      </span>
                      <div data-ui-d33512b8={''} className={'bar'}>
                        <i
                          data-ui-d33512b8={''}
                          className={deskUI.classes({
                            gpu: row.device === 'CUDA',
                          })}
                          style={deskUI.styles({
                            width: (100 * row.qps) / peak.value + '%',
                          })}
                        />
                        <code data-ui-d33512b8={''}>{deskUI.text(fmt(row.qps))}</code>
                      </div>
                      <code data-ui-d33512b8={''}>
                        {deskUI.text(ms(row.ms))}
                        {' ms'}
                      </code>
                    </div>
                  ))}
                </div>
                {current.value.gpuMs ? (
                  <p data-ui-d33512b8={''} className={'lab-tip'}>
                    {'向量库上传 '}
                    {deskUI.text(ms(result.value.uploadMs))}
                    {' ms，CUDA 缓冲区 '}
                    {deskUI.text(mib(result.value.allocatedBytes))}
                    {' MiB。每批耗时包含查询上传与索引取回，未计入建库和库上传。'}
                  </p>
                ) : null}
                <p data-ui-d33512b8={''} className={'lab-tip'}>
                  {'预热 1 次，测 '}
                  {deskUI.text(result.value.repeats)}
                  {' 次取中位数。吞吐量由每批条数除以中位耗时折算。'}
                </p>
                {result.value.continuous ? (
                  <div data-ui-d33512b8={''} className={'load'}>
                    <div data-ui-d33512b8={''} className={'lab-row'}>
                      <strong data-ui-d33512b8={''}>
                        {deskUI.text(result.value.device.toUpperCase())}
                        {' 连续检索'}
                      </strong>
                      <b data-ui-d33512b8={''}>
                        {deskUI.text(fmt(result.value.continuous.qps))}
                        {' 条/秒'}
                      </b>
                    </div>
                    <p data-ui-d33512b8={''}>
                      {'实测 '}
                      {deskUI.text(result.value.continuous.seconds.toFixed(3))}
                      {' 秒，完成 '}
                      {deskUI.text(fmt(result.value.continuous.iterations))}
                      {' 批，共 '}
                      {deskUI.text(fmt(result.value.continuous.queries))}
                      {' 条查询。'}
                    </p>
                  </div>
                ) : null}
                {current.value.batch > 1 ? (
                  <div data-ui-d33512b8={''} className={'estimate'}>
                    <label data-ui-d33512b8={''} className={'lab-field'}>
                      <span data-ui-d33512b8={''}>
                        {'相邻请求到达间隔 '}
                        <output data-ui-d33512b8={''}>
                          {deskUI.text(interval.value.toFixed(1))}
                          {' ms'}
                        </output>
                      </span>
                      <input
                        data-ui-d33512b8={''}
                        type={'range'}
                        min={'.1'}
                        max={'5'}
                        step={'.1'}
                        value={Number.isNaN(interval.value) ? '' : (interval.value ?? '')}
                        onChange={($event: any) => {
                          interval.value = deskUI.numberInput($event.target.value)
                        }}
                      />
                    </label>
                    <p data-ui-d33512b8={''}>
                      {'平均等候凑批 '}
                      <b data-ui-d33512b8={''}>
                        {deskUI.text((wait.value / 2).toFixed(2))}
                        {' ms'}
                      </b>
                      {'，第一条请求约在 '}
                      <b data-ui-d33512b8={''}>
                        {deskUI.text((wait.value + (current.value.gpuMs || current.value.cpuMs)).toFixed(2))}
                        {' ms'}
                      </b>
                      {' 后返回。'}
                    </p>
                    <p data-ui-d33512b8={''} className={'lab-tip'}>
                      {'按等间隔到达、凑满立即执行估算，忽略其他排队和网络时间。'}
                    </p>
                  </div>
                ) : null}
                <details data-ui-d33512b8={''}>
                  <summary data-ui-d33512b8={''}>
                    {'检索明细 · Top 1 '}
                    <ChevronDown data-ui-d33512b8={''} size={15} />
                  </summary>
                  <div data-ui-d33512b8={''} className={'table'}>
                    <table data-ui-d33512b8={''}>
                      <thead data-ui-d33512b8={''}>
                        <tr data-ui-d33512b8={''}>
                          <th data-ui-d33512b8={''}>{'查询'}</th>
                          <th data-ui-d33512b8={''}>{'源商品'}</th>
                          <th data-ui-d33512b8={''}>{'CPU 首位'}</th>
                          {current.value.gpuMs ? <th data-ui-d33512b8={''}>{'CUDA 首位'}</th> : null}
                          <th data-ui-d33512b8={''}>{'余弦相似度'}</th>
                        </tr>
                      </thead>
                      <tbody data-ui-d33512b8={''}>
                        {deskUI.entries(result.value.source).map(([id, i], $index3) => (
                          <tr data-ui-d33512b8={''} key={id}>
                            <td data-ui-d33512b8={''}>{deskUI.text(i + 1)}</td>
                            <td data-ui-d33512b8={''}>
                              {'#'}
                              {deskUI.text(id)}
                            </td>
                            <td
                              data-ui-d33512b8={''}
                              className={deskUI.classes({
                                miss: id !== current.value.cpuIds[i],
                              })}
                            >
                              {'#'}
                              {deskUI.text(current.value.cpuIds[i])}
                            </td>
                            {current.value.gpuMs ? (
                              <td
                                data-ui-d33512b8={''}
                                className={deskUI.classes({
                                  miss: id !== current.value.gpuIds[i],
                                })}
                              >
                                {'#'}
                                {deskUI.text(current.value.gpuIds[i])}
                              </td>
                            ) : null}
                            <td data-ui-d33512b8={''}>
                              {deskUI.text(result.value.similarity[i].toFixed(4))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p data-ui-d33512b8={''} className={'lab-tip'}>
                    {'红色编号表示没有找回源商品。相似度使用本次设备选出的首位商品与查询向量重算。'}
                  </p>
                </details>
              </section>
            ) : null}
            {history.value.length > 1 ? (
              <section data-ui-d33512b8={''} className={'lab-panel'}>
                <h2 data-ui-d33512b8={''}>{'最近运行'}</h2>
                <div data-ui-d33512b8={''} className={'table'}>
                  <table data-ui-d33512b8={''}>
                    <thead data-ui-d33512b8={''}>
                      <tr data-ui-d33512b8={''}>
                        <th data-ui-d33512b8={''}>{'设备'}</th>
                        <th data-ui-d33512b8={''}>{'容量'}</th>
                        <th data-ui-d33512b8={''}>{'噪声'}</th>
                        <th data-ui-d33512b8={''}>{'命中 / 批量'}</th>
                        <th data-ui-d33512b8={''}>{'耗时'}</th>
                        <th data-ui-d33512b8={''}>{'吞吐量'}</th>
                      </tr>
                    </thead>
                    <tbody data-ui-d33512b8={''}>
                      {deskUI.entries(history.value).map(([r, i], $index4) => (
                        <tr data-ui-d33512b8={''} key={i}>
                          <td data-ui-d33512b8={''}>{deskUI.text(r.device.toUpperCase())}</td>
                          <td data-ui-d33512b8={''}>
                            {deskUI.text(r.rows / 10000)}
                            {' 万'}
                          </td>
                          <td data-ui-d33512b8={''}>{deskUI.text(r.noise.toFixed(2))}</td>
                          <td data-ui-d33512b8={''}>
                            {deskUI.text(r.hits)}
                            {' / '}
                            {deskUI.text(r.batch)}
                          </td>
                          <td data-ui-d33512b8={''}>
                            {deskUI.text(ms(r.ms))}
                            {' ms'}
                          </td>
                          <td data-ui-d33512b8={''}>
                            {deskUI.text(fmt(r.qps))}
                            {' 条/秒'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : null}
            <Gallery data-ui-d33512b8={''} lab={lab} />
          </div>
        </div>
      </Lab>
    </>
  )
})
