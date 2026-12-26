import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import {
  ArrowRight,
  ArrowRightLeft,
  CheckCircle2,
  CircleAlert,
  Clock3,
  Copy,
  Download,
  Eraser,
  FileInput,
  FolderOpen,
  RefreshCw,
  RotateCcw,
  WrapText,
} from 'lucide-react'
import { saveBlob } from './media.js'
import { notify } from '../../packages/shared/client'
import { markdownPage } from './markdown-page.mjs'
import CodePane from './CodePane.tsx'

export default deskUI.view('TextTool', ($input, $send) => {
  const { tool } = $input
  const { id } = tool
  const regexExample = {
    pattern: 'MO(?<day>[0-9]{8})([0-9]{3})',
    flags: 'gu',
    replacement: '订单 $<day> · $2',
  }
  const settings = deskUI.store({
    ...(id === 'regex' ? regexExample : {}),
    source: id === 'json' ? '' : tool.sample ?? '',
    target: tool.target ?? '',
    mode: Object.keys(tool.modes || {})[0],
    indent: 2,
    from: 'toml',
    to: 'json',
    count: 10,
    upper: id === 'sql',
    compact: false,
    trim: false,
    skipEmpty: true,
  })
  const wrap = deskUI.cell(true)
  const inputFile = deskUI.cell(null)
  const result = deskUI.cell({})
  const busy = deskUI.cell(false)
  const formats = ['json', 'yaml', 'toml']
  const sides = id === 'uuid' ? [] : id === 'diff' ? ['source', 'target'] : ['source']
  const inputType = deskUI.derive(() => {
    if (['json', 'sql', 'xml'].includes(id)) return id
    if (id === 'markdown') return 'md'
    if (id === 'config') return settings.from
    if (id === 'csv' || id === 'jsonl') return settings.mode === 'json' ? id : 'json'
    return 'txt'
  })
  const resultType = deskUI.derive(() => {
    if (id === 'config') return settings.to
    if (id === 'csv' || id === 'jsonl') return settings.mode
    if (id === 'diff') return 'diff'
    if (id === 'markdown') return 'html'
    return inputType.value
  })
  const success = deskUI.derive(() => !busy.value && typeof result.value.text === 'string')
  const reversible = ['config', 'csv', 'jsonl', 'base64', 'url'].includes(id)
  const total = (s) => {
    const bytes = new TextEncoder().encode(s).length
    return (
      s.split('\n').length + ' 行 · ' + (bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KiB')
    )
  }
  let sequence = 0
  let worker
  let pendingTimer
  let deadline
  function stop() {
    clearTimeout(pendingTimer)
    clearTimeout(deadline)
    worker?.terminate()
    worker = undefined
  }
  function abort(timedOut = false) {
    stop()
    busy.value = false
    result.value = {
      error:
        timedOut && id === 'regex'
          ? '匹配超时，已停止正则工作线程。请简化表达式后重试。'
          : '转换未能完成，请重试或缩小输入。',
    }
  }
  function run() {
    const current = ++sequence
    clearTimeout(pendingTimer)
    clearTimeout(deadline)
    if (busy.value) stop()
    if (!['uuid', 'regex'].includes(id) && !settings.source && !settings.target) {
      busy.value = false
      result.value = {}
      return
    }
    busy.value = true
    pendingTimer = setTimeout(() => {
      if (!worker) {
        worker = ['regex', 'xml', 'markdown'].includes(id)
          ? new Worker(new URL('./extras.worker.js', import.meta.url), {
              type: 'module',
            })
          : new Worker(new URL('./convert.worker.js', import.meta.url), {
              type: 'module',
            })
        worker.onmessage = ({ data }) => {
          if (data.sequence !== sequence) return
          clearTimeout(deadline)
          busy.value = false
          result.value = data
        }
        worker.onerror = () => abort()
      }
      deadline = setTimeout(() => abort(true), id === 'regex' ? 1800 : 5000)
      worker.postMessage({
        id,
        options: {
          ...settings,
        },
        sequence: current,
      })
    }, 115)
  }
  deskUI.track(settings, run, {
    immediate: true,
  })
  deskUI.whenHidden(stop)
  deskUI.whenShown(() => {
    if (busy.value && !worker) run()
  })
  deskUI.cleanupEffect(stop)
  function example() {
    if (id === 'regex') Object.assign(settings, regexExample)
    settings.mode = Object.keys(tool.modes || {})[0]
    settings.from = 'toml'
    settings.to = 'json'
    settings.skipEmpty = true
    settings.source = tool.sample
    settings.target = tool.target || ''
  }
  function now() {
    settings.source =
      settings.mode === 'iso'
        ? new Date().toISOString()
        : String(settings.mode === 'sec' ? Math.floor(Date.now() / 1000) : Date.now())
  }
  function reverse() {
    if (new TextEncoder().encode(result.value.text).length > 512 * 1024)
      return notify('结果超过输入上限 512 KiB，请下载后分段处理。', 'info')
    settings.source = result.value.text
    if (id === 'config') {
      const before = settings.from
      settings.from = settings.to
      settings.to = before
    } else {
      const modes = Object.keys(tool.modes)
      settings.mode = modes.find((m) => m !== settings.mode)
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(result.value.text)
      notify('已复制结果')
    } catch {
      notify('复制失败，请手动选择并复制。', 'error')
    }
  }
  function saveMarkdown() {
    saveBlob(
      new Blob([settings.source], {
        type: 'text/markdown;charset=utf-8',
      }),
      'devdesk.md',
    )
  }
  function download() {
    if (id === 'markdown') {
      saveBlob(
        new Blob([markdownPage(result.value.text)], {
          type: 'text/html;charset=utf-8',
        }),
        'devdesk.html',
      )
      return
    }
    const content = resultType.value === 'csv' ? '\ufeff' + result.value.text : result.value.text
    saveBlob(
      new Blob([content], {
        type: 'text/plain;charset=utf-8',
      }),
      'devdesk-' + id + '.' + resultType.value,
    )
  }
  let side = 'source'
  function choose(field) {
    side = field
    inputFile.value.click()
  }
  async function read(event) {
    const file = event.target.files[0]
    if (!file) return
    event.target.value = ''
    const field = side
    if (file.size > 512 * 1024) return notify('文本文件超过 512 KiB。', 'error')
    const before = settings[field]
    try {
      const text = new TextDecoder('utf-8', {
        fatal: true,
      }).decode(await file.arrayBuffer())
      if (before !== settings[field]) return notify('输入已有变化，请重新选择文件。', 'info')
      if (id === 'config') {
        const format = file.name.split('.').pop().toLowerCase()
        if (formats.includes(format) || format === 'yml') settings.from = format === 'yml' ? 'yaml' : format
      }
      if (id === 'jsonl') {
        if (/\.json$/i.test(file.name)) settings.mode = 'jsonl'
        if (/\.(jsonl|ndjson)$/i.test(file.name)) settings.mode = 'json'
      }
      settings[field] = text.replace(/\r\n?/g, '\n')
    } catch {
      notify('无法读取，请使用 UTF-8 文本文件。', 'error')
    }
  }
  return () => (
    <>
      <section {...deskUI.attributeProps($input)} aria-label={$input.tool.label} className={'dev-tool'}>
        <div className={'dev-bar'}>
          {id === 'config' ? (
            <React.Fragment>
              <select
                value={settings.from ?? ''}
                aria-label={'输入格式'}
                className={'input'}
                onChange={($event: any) => {
                  settings.from = $event.target.value
                }}
              >
                {deskUI.entries(formats).map(([f], $index0) => (
                  <option key={f} value={f}>
                    {deskUI.text(f.toUpperCase())}
                  </option>
                ))}
              </select>
              <ArrowRight size={16} className={'muted'} />
              <select
                value={settings.to ?? ''}
                aria-label={'输出格式'}
                className={'input'}
                onChange={($event: any) => {
                  settings.to = $event.target.value
                }}
              >
                {deskUI.entries(formats).map(([f], $index1) => (
                  <option key={f} value={f}>
                    {deskUI.text(f.toUpperCase())}
                  </option>
                ))}
              </select>
            </React.Fragment>
          ) : id === 'uuid' ? (
            <React.Fragment>
              <label>
                {'数量'}
                <input
                  value={settings.count ?? ''}
                  type={'number'}
                  min={'1'}
                  max={'1000'}
                  className={'input'}
                  onChange={($event: any) => {
                    settings.count = deskUI.numberInput($event.target.value)
                  }}
                />
              </label>
              <label>
                <input
                  checked={!!settings.compact}
                  type={'checkbox'}
                  onChange={($event: any) => {
                    settings.compact = $event.target.checked
                  }}
                />
                {'去连字符'}
              </label>
              <label>
                <input
                  checked={!!settings.upper}
                  type={'checkbox'}
                  onChange={($event: any) => {
                    settings.upper = $event.target.checked
                  }}
                />
                {'大写'}
              </label>
              <button onClick={run} className={'btn primary'}>
                <RefreshCw size={15} />
                {'重新生成'}
              </button>
            </React.Fragment>
          ) : id === 'diff' ? (
            <React.Fragment>
              <button
                className={'btn'}
                onClick={($event: any) => {
                  ;[settings.source, settings.target] = [settings.target, settings.source]
                }}
              >
                <ArrowRightLeft size={15} />
                {'交换文本'}
              </button>
              <label>
                <input
                  type={'checkbox'}
                  checked={!!settings.trim}
                  onChange={($event: any) => {
                    settings.trim = $event.target.checked
                  }}
                />
                {'忽略行首尾空白'}
              </label>
            </React.Fragment>
          ) : (
            <React.Fragment>
              <div role={'group'} aria-label={'处理方式'} className={'dev-options'}>
                {deskUI.entries($input.tool.modes).map(([label, key], $index2) => (
                  <button
                    key={key}
                    aria-pressed={settings.mode === key}
                    onClick={($event: any) => {
                      settings.mode = key
                    }}
                  >
                    {deskUI.text(label)}
                  </button>
                ))}
              </div>
              {['json', 'xml'].includes(id) && settings.mode !== 'min' ? (
                <select
                  value={settings.indent ?? ''}
                  aria-label={'缩进'}
                  className={'input'}
                  onChange={($event: any) => {
                    settings.indent = deskUI.numberInput($event.target.value)
                  }}
                >
                  <option value={2}>{'2 空格'}</option>
                  <option value={4}>{'4 空格'}</option>
                  <option value={'tab'}>{'Tab'}</option>
                </select>
              ) : null}
              {id === 'jsonl' && settings.mode === 'json' && (
                <label>
                  <input
                    type="checkbox"
                    checked={settings.skipEmpty}
                    onChange={event => { settings.skipEmpty = event.target.checked }}
                  />
                  忽略空行
                </label>
              )}
              {id === 'sql' ? (
                <label>
                  <input
                    type={'checkbox'}
                    checked={!!settings.upper}
                    onChange={($event: any) => {
                      settings.upper = $event.target.checked
                    }}
                  />
                  {'关键字大写'}
                </label>
              ) : null}
              {id === 'time' ? (
                <button onClick={now} className={'btn'}>
                  <Clock3 size={14} />
                  {'当前时间'}
                </button>
              ) : null}
            </React.Fragment>
          )}
          <div className={'spacer'} />
          {id === 'markdown' ? (
            <button disabled={!settings.source} onClick={saveMarkdown} className={'btn'}>
              <Download size={15} />
              {'保存 MD'}
            </button>
          ) : null}
          <button
            aria-label={'自动换行'}
            title={'自动换行'}
            aria-pressed={wrap.value}
            className={'icon-btn'}
            onClick={($event: any) => {
              wrap.value = !wrap.value
            }}
          >
            <WrapText size={16} />
          </button>
          {$input.tool.sample ? (
            <button onClick={example} title={'恢复此工具的示例输入'} className={'btn ghost'}>
              <RotateCcw size={15} />
              {'示例'}
            </button>
          ) : null}
          <input ref={deskUI.attach(inputFile)} hidden={true} type={'file'} onChange={read} />
          <button disabled={!success.value} onClick={copy} className={'btn primary'}>
            <Copy size={15} />
            {deskUI.text(id === 'markdown' ? '复制 HTML' : '复制结果')}
          </button>
        </div>
        {id === 'regex' ? (
          <div className={'regex-controls'}>
            <label>
              {'表达式'}
              <input
                aria-label={'正则表达式'}
                value={settings.pattern ?? ''}
                maxLength={512}
                autoComplete={'off'}
                spellCheck={'false'}
                placeholder={'例如 MO([0-9]+)'}
                className={'input mono'}
                onChange={($event: any) => {
                  settings.pattern = $event.target.value
                }}
              />
            </label>
            <label>
              {'标志'}
              <input
                value={settings.flags ?? ''}
                maxLength={5}
                autoCapitalize={'off'}
                autoComplete={'off'}
                spellCheck={'false'}
                className={'input mono'}
                onChange={($event: any) => {
                  settings.flags = $event.target.value
                }}
              />
            </label>
            {settings.mode === 'replace' ? (
              <label>
                {'替换为'}
                <input
                  value={settings.replacement ?? ''}
                  maxLength={512}
                  autoComplete={'off'}
                  spellCheck={'false'}
                  placeholder={'留空则删除匹配内容'}
                  className={'input mono'}
                  onChange={($event: any) => {
                    settings.replacement = $event.target.value
                  }}
                />
              </label>
            ) : null}
            {settings.mode === 'replace' ? (
              <span className={'muted'}>{'使用 $&、$1、$<名称>、$$。'}</span>
            ) : (
              <span className={'muted'}>{'g 全局 · i 忽略大小写 · m 多行 · s 点匹配换行 · u Unicode'}</span>
            )}
          </div>
        ) : null}
        <div className={deskUI.classes('dev-grid', id)}>
          {deskUI.entries(sides).map(([field], $index3) => (
            <section key={field} className={'dev-pane'}>
              <div className={'dev-title'}>
                <h2>
                  {deskUI.text(id === 'diff' ? (field === 'source' ? '原始文本' : '修改文本') : '输入')}
                </h2>
                {inputType.value !== 'txt' ? (
                  <span className={'dev-type'}>{deskUI.text(inputType.value.toUpperCase())}</span>
                ) : null}
                <div className={'spacer'} />
                <button
                  aria-label={field === 'target' ? '打开修改文件' : '打开文件'}
                  className={'btn sm ghost'}
                  onClick={($event: any) => {
                    choose(field)
                  }}
                >
                  <FolderOpen size={15} />
                  {'打开文件'}
                </button>
                <button
                  aria-label={field === 'target' ? '清空修改文本' : '清空输入'}
                  title={'清空'}
                  className={'icon-btn'}
                  onClick={($event: any) => {
                    settings[field] = ''
                  }}
                >
                  <Eraser size={15} />
                </button>
              </div>
              <CodePane
                label={field === 'target' ? '修改文本' : '输入文本'}
                value={settings[field]}
                format={inputType.value}
                wrap={wrap.value}
                onEdit={($event: any) => {
                  settings[field] = $event
                }}
              />
              <div className={'dev-detail'}>
                <span>{'UTF-8'}</span>
                <span>{deskUI.text(total(settings[field]))}</span>
              </div>
            </section>
          ))}
          <section className={'dev-pane dev-result'}>
            <div className={'dev-title'}>
              <h2>{'结果'}</h2>
              {success.value ? (
                <span className={'dev-success'}>
                  <CheckCircle2 size={14} />
                  {deskUI.text(
                    id === 'json'
                      ? '有效 JSON'
                      : resultType.value === 'txt'
                        ? '已完成'
                        : resultType.value.toUpperCase(),
                  )}
                </span>
              ) : busy.value ? (
                <span className={'muted'}>{'处理中…'}</span>
              ) : null}
              <div className={'spacer'} />
              {reversible ? (
                <button
                  onClick={reverse}
                  disabled={!success.value || !result.value.text}
                  title={'用结果反向转换'}
                  className={'btn sm ghost'}
                >
                  <ArrowRightLeft size={15} />
                  {'反向转换'}
                </button>
              ) : !['uuid', 'diff', 'time', 'markdown', 'regex'].includes(id) ? (
                <button
                  disabled={!success.value}
                  title={'用结果替换输入'}
                  className={'btn sm ghost'}
                  onClick={($event: any) => {
                    settings.source = result.value.text
                  }}
                >
                  <FileInput size={15} />
                  {'回填输入'}
                </button>
              ) : null}
              {id === 'markdown' ? (
                <button onClick={download} disabled={!success.value} className={'btn sm ghost'}>
                  <Download size={15} />
                  {'导出 HTML'}
                </button>
              ) : (
                <button
                  aria-label={'下载结果'}
                  title={'下载结果'}
                  onClick={download}
                  disabled={!success.value}
                  className={'icon-btn'}
                >
                  <Download size={15} />
                </button>
              )}
            </div>
            {result.value.error ? (
              <div role={'alert'} className={'dev-error'}>
                <CircleAlert size={18} />
                <p>{deskUI.text(result.value.error)}</p>
              </div>
            ) : id === 'markdown' && settings.mode === 'preview' && result.value.text !== undefined ? (
              <article
                aria-label={'Markdown 预览内容'}
                dangerouslySetInnerHTML={{ __html: result.value.text }}
                className={'md-paper'}
              />
            ) : result.value.text !== undefined ? (
              <CodePane
                label={'结果文本'}
                value={result.value.text}
                format={resultType.value}
                wrap={wrap.value}
                readonly={true}
              />
            ) : (
              <p className={'dev-empty'}>{deskUI.text(busy.value ? '处理中…' : '输入后自动更新结果。')}</p>
            )}
            {success.value ? (
              <div className={'dev-detail'}>
                <span title={result.value.note} className={'truncate'}>
                  {deskUI.text(result.value.note)}
                </span>
                <span>{deskUI.text(total(result.value.text))}</span>
              </div>
            ) : null}
          </section>
        </div>
      </section>
    </>
  )
})
