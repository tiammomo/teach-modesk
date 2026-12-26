import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { CircleAlert, Copy, Download, RotateCcw } from 'lucide-react'
import SourcePanel from './SourcePanel.tsx'
import { copyText, useInspection } from './inspection.js'
import { saveBlob } from './media.js'
import './StatsTool.module-view.css'

export default deskUI.view('StatsTool', ($input, $send) => {
  const sample = `墨圆商店 · 发货说明
订单 MO20261208108 共 2 件商品，已从杭州发出。
订单金额 599 元，感谢您的支持。

Your order is on its way.
Track your order from the store page.`
  const labels = {
    characters: '总字符',
    nonSpace: '不含空白',
    chinese: '汉字',
    english: '英文单词',
    digits: '数字字符',
    bytes: 'UTF-8 字节',
    lines: '总行数',
    nonEmpty: '非空行',
    blank: '空白行',
    unique: '去重后行数',
    codePoints: 'Unicode 码点',
    units: 'UTF-16 单元',
  }
  const source = deskUI.cell(sample)
  const { result, error, pending } = useInspection('stats', source)
  const selected = deskUI.cell('words')
  const report = deskUI.derive(() =>
    result.value
      ? Object.entries(labels)
          .map(([key, label]) => label + '\t' + result.value.metrics[key])
          .join('\n')
      : '',
  )
  function download() {
    saveBlob(
      new Blob([JSON.stringify(result.value, null, 2)], {
        type: 'application/json;charset=utf-8',
      }),
      'devdesk-stats.json',
    )
  }
  return () => (
    <>
      <section
        {...deskUI.attributeProps($input)}
        data-ui-bffc47f0={''}
        aria-label={'文本统计'}
        className={'dev-tool stats-tool'}
      >
        <div data-ui-bffc47f0={''} className={'dev-bar'}>
          <div data-ui-bffc47f0={''} className={'dev-options'}>
            <button
              data-ui-bffc47f0={''}
              aria-pressed={selected.value === 'words'}
              onClick={($event: any) => {
                selected.value = 'words'
              }}
            >
              {'英文词频'}
            </button>
            <button
              data-ui-bffc47f0={''}
              aria-pressed={selected.value === 'han'}
              onClick={($event: any) => {
                selected.value = 'han'
              }}
            >
              {'汉字频次'}
            </button>
          </div>
          <div data-ui-bffc47f0={''} className={'spacer'} />
          <button
            data-ui-bffc47f0={''}
            className={'btn ghost'}
            onClick={($event: any) => {
              source.value = sample
            }}
          >
            <RotateCcw data-ui-bffc47f0={''} size={15} />
            {'示例'}
          </button>
          <button
            data-ui-bffc47f0={''}
            disabled={deskUI.read(pending) || !deskUI.read(result)}
            onClick={download}
            className={'btn'}
          >
            <Download data-ui-bffc47f0={''} size={15} />
            {'下载 JSON'}
          </button>
          <button
            data-ui-bffc47f0={''}
            disabled={deskUI.read(pending) || !deskUI.read(result)}
            className={'btn primary'}
            onClick={($event: any) => {
              copyText(report.value, '已复制统计结果')
            }}
          >
            <Copy data-ui-bffc47f0={''} size={15} />
            {'复制统计'}
          </button>
        </div>
        <div data-ui-bffc47f0={''} className={'dev-grid'}>
          <SourcePanel
            data-ui-bffc47f0={''}
            modelValue={source.value}
            onUpdateModelValue={($value: any) => {
              source.value = $value
            }}
            format={'txt'}
          />
          <section data-ui-bffc47f0={''} aria-busy={deskUI.read(pending)} className={'dev-pane'}>
            <div data-ui-bffc47f0={''} className={'dev-title'}>
              <h2 data-ui-bffc47f0={''}>{'字符与行数'}</h2>
              <span data-ui-bffc47f0={''} className={'spacer'} />
              <span data-ui-bffc47f0={''} className={'muted'}>
                {deskUI.text(deskUI.read(pending) ? '统计中…' : '换行按 LF 计算')}
              </span>
            </div>
            {deskUI.read(error) ? (
              <div data-ui-bffc47f0={''} role={'alert'} className={'dev-error'}>
                <CircleAlert data-ui-bffc47f0={''} size={17} />
                {deskUI.text(deskUI.read(error))}
              </div>
            ) : deskUI.read(result) ? (
              <div
                data-ui-bffc47f0={''}
                tabIndex={0}
                role={'region'}
                aria-label={'文本统计明细'}
                className={'summary'}
              >
                <dl data-ui-bffc47f0={''}>
                  {deskUI.entries(labels).map(([label, key], $index0) => (
                    <div data-ui-bffc47f0={''} key={key}>
                      <dt data-ui-bffc47f0={''}>{deskUI.text(label)}</dt>
                      <dd data-ui-bffc47f0={''} data-metric={key}>
                        {deskUI.text(deskUI.read(result).metrics[key].toLocaleString('zh-CN'))}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p data-ui-bffc47f0={''} className={'muted'}>
                  {deskUI.text(
                    deskUI.read(result).exact ? '组合表情计为一个字符。' : '当前浏览器按 Unicode 码点统计。',
                  )}
                  {'英文按连续英文字母计算，保留词中的撇号。'}
                </p>
                <h3 data-ui-bffc47f0={''}>
                  {deskUI.text(selected.value === 'words' ? '英文词频' : '汉字频次')}
                  <small data-ui-bffc47f0={''}>{'前 8 项'}</small>
                </h3>
                {deskUI.entries(deskUI.read(result)[selected.value]).map(([[term, count]], $index1) => (
                  <div data-ui-bffc47f0={''} key={term} className={'frequency'}>
                    <span data-ui-bffc47f0={''} title={term} className={'truncate'}>
                      {deskUI.text(term)}
                    </span>
                    <div data-ui-bffc47f0={''}>
                      <i
                        data-ui-bffc47f0={''}
                        style={deskUI.styles({
                          width: (100 * count) / deskUI.read(result)[selected.value][0][1] + '%',
                        })}
                      />
                    </div>
                    <span data-ui-bffc47f0={''}>{deskUI.text(count)}</span>
                  </div>
                ))}
                {!deskUI.read(result)[selected.value].length ? (
                  <p data-ui-bffc47f0={''} className={'muted'}>
                    {'没有匹配的文字。'}
                  </p>
                ) : null}
              </div>
            ) : null}
          </section>
        </div>
      </section>
    </>
  )
})
