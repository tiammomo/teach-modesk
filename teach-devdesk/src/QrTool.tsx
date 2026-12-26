import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { Clipboard, Download, QrCode, ScanLine, ImageUp, ArrowRight } from 'lucide-react'
import { drawImage, imageTypes, readImage, saveBlob } from './media.js'
import { notify } from '../../packages/shared/client'
import './media.css'

export default deskUI.view('QrTool', ($input, $send) => {
  const sample = 'https://example.com/orders/MO20261208108'
  const mode = deskUI.cell('generate')
  const text = deskUI.cell(sample)
  const level = deskUI.cell('M')
  const size = deskUI.cell(512)
  const image = deskUI.cell('')
  const error = deskUI.cell('')
  const picker = deskUI.cell(null)
  const decoded = deskUI.cell('')
  const reading = deskUI.cell(false)
  const scanned = deskUI.cell('')
  const scanError = deskUI.cell('')
  const bytes = deskUI.derive(() => new TextEncoder().encode(text.value).length)
  let job = 0
  let scan = 0
  let timer
  deskUI.track(
    [text, level, size],
    () => {
      const id = ++job
      clearTimeout(timer)
      image.value = ''
      error.value = ''
      if (!text.value) return
      if (bytes.value > 2953) {
        error.value = '内容过长，请缩短后重试。'
        return
      }
      timer = setTimeout(async () => {
        try {
          const { default: QRCode } = await import('qrcode')
          const url = await QRCode.toDataURL(text.value, {
            errorCorrectionLevel: level.value,
            margin: 4,
            width: size.value,
          })
          if (id === job) image.value = url
        } catch {
          if (id === job) error.value = '无法生成，请缩短内容或调低纠错等级。'
        }
      }, 120)
    },
    {
      immediate: true,
    },
  )
  deskUI.cleanupEffect(() => {
    job++
    scan++
    clearTimeout(timer)
  })
  async function parse(file) {
    if (!file) return
    const id = ++scan
    reading.value = true
    decoded.value = scanned.value = scanError.value = ''
    let bitmap
    try {
      bitmap = await readImage(file)
      const { default: jsQR } = await import('jsqr')
      if (id !== scan) return
      const canvas = document.createElement('canvas')
      const ctx = drawImage(canvas, bitmap, 1800, true)
      const { width, height } = canvas
      const result = jsQR(ctx.getImageData(0, 0, width, height).data, width, height)
      drawImage(canvas, bitmap, 560, true)
      scanned.value = canvas.toDataURL()
      if (!result) throw new Error('未找到二维码，请裁剪到一个完整、清晰的二维码后重试。')
      decoded.value = result.data
    } catch (e) {
      if (id === scan) scanError.value = e.message
    } finally {
      bitmap?.close()
      if (id === scan) reading.value = false
    }
  }
  async function download() {
    if (!image.value) return
    const binary = atob(image.value.split(',')[1])
    saveBlob(
      new Blob([Uint8Array.from(binary, (c) => c.charCodeAt(0))], {
        type: 'image/png',
      }),
      'qrcode.png',
    )
  }
  async function copyText() {
    try {
      await navigator.clipboard.writeText(decoded.value)
      notify('已复制识别结果')
    } catch {
      notify('无法写入剪贴板，请手动选择并复制。', 'error')
    }
  }
  return () => (
    <>
      <section {...deskUI.attributeProps($input)} aria-label={'二维码工具'} className={'media-tool'}>
        <div className={'media-actions'}>
          {deskUI
            .entries({
              generate: '生成二维码',
              read: '识别二维码',
            })
            .map(([name, id], $index0) => (
              <button
                key={id}
                aria-pressed={mode.value === id}
                className={deskUI.classes('btn', {
                  primary: mode.value === id,
                })}
                onClick={($event: any) => {
                  mode.value = id
                }}
              >
                <deskUI.Dynamic as={id === 'generate' ? QrCode : ScanLine} size={15} />
                {deskUI.text(name)}
              </button>
            ))}
        </div>
        {mode.value === 'generate' ? (
          <div className={'media-split'}>
            <div className={'media-form'}>
              <div className={'media-title'}>
                <label htmlFor={'qr-text'}>{'文本或链接'}</label>
                <span className={'muted'}>
                  {deskUI.text(bytes.value)}
                  {' 字节'}
                </span>
                <div className={'spacer'} />
                <button
                  className={'btn sm ghost'}
                  onClick={($event: any) => {
                    text.value = sample
                  }}
                >
                  {'示例'}
                </button>
                <button
                  className={'btn sm ghost'}
                  onClick={($event: any) => {
                    text.value = ''
                  }}
                >
                  {'清空'}
                </button>
              </div>
              <textarea
                id={'qr-text'}
                value={text.value ?? ''}
                placeholder={'粘贴文本或链接'}
                maxLength={4096}
                spellCheck={'false'}
                className={'mono'}
                onChange={($event: any) => {
                  text.value = $event.target.value
                }}
              />
              <div className={'media-field'}>
                <label htmlFor={'qr-size'}>{'边长'}</label>
                <select
                  id={'qr-size'}
                  value={size.value ?? ''}
                  className={'input'}
                  onChange={($event: any) => {
                    size.value = deskUI.numberInput($event.target.value)
                  }}
                >
                  {deskUI.entries([256, 512, 1024, 2048]).map(([n], $index1) => (
                    <option key={n} value={n}>
                      {deskUI.text(n)}
                      {' px'}
                    </option>
                  ))}
                </select>
              </div>
              <div className={'media-field'}>
                <label htmlFor={'qr-level'}>{'纠错等级'}</label>
                <select
                  id={'qr-level'}
                  value={level.value ?? ''}
                  className={'input'}
                  onChange={($event: any) => {
                    level.value = $event.target.value
                  }}
                >
                  {deskUI.entries(['L', 'M', 'Q', 'H']).map(([value], $index2) => (
                    <option key={value}>{deskUI.text(value)}</option>
                  ))}
                </select>
              </div>
              <p className={'media-note'}>
                {'纠错等级越高，二维码可容纳的文本越短。所有内容在浏览器中处理。'}
              </p>
            </div>
            <div className={'media-result'}>
              <div className={'media-title'}>{'预览'}</div>
              <div className={'media-preview'}>
                {image.value ? (
                  <img
                    src={image.value}
                    alt={'生成的二维码'}
                    style={deskUI.styles('width:min(100%,320px); image-rendering:pixelated')}
                  />
                ) : error.value ? (
                  <p role={'alert'} className={'media-error'}>
                    {deskUI.text(error.value)}
                  </p>
                ) : (
                  <span className={'muted'}>
                    {deskUI.text(text.value ? '正在生成…' : '输入内容后生成二维码')}
                  </span>
                )}
              </div>
              <button onClick={download} disabled={!image.value} className={'btn primary'}>
                <Download size={15} />
                {'下载 PNG'}
              </button>
            </div>
          </div>
        ) : (
          <div className={'media-split'}>
            <div className={'media-form'}>
              <input
                hidden={true}
                type={'file'}
                ref={deskUI.attach(picker)}
                aria-label={'选择二维码图片'}
                accept={imageTypes}
                onChange={($event: any) => {
                  parse($event.target.files[0])
                  $event.target.value = ''
                }}
              />
              <button
                className={'media-drop'}
                onDragOver={($event: any) => {
                  $event.preventDefault()
                }}
                onDrop={($event: any) => {
                  $event.preventDefault()
                  parse($event.dataTransfer.files[0])
                }}
                onClick={($event: any) => {
                  picker.value.click()
                }}
              >
                {scanned.value ? <img src={scanned.value} alt={'已读取的图片'} /> : <ImageUp size={28} />}{' '}
                {deskUI.text(reading.value ? '识别中…' : '选择或拖入二维码图片')}
              </button>
              <p className={'media-note'}>
                {'支持 20 MiB 以内的 PNG、JPEG、WebP。只读取一张图片中的一个二维码。'}
              </p>
              {scanError.value ? (
                <p role={'alert'} className={'media-error'}>
                  {deskUI.text(scanError.value)}
                </p>
              ) : null}
            </div>
            <div className={'media-result'}>
              <div className={'media-title'}>
                <label htmlFor={'qr-data'}>{'识别结果'}</label>
                <div className={'spacer'} />
                <button disabled={!decoded.value} onClick={copyText} className={'btn sm'}>
                  <Clipboard size={14} />
                  {'复制'}
                </button>
              </div>
              <textarea
                id={'qr-data'}
                readOnly={true}
                value={decoded.value}
                placeholder={'识别后在此显示文本，不自动打开链接'}
                className={'mono'}
              />
              <button
                disabled={!decoded.value}
                className={'btn'}
                onClick={($event: any) => {
                  text.value = decoded.value
                  mode.value = 'generate'
                }}
              >
                {'用结果生成二维码 '}
                <ArrowRight size={14} />
              </button>
            </div>
          </div>
        )}
      </section>
    </>
  )
})
