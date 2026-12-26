import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { Download, ImageUp, Image as ImageIcon, RotateCcw } from 'lucide-react'
import { drawImage, imageTypes, readImage, saveBlob } from './media.js'
import './media.css'
import './ImageTool.module-view.css'

export default deskUI.view('ImageTool', ($input, $send) => {
  const picker = deskUI.cell(null)
  const preview = deskUI.cell(null)
  const source = deskUI.handle(null)
  const output = deskUI.handle(null)
  const type = deskUI.cell('webp')
  const edge = deskUI.cell(1920)
  const quality = deskUI.cell(82)
  const error = deskUI.cell('')
  const reading = deskUI.cell(false)
  const busy = deskUI.cell(false)
  const before = deskUI.cell(false)
  const change = deskUI.derive(() => {
    if (!output.value) return ''
    const diff = output.value.blob.size / source.value.size - 1
    return (diff > 0 ? '增大 ' : '减少 ') + Math.abs(diff * 100).toFixed(1) + '%'
  })
  let loadId = 0
  let encodeId = 0
  let timer
  function displaySize(bytes) {
    return bytes < 1024
      ? bytes + ' B'
      : bytes < 1024 ** 2
        ? (bytes / 1024).toFixed(1) + ' KiB'
        : (bytes / 1024 ** 2).toFixed(2) + ' MiB'
  }
  function reset() {
    type.value = 'webp'
    edge.value = 1920
    quality.value = 82
  }
  function release() {
    ++encodeId
    clearTimeout(timer)
    source.value?.bitmap.close()
    source.value = output.value = null
    error.value = ''
    busy.value = before.value = false
    if (preview.value) preview.value.width = 0
  }
  deskUI.cleanupEffect(() => {
    ++loadId
    release()
  })
  async function load(file) {
    if (!file) return
    const id = ++loadId
    release()
    reading.value = true
    try {
      const bitmap = await readImage(file)
      if (id !== loadId) return bitmap.close()
      source.value = {
        bitmap,
        size: file.size,
        name: file.name,
      }
    } catch (e) {
      if (id === loadId) error.value = e.message
    } finally {
      if (id === loadId) reading.value = false
    }
  }
  deskUI.track([source, edge, quality, type], () => {
    const id = ++encodeId
    clearTimeout(timer)
    if (!source.value) return
    output.value = null
    error.value = ''
    busy.value = false
    if (!Number.isInteger(edge.value) || edge.value < 1 || edge.value > 8192) {
      error.value = '最长边需为 1 至 8192 之间的整数。'
      return
    }
    busy.value = true
    timer = setTimeout(() => encode(id), 180)
  })
  async function encode(id) {
    try {
      const canvas = document.createElement('canvas')
      drawImage(canvas, source.value.bitmap, edge.value, type.value === 'jpeg')
      const mime = 'image/' + type.value
      const blob = await new Promise<Blob>((resolve) => canvas.toBlob(resolve, mime, quality.value / 100))
      if (id !== encodeId) return
      if (!blob || blob.type !== mime) throw new Error()
      output.value = {
        blob,
        width: canvas.width,
        height: canvas.height,
      }
      before.value = false
    } catch {
      if (id === encodeId) error.value = '此浏览器无法导出当前格式，请尝试 PNG 或减小尺寸。'
    } finally {
      if (id === encodeId) busy.value = false
    }
  }
  deskUI.track(
    [output, before],
    async ([current, original]) => {
      if (!current) return
      if (original) return drawImage(preview.value, source.value.bitmap, 1200)
      try {
        const image = await createImageBitmap(current.blob)
        if (current === output.value && !before.value) drawImage(preview.value, image, 1200)
        image.close()
      } catch {
        if (current === output.value) error.value = '无法显示转换后预览。'
      }
    },
    {
      flush: 'post',
    },
  )
  function download() {
    if (!output.value) return
    const base = source.value.name.replace(/\.[^.]*$/, '') || 'image'
    saveBlob(output.value.blob, base + '-converted.' + (type.value === 'jpeg' ? 'jpg' : type.value))
  }
  return () => (
    <>
      <section
        {...deskUI.attributeProps($input)}
        data-ui-d94c0ac7={''}
        aria-label={'图片压缩与转换'}
        className={'media-tool'}
      >
        <div data-ui-d94c0ac7={''} className={'media-actions'}>
          <input
            data-ui-d94c0ac7={''}
            ref={deskUI.attach(picker)}
            type={'file'}
            hidden={true}
            accept={imageTypes}
            aria-label={'本机图片'}
            onChange={($event: any) => {
              load($event.target.files[0])
              $event.target.value = ''
            }}
          />
          <button
            data-ui-d94c0ac7={''}
            className={'btn primary'}
            onClick={($event: any) => {
              picker.value.click()
            }}
          >
            <ImageUp data-ui-d94c0ac7={''} size={15} />
            {'选择图片'}
          </button>
          <button data-ui-d94c0ac7={''} onClick={reset} className={'btn'}>
            <RotateCcw data-ui-d94c0ac7={''} size={14} />
            {'重置参数'}
          </button>
          {source.value ? (
            <button data-ui-d94c0ac7={''} onClick={release} className={'btn ghost'}>
              {'移除'}
            </button>
          ) : null}
        </div>
        <div
          data-ui-d94c0ac7={''}
          className={'media-split'}
          onDragOver={($event: any) => {
            $event.preventDefault()
          }}
          onDrop={($event: any) => {
            $event.preventDefault()
            load($event.dataTransfer.files[0])
          }}
        >
          <div data-ui-d94c0ac7={''} className={'media-form'}>
            <button
              data-ui-d94c0ac7={''}
              className={'media-drop'}
              onClick={($event: any) => {
                picker.value.click()
              }}
            >
              <ImageIcon data-ui-d94c0ac7={''} size={26} />
              <span data-ui-d94c0ac7={''}>
                {deskUI.text(reading.value ? '解码中…' : source.value?.name || '拖入图片，或点击此处选择')}
              </span>
              {source.value ? (
                <small data-ui-d94c0ac7={''} className={'muted'}>
                  {deskUI.text(source.value.bitmap.width)}
                  {' × '}
                  {deskUI.text(source.value.bitmap.height)}
                  {' px · '}
                  {deskUI.text(displaySize(source.value.size))}
                </small>
              ) : (
                <small data-ui-d94c0ac7={''} className={'muted'}>
                  {'PNG / JPEG / WebP · 最大 20 MiB'}
                </small>
              )}
            </button>
            <div data-ui-d94c0ac7={''} className={'media-field'}>
              <label data-ui-d94c0ac7={''} htmlFor={'image-type'}>
                {'输出格式'}
              </label>
              <select
                data-ui-d94c0ac7={''}
                id={'image-type'}
                value={type.value ?? ''}
                className={'input'}
                onChange={($event: any) => {
                  type.value = $event.target.value
                }}
              >
                <option data-ui-d94c0ac7={''} value={'webp'}>
                  {'WebP'}
                </option>
                <option data-ui-d94c0ac7={''} value={'jpeg'}>
                  {'JPEG'}
                </option>
                <option data-ui-d94c0ac7={''} value={'png'}>
                  {'PNG'}
                </option>
              </select>
            </div>
            <div data-ui-d94c0ac7={''} className={'media-field'}>
              <label data-ui-d94c0ac7={''} htmlFor={'image-edge'}>
                {'最长边（像素）'}
              </label>
              <input
                data-ui-d94c0ac7={''}
                id={'image-edge'}
                value={edge.value ?? ''}
                type={'number'}
                min={'1'}
                max={'8192'}
                step={'1'}
                className={'input'}
                onChange={($event: any) => {
                  edge.value = deskUI.numberInput($event.target.value)
                }}
              />
            </div>
            {type.value !== 'png' ? (
              <div data-ui-d94c0ac7={''} className={'media-field'}>
                <label data-ui-d94c0ac7={''} htmlFor={'image-quality'}>
                  {'质量'}
                </label>
                <input
                  data-ui-d94c0ac7={''}
                  id={'image-quality'}
                  value={quality.value ?? ''}
                  type={'range'}
                  min={'1'}
                  max={'100'}
                  onChange={($event: any) => {
                    quality.value = deskUI.numberInput($event.target.value)
                  }}
                />
                <output data-ui-d94c0ac7={''} htmlFor={'image-quality'}>
                  {deskUI.text(quality.value)}
                  {'%'}
                </output>
              </div>
            ) : null}
            <p data-ui-d94c0ac7={''} className={'media-note'}>
              {'按比例缩小，不放大小图。仅导出静态画面，JPEG 透明区域填充白色。图片在浏览器内处理。'}
            </p>
            {error.value ? (
              <p data-ui-d94c0ac7={''} role={'alert'} className={'media-error'}>
                {deskUI.text(error.value)}
              </p>
            ) : null}
          </div>
          <div data-ui-d94c0ac7={''} className={'media-result'}>
            <div data-ui-d94c0ac7={''} className={'media-title'}>
              {deskUI.text(before.value ? '原图预览' : '转换后预览')}
              <div data-ui-d94c0ac7={''} className={'spacer'} />
              <button
                data-ui-d94c0ac7={''}
                disabled={!output.value}
                className={'btn sm'}
                onClick={($event: any) => {
                  before.value = !before.value
                }}
              >
                {deskUI.text(before.value ? '查看结果' : '对比原图')}
              </button>
            </div>
            <div data-ui-d94c0ac7={''} className={'media-preview'}>
              <canvas
                data-ui-d94c0ac7={''}
                ref={deskUI.attach(preview)}
                aria-label={'图片预览'}
                style={deskUI.styles(output.value ? {} : { display: 'none' })}
              />
              {!output.value ? (
                <span data-ui-d94c0ac7={''} className={'muted'}>
                  {deskUI.text(busy.value ? '正在转换…' : '选择图片后在这里预览')}
                </span>
              ) : null}
            </div>
            {output.value ? (
              <div data-ui-d94c0ac7={''} role={'status'} className={'media-title'}>
                <span data-ui-d94c0ac7={''} className={'muted'}>
                  {deskUI.text(output.value.width)}
                  {' × '}
                  {deskUI.text(output.value.height)}
                  {' px'}
                </span>
                <span data-ui-d94c0ac7={''}>{deskUI.text(displaySize(output.value.blob.size))}</span>
                <span
                  data-ui-d94c0ac7={''}
                  className={deskUI.classes(
                    output.value.blob.size <= source.value.size ? 'smaller' : 'larger',
                  )}
                >
                  {deskUI.text(change.value)}
                </span>
              </div>
            ) : null}
            <button
              data-ui-d94c0ac7={''}
              disabled={!output.value}
              onClick={download}
              className={'btn primary'}
            >
              <Download data-ui-d94c0ac7={''} size={15} />
              {'下载图片'}
            </button>
          </div>
        </div>
      </section>
    </>
  )
})
