import * as React from 'react'
import * as deskUI from '../classroom/desk/state'
import { ChartNoAxesCombined, Download, ImagePlus, Network, Play, X } from 'lucide-react'
import Lab from '../accelerator/Lab.tsx'
import { useLab } from '../accelerator/lab'
import Plots from './plots.tsx'
import { glyphs, templates, preview, toGrayscale, predict } from './glyphs.js'
import './App.module-view.css'

export default deskUI.view('App', ($input, $send) => {
  const lab = useLab('train')
  const form = deskUI.store({
    method: 'full',
    noise: 0.28,
    samples: 512,
    width: 32,
    rate: 0.01,
    batch: 64,
    epochs: 12,
    rank: 4,
  })
  const fields = [
    ['samples', '训练样本', [256, 512, 1024]],
    ['noise', '噪声强度', [0.12, 0.28, 0.45, 0.65]],
    ['width', '隐藏单元', [16, 32, 64, 128]],
    ['rate', '学习率', [0.001, 0.003, 0.01, 0.03]],
    ['batch', '批大小', [32, 64, 128]],
    ['epochs', '训练轮数', [4, 8, 12, 24]],
  ]
  const methods = {
    full: '全量训练',
    lora: 'LoRA 微调',
  }
  const versions = deskUI.handle([]),
    current = deskUI.handle(null),
    filter = deskUI.cell(null),
    custom = deskUI.handle([])
  const label = deskUI.cell(0),
    invert = deskUI.cell(false),
    reading = deskUI.cell(false),
    input = deskUI.cell(null)
  let revision = 0,
    version = 0
  const live = deskUI.derive(() => (lab.busy && lab.progress?.history?.length ? lab.progress : null))
  const gpu = deskUI.derive(() => lab.status?.gpu)
  const percent = (x) => (x * 100).toFixed(1) + '%'
  const last = (run) => run.history.at(-1)
  const trainable = deskUI.derive(() =>
    form.method === 'full' ? 145 * form.width + (form.width + 1) * 4 : (145 + form.width) * form.rank,
  )
  const samples = deskUI.derive(
    () =>
      current.value?.test.filter((x) =>
        filter.value
          ? x.label === filter.value[0] && x.predicted === filter.value[1]
          : x.label !== x.predicted,
      ) || [],
  )
  const comparison = deskUI.derive(() =>
    versions.value.find(
      (x) => x.key === current.value?.key && x.config.method !== current.value.config.method,
    ),
  )
  const resultLabel = (run) => (run.config.method === 'lora' ? 'LoRA · r' + run.config.rank : '全量')
  async function train() {
    const values = {
      ...form,
    }
    const { method, rank, ...comparable } = values
    const key = JSON.stringify([revision, lab.device, comparable])
    const data = await lab.run({
      ...values,
      extra: custom.value,
    })
    if (!data) return
    const record = {
      ...data,
      key,
      version: ++version,
    }
    versions.value = [record, ...versions.value].slice(0, 8)
    choose(record)
    if (comparison.value) lab.finish()
  }
  function choose(record) {
    current.value = record
    filter.value = null
  }
  function download() {
    const r = current.value
    const data = JSON.stringify({
      ...r.checkpoint,
      glyphs,
      config: r.config,
      history: r.history,
      matrix: r.matrix,
    })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(
      new Blob([data], {
        type: 'application/json',
      }),
    )
    link.download = 'glyph-mlp-v' + r.version + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  async function importSamples(event) {
    const files = [...event.target.files]
    event.target.value = ''
    if (!files.length) return
    reading.value = true
    lab.error = ''
    const added = []
    try {
      if (custom.value.length + files.length > 64) throw Error('可添加的样本总数为 64 张。')
      for (const file of files)
        added.push({
          pixels: await toGrayscale(file, invert.value),
          label: label.value,
        })
      custom.value = [...custom.value, ...added]
      revision++
    } catch (e) {
      lab.error = e instanceof DOMException ? '图片无法解码，请更换文件。' : e.message
    } finally {
      reading.value = false
    }
  }
  function remove(i) {
    custom.value = custom.value.filter((_, j) => j !== i)
    revision++
  }
  return () => (
    <>
      <Lab
        {...deskUI.attributeProps($input)}
        data-ui-14999b6f={''}
        lab={lab}
        title={'训练图形分类器'}
        subtitle={'让网络识别偏移、带噪声的图形。用同一份预训练权重比较全量更新与 LoRA。'}
      >
        <div data-ui-14999b6f={''} className={'lab-grid'}>
          <form
            data-ui-14999b6f={''}
            className={'lab-panel lab-fields'}
            onSubmit={($event: any) => {
              $event.preventDefault()
              deskUI.invoke(train, $event)
            }}
          >
            <h2 data-ui-14999b6f={''}>{'训练配置'}</h2>
            <fieldset data-ui-14999b6f={''} disabled={lab.busy || reading.value} className={'lab-fields'}>
              <div data-ui-14999b6f={''} role={'group'} aria-label={'更新方式'} className={'method'}>
                {deskUI.entries(methods).map(([name, id], $index0) => (
                  <button
                    data-ui-14999b6f={''}
                    key={id}
                    type={'button'}
                    aria-pressed={form.method === id}
                    onClick={($event: any) => {
                      form.method = id
                    }}
                  >
                    {deskUI.text(name)}
                  </button>
                ))}
              </div>
              <div data-ui-14999b6f={''} className={'options'}>
                {deskUI.entries(fields).map(([[id, title, options]], $index1) => (
                  <label data-ui-14999b6f={''} key={id} className={'lab-field'}>
                    {deskUI.text(title)}{' '}
                    <select
                      data-ui-14999b6f={''}
                      value={form[id] ?? ''}
                      aria-label={title}
                      onChange={($event: any) => {
                        form[id] = deskUI.numberInput($event.target.value)
                      }}
                    >
                      {deskUI.entries(options).map(([n], $index2) => (
                        <option data-ui-14999b6f={''} key={n} value={n}>
                          {deskUI.text(n)}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              {form.method === 'lora' ? (
                <label data-ui-14999b6f={''} className={'lab-field'}>
                  {'低秩矩阵的秩 '}
                  <select
                    data-ui-14999b6f={''}
                    value={form.rank ?? ''}
                    aria-label={'低秩矩阵的秩'}
                    onChange={($event: any) => {
                      form.rank = deskUI.numberInput($event.target.value)
                    }}
                  >
                    {deskUI.entries([2, 4, 8]).map(([n], $index3) => (
                      <option data-ui-14999b6f={''} key={n} value={n}>
                        {deskUI.text(n)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <p data-ui-14999b6f={''} className={'lab-tip'}>
                {deskUI.text(
                  form.method === 'full'
                    ? '更新两个全连接层和偏置。'
                    : '冻结原网络，只在第一层学习两个低秩矩阵。',
                )}
                {'本次更新 '}
                <b data-ui-14999b6f={''}>{deskUI.text(trainable.value.toLocaleString())}</b>
                {' 个参数。'}
              </p>
              <button
                data-ui-14999b6f={''}
                type={'submit'}
                disabled={!lab.status?.ready}
                className={'lab-button primary'}
              >
                <Play data-ui-14999b6f={''} size={15} />
                {deskUI.text(lab.busy ? '训练中…' : '开始训练')}
              </button>
            </fieldset>
            <details data-ui-14999b6f={''}>
              <summary data-ui-14999b6f={''}>
                {'添加标注图片 · '}
                {deskUI.text(custom.value.length)}
                {' / 64'}
              </summary>
              <fieldset
                data-ui-14999b6f={''}
                disabled={lab.busy || reading.value}
                className={'lab-fields extra'}
              >
                <label data-ui-14999b6f={''} className={'lab-field'}>
                  {'所选图片的真实类别 '}
                  <select
                    data-ui-14999b6f={''}
                    value={label.value ?? ''}
                    aria-label={'所选图片的真实类别'}
                    onChange={($event: any) => {
                      label.value = $event.target.value
                    }}
                  >
                    {deskUI.entries(glyphs).map(([name, i], $index4) => (
                      <option data-ui-14999b6f={''} key={name} value={i}>
                        {deskUI.text(name)}
                      </option>
                    ))}
                  </select>
                </label>
                <label data-ui-14999b6f={''} className={'lab-row'}>
                  <input
                    data-ui-14999b6f={''}
                    type={'checkbox'}
                    checked={!!invert.value}
                    onChange={($event: any) => {
                      invert.value = $event.target.checked
                    }}
                  />
                  {'白底深色图形，反转颜色'}
                </label>
                <input
                  data-ui-14999b6f={''}
                  ref={deskUI.attach(input)}
                  type={'file'}
                  hidden={true}
                  multiple={true}
                  accept={'image/png,image/jpeg,image/webp'}
                  onChange={importSamples}
                />
                <button
                  data-ui-14999b6f={''}
                  type={'button'}
                  className={'lab-button'}
                  onClick={($event: any) => {
                    input.value.click()
                  }}
                >
                  <ImagePlus data-ui-14999b6f={''} size={15} />
                  {deskUI.text(reading.value ? '读取中…' : '选择图片')}
                </button>
                <p data-ui-14999b6f={''} className={'lab-tip'}>
                  {'每张不超过 4 MiB。缩为 12 × 12 灰度图后加入本机训练集，测试集保持不变。'}
                </p>
                <div data-ui-14999b6f={''} className={'lab-row'}>
                  {deskUI.entries(custom.value).map(([image, i], $index5) => (
                    <button
                      data-ui-14999b6f={''}
                      key={i}
                      type={'button'}
                      aria-label={'移除样本 ' + (i + 1)}
                      className={'sample'}
                      onClick={($event: any) => {
                        remove(i)
                      }}
                    >
                      <canvas
                        data-ui-14999b6f={''}
                        ref={($el: any) => {
                          ;((el) => preview(el, image.pixels))($el)
                        }}
                        width={'12'}
                        height={'12'}
                      />{' '}
                      {deskUI.text(glyphs[image.label])}
                      <X data-ui-14999b6f={''} size={10} />
                    </button>
                  ))}
                </div>
              </fieldset>
            </details>
          </form>
          <div data-ui-14999b6f={''} className={'lab-fields main'}>
            {lab.busy ? (
              <section data-ui-14999b6f={''} className={'lab-panel lab-fields'}>
                <div data-ui-14999b6f={''} className={'lab-row spread'}>
                  <h2 data-ui-14999b6f={''}>{'训练进度'}</h2>
                  {lab.device === 'cuda' && gpu.value?.used != null && gpu.value?.total ? (
                    <span data-ui-14999b6f={''} className={'lab-tip'}>
                      {'整卡显存 '}
                      {deskUI.text(gpu.value.used)}
                      {' / '}
                      {deskUI.text(gpu.value.total)}
                      {' MiB'}
                    </span>
                  ) : null}
                </div>
                {live.value ? (
                  <React.Fragment>
                    <div data-ui-14999b6f={''} role={'status'} className={'lab-row spread'}>
                      <b data-ui-14999b6f={''}>
                        {'第 '}
                        {deskUI.text(live.value.history.length - 1)}
                        {' / '}
                        {deskUI.text(live.value.epochs)}
                        {' 轮'}
                      </b>
                      <span data-ui-14999b6f={''}>
                        {'训练损失 '}
                        {deskUI.text(last(live.value).loss.toFixed(3))}
                      </span>
                      <span data-ui-14999b6f={''}>
                        {'测试准确率 '}
                        {deskUI.text(percent(last(live.value).accuracy))}
                      </span>
                    </div>
                    <progress
                      data-ui-14999b6f={''}
                      aria-label={'已完成轮数'}
                      value={live.value.history.length - 1}
                      max={live.value.epochs}
                    />
                    <Plots data-ui-14999b6f={''} history={live.value.history} epochs={live.value.epochs} />
                  </React.Fragment>
                ) : (
                  <p data-ui-14999b6f={''} role={'status'} className={'lab-tip'}>
                    {'等待预训练基线。短任务可能直接显示最终曲线。'}
                  </p>
                )}
              </section>
            ) : null}
            {!current.value && !lab.busy ? (
              <section data-ui-14999b6f={''} className={'lab-panel lab-fields'}>
                <div data-ui-14999b6f={''} className={'lab-row spread'}>
                  <h2 data-ui-14999b6f={''}>{'图形数据集'}</h2>
                  <span data-ui-14999b6f={''} className={'lab-tip'}>
                    {'4 类 · 单通道 · 12 × 12 像素'}
                  </span>
                </div>
                <div data-ui-14999b6f={''} className={'shapes'}>
                  {deskUI.entries(templates).map(([pixels, i], $index6) => (
                    <figure data-ui-14999b6f={''} key={i}>
                      <canvas
                        data-ui-14999b6f={''}
                        ref={($el: any) => {
                          ;((el) => preview(el, pixels))($el)
                        }}
                        width={'12'}
                        height={'12'}
                        aria-label={glyphs[i] + '模板'}
                      />
                      <figcaption data-ui-14999b6f={''}>{deskUI.text(glyphs[i])}</figcaption>
                      <small data-ui-14999b6f={''}>
                        {'训练 '}
                        {deskUI.text(form.samples / 4 + custom.value.filter((x) => x.label === i).length)}
                        {' · 测试 32'}
                      </small>
                    </figure>
                  ))}
                </div>
                <p data-ui-14999b6f={''} className={'lab-tip'}>
                  {
                    '上方是无噪声模板。基础模型先学习 256 张轻微偏移的图像，再适应带噪声的训练集。每次运行都用固定种子重新生成数据。'
                  }
                </p>
              </section>
            ) : null}
            {!current.value && !lab.busy ? (
              <section data-ui-14999b6f={''} className={'lab-panel lab-fields'}>
                <h2 data-ui-14999b6f={''} className={'lab-row'}>
                  <Network data-ui-14999b6f={''} size={18} />
                  {'网络结构'}
                </h2>
                <div data-ui-14999b6f={''} className={'net'}>
                  {deskUI
                    .entries(['灰度输入', '隐藏层 · tanh', '输出 · softmax'])
                    .map(([layer, i], $index7) => (
                      <div data-ui-14999b6f={''} key={layer}>
                        <div data-ui-14999b6f={''} aria-hidden={'true'} className={'nodes'}>
                          {deskUI.entries([12, Math.log2(form.width), 4][i]).map(([n], $index8) => (
                            <i data-ui-14999b6f={''} key={n} />
                          ))}
                        </div>
                        <b data-ui-14999b6f={''}>{deskUI.text([144, form.width, 4][i])}</b>
                        {deskUI.text(layer)}
                      </div>
                    ))}
                </div>
                <p data-ui-14999b6f={''} className={'lab-tip'}>
                  {
                    '运行后查看训练损失曲线、测试准确率和错分样本。CUDA 加速矩阵乘法，小规模训练的传输开销可能高于计算时间。'
                  }
                </p>
              </section>
            ) : null}
            {current.value && !lab.busy ? (
              <React.Fragment>
                <section data-ui-14999b6f={''} className={'lab-panel lab-fields'}>
                  <div data-ui-14999b6f={''} className={'lab-row spread'}>
                    <h2 data-ui-14999b6f={''} className={'lab-row'}>
                      <ChartNoAxesCombined data-ui-14999b6f={''} size={18} />
                      {'版本 '}
                      {deskUI.text(current.value.version)}
                      {' · '}
                      {deskUI.text(resultLabel(current.value))}
                      {' · '}
                      {deskUI.text(current.value.device.toUpperCase())}
                    </h2>
                    <button data-ui-14999b6f={''} onClick={download} className={'lab-button'}>
                      <Download data-ui-14999b6f={''} size={15} />
                      {'导出权重'}
                    </button>
                  </div>
                  <div data-ui-14999b6f={''} role={'status'} className={'stats'}>
                    <div data-ui-14999b6f={''}>
                      {'训练损失'}
                      <b data-ui-14999b6f={''}>{deskUI.text(last(current.value).loss.toFixed(3))}</b>
                    </div>
                    <div data-ui-14999b6f={''}>
                      {'测试准确率'}
                      <b data-ui-14999b6f={''}>{deskUI.text(percent(last(current.value).accuracy))}</b>
                    </div>
                    <div data-ui-14999b6f={''}>
                      {'更新参数'}
                      <b data-ui-14999b6f={''}>{deskUI.text(current.value.trainable.toLocaleString())}</b>
                    </div>
                    <div data-ui-14999b6f={''}>
                      {'训练与评估'}
                      <b data-ui-14999b6f={''}>
                        {deskUI.text(current.value.ms.toFixed(1))}
                        {' ms'}
                      </b>
                    </div>
                  </div>
                  <Plots data-ui-14999b6f={''} history={current.value.history} />
                  <p data-ui-14999b6f={''} className={'lab-tip'}>
                    {'第 0 轮是预训练基线。'}
                    {deskUI.text(current.value.trainSize)}
                    {' 张训练图，'}
                    {deskUI.text(current.value.testSize)}
                    {' 张测试图，隐藏层 '}
                    {deskUI.text(current.value.config.width)}
                    {' 单元，噪声 '}
                    {deskUI.text(current.value.config.noise)}
                    {'，学习率 '}
                    {deskUI.text(current.value.config.rate)}
                    {'，批大小 '}
                    {deskUI.text(current.value.config.batch)}
                    {'。'}
                  </p>
                </section>
                <section data-ui-14999b6f={''} className={'lab-panel lab-fields'}>
                  <div data-ui-14999b6f={''} className={'lab-row spread'}>
                    <h2 data-ui-14999b6f={''}>{'版本对照'}</h2>
                    <span data-ui-14999b6f={''} className={'lab-tip'}>
                      {'当前页最近 8 次 · 点击切换'}
                    </span>
                  </div>
                  <div data-ui-14999b6f={''} className={'history'}>
                    {deskUI.entries(versions.value).map(([v], $index9) => (
                      <button
                        data-ui-14999b6f={''}
                        key={v.version}
                        aria-pressed={current.value === v}
                        onClick={($event: any) => {
                          choose(v)
                        }}
                      >
                        <b data-ui-14999b6f={''}>
                          {'V'}
                          {deskUI.text(v.version)}
                          {' · '}
                          {deskUI.text(resultLabel(v))}
                        </b>
                        <span data-ui-14999b6f={''}>
                          {deskUI.text(v.device.toUpperCase())}
                          {' · '}
                          {deskUI.text(v.config.epochs)}
                          {' 轮'}
                        </span>
                        <span data-ui-14999b6f={''}>
                          {deskUI.text(v.trainable)}
                          {' 参数'}
                        </span>
                        <b data-ui-14999b6f={''}>{deskUI.text(percent(last(v).accuracy))}</b>
                      </button>
                    ))}
                  </div>
                  {comparison.value ? (
                    <p data-ui-14999b6f={''} className={'lab-tip'}>
                      {'配对版本 V'}
                      {deskUI.text(comparison.value.version)}
                      {' 的数据、设备和训练设置相同。当前版本与它的准确率相差 '}
                      {deskUI.text(
                        Math.abs(
                          100 * (last(current.value).accuracy - last(comparison.value).accuracy),
                        ).toFixed(2),
                      )}
                      {' 个百分点。'}
                    </p>
                  ) : (
                    <p data-ui-14999b6f={''} className={'lab-tip'}>
                      {'保持数据、设备和其他设置不变，切换到'}
                      {deskUI.text(current.value.config.method === 'full' ? ' LoRA 微调' : '全量训练')}
                      {'后再试一次。'}
                    </p>
                  )}
                </section>
                <section data-ui-14999b6f={''} className={'lab-panel inspect'}>
                  <div data-ui-14999b6f={''}>
                    <h2 data-ui-14999b6f={''}>{'混淆矩阵'}</h2>
                    <p data-ui-14999b6f={''} className={'lab-tip'}>
                      {'行是真实类别，列是模型预测。点击数字筛选。'}
                    </p>
                    <table data-ui-14999b6f={''}>
                      <thead data-ui-14999b6f={''}>
                        <tr data-ui-14999b6f={''}>
                          <th data-ui-14999b6f={''} scope={'col'}>
                            {'实际'}
                          </th>
                          {deskUI.entries(glyphs).map(([name], $index10) => (
                            <th data-ui-14999b6f={''} key={name}>
                              {deskUI.text(name)}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody data-ui-14999b6f={''}>
                        {deskUI.entries(current.value.matrix).map(([row, i], $index11) => (
                          <tr data-ui-14999b6f={''} key={i}>
                            <th data-ui-14999b6f={''}>{deskUI.text(glyphs[i])}</th>
                            {deskUI.entries(row).map(([n, j], $index12) => (
                              <td data-ui-14999b6f={''} key={j}>
                                <button
                                  data-ui-14999b6f={''}
                                  disabled={!n}
                                  aria-pressed={filter.value?.[0] === i && filter.value?.[1] === j}
                                  aria-label={glyphs[i] + '预测为' + glyphs[j] + '共' + n + '张'}
                                  style={deskUI.styles({
                                    '--shade': i === j ? 'var(--green)' : 'var(--orange)',
                                    '--amount': 6 + n * 0.8 + '%',
                                  })}
                                  onClick={($event: any) => {
                                    filter.value = [i, j]
                                  }}
                                >
                                  {deskUI.text(n)}
                                </button>
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div data-ui-14999b6f={''}>
                    <div data-ui-14999b6f={''} className={'lab-row spread'}>
                      <h2 data-ui-14999b6f={''}>
                        {deskUI.text(
                          filter.value
                            ? glyphs[filter.value[0]] + ' → ' + glyphs[filter.value[1]]
                            : '错分样本',
                        )}
                        {' · '}
                        {deskUI.text(samples.value.length)}
                      </h2>
                      {filter.value ? (
                        <button
                          data-ui-14999b6f={''}
                          className={'clear'}
                          onClick={($event: any) => {
                            filter.value = null
                          }}
                        >
                          {'查看全部错分'}
                        </button>
                      ) : null}
                    </div>
                    <p data-ui-14999b6f={''} className={'lab-tip'}>
                      {'真实 → 预测 · 模型对该预测的置信度'}
                    </p>
                    <div data-ui-14999b6f={''} tabIndex={0} className={'gallery'}>
                      {deskUI.entries(samples.value).map(([s, i], $index13) => (
                        <figure data-ui-14999b6f={''} key={i}>
                          <canvas
                            data-ui-14999b6f={''}
                            ref={($el: any) => {
                              ;((el) => preview(el, s.pixels))($el)
                            }}
                            width={'12'}
                            height={'12'}
                          />
                          <figcaption data-ui-14999b6f={''}>
                            {deskUI.text(glyphs[s.label])}
                            {' → '}
                            {deskUI.text(glyphs[s.predicted])}
                            <br data-ui-14999b6f={''} />
                            {deskUI.text(percent(s.score))}
                          </figcaption>
                        </figure>
                      ))}
                      {!samples.value.length ? (
                        <p data-ui-14999b6f={''} className={'lab-tip'}>
                          {'本次测试集没有错分。'}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </section>
                {custom.value.length ? (
                  <section data-ui-14999b6f={''} className={'lab-panel lab-fields'}>
                    <h2 data-ui-14999b6f={''}>{'用选中权重识别当前补充样本'}</h2>
                    <div data-ui-14999b6f={''} tabIndex={0} className={'gallery'}>
                      {deskUI.entries(custom.value).map(([s, i], $index14) => (
                        <figure data-ui-14999b6f={''} key={i}>
                          <canvas
                            data-ui-14999b6f={''}
                            ref={($el: any) => {
                              ;((el) => preview(el, s.pixels))($el)
                            }}
                            width={'12'}
                            height={'12'}
                          />
                          <figcaption data-ui-14999b6f={''}>
                            {deskUI.text(glyphs[s.label])}
                            {' → '}
                            {deskUI.text(predict(current.value.checkpoint.weights, s.pixels).label)}
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                  </section>
                ) : null}
              </React.Fragment>
            ) : null}
          </div>
        </div>
      </Lab>
    </>
  )
})
