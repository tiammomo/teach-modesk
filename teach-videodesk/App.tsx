import * as React from 'react'
import * as deskUI from '../classroom/desk/state'
import {
  Play,
  Pause,
  Download,
  Upload,
  RotateCcw,
  ChartColumn,
  Clapperboard,
  Camera,
  Subtitles,
} from 'lucide-react'
import Lab from '../accelerator/Lab.tsx'
import { useLab } from '../accelerator/lab'
import { createFilter, makeCanvas } from '../teach-visiondesk/filter.mjs'
import { measure, captionAt, parseCaptions, clipSrt, framesFor, videoSize } from './model.mjs'
import { demo, readVideo, burnCaptions } from './source.mjs'
import { asSrt, pcm16 } from './speech.mjs'
import { encodeWebm } from './webm.mjs'
import './App.module-view.css'

export default deskUI.view('App', ($input, $send) => {
  const lab = useLab('video')
  const clip = deskUI.handle(demo)
  const draft = deskUI.cell('')
  const input = deskUI.cell(),
    srtInput = deskUI.cell(),
    preview = deskUI.cell()
  const start = deskUI.cell(0),
    end = deskUI.cell(6),
    playhead = deskUI.cell(0),
    fps = deskUI.cell(24),
    resolution = deskUI.cell(640)
  const exposure = deskUI.cell(0),
    saturation = deskUI.cell(1),
    captions = deskUI.cell(demo.captions),
    burn = deskUI.cell(true)
  const engine = deskUI.cell('webgl'),
    webgl = deskUI.cell(false),
    used = deskUI.cell('')
  const running = deskUI.cell(false),
    busy = deskUI.cell(''),
    progress = deskUI.cell(0),
    threshold = deskUI.cell(13)
  const samples = deskUI.cell([]),
    output = deskUI.cell(null)
  const size = deskUI.derive(() => videoSize(clip.value.width, clip.value.height, resolution.value))
  const cues = deskUI.derive(() => {
    try {
      return {
        entries: parseCaptions(captions.value),
      }
    } catch (e) {
      return {
        entries: [],
        error: e.message,
      }
    }
  })
  const cuts = deskUI.derive(() => samples.value.filter((s) => s.delta >= threshold.value))
  const encoderAvailable = 'VideoEncoder' in window
  const trimValid = deskUI.derive(
    () =>
      Number.isFinite(start.value) &&
      Number.isFinite(end.value) &&
      start.value >= 0 &&
      end.value <= clip.value.duration + 0.00001 &&
      end.value - start.value >= 0.1 &&
      end.value - start.value <= 30,
  )
  const labels = deskUI.derive(() =>
    trimValid.value ? clipSrt(cues.value.entries, start.value, end.value) : '',
  )
  const source = makeCanvas(640, 360, true)
  let filter,
    raf,
    paintId,
    controller,
    completed = false,
    disposed = false
  const jumpController = new AbortController()
  const format = (t) => t.toFixed(2) + ' s'
  const loadFont = () =>
    document.fonts.load('600 20px "Noto Sans SC Variable"', captions.value).catch(() => {})
  deskUI.track(
    captions,
    async () => {
      await loadFont()
      if (filter && !disposed && !busy.value && !running.value) draw(playhead.value)
    },
    {
      immediate: true,
    },
  )
  function invalidate() {
    if (output.value) URL.revokeObjectURL(output.value.url)
    output.value = null
  }
  function draw(t) {
    const [w, h] = size.value
    if (source.width !== w || source.height !== h) {
      source.width = w
      source.height = h
    }
    clip.value.draw(source, t)
    used.value = filter.render(
      source,
      preview.value,
      {
        exposure: exposure.value,
        saturation: saturation.value,
      },
      engine.value,
    )
    if (!filter.available) {
      webgl.value = false
      engine.value = 'cpu'
    }
    if (burn.value) burnCaptions(preview.value, captionAt(cues.value.entries, t))
  }
  function pause() {
    cancelAnimationFrame(raf)
    running.value = false
    clip.value.el?.pause()
  }
  async function jump(t, verify = false) {
    if (busy.value || disposed) return
    pause()
    const id = (paintId = Symbol())
    playhead.value = Math.max(0, Math.min(t, clip.value.duration))
    try {
      await clip.value.seek?.(playhead.value, jumpController.signal)
      if (disposed || paintId !== id) return
      draw(playhead.value)
      if (verify && !completed && clip.value === demo && (t === 2 || t === 4)) {
        completed = true
        lab.finish()
      }
    } catch (e) {
      if (id === paintId && !disposed) lab.error = e.message
    }
  }
  async function play() {
    if (busy.value || running.value) return
    lab.error = ''
    const id = (paintId = Symbol())
    const file = clip.value.el
    const offset = playhead.value >= clip.value.duration - 0.01 ? 0 : playhead.value
    running.value = true
    try {
      if (file) {
        await clip.value.seek(offset, jumpController.signal)
        if (disposed || id !== paintId || !running.value) return
        await file.play()
      }
      const began = performance.now()
      let last = -1
      function frame(now) {
        if (disposed || !running.value || id !== paintId) return
        const t = file ? file.currentTime : offset + (now - began) / 1000
        playhead.value = Math.max(0, Math.min(clip.value.duration, t))
        if (t - last >= 1 / fps.value || t >= clip.value.duration) {
          draw(playhead.value)
          last = t
        }
        if (t >= clip.value.duration || file?.ended) pause()
        else raf = requestAnimationFrame(frame)
      }
      frame(began)
    } catch (e) {
      if (id === paintId && !disposed) {
        pause()
        lab.error = '播放失败，请检查视频解码支持。'
      }
    }
  }
  function load(entry) {
    pause()
    paintId = null
    clip.value.release?.()
    invalidate()
    draft.value = ''
    clip.value = entry
    captions.value = entry.captions
    burn.value = true
    playhead.value = 0
    start.value = 0
    end.value = Math.floor(Math.min(30, entry.duration) * 1000) / 1000
    exposure.value = 0
    saturation.value = 1
    fps.value = 24
    resolution.value = 640
    samples.value = []
    threshold.value = 13
    lab.error = ''
    draw(0)
  }
  async function task(name, work) {
    if (busy.value) return
    pause()
    paintId = null
    lab.error = ''
    busy.value = name
    progress.value = 0
    controller = new AbortController()
    try {
      await work(controller.signal)
    } catch (e) {
      if (!controller.signal.aborted && !disposed) lab.error = e.message
    } finally {
      busy.value = ''
      if (!disposed) await jump(playhead.value)
    }
  }
  function open(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    task('解码', async (signal) => {
      const entry = await readVideo(file, signal)
      if (signal.aborted) {
        entry.release()
        return
      }
      load(entry)
    })
  }
  async function openSrt(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    await task('读取字幕', async (signal) => {
      if (file.size > 65536) throw Error('SRT 文件不能超过 64 KiB。')
      const text = await file.text()
      signal.throwIfAborted()
      parseCaptions(text)
      captions.value = text
      burn.value = true
    })
  }
  function recognize() {
    task('转写', async (signal) => {
      draft.value = ''
      const info = await lab.refresh()
      signal.throwIfAborted()
      if (!info?.asr) throw Error('本机转写未启用。请配置 DESK_ASR_PORT 和 DESK_ASR_MODEL，或导入 SRT。')
      if (!info.ready) throw Error('请先执行 npm run setup:compute。')
      const file = clip.value.file
      if (!file || file.size > 32 * 1024 ** 2 || !trimValid.value)
        throw Error('请选择不超过 32 MiB 的有声视频和有效片段。')
      const audio = await new OfflineAudioContext(1, 1, 16000)
        .decodeAudioData(await file.arrayBuffer())
        .catch(() => {
          throw Error('浏览器无法读取此视频的音轨，请导入 SRT 字幕。')
        })
      signal.throwIfAborted()
      const pcm = pcm16(audio, start.value, end.value)
      progress.value = 35
      signal.addEventListener('abort', () => lab.cancel(), {
        once: true,
      })
      const data = await lab.run({
        pcm,
      })
      signal.throwIfAborted()
      if (data) draft.value = asSrt(data.entries, start.value)
    })
  }
  function analyze() {
    task('分析', async (signal) => {
      const probe = makeCanvas(64, 36, true)
      const ctx = probe.getContext('2d')
      const points = []
      let previous
      for (let i = 0; i < 24; i++) {
        signal.throwIfAborted()
        const t = (i * clip.value.duration) / 24
        await clip.value.seek?.(t, signal)
        clip.value.draw(probe, t)
        const frame = ctx.getImageData(0, 0, 64, 36).data
        points.push({
          time: t,
          ...measure(frame, previous),
        })
        previous = frame
        progress.value = Math.round((100 * (i + 1)) / 24)
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
      signal.throwIfAborted()
      samples.value = points
    })
  }
  function transcode() {
    task('编码', async (signal) => {
      invalidate()
      const frames = framesFor(start.value, end.value, fps.value)
      if (burn.value) await loadFont()
      signal.throwIfAborted()
      const began = performance.now()
      draw(playhead.value)
      const blob = await encodeWebm({
        canvas: preview.value,
        frames,
        fps: fps.value,
        duration: end.value - start.value,
        signal,
        render: async (t) => {
          await clip.value.seek?.(t, signal)
          signal.throwIfAborted()
          playhead.value = t
          draw(t)
        },
        progress: (i) => {
          progress.value = Math.round((100 * i) / frames.length)
        },
      })
      signal.throwIfAborted()
      output.value = {
        bytes: blob.size,
        url: URL.createObjectURL(blob),
        frames: frames.length,
        ms: performance.now() - began,
      }
    })
  }
  function save(blob, name) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  }
  function still() {
    preview.value.toBlob((blob) => {
      if (blob) save(blob, 'frame.png')
      else lab.error = '当前帧无法导出。'
    })
  }
  function subtitle() {
    save(
      new Blob([labels.value], {
        type: 'text/plain;charset=utf-8',
      }),
      'clip.srt',
    )
  }
  deskUI.track([start, end, fps, resolution, engine, exposure, saturation, captions, burn], () => {
    invalidate()
    if (filter && !busy.value && !running.value) draw(playhead.value)
  })
  deskUI.mountEffect(() => {
    filter = createFilter()
    webgl.value = filter.available
    if (!webgl.value) engine.value = 'cpu'
    draw(0)
  })
  deskUI.cleanupEffect(() => {
    disposed = true
    pause()
    controller?.abort()
    jumpController.abort()
    clip.value.release?.()
    filter?.dispose()
    invalidate()
  })
  return () => (
    <>
      <Lab
        {...deskUI.attributeProps($input)}
        data-ui-e121ae76={''}
        lab={lab}
        title={'视频分析'}
        subtitle={
          '从采样色差定位切镜，调整画面与字幕，再逐帧编码。画面在浏览器处理，可选用本机服务识别语音。'
        }
        browser={true}
      >
        <div data-ui-e121ae76={''} className={'lab-grid'}>
          <section data-ui-e121ae76={''} className={'lab-panel lab-fields'}>
            <fieldset data-ui-e121ae76={''} disabled={!!busy.value} className={'lab-fields'}>
              <div data-ui-e121ae76={''} className={'lab-row'}>
                <button
                  data-ui-e121ae76={''}
                  className={'lab-button'}
                  onClick={($event: any) => {
                    input.value.click()
                  }}
                >
                  <Upload data-ui-e121ae76={''} size={15} />
                  {'导入视频'}
                </button>
                <button
                  data-ui-e121ae76={''}
                  className={'lab-button'}
                  onClick={($event: any) => {
                    load(demo)
                  }}
                >
                  <RotateCcw data-ui-e121ae76={''} size={15} />
                  {'示例短片'}
                </button>
                <input
                  data-ui-e121ae76={''}
                  type={'file'}
                  ref={deskUI.attach(input)}
                  hidden={true}
                  accept={'video/*'}
                  aria-label={'选择视频'}
                  onChange={open}
                />
              </div>
              <p data-ui-e121ae76={''} className={'lab-tip'}>
                {'本地视频 ≤ 200 MiB，最长 10 分钟。预览和导出均为无声画面。'}
              </p>
              <label data-ui-e121ae76={''} className={'lab-field'}>
                {'画面处理 '}
                <select
                  data-ui-e121ae76={''}
                  value={engine.value ?? ''}
                  onChange={($event: any) => {
                    engine.value = $event.target.value
                  }}
                >
                  <option data-ui-e121ae76={''} value={'webgl'} disabled={!webgl.value}>
                    {'WebGL 2 '}
                    {deskUI.text(webgl.value ? '· 片元着色器' : '不可用')}
                  </option>
                  <option data-ui-e121ae76={''} value={'cpu'}>
                    {'CPU · JavaScript'}
                  </option>
                </select>
              </label>
              <label data-ui-e121ae76={''} className={'slider'}>
                {'曝光'}
                <b data-ui-e121ae76={''}>
                  {deskUI.text(exposure.value.toFixed(1))}
                  {' EV'}
                </b>
                <input
                  data-ui-e121ae76={''}
                  type={'range'}
                  min={'-1.5'}
                  max={'1.5'}
                  step={'.1'}
                  value={exposure.value ?? ''}
                  aria-label={'曝光'}
                  onChange={($event: any) => {
                    exposure.value = deskUI.numberInput($event.target.value)
                  }}
                />
              </label>
              <label data-ui-e121ae76={''} className={'slider'}>
                {'饱和度'}
                <b data-ui-e121ae76={''}>
                  {deskUI.text(Math.round(saturation.value * 100))}
                  {'%'}
                </b>
                <input
                  data-ui-e121ae76={''}
                  type={'range'}
                  min={'0'}
                  max={'2'}
                  step={'.05'}
                  value={saturation.value ?? ''}
                  aria-label={'饱和度'}
                  onChange={($event: any) => {
                    saturation.value = deskUI.numberInput($event.target.value)
                  }}
                />
              </label>
              <div data-ui-e121ae76={''} className={'lab-row'}>
                <label data-ui-e121ae76={''} className={'toggle'}>
                  <input
                    data-ui-e121ae76={''}
                    type={'checkbox'}
                    checked={!!burn.value}
                    onChange={($event: any) => {
                      burn.value = $event.target.checked
                    }}
                  />
                  {'烧录字幕'}
                </label>
                <button
                  data-ui-e121ae76={''}
                  className={'lab-button'}
                  onClick={($event: any) => {
                    srtInput.value.click()
                  }}
                >
                  <Subtitles data-ui-e121ae76={''} size={16} />
                  {'导入 SRT'}
                </button>
                <input
                  data-ui-e121ae76={''}
                  hidden={true}
                  type={'file'}
                  ref={deskUI.attach(srtInput)}
                  accept={'.srt,text/plain'}
                  aria-label={'选择字幕'}
                  onChange={openSrt}
                />
              </div>
              <details data-ui-e121ae76={''}>
                <summary data-ui-e121ae76={''}>
                  {'编辑字幕 · '}
                  {deskUI.text(cues.value.entries.length)}
                  {' 条'}
                </summary>
                <label data-ui-e121ae76={''} className={'lab-field'}>
                  <textarea
                    data-ui-e121ae76={''}
                    aria-label={'SRT 字幕'}
                    rows={5}
                    maxLength={65536}
                    value={captions.value ?? ''}
                    placeholder={'1\n00:00:00,000 --> 00:00:01,500\n第一句字幕'}
                    onChange={($event: any) => {
                      captions.value = $event.target.value
                    }}
                  />
                  <span data-ui-e121ae76={''} className={'lab-tip'}>
                    {'使用原片时间，每条字幕之间留一行空行。'}
                  </span>
                </label>
              </details>
              {cues.value.error ? (
                <p data-ui-e121ae76={''} role={'alert'} className={'warning'}>
                  {deskUI.text(cues.value.error)}
                </p>
              ) : null}
              <details data-ui-e121ae76={''}>
                <summary data-ui-e121ae76={''}>{'本机语音转字幕'}</summary>
                <div data-ui-e121ae76={''} className={'lab-fields'}>
                  <p data-ui-e121ae76={''} className={'lab-tip'}>
                    {
                      '导入不超过 32 MiB 的有声视频，在下方选好起止时间。仅在点击转写后，将选区音轨发给教师配置的本机语音服务。示例短片无音轨。'
                    }
                  </p>
                  <button
                    data-ui-e121ae76={''}
                    disabled={!clip.value.file || clip.value.file.size > 32 * 1024 ** 2 || !trimValid.value}
                    onClick={recognize}
                    className={'lab-button'}
                  >
                    {'转写选区音轨'}
                  </button>
                  {draft.value ? (
                    <React.Fragment>
                      <textarea
                        data-ui-e121ae76={''}
                        readOnly={true}
                        rows={5}
                        aria-label={'转写预览'}
                        value={draft.value}
                      />
                      <button
                        data-ui-e121ae76={''}
                        className={'lab-button'}
                        onClick={($event: any) => {
                          captions.value = draft.value
                          draft.value = ''
                          burn.value = true
                        }}
                      >
                        {'用转写结果替换全部字幕'}
                      </button>
                    </React.Fragment>
                  ) : null}
                </div>
              </details>
              <hr data-ui-e121ae76={''} />
              <h2 data-ui-e121ae76={''}>{'片段导出'}</h2>
              <div data-ui-e121ae76={''} className={'pair'}>
                <label data-ui-e121ae76={''} className={'lab-field'}>
                  {'起点（秒）'}
                  <input
                    data-ui-e121ae76={''}
                    type={'number'}
                    min={'0'}
                    max={clip.value.duration}
                    step={'.1'}
                    value={Number.isNaN(start.value) ? '' : (start.value ?? '')}
                    onChange={($event: any) => {
                      start.value = deskUI.numberInput($event.target.value)
                    }}
                  />
                </label>
                <label data-ui-e121ae76={''} className={'lab-field'}>
                  {'终点（秒）'}
                  <input
                    data-ui-e121ae76={''}
                    type={'number'}
                    min={'0'}
                    max={clip.value.duration}
                    step={'.1'}
                    value={Number.isNaN(end.value) ? '' : (end.value ?? '')}
                    onChange={($event: any) => {
                      end.value = deskUI.numberInput($event.target.value)
                    }}
                  />
                </label>
              </div>
              <div data-ui-e121ae76={''} className={'pair'}>
                <label data-ui-e121ae76={''} className={'lab-field'}>
                  {'长边上限 '}
                  <select
                    data-ui-e121ae76={''}
                    value={Number.isNaN(resolution.value) ? '' : (resolution.value ?? '')}
                    onChange={($event: any) => {
                      resolution.value = deskUI.numberInput($event.target.value)
                    }}
                  >
                    {deskUI.entries([480, 640, 960, 1280]).map(([n], $index0) => (
                      <option data-ui-e121ae76={''} key={n} value={n}>
                        {deskUI.text(n)}
                        {' px'}
                      </option>
                    ))}
                  </select>
                </label>
                <label data-ui-e121ae76={''} className={'lab-field'}>
                  {'目标帧率 '}
                  <select
                    data-ui-e121ae76={''}
                    value={Number.isNaN(fps.value) ? '' : (fps.value ?? '')}
                    onChange={($event: any) => {
                      fps.value = deskUI.numberInput($event.target.value)
                    }}
                  >
                    {deskUI.entries([12, 24, 30]).map(([n], $index1) => (
                      <option data-ui-e121ae76={''} key={n} value={n}>
                        {deskUI.text(n)}
                        {' fps'}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <p
                data-ui-e121ae76={''}
                className={deskUI.classes('lab-tip', {
                  warning: !trimValid.value,
                })}
              >
                {'单次导出 0.1 至 30 秒，请在原片时长内设置起止时间。'}
              </p>
              <button
                data-ui-e121ae76={''}
                disabled={!trimValid.value || !encoderAvailable || !!(burn.value && cues.value.error)}
                onClick={transcode}
                className={'lab-button primary'}
              >
                <Clapperboard data-ui-e121ae76={''} size={16} />
                {'转码为 WebM'}
              </button>
              {!encoderAvailable ? (
                <p data-ui-e121ae76={''} className={'lab-tip'}>
                  {'当前浏览器缺少 WebCodecs，请在新版 Chromium 里转码。'}
                </p>
              ) : null}
              {labels.value ? (
                <button data-ui-e121ae76={''} onClick={subtitle} className={'lab-button'}>
                  <Download data-ui-e121ae76={''} size={15} />
                  {'导出片段字幕'}
                </button>
              ) : null}
            </fieldset>
          </section>
          <section data-ui-e121ae76={''} className={'lab-panel preview'}>
            <div data-ui-e121ae76={''} className={'lab-row bar'}>
              <strong data-ui-e121ae76={''}>{deskUI.text(clip.value.name)}</strong>
              <span data-ui-e121ae76={''} className={'lab-tip'}>
                {deskUI.text(clip.value.width)}
                {' × '}
                {deskUI.text(clip.value.height)}
                {' → '}
                {deskUI.text(size.value.join(' × '))}
                {' · '}
                {deskUI.text(used.value)}
              </span>
              <button data-ui-e121ae76={''} onClick={still} disabled={!!busy.value} className={'lab-button'}>
                <Camera data-ui-e121ae76={''} size={15} />
                {'保存当前帧'}
              </button>
            </div>
            <div data-ui-e121ae76={''} className={'screen'}>
              <canvas data-ui-e121ae76={''} ref={deskUI.attach(preview)} aria-label={'视频画面'} />
            </div>
            <div data-ui-e121ae76={''} className={'transport'}>
              <button
                data-ui-e121ae76={''}
                disabled={!!busy.value}
                aria-label={running.value ? '暂停' : '播放'}
                className={'lab-button primary'}
                onClick={($event: any) => {
                  running.value ? pause() : play()
                }}
              >
                <deskUI.Dynamic data-ui-e121ae76={''} as={running.value ? Pause : Play} size={16} />
              </button>
              <input
                data-ui-e121ae76={''}
                type={'range'}
                aria-label={'播放位置'}
                min={'0'}
                max={clip.value.duration}
                step={'.01'}
                value={playhead.value}
                disabled={!!busy.value}
                onChange={($event: any) => {
                  jump(Number($event.target.value))
                }}
              />
              <code data-ui-e121ae76={''}>
                {deskUI.text(format(playhead.value))}
                {' / '}
                {deskUI.text(format(clip.value.duration))}
              </code>
            </div>
            {busy.value ? (
              <div data-ui-e121ae76={''} role={'status'} className={'lab-row process'}>
                <b data-ui-e121ae76={''}>
                  {deskUI.text(busy.value)}
                  {'中 · '}
                  {deskUI.text(progress.value)}
                  {'%'}
                </b>
                <progress data-ui-e121ae76={''} value={progress.value} max={'100'} />
                <button
                  data-ui-e121ae76={''}
                  className={'lab-button'}
                  onClick={($event: any) => {
                    controller?.abort()
                  }}
                >
                  {'取消'}
                </button>
              </div>
            ) : null}
            {output.value ? (
              <div data-ui-e121ae76={''} role={'status'} className={'lab-row process'}>
                <b data-ui-e121ae76={''}>
                  {'VP8 · '}
                  {deskUI.text(output.value.frames)}
                  {' 帧 · '}
                  {deskUI.text((output.value.bytes / 1024).toFixed(1))}
                  {' KiB · 用时 '}
                  {deskUI.text(format(output.value.ms / 1000))}
                </b>
                <a
                  data-ui-e121ae76={''}
                  download={'clip.webm'}
                  href={output.value.url}
                  className={'lab-button primary'}
                >
                  <Download data-ui-e121ae76={''} size={16} />
                  {'下载 WebM'}
                </a>
              </div>
            ) : null}
            <div data-ui-e121ae76={''} className={'lab-row bar'}>
              <h2 data-ui-e121ae76={''}>{'镜头变化'}</h2>
              <label data-ui-e121ae76={''} className={'lab-row'}>
                {'阈值 '}
                {deskUI.text(threshold.value)}
                {'% '}
                <input
                  data-ui-e121ae76={''}
                  aria-label={'切镜阈值'}
                  type={'range'}
                  min={'2'}
                  max={'50'}
                  value={Number.isNaN(threshold.value) ? '' : (threshold.value ?? '')}
                  onChange={($event: any) => {
                    threshold.value = deskUI.numberInput($event.target.value)
                  }}
                />
              </label>
              <button
                data-ui-e121ae76={''}
                onClick={analyze}
                disabled={!!busy.value}
                className={'lab-button'}
              >
                <ChartColumn data-ui-e121ae76={''} size={15} />
                {'分析镜头'}
              </button>
            </div>
            {samples.value.length ? (
              <React.Fragment>
                <div data-ui-e121ae76={''} aria-label={'原片色差图'} className={'bars'}>
                  <span
                    data-ui-e121ae76={''}
                    className={'level'}
                    style={deskUI.styles({
                      bottom: threshold.value + '%',
                    })}
                  />
                  {deskUI.entries(samples.value).map(([s], $index2) => (
                    <button
                      data-ui-e121ae76={''}
                      key={s.time}
                      disabled={!!busy.value}
                      title={
                        format(s.time) +
                        ' · 色差 ' +
                        s.delta.toFixed(1) +
                        '% · 亮度 ' +
                        s.brightness.toFixed(1) +
                        '%'
                      }
                      aria-label={format(s.time) + ' 色差 ' + s.delta.toFixed(1) + '%'}
                      onClick={($event: any) => {
                        jump(s.time, true)
                      }}
                    >
                      <i
                        data-ui-e121ae76={''}
                        className={deskUI.classes({
                          peak: s.delta >= threshold.value,
                        })}
                        style={deskUI.styles({
                          height: Math.max(3, s.delta) + '%',
                        })}
                      />
                    </button>
                  ))}
                </div>
                <div data-ui-e121ae76={''} className={'lab-row'}>
                  <b data-ui-e121ae76={''}>
                    {deskUI.text(cuts.value.length)}
                    {' 处候选切镜'}
                  </b>
                  {deskUI.entries(cuts.value).map(([cut], $index3) => (
                    <button
                      data-ui-e121ae76={''}
                      key={cut.time}
                      disabled={!!busy.value}
                      className={'lab-button'}
                      onClick={($event: any) => {
                        jump(cut.time, true)
                      }}
                    >
                      {'跳转 '}
                      {deskUI.text(format(cut.time))}
                    </button>
                  ))}
                </div>
              </React.Fragment>
            ) : null}
            <p data-ui-e121ae76={''} className={'lab-tip'}>
              {
                '均匀抽取原片 24 帧，计算相邻帧 RGB 平均绝对差。高于或等于阈值的时间点可能发生了切镜，点击峰值回看。'
              }
            </p>
            <p data-ui-e121ae76={''} className={'lab-tip'}>
              {'WebGL 和 VP8 编码由浏览器选择硬件或软件实现。耗时包含逐帧定位、画面处理、编码和封装。'}
            </p>
          </section>
        </div>
      </Lab>
    </>
  )
})
