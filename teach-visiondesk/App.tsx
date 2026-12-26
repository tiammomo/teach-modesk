import * as React from 'react'
import * as deskUI from '../classroom/desk/state'
import { ArrowLeftRight, Download, Pipette, Play, RotateCcw, Upload, Images } from 'lucide-react'
import GlyphReader from '../teach-traindesk/GlyphReader.tsx'
import { train2x } from './super-resolution.mjs'
import Lab from '../accelerator/Lab.tsx'
import { useLab } from '../accelerator/lab'
import { camera, swatches } from './sample.mjs'
import { createFilter, makeCanvas, fit, colorFromHex, histogram } from './filter.mjs'
import './App.module-view.css'

export default deskUI.view('App', ($input, $send) => {
  const lab = useLab('vision')
  const defaults = () => ({
    denoise: 68,
    remove: false,
    key: swatches[0][0],
    tolerance: 62,
    scale: 1 as number | 'learn',
  })
  const params = deskUI.store(defaults())
  const source = deskUI.cell(),
    result = deskUI.cell(),
    fileInput = deskUI.cell()
  const split = deskUI.cell(50),
    selected = deskUI.cell(0),
    items = deskUI.cell([])
  const busy = deskUI.cell(false),
    action = deskUI.cell(''),
    backend = deskUI.cell('webgl'),
    webgl = deskUI.cell(false)
  const picking = deskUI.cell(false),
    analysis = deskUI.cell(null),
    downloads = deskUI.cell([]),
    dirty = deskUI.cell(false)
  const item = deskUI.derive(() => items.value[selected.value])
  const temporary = makeCanvas(1, 1)
  let filter,
    completed = false,
    stopped = false
  const tick = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  function revoke() {
    downloads.value.forEach((file) => URL.revokeObjectURL(file.url))
    downloads.value = []
  }
  function updateParams() {
    revoke()
    dirty.value = true
  }
  deskUI.track([params, backend], updateParams, {
    flush: 'sync',
  })
  function setSource(entries) {
    revoke()
    items.value = entries
    selected.value = 0
    picking.value = false
    split.value = 50
    analysis.value = null
    dirty.value = true
  }
  function demo() {
    if (busy.value) return
    const photo = makeCanvas(864, 510, true)
    camera(photo, {
      noise: true,
    })
    Object.assign(params, defaults())
    setSource([
      {
        name: '相机示例.png',
        photo,
        demo: true,
      },
    ])
    render()
  }
  async function readFiles(e) {
    const files = [...e.target.files]
    e.target.value = ''
    if (!files.length || busy.value) return
    busy.value = true
    action.value = '读取图片'
    lab.error = ''
    try {
      if (files.length > 6) throw Error('每批最多导入 6 张图片。')
      const entries = []
      for (const file of files) {
        if (file.size > 20 * 1024 ** 2 || !/^image\/(png|jpeg|webp)$/.test(file.type))
          throw Error('请选择单张不超过 20 MiB 的 PNG、JPEG 或 WebP。')
        const bitmap = await createImageBitmap(file).catch(() => {
          throw Error('图片解码失败，请检查文件。')
        })
        try {
          const [w, h] = fit(bitmap.width, bitmap.height, 2048)
          const photo = makeCanvas(w, h, true)
          photo.getContext('2d').drawImage(bitmap, 0, 0, w, h)
          entries.push({
            name: file.name,
            photo,
            resized: w !== bitmap.width || h !== bitmap.height,
          })
        } finally {
          bitmap.close()
        }
      }
      if (stopped) return
      setSource(entries)
      params.remove = false
      params.scale = 1
      params.denoise = 40
    } catch (e) {
      lab.error = e.message
      return
    } finally {
      busy.value = false
    }
    render()
  }
  function calculate(entry, output) {
    const photo = entry.photo
    const start = performance.now()
    let engine = filter.render(
      photo,
      temporary,
      {
        denoise: params.denoise,
        key: params.remove ? colorFromHex(params.key) : null,
        tolerance: params.tolerance,
      },
      backend.value,
    )
    const ctx = output.getContext('2d', {
      willReadFrequently: true,
    })
    let training
    if (params.scale === 'learn') {
      const input = temporary.getContext('2d').getImageData(0, 0, photo.width, photo.height)
      const began = performance.now()
      const model = train2x(input.data, photo.width, photo.height)
      training = {
        samples: model.samples,
        ms: performance.now() - began,
      }
      engine = filter.render(temporary, output, model, backend.value)
    } else {
      output.width = photo.width * params.scale
      output.height = photo.height * params.scale
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(temporary, 0, 0, output.width, output.height)
    }
    if (!filter.available) {
      webgl.value = false
      backend.value = 'cpu'
    }
    const pixels = ctx.getImageData(0, 0, output.width, output.height).data
    const elapsed = performance.now() - start
    const { bins, transparent } = histogram(pixels)
    const max = Math.max(...bins, 1)
    return {
      engine,
      training,
      elapsed,
      width: output.width,
      height: output.height,
      bars: [...bins].map((v) => (v ? Math.max(2, (v / max) * 100) : 0)),
      coverage: transparent / (pixels.length / 4),
    }
  }
  function showCurrent() {
    const photo = item.value.photo
    const canvas = source.value
    canvas.width = photo.width
    canvas.height = photo.height
    canvas.getContext('2d').drawImage(photo, 0, 0)
    analysis.value = calculate(item.value, result.value)
    dirty.value = false
  }
  async function render(index = selected.value) {
    if (busy.value || !items.value.length) return
    busy.value = true
    picking.value = false
    action.value = '正在处理'
    lab.error = ''
    try {
      await tick()
      if (stopped) return
      selected.value = index
      showCurrent()
    } catch (e) {
      lab.error = e.message
      dirty.value = true
    } finally {
      busy.value = false
    }
  }
  function checkSplit() {
    if (
      !completed &&
      !dirty.value &&
      !busy.value &&
      item.value?.demo &&
      params.remove &&
      analysis.value?.coverage > 0.2 &&
      analysis.value.coverage < 0.85 &&
      split.value <= 30
    ) {
      completed = true
      lab.finish()
    }
  }
  function sample(event) {
    if (!picking.value || busy.value) return
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect()
    const photo = item.value.photo
    const x = Math.max(
      0,
      Math.min(photo.width - 1, Math.floor(((event.clientX - left) * photo.width) / width)),
    )
    const y = Math.max(
      0,
      Math.min(photo.height - 1, Math.floor(((event.clientY - top) * photo.height) / height)),
    )
    const rgb = photo.getContext('2d').getImageData(x, y, 1, 1).data
    params.key = '#' + [...rgb.slice(0, 3)].map((c) => c.toString(16).padStart(2, '0')).join('')
    picking.value = false
  }
  const encode = (canvas) =>
    new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('无法生成 PNG。'))), 'image/png'),
    )
  async function save(all = false) {
    if (busy.value || !item.value) return
    busy.value = true
    lab.error = ''
    action.value = '生成 PNG'
    revoke()
    try {
      const entries = all ? items.value : [item.value]
      const buffer = makeCanvas(1, 1, true)
      if (dirty.value) showCurrent()
      for (const [index, entry] of entries.entries()) {
        action.value = '导出 ' + (index + 1) + ' / ' + entries.length
        await tick()
        if (stopped) return
        if (entry !== item.value) calculate(entry, buffer)
        const blob = await encode(entry === item.value ? result.value : buffer)
        if (stopped) return
        const name = entry.name.replace(/\.[^.]+$/, '') + '-处理.png'
        const url = URL.createObjectURL(blob)
        downloads.value.push({
          name,
          url,
        })
        if (!all) {
          const link = document.createElement('a')
          link.href = url
          link.download = name
          link.click()
        }
      }
    } catch (e) {
      lab.error = e.message
    } finally {
      busy.value = false
    }
  }
  deskUI.mountEffect(() => {
    filter = createFilter()
    webgl.value = filter.available
    if (!webgl.value) backend.value = 'cpu'
    demo()
  })
  deskUI.cleanupEffect(() => {
    stopped = true
    filter?.dispose()
    revoke()
  })
  return () => (
    <>
      <Lab
        {...deskUI.attributeProps($input)}
        data-ui-832ec5db={''}
        lab={lab}
        title={'图像处理'}
        subtitle={'逐像素对比保边降噪和色键分离的效果。图片仅在此浏览器中处理。'}
        browser={true}
      >
        <div data-ui-832ec5db={''} className={'lab-grid'}>
          <section data-ui-832ec5db={''} className={'lab-panel lab-fields'}>
            <div data-ui-832ec5db={''} className={'lab-row'}>
              <button
                data-ui-832ec5db={''}
                disabled={busy.value}
                className={'lab-button'}
                onClick={($event: any) => {
                  fileInput.value.click()
                }}
              >
                <Upload data-ui-832ec5db={''} size={15} />
                {'导入图片'}
              </button>
              <button data-ui-832ec5db={''} disabled={busy.value} onClick={demo} className={'lab-button'}>
                <RotateCcw data-ui-832ec5db={''} size={15} />
                {'重置示例'}
              </button>
              <input
                data-ui-832ec5db={''}
                hidden={true}
                ref={deskUI.attach(fileInput)}
                type={'file'}
                multiple={true}
                accept={'image/png,image/jpeg,image/webp'}
                onChange={readFiles}
                aria-label={'选择图片'}
              />
            </div>
            <p data-ui-832ec5db={''} className={'lab-tip'}>
              {'单张 ≤ 20 MiB，最多 6 张。长边超出 2048 像素时按比例缩小。'}
            </p>
            <fieldset data-ui-832ec5db={''} disabled={busy.value} className={'lab-fields'}>
              <label data-ui-832ec5db={''} className={'lab-field'}>
                {'处理引擎 '}
                <select
                  data-ui-832ec5db={''}
                  value={backend.value ?? ''}
                  onChange={($event: any) => {
                    backend.value = $event.target.value
                  }}
                >
                  <option data-ui-832ec5db={''} value={'webgl'} disabled={!webgl.value}>
                    {'WebGL 2 '}
                    {deskUI.text(webgl.value ? '· 片元着色器' : '不可用')}
                  </option>
                  <option data-ui-832ec5db={''} value={'cpu'}>
                    {'CPU · JavaScript'}
                  </option>
                </select>
              </label>
              <label data-ui-832ec5db={''} className={'slider'}>
                <span data-ui-832ec5db={''}>{'保边降噪'}</span>
                <b data-ui-832ec5db={''}>
                  {deskUI.text(params.denoise)}
                  {'%'}
                </b>
                <input
                  data-ui-832ec5db={''}
                  value={params.denoise ?? ''}
                  type={'range'}
                  min={'0'}
                  max={'100'}
                  aria-label={'保边降噪'}
                  onChange={($event: any) => {
                    params.denoise = deskUI.numberInput($event.target.value)
                  }}
                />
              </label>
              <label data-ui-832ec5db={''} className={'toggle'}>
                <input
                  data-ui-832ec5db={''}
                  type={'checkbox'}
                  checked={!!params.remove}
                  onChange={($event: any) => {
                    params.remove = $event.target.checked
                    picking.value = false
                  }}
                />
                {'去除底色'}
              </label>
              {params.remove ? (
                <React.Fragment>
                  <div data-ui-832ec5db={''} className={'key'}>
                    <input
                      data-ui-832ec5db={''}
                      aria-label={'底色'}
                      type={'color'}
                      value={params.key ?? ''}
                      onChange={($event: any) => {
                        params.key = $event.target.value
                      }}
                    />
                    <code data-ui-832ec5db={''}>{deskUI.text(params.key)}</code>
                    <button
                      data-ui-832ec5db={''}
                      aria-pressed={picking.value}
                      className={'lab-button'}
                      onClick={($event: any) => {
                        picking.value = !picking.value
                      }}
                    >
                      <Pipette data-ui-832ec5db={''} size={14} />
                      {deskUI.text(picking.value ? '取消' : '取色')}
                    </button>
                  </div>
                  <label data-ui-832ec5db={''} className={'slider'}>
                    <span data-ui-832ec5db={''}>{'颜色容差'}</span>
                    <b data-ui-832ec5db={''}>{deskUI.text(params.tolerance)}</b>
                    <input
                      data-ui-832ec5db={''}
                      value={params.tolerance ?? ''}
                      type={'range'}
                      min={'0'}
                      max={'220'}
                      aria-label={'颜色容差'}
                      onChange={($event: any) => {
                        params.tolerance = deskUI.numberInput($event.target.value)
                      }}
                    />
                  </label>
                </React.Fragment>
              ) : null}
              <label data-ui-832ec5db={''} className={'lab-field'}>
                {'输出倍率 '}
                <select
                  data-ui-832ec5db={''}
                  value={params.scale ?? ''}
                  onChange={($event: any) => {
                    params.scale = $event.target.value === 'learn' ? 'learn' : Number($event.target.value)
                  }}
                >
                  <option data-ui-832ec5db={''} value={1}>
                    {'1× 保持尺寸'}
                  </option>
                  <option data-ui-832ec5db={''} value={2}>
                    {'2× 高质量插值'}
                  </option>
                  <option data-ui-832ec5db={''} value={'learn'}>
                    {'2× 单图学习超分辨率'}
                  </option>
                </select>
              </label>
              {params.scale === 'learn' ? (
                <p data-ui-832ec5db={''} className={'lab-tip'}>
                  {
                    'CPU 用本图的降采样样本训练 4 个子像素预测器，选定引擎执行放大。重复纹理越少，结果越不稳定，可能出现振铃。'
                  }
                </p>
              ) : null}
            </fieldset>
            <button
              data-ui-832ec5db={''}
              disabled={busy.value}
              className={'lab-button primary'}
              onClick={($event: any) => {
                render()
              }}
            >
              <Play data-ui-832ec5db={''} size={15} />
              {deskUI.text(busy.value ? action.value : '处理图像')}
            </button>
            {dirty.value && !busy.value ? (
              <p data-ui-832ec5db={''} role={'status'} className={'lab-tip'}>
                {'参数已更改，处理后更新右侧结果。'}
              </p>
            ) : (
              <p data-ui-832ec5db={''} className={'lab-tip'}>
                {'WebGL 由浏览器选择硬件或软件实现。计时包含帧处理、缩放和像素读回。'}
              </p>
            )}
          </section>
          <section data-ui-832ec5db={''} className={'lab-panel preview'}>
            {items.value.length > 1 ? (
              <div data-ui-832ec5db={''} className={'files'}>
                {deskUI.entries(items.value).map(([file, i], $index0) => (
                  <button
                    data-ui-832ec5db={''}
                    key={i}
                    aria-pressed={selected.value === i}
                    disabled={busy.value}
                    className={'lab-button'}
                    onClick={($event: any) => {
                      render(i)
                    }}
                  >
                    {deskUI.text(i + 1)}
                    {' · '}
                    {deskUI.text(file.name)}
                  </button>
                ))}
              </div>
            ) : null}
            <div data-ui-832ec5db={''} className={'bar'}>
              <strong data-ui-832ec5db={''} title={item.value?.name}>
                {deskUI.text(item.value?.name)}
              </strong>
              {item.value ? (
                <span data-ui-832ec5db={''} className={'lab-tip'}>
                  {deskUI.text(item.value.photo.width)}
                  {' × '}
                  {deskUI.text(item.value.photo.height)}
                  {deskUI.text(item.value.resized ? ' · 已缩小' : '')}
                </span>
              ) : null}
              <div data-ui-832ec5db={''} className={'lab-row'}>
                <button
                  data-ui-832ec5db={''}
                  disabled={busy.value || !analysis.value || dirty.value}
                  className={'lab-button'}
                  onClick={($event: any) => {
                    save()
                  }}
                >
                  <Download data-ui-832ec5db={''} size={15} />
                  {'导出 PNG'}
                </button>
                {items.value.length > 1 ? (
                  <button
                    data-ui-832ec5db={''}
                    disabled={busy.value}
                    className={'lab-button'}
                    onClick={($event: any) => {
                      save(true)
                    }}
                  >
                    <Images data-ui-832ec5db={''} size={15} />
                    {'批量处理'}
                  </button>
                ) : null}
              </div>
            </div>
            <div data-ui-832ec5db={''} className={'stage'}>
              <div
                data-ui-832ec5db={''}
                onClick={sample}
                className={deskUI.classes('picture', {
                  picking: picking.value,
                })}
                style={deskUI.styles({
                  '--split': (picking.value ? 100 : split.value) + '%',
                })}
              >
                <canvas data-ui-832ec5db={''} ref={deskUI.attach(result)} aria-label={'输出图像'} />
                <canvas
                  data-ui-832ec5db={''}
                  ref={deskUI.attach(source)}
                  aria-label={'原始图像'}
                  className={'original'}
                />
                {!picking.value ? (
                  <React.Fragment>
                    {split.value >= 16 ? (
                      <span data-ui-832ec5db={''} className={'tag before'}>
                        {'原图'}
                      </span>
                    ) : null}
                    {split.value <= 84 ? (
                      <span data-ui-832ec5db={''} className={'tag after'}>
                        {'结果'}
                      </span>
                    ) : null}
                    <i data-ui-832ec5db={''} className={'divider'}>
                      <ArrowLeftRight data-ui-832ec5db={''} size={17} />
                    </i>
                    <input
                      data-ui-832ec5db={''}
                      aria-label={'原图占比'}
                      type={'range'}
                      min={'0'}
                      max={'100'}
                      value={split.value ?? ''}
                      className={'wipe'}
                      onChange={($event: any) => {
                        split.value = deskUI.numberInput($event.target.value)
                        deskUI.invoke(checkSplit, $event)
                      }}
                    />
                  </React.Fragment>
                ) : (
                  <span data-ui-832ec5db={''} className={'tag before'}>
                    {'在原图上点选底色'}
                  </span>
                )}
              </div>
            </div>
            <div data-ui-832ec5db={''} className={'bar modes'}>
              <div data-ui-832ec5db={''} className={'lab-row'}>
                {deskUI
                  .entries([
                    [100, '原图'],
                    [50, '对比'],
                    [0, '结果'],
                  ])
                  .map(([[value, text]], $index1) => (
                    <button
                      data-ui-832ec5db={''}
                      key={value}
                      aria-pressed={split.value === value}
                      className={'lab-button'}
                      onClick={($event: any) => {
                        split.value = value
                        checkSplit()
                      }}
                    >
                      {deskUI.text(text)}
                    </button>
                  ))}
              </div>
              <p data-ui-832ec5db={''} className={'lab-tip'}>
                {'拖动分隔线 · 结果 '}
                {deskUI.text(100 - split.value)}
                {'%'}
              </p>
            </div>
            {analysis.value ? (
              <div data-ui-832ec5db={''} className={'insight'}>
                <div data-ui-832ec5db={''}>
                  {'输出像素'}
                  <b data-ui-832ec5db={''}>
                    {deskUI.text(analysis.value.width)}
                    {' × '}
                    {deskUI.text(analysis.value.height)}
                  </b>
                </div>
                <div data-ui-832ec5db={''}>
                  {deskUI.text(analysis.value.training ? '总耗时' : analysis.value.engine + ' 耗时')}
                  <b data-ui-832ec5db={''}>
                    {deskUI.text(analysis.value.elapsed.toFixed(1))}
                    {' ms'}
                  </b>
                </div>
                <div data-ui-832ec5db={''}>
                  {'完全透明'}
                  <b data-ui-832ec5db={''}>
                    {deskUI.text((analysis.value.coverage * 100).toFixed(1))}
                    {'%'}
                  </b>
                </div>
                <div data-ui-832ec5db={''}>
                  {'亮度分布'}
                  <span data-ui-832ec5db={''} className={'chart'}>
                    {deskUI.entries(analysis.value.bars).map(([v, i], $index2) => (
                      <i
                        data-ui-832ec5db={''}
                        key={i}
                        style={deskUI.styles({
                          height: v + '%',
                        })}
                      />
                    ))}
                  </span>
                </div>
              </div>
            ) : null}
            {analysis.value?.training ? (
              <p data-ui-832ec5db={''} className={'lab-tip'}>
                {'单图回归 · '}
                {deskUI.text(analysis.value.training.samples)}
                {' 个训练块 · CPU 训练 '}
                {deskUI.text(analysis.value.training.ms.toFixed(1))}
                {' ms · '}
                {deskUI.text(analysis.value.engine)}
                {' 推理 · 32 个权重'}
              </p>
            ) : null}
            {downloads.value.length ? (
              <div data-ui-832ec5db={''} aria-label={'下载处理结果'} className={'files'}>
                {deskUI.entries(downloads.value).map(([file], $index3) => (
                  <a
                    data-ui-832ec5db={''}
                    key={file.url}
                    href={file.url}
                    download={file.name}
                    className={'lab-button'}
                  >
                    <Download data-ui-832ec5db={''} size={14} />
                    {deskUI.text(file.name)}
                  </a>
                ))}
              </div>
            ) : null}
          </section>
        </div>
        <div data-ui-832ec5db={''} className={'classifier'}>
          <GlyphReader data-ui-832ec5db={''} source={item.value?.photo} />
        </div>
      </Lab>
    </>
  )
})
