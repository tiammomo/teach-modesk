import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import {
  ArrowRight,
  Braces,
  CircleAlert,
  FileInput,
  FileJson,
  FileUp,
  FolderOpen,
  Layers3,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react'
import { exampleDocs, importLimits, parseDocument, readDocumentFile } from './api-docs.mjs'
import './api-Documents.module-view.css'

export default deskUI.view('api-Documents', ($input, $send) => {
  const emit = $send
  const dialog = deskUI.cell()
  const picker = deskUI.cell()
  const search = deskUI.cell()
  const input = deskUI.cell()
  const source = deskUI.cell('')
  const paste = deskUI.cell(false)
  const dragging = deskUI.cell(false)
  const loading = deskUI.cell(false)
  const error = deskUI.cell('')
  const report = deskUI.handle(null)
  const query = deskUI.cell('')
  const method = deskUI.cell('')
  const selected = deskUI.cell(new Set())
  const preview = deskUI.cell(0)
  const mode = deskUI.cell('tabs')
  let generation = 0
  const methods = deskUI.derive(() => [...new Set(report.value.entries.map((e) => e.method))])
  const filtered = deskUI.derive(() => {
    const key = query.value.trim().toLowerCase()
    return report.value.entries.filter(
      (row) =>
        (!method.value || row.method === method.value) &&
        [row.name, row.method, row.spec?.group, row.spec?.url.split('?')[0]]
          .join(' ')
          .toLowerCase()
          .includes(key),
    )
  })
  const available = deskUI.derive(() => filtered.value.filter((row) => !row.blocked))
  const visibleCount = deskUI.derive(() => available.value.filter((row) => selected.value.has(row.id)).length)
  const active = deskUI.derive(
    () => filtered.value.find((row) => row.id === preview.value) || filtered.value[0],
  )
  const spec = deskUI.derive(() => active.value?.spec)
  const limit = deskUI.derive(() => importLimits[mode.value])
  const tooMany = deskUI.derive(() => selected.value.size > limit.value)
  const warnings = deskUI.derive(() => [...report.value.notices, ...(active.value?.warnings || [])])
  const summary = deskUI.derive(() =>
    spec.value.bodyType === '表单'
      ? spec.value.form.map((row) => row.key + ' = ' + row.value).join('\n')
      : spec.value.body,
  )
  function clear() {
    generation++
    source.value = query.value = method.value = error.value = ''
    mode.value = 'tabs'
    dragging.value = paste.value = loading.value = false
    selected.value = new Set()
    report.value = null
    if (picker.value) picker.value.value = ''
  }
  function open() {
    if (dialog.value.open) return
    clear()
    dialog.value.showModal()
    dialog.value.querySelector('.choose')?.focus()
  }
  function reset() {
    clear()
    deskUI.afterPaint(() => dialog.value.querySelector('.choose')?.focus())
  }
  function close() {
    dialog.value.close()
    clear()
  }
  function pasteMode() {
    error.value = ''
    paste.value = !paste.value
    deskUI.afterPaint(() => input.value?.focus())
  }
  async function parse(file?: File, sample?: string) {
    if (loading.value || report.value) return
    const token = ++generation
    error.value = ''
    loading.value = true
    try {
      const data = file
        ? await readDocumentFile(file)
        : parseDocument(sample ? JSON.stringify(exampleDocs[sample]) : source.value)
      if (token !== generation) return
      source.value = ''
      report.value = data
      preview.value = data.entries.find((row) => row.spec)?.id ?? 0
      deskUI.afterPaint(() => search.value?.focus())
    } catch (err) {
      if (token === generation) error.value = err.message
    } finally {
      if (token === generation) {
        loading.value = false
        picker.value.value = ''
      }
    }
  }
  function files(list) {
    dragging.value = false
    if (loading.value || report.value) return
    if (list.length !== 1) {
      error.value = '请一次选择一个 JSON 文件。'
      return
    }
    parse(list[0])
  }
  function selectVisible(event) {
    for (const row of available.value) {
      if (event.target.checked) selected.value.add(row.id)
      else selected.value.delete(row.id)
    }
  }
  function finish() {
    if (!selected.value.size || tooMany.value || !report.value) return
    const entries = report.value.entries
      .filter((row) => row.spec && selected.value.has(row.id))
      .map((row) => row.spec)
    if (entries.length !== selected.value.size) return
    emit('import', entries, mode.value)
    close()
  }
  deskUI.publish({
    open,
  })
  return () => (
    <>
      <dialog
        {...deskUI.attributeProps($input)}
        data-ui-2c14a3d1={''}
        ref={deskUI.attach(dialog)}
        aria-label={'导入接口文档'}
        className={deskUI.classes('api-docs', {
          ready: report.value,
        })}
        onCancel={($event: any) => {
          $event.preventDefault()
          deskUI.invoke(close, $event)
        }}
        onDragOver={($event: any) => {
          $event.preventDefault()
        }}
        onDrop={($event: any) => {
          $event.preventDefault()
          files($event.dataTransfer.files)
        }}
      >
        <header data-ui-2c14a3d1={''}>
          <span data-ui-2c14a3d1={''} className={'emblem'}>
            <FileInput data-ui-2c14a3d1={''} size={19} />
          </span>
          <h2 data-ui-2c14a3d1={''}>{'导入接口文档'}</h2>
          <span data-ui-2c14a3d1={''} className={'spacer'} />
          {report.value ? (
            <button data-ui-2c14a3d1={''} onClick={reset} className={'btn ghost sm'}>
              <RotateCcw data-ui-2c14a3d1={''} size={14} />
              {'换一份'}
            </button>
          ) : null}
          <button data-ui-2c14a3d1={''} aria-label={'关闭文档导入'} onClick={close} className={'icon-btn'}>
            <X data-ui-2c14a3d1={''} size={18} />
          </button>
        </header>
        <input
          data-ui-2c14a3d1={''}
          type={'file'}
          ref={deskUI.attach(picker)}
          hidden={true}
          accept={'.json,application/json'}
          aria-label={'接口文档文件'}
          onChange={($event: any) => {
            files($event.target.files)
          }}
        />
        {!report.value ? (
          <div data-ui-2c14a3d1={''} className={'start'}>
            {!paste.value ? (
              <div
                data-ui-2c14a3d1={''}
                className={deskUI.classes('drop', {
                  dragging: dragging.value,
                })}
                onDragEnter={($event: any) => {
                  dragging.value = true
                }}
                onDragLeave={($event: any) => {
                  if ($event.target === $event.currentTarget) {
                    dragging.value = false
                  }
                }}
              >
                <FileUp data-ui-2c14a3d1={''} size={32} />
                <h3 data-ui-2c14a3d1={''}>{'拖入 JSON 文档'}</h3>
                <span data-ui-2c14a3d1={''}>{'支持 Postman Collection v2.1、OpenAPI 3 · 最大 1 MiB'}</span>
                <div data-ui-2c14a3d1={''} className={'inline'}>
                  <button
                    data-ui-2c14a3d1={''}
                    disabled={loading.value}
                    className={'btn primary choose'}
                    onClick={($event: any) => {
                      picker.value.click()
                    }}
                  >
                    {'选择 JSON 文件'}
                  </button>
                  <button
                    data-ui-2c14a3d1={''}
                    disabled={loading.value}
                    onClick={pasteMode}
                    className={'btn'}
                  >
                    {'粘贴 JSON'}
                  </button>
                </div>
              </div>
            ) : (
              <div data-ui-2c14a3d1={''} className={'paste'}>
                <textarea
                  data-ui-2c14a3d1={''}
                  ref={deskUI.attach(input)}
                  value={source.value ?? ''}
                  aria-label={'接口文档 JSON'}
                  placeholder={'在这里粘贴 Postman Collection 或 OpenAPI 文档'}
                  disabled={loading.value}
                  autoComplete={'off'}
                  spellCheck={'false'}
                  className={'mono'}
                  onChange={($event: any) => {
                    source.value = $event.target.value
                  }}
                  onKeyDown={($event: any) => {
                    if ($event.ctrlKey && $event.key === 'Enter') {
                      $event.preventDefault()
                      parse()
                    }
                    if ($event.metaKey && $event.key === 'Enter') {
                      $event.preventDefault()
                      parse()
                    }
                  }}
                />
                <div data-ui-2c14a3d1={''} className={'inline'}>
                  <button data-ui-2c14a3d1={''} onClick={pasteMode} className={'btn ghost'}>
                    {'返回文件选择'}
                  </button>
                  <span data-ui-2c14a3d1={''} className={'spacer'} />
                  <button
                    data-ui-2c14a3d1={''}
                    disabled={!source.value.trim() || loading.value}
                    className={'btn primary'}
                    onClick={($event: any) => {
                      parse()
                    }}
                  >
                    {'预览接口 '}
                    <ArrowRight data-ui-2c14a3d1={''} size={14} />
                  </button>
                </div>
              </div>
            )}
            {error.value ? (
              <p data-ui-2c14a3d1={''} role={'alert'} className={'error'}>
                {deskUI.text(error.value)}
              </p>
            ) : null}
            {loading.value ? (
              <p data-ui-2c14a3d1={''} role={'status'}>
                {'正在本机解析…'}
              </p>
            ) : null}
            <div data-ui-2c14a3d1={''} className={'subhead'}>
              {'试用本地示例'}
            </div>
            <div data-ui-2c14a3d1={''} className={'samples'}>
              <button
                data-ui-2c14a3d1={''}
                disabled={loading.value}
                onClick={($event: any) => {
                  parse(null, 'postman')
                }}
              >
                <FileJson data-ui-2c14a3d1={''} size={23} />
                <span data-ui-2c14a3d1={''}>
                  <b data-ui-2c14a3d1={''}>{'Postman 示例'}</b>
                  <small data-ui-2c14a3d1={''}>{'订单服务 · 5 个接口'}</small>
                </span>
                <ArrowRight data-ui-2c14a3d1={''} size={15} />
              </button>
              <button
                data-ui-2c14a3d1={''}
                disabled={loading.value}
                onClick={($event: any) => {
                  parse(null, 'openapi')
                }}
              >
                <Braces data-ui-2c14a3d1={''} size={23} />
                <span data-ui-2c14a3d1={''}>
                  <b data-ui-2c14a3d1={''}>{'OpenAPI 示例'}</b>
                  <small data-ui-2c14a3d1={''}>{'商品服务 · 6 个接口'}</small>
                </span>
                <ArrowRight data-ui-2c14a3d1={''} size={15} />
              </button>
            </div>
            <p data-ui-2c14a3d1={''} className={'hint'}>
              <ShieldCheck data-ui-2c14a3d1={''} size={16} />
              {'仅在浏览器中解析。不执行脚本、不请求外部引用、不导入认证配置和变量值。'}
            </p>
          </div>
        ) : (
          <React.Fragment>
            <div data-ui-2c14a3d1={''} className={'meta'}>
              <span data-ui-2c14a3d1={''} className={'format'}>
                {deskUI.text(report.value.format)}
              </span>
              <strong data-ui-2c14a3d1={''} className={'truncate'}>
                {deskUI.text(report.value.name)}
              </strong>
              <span data-ui-2c14a3d1={''} className={'spacer'} />
              <span data-ui-2c14a3d1={''}>
                {'共 '}
                {deskUI.text(report.value.entries.length)}
                {' 个接口'}
              </span>
            </div>
            <div data-ui-2c14a3d1={''} className={'workspace'}>
              <section data-ui-2c14a3d1={''} aria-label={'文档接口'} className={'requests'}>
                <div data-ui-2c14a3d1={''} className={'filters'}>
                  <label data-ui-2c14a3d1={''}>
                    <Search data-ui-2c14a3d1={''} size={15} />
                    <input
                      data-ui-2c14a3d1={''}
                      ref={deskUI.attach(search)}
                      value={query.value ?? ''}
                      type={'search'}
                      aria-label={'搜索文档接口'}
                      placeholder={'搜索接口、路径或集合'}
                      onChange={($event: any) => {
                        query.value = $event.target.value
                      }}
                    />
                  </label>
                  <select
                    data-ui-2c14a3d1={''}
                    value={method.value ?? ''}
                    aria-label={'筛选方法'}
                    className={'input'}
                    onChange={($event: any) => {
                      method.value = $event.target.value
                    }}
                  >
                    <option data-ui-2c14a3d1={''} value={''}>
                      {'全部方法'}
                    </option>
                    {deskUI.entries(methods.value).map(([verb], $index0) => (
                      <option data-ui-2c14a3d1={''} key={verb}>
                        {deskUI.text(verb)}
                      </option>
                    ))}
                  </select>
                </div>
                <div data-ui-2c14a3d1={''} className={'selection'}>
                  <label data-ui-2c14a3d1={''}>
                    <input
                      data-ui-2c14a3d1={''}
                      type={'checkbox'}
                      disabled={!available.value.length}
                      checked={!!available.value.length && visibleCount.value === available.value.length}
                      ref={(el: HTMLInputElement | null) => {
                        if (el)
                          el.indeterminate =
                            visibleCount.value > 0 && visibleCount.value < available.value.length
                      }}
                      onChange={selectVisible}
                    />
                    {' 全选筛选结果 '}
                  </label>
                  <span data-ui-2c14a3d1={''} className={'spacer'} />
                  <span data-ui-2c14a3d1={''}>
                    {deskUI.text(filtered.value.length)}
                    {' 项'}
                  </span>
                  <button
                    data-ui-2c14a3d1={''}
                    disabled={!selected.value.size}
                    onClick={($event: any) => {
                      selected.value.clear()
                    }}
                  >
                    {'清空选择'}
                  </button>
                </div>
                <div
                  data-ui-2c14a3d1={''}
                  tabIndex={0}
                  role={'region'}
                  aria-label={'可预览的请求'}
                  className={'request-list'}
                >
                  {deskUI.entries(filtered.value).map(([row], $index1) => (
                    <div
                      data-ui-2c14a3d1={''}
                      key={row.id}
                      className={deskUI.classes('entry', {
                        active: active.value === row,
                      })}
                    >
                      <input
                        data-ui-2c14a3d1={''}
                        type={'checkbox'}
                        aria-label={'选择' + row.name}
                        disabled={!!row.blocked}
                        checked={deskUI.contains(selected.value, row.id)}
                        value={row.id}
                        onChange={($event: any) => {
                          selected.value = deskUI.checked(selected.value, row.id, $event.target.checked)
                          preview.value = row.id
                        }}
                      />
                      <button
                        data-ui-2c14a3d1={''}
                        aria-pressed={active.value === row}
                        onClick={($event: any) => {
                          preview.value = row.id
                        }}
                      >
                        <span data-ui-2c14a3d1={''} className={deskUI.classes('api-method', row.method)}>
                          {deskUI.text(row.method)}
                        </span>
                        <span data-ui-2c14a3d1={''} className={'title'}>
                          <b data-ui-2c14a3d1={''} className={'truncate'}>
                            {deskUI.text(row.name)}
                          </b>
                          <code data-ui-2c14a3d1={''} className={'truncate'}>
                            {deskUI.text(row.spec?.url.split('?')[0] || row.blocked)}
                          </code>
                        </span>
                        {row.blocked ? (
                          <CircleAlert data-ui-2c14a3d1={''} size={15} className={'error'} />
                        ) : row.warnings.length ? (
                          <CircleAlert data-ui-2c14a3d1={''} size={14} className={'caution'} />
                        ) : null}
                      </button>
                    </div>
                  ))}
                  {!filtered.value.length ? (
                    <p data-ui-2c14a3d1={''} className={'empty'}>
                      {'没有匹配的接口'}
                    </p>
                  ) : null}
                </div>
              </section>
              {active.value ? (
                <section
                  data-ui-2c14a3d1={''}
                  key={active.value.id}
                  tabIndex={0}
                  aria-label={'请求预览'}
                  className={'details'}
                >
                  <div data-ui-2c14a3d1={''} className={'inline'}>
                    <span data-ui-2c14a3d1={''} className={deskUI.classes('api-method', active.value.method)}>
                      {deskUI.text(active.value.method)}
                    </span>
                    <h3 data-ui-2c14a3d1={''}>{deskUI.text(active.value.name)}</h3>
                  </div>
                  {active.value.blocked ? (
                    <p data-ui-2c14a3d1={''} className={'error'}>
                      {'无法导入 · '}
                      {deskUI.text(active.value.blocked)}
                    </p>
                  ) : (
                    <React.Fragment>
                      <code data-ui-2c14a3d1={''} className={'endpoint'}>
                        {deskUI.text(spec.value.url)}
                      </code>
                      <div data-ui-2c14a3d1={''} className={'group'}>
                        <FolderOpen data-ui-2c14a3d1={''} size={15} />
                        {deskUI.text(spec.value.group)}
                      </div>
                      {warnings.value.length ? (
                        <div data-ui-2c14a3d1={''} className={'warnings'}>
                          {deskUI.entries(warnings.value).map(([notice], $index2) => (
                            <p data-ui-2c14a3d1={''} key={notice}>
                              {deskUI.text(notice)}
                            </p>
                          ))}
                        </div>
                      ) : null}
                      {deskUI
                        .entries([
                          ['params', '查询参数'],
                          ['headers', '请求头'],
                        ])
                        .map(([[key, label]], $index3) => (
                          <React.Fragment key={key}>
                            <div data-ui-2c14a3d1={''} className={'subhead'}>
                              {deskUI.text(label)}{' '}
                              <span data-ui-2c14a3d1={''}>{deskUI.text(spec.value[key].length)}</span>
                            </div>
                            {spec.value[key].length ? (
                              <dl data-ui-2c14a3d1={''}>
                                {deskUI.entries(spec.value[key]).map(([row, i], $index4) => (
                                  <React.Fragment key={i}>
                                    <dt data-ui-2c14a3d1={''}>
                                      {deskUI.text(row.key)}
                                      {row.note ? (
                                        <small data-ui-2c14a3d1={''}>
                                          {' · '}
                                          {deskUI.text(row.note)}
                                        </small>
                                      ) : null}
                                    </dt>
                                    <dd data-ui-2c14a3d1={''}>
                                      {deskUI.text(row.enabled ? row.value || '空字符串' : '未启用')}
                                    </dd>
                                  </React.Fragment>
                                ))}
                              </dl>
                            ) : null}
                          </React.Fragment>
                        ))}
                      <div data-ui-2c14a3d1={''} className={'subhead'}>
                        {'请求体 '}
                        <span data-ui-2c14a3d1={''}>{deskUI.text(spec.value.bodyType)}</span>
                      </div>
                      {summary.value ? (
                        <pre data-ui-2c14a3d1={''}>
                          {deskUI.text(summary.value.slice(0, 1200))}
                          {deskUI.text(summary.value.length > 1200 ? '…' : '')}
                        </pre>
                      ) : null}
                    </React.Fragment>
                  )}
                </section>
              ) : (
                <div data-ui-2c14a3d1={''} className={'empty'}>
                  {'选择左侧接口查看详情'}
                </div>
              )}
            </div>
            <footer data-ui-2c14a3d1={''}>
              <div data-ui-2c14a3d1={''} className={'inline'}>
                <div data-ui-2c14a3d1={''} role={'group'} aria-label={'导入位置'} className={'target'}>
                  <button
                    data-ui-2c14a3d1={''}
                    aria-pressed={mode.value === 'tabs'}
                    onClick={($event: any) => {
                      mode.value = 'tabs'
                    }}
                  >
                    <Layers3 data-ui-2c14a3d1={''} size={14} />
                    {'新建草稿'}
                  </button>
                  <button
                    data-ui-2c14a3d1={''}
                    aria-pressed={mode.value === 'collection'}
                    onClick={($event: any) => {
                      mode.value = 'collection'
                    }}
                  >
                    <FolderOpen data-ui-2c14a3d1={''} size={14} />
                    {'临时集合'}
                  </button>
                </div>
                <span data-ui-2c14a3d1={''} className={'spacer'} />
                <button
                  data-ui-2c14a3d1={''}
                  disabled={!selected.value.size || tooMany.value}
                  onClick={finish}
                  className={'btn primary'}
                >
                  {'导入 '}
                  {deskUI.text(selected.value.size)}
                  {' 个请求 '}
                  <ArrowRight data-ui-2c14a3d1={''} size={14} />
                </button>
              </div>
              {tooMany.value ? (
                <p data-ui-2c14a3d1={''} role={'alert'} className={'error'}>
                  {'当前方式最多导入 '}
                  {deskUI.text(limit.value)}
                  {' 个请求，请减少选择'}
                  {deskUI.text(mode.value === 'tabs' ? '或选择临时集合' : '')}
                  {'。'}
                </p>
              ) : (
                <p data-ui-2c14a3d1={''} role={'status'} className={'hint'}>
                  <ShieldCheck data-ui-2c14a3d1={''} size={15} />
                  <span data-ui-2c14a3d1={''}>
                    {'仅当前页面保留，导入不会发送。'}
                    {deskUI.text(
                      mode.value === 'tabs' ? '每次最多打开 12 个草稿。' : '每次最多导入 100 个请求。',
                    )}{' '}
                    {selected.value.size > visibleCount.value ? (
                      <b data-ui-2c14a3d1={''}>
                        {'筛选外已选 '}
                        {deskUI.text(selected.value.size - visibleCount.value)}
                        {' 项。'}
                      </b>
                    ) : null}
                  </span>
                </p>
              )}
            </footer>
          </React.Fragment>
        )}
      </dialog>
    </>
  )
})
