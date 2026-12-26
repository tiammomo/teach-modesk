import * as React from 'react'
import * as deskUI from '../classroom/desk/state'
import { Upload } from 'lucide-react'
import { glyphs, templates, preview, toGrayscale, predict, readModel, fromCanvas } from './glyphs.js'
import './GlyphReader.module-view.css'

export default deskUI.view(
  'GlyphReader',
  ($input, $send) => {
    const props = $input
    const file = deskUI.cell(null),
      image = deskUI.cell(null),
      model = deskUI.handle(null),
      busy = deskUI.cell(false),
      error = deskUI.cell('')
    const selected = deskUI.cell(0),
      input = deskUI.handle(templates[0]),
      invert = deskUI.cell(false),
      filename = deskUI.cell('')
    const prediction = deskUI.derive(() =>
      model.value && input.value ? predict(model.value.weights, input.value) : null,
    )
    async function load(e, weights) {
      const selectedFile = e.target.files[0]
      e.target.value = ''
      if (!selectedFile || busy.value) return
      busy.value = true
      error.value = ''
      try {
        if (weights) {
          model.value = null
          if (selectedFile.size > 1024 ** 2) throw Error('权重文件不能超过 1 MiB。')
          model.value = readModel(await selectedFile.text())
          filename.value = selectedFile.name
        } else {
          input.value = await toGrayscale(selectedFile, invert.value)
          selected.value = -1
        }
      } catch (err) {
        error.value = err instanceof DOMException ? '文件读取失败，请换一个文件。' : err.message
      } finally {
        busy.value = false
      }
    }
    function select(i) {
      selected.value = i
      input.value = templates[i]
      error.value = ''
    }
    function useSource() {
      try {
        input.value = fromCanvas(props.source, invert.value)
        selected.value = -2
        error.value = ''
      } catch {
        error.value = '无法读取处理结果，请先处理图片。'
      }
    }
    return () => (
      <>
        <section
          {...deskUI.attributeProps($input)}
          data-ui-38b0d270={''}
          aria-label={'图形识别'}
          className={'lab-panel lab-fields reader'}
        >
          <div data-ui-38b0d270={''} className={'lab-row'}>
            <h2 data-ui-38b0d270={''}>{'用 TrainDesk 权重识别图形'}</h2>
            <a data-ui-38b0d270={''} href={'/train/'}>
              {'前往训练 →'}
            </a>
          </div>
          <p data-ui-38b0d270={''} className={'lab-tip'}>
            {
              '导入 TrainDesk 导出的 JSON，在浏览器中识别四种图形。仅支持小型分类器，任意照片也会被分到其中一类。'
            }
          </p>
          <input
            data-ui-38b0d270={''}
            ref={deskUI.attach(file)}
            type={'file'}
            hidden={true}
            aria-label={'TrainDesk 权重文件'}
            accept={'.json,application/json'}
            onChange={($event: any) => {
              load($event, true)
            }}
          />
          <input
            data-ui-38b0d270={''}
            ref={deskUI.attach(image)}
            type={'file'}
            hidden={true}
            aria-label={'待识别图形文件'}
            accept={'image/png,image/jpeg,image/webp'}
            onChange={($event: any) => {
              load($event, false)
            }}
          />
          <div data-ui-38b0d270={''} className={'lab-row'}>
            <button
              data-ui-38b0d270={''}
              type={'button'}
              disabled={busy.value}
              className={'lab-button primary'}
              onClick={($event: any) => {
                file.value.click()
              }}
            >
              <Upload data-ui-38b0d270={''} size={14} />
              {'导入权重'}
            </button>
            {model.value ? (
              <span data-ui-38b0d270={''} className={'lab-tip'}>
                {deskUI.text(filename.value)}
                {' · '}
                {deskUI.text(model.value.width)}
                {' 个隐藏单元'}
              </span>
            ) : null}
          </div>
          {error.value ? (
            <p data-ui-38b0d270={''} role={'alert'}>
              {deskUI.text(error.value)}
            </p>
          ) : null}
          {model.value ? (
            <div data-ui-38b0d270={''} className={'sample'}>
              <canvas
                data-ui-38b0d270={''}
                ref={($el: any) => {
                  ;((el) => preview(el, input.value))($el)
                }}
                width={'12'}
                height={'12'}
                aria-label={'12 × 12 灰度图'}
              />
              <div data-ui-38b0d270={''} className={'lab-fields'}>
                <div data-ui-38b0d270={''} className={'lab-row'}>
                  {deskUI.entries(glyphs).map(([g, i], $index0) => (
                    <button
                      data-ui-38b0d270={''}
                      key={g}
                      type={'button'}
                      aria-pressed={selected.value === i}
                      disabled={busy.value}
                      className={'lab-button'}
                      onClick={($event: any) => {
                        select(i)
                      }}
                    >
                      {deskUI.text(g)}
                    </button>
                  ))}
                </div>
                <div data-ui-38b0d270={''} className={'lab-row'}>
                  <button
                    data-ui-38b0d270={''}
                    type={'button'}
                    disabled={busy.value}
                    className={'lab-button'}
                    onClick={($event: any) => {
                      image.value.click()
                    }}
                  >
                    {'选择识别图片'}
                  </button>
                  {$input.source ? (
                    <button
                      data-ui-38b0d270={''}
                      type={'button'}
                      disabled={busy.value}
                      onClick={useSource}
                      className={'lab-button'}
                    >
                      {'读取当前原图'}
                    </button>
                  ) : null}
                  <label data-ui-38b0d270={''} className={'lab-row'}>
                    <input
                      data-ui-38b0d270={''}
                      type={'checkbox'}
                      disabled={busy.value}
                      checked={!!invert.value}
                      onChange={($event: any) => {
                        invert.value = $event.target.checked
                      }}
                    />
                    {'下次读取时反色'}
                  </label>
                </div>
                {prediction.value ? (
                  <strong data-ui-38b0d270={''} role={'status'}>
                    {'预测为'}
                    {deskUI.text(prediction.value.label)}
                    {' · '}
                    {deskUI.text((prediction.value.score * 100).toFixed(1))}
                    {'%'}
                  </strong>
                ) : null}
              </div>
            </div>
          ) : null}
        </section>
      </>
    )
  },
  () => ({ source: null }),
)
