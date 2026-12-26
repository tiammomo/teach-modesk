import * as React from 'react'
import * as deskUI from '../classroom/desk/state'
import { ImagePlus, RotateCcw, ScanSearch, Check } from 'lucide-react'
import { samples, cosine, fromFile } from './images.mjs'
import './Gallery.module-view.css'

export default deskUI.view('Gallery', ($input, $send) => {
  const { lab } = $input
  const images = deskUI.handle(samples())
  const query = deskUI.cell(0)
  const threshold = deskUI.cell(0.9)
  const selected = deskUI.derive(() => images.value[query.value])
  const local = deskUI.handle(null)
  const upload = deskUI.cell(null)
  const loading = deskUI.cell(false)
  const message = deskUI.cell('')
  const candidates = deskUI.derive(() =>
    images.value
      .map((v, index) => ({
        ...v,
        index,
      }))
      .filter((x) => x.index !== query.value),
  )
  const ranked = deskUI.derive(() =>
    candidates.value
      .map((img, i) => ({
        ...img,
        score: local.value?.scores[i] ?? cosine(selected.value.vector, img.vector),
      }))
      .sort((a, b) => b.score - a.score),
  )
  const similar = deskUI.derive(() => ranked.value.filter((r) => r.score >= threshold.value).length)
  function select(index) {
    query.value = index
    local.value = null
    message.value = ''
  }
  function reset() {
    images.value = samples()
    select(0)
  }
  async function loadImages(event) {
    const files = Array.from(event.target.files)
    event.target.value = ''
    if (!files.length) return
    if (files.length < 2 || files.length > 48) {
      message.value = '请一次选择 2 到 48 张图片。'
      return
    }
    loading.value = true
    message.value = ''
    try {
      const next = []
      for (const file of files) next.push(await fromFile(file))
      images.value = next
      select(0)
    } catch (error) {
      message.value = error.name === 'Error' ? error.message : '本批图片未能完整解码，已保留原图库。'
    } finally {
      loading.value = false
    }
  }
  async function verify() {
    const vectors = [selected.value.vector, ...candidates.value.map((v) => v.vector)]
    local.value = await lab.run({
      action: 'match',
      vectors,
    })
  }
  return () => (
    <>
      <section {...deskUI.attributeProps($input)} data-ui-3b25afec={''} className={'lab-panel imgs'}>
        <div data-ui-3b25afec={''} className={'lab-row heading'}>
          <h2 data-ui-3b25afec={''}>{'相似图片'}</h2>
          <input
            data-ui-3b25afec={''}
            type={'file'}
            ref={deskUI.attach(upload)}
            hidden={true}
            multiple={true}
            accept={'image/png,image/jpeg,image/webp'}
            onChange={loadImages}
          />
          <button
            data-ui-3b25afec={''}
            disabled={loading.value || $input.lab.busy}
            className={'lab-button'}
            onClick={($event: any) => {
              upload.value.click()
            }}
          >
            <ImagePlus data-ui-3b25afec={''} size={15} />
            {deskUI.text(loading.value ? '正在读取…' : '导入图片')}
          </button>
          <button
            data-ui-3b25afec={''}
            onClick={reset}
            disabled={loading.value || $input.lab.busy}
            className={'lab-button'}
          >
            <RotateCcw data-ui-3b25afec={''} size={14} />
            {'示例'}
          </button>
        </div>
        {message.value ? (
          <p data-ui-3b25afec={''} role={'alert'}>
            {deskUI.text(message.value)}
          </p>
        ) : null}
        <p data-ui-3b25afec={''} className={'lab-tip'}>
          {'点选任意候选图作为新查询图。可一次导入 2–48 张图片替换图库，每张不超过 12 MiB。'}
        </p>
        <div data-ui-3b25afec={''} className={'gallery'}>
          <div data-ui-3b25afec={''} className={'reference'}>
            <span data-ui-3b25afec={''} className={'lab-tip'}>
              {'当前查询图'}
            </span>
            <img data-ui-3b25afec={''} src={selected.value.src} alt={selected.value.name} />
            <strong data-ui-3b25afec={''} title={selected.value.name}>
              {deskUI.text(selected.value.name)}
            </strong>
            <div
              data-ui-3b25afec={''}
              role={'img'}
              aria-label={'512 维图像特征，暖色为负，冷色为正'}
              className={'fingerprint'}
            >
              {deskUI.entries(selected.value.vector).map(([v, i], $index0) => (
                <i
                  data-ui-3b25afec={''}
                  key={i}
                  style={deskUI.styles({
                    background: v > 0 ? '#4588ed' : '#eb9143',
                    opacity: Math.min(1, 0.04 + 11 * Math.abs(v)),
                  })}
                />
              ))}
            </div>
            <span data-ui-3b25afec={''} className={'lab-tip'}>
              {'512 维特征 · 蓝正橙负'}
            </span>
          </div>
          <div data-ui-3b25afec={''} className={'ranking'}>
            <label data-ui-3b25afec={''} className={'limit'}>
              <span data-ui-3b25afec={''}>
                {'相似阈值 '}
                <b data-ui-3b25afec={''}>{deskUI.text(threshold.value.toFixed(2))}</b>
              </span>
              <input
                data-ui-3b25afec={''}
                aria-label={'相似阈值'}
                value={threshold.value ?? ''}
                type={'range'}
                min={'0'}
                max={'1'}
                step={'.01'}
                onChange={($event: any) => {
                  threshold.value = deskUI.numberInput($event.target.value)
                }}
              />
              <span data-ui-3b25afec={''}>
                {deskUI.text(similar.value)}
                {' 张达标'}
              </span>
            </label>
            <div data-ui-3b25afec={''} className={'tiles'}>
              {deskUI.entries(ranked.value).map(([r], $index1) => (
                <button
                  data-ui-3b25afec={''}
                  key={r.index}
                  title={r.name}
                  disabled={$input.lab.busy || loading.value}
                  onClick={($event: any) => {
                    select(r.index)
                  }}
                >
                  <img data-ui-3b25afec={''} src={r.src} alt={r.name} />
                  <span data-ui-3b25afec={''}>{deskUI.text(r.name)}</span>
                  <code
                    data-ui-3b25afec={''}
                    className={deskUI.classes({
                      hit: r.score >= threshold.value,
                    })}
                  >
                    {deskUI.text(r.score.toFixed(4))}{' '}
                    {r.score >= threshold.value ? (
                      <Check data-ui-3b25afec={''} size={14} aria-label={'达标'} />
                    ) : null}
                  </code>
                </button>
              ))}
            </div>
          </div>
        </div>
        <div data-ui-3b25afec={''} className={'lab-row foot'}>
          <button
            data-ui-3b25afec={''}
            onClick={verify}
            disabled={$input.lab.busy || loading.value}
            className={'lab-button'}
          >
            <ScanSearch data-ui-3b25afec={''} size={16} />
            {'用 '}
            {deskUI.text($input.lab.device.toUpperCase())}
            {' 核对图片'}
          </button>
          <span data-ui-3b25afec={''} aria-live={'polite'} className={'lab-tip'}>
            {deskUI.text(
              local.value
                ? local.value.device === 'cuda'
                  ? 'CUDA 与 CPU 最大差值 ' + local.value.maxError.toExponential(2)
                  : '已用 CPU 计算相似度'
                : '当前排序由浏览器计算',
            )}
          </span>
        </div>
        <p data-ui-3b25afec={''} className={'lab-tip'}>
          {
            '比较 8 × 8 分区的颜色与纹理，适合寻找构图相近的重复图。核对时仅向本机提交数字特征。相似度可为负，无法判断商品语义。'
          }
        </p>
      </section>
    </>
  )
})
