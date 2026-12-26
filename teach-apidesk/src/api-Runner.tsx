import { sendHttp } from './transport'
import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  CircleCheck,
  CircleX,
  Download,
  Globe2,
  CirclePlay,
  LoaderCircle,
  Play,
  RotateCcw,
  Search,
  ShieldCheck,
  SkipForward,
  Square,
  X,
} from 'lucide-react'
import { Links, type Transfer } from './api-Links'
import { samples } from './api-model.mjs'
import { exportReport, inspect, planRun, requestLimit } from './api-runner.mjs'
import './api-Runner.module-view.css'

export default deskUI.view('api-Runner', ($input, $send) => {
  const props = $input
  const sources = ['内置示例', '已保存', '打开的标签']
  const states = {
    waiting: '等待',
    running: '发送中',
    skipped: '已跳过',
    cancelled: '已中止',
    error: '请求出错',
    failed: '校验失败',
    passed: '通过',
  }
  const dialog = deskUI.cell()
  const main = deskUI.cell()
  const heading = deskUI.cell()
  const stage = deskUI.cell('closed')
  const selecting = deskUI.derive(() => stage.value === '选择请求')
  const reviewing = deskUI.derive(() => stage.value === '核对计划')
  const running = deskUI.derive(() => stage.value === '运行中')
  const source = deskUI.cell(0)
  const environmentId = deskUI.cell('local')
  const environment = deskUI.derive(() => props.environments.find((e) => e.id === environmentId.value))
  const entries = deskUI.derive(() => {
    if (source.value === 2)
      return props.tabs.map((t) => ({
        spec: t.spec,
        checks: t.checks,
        busy: !!t.controller,
      }))
    return (source.value ? props.saved : samples).map((spec) => ({
      spec,
    }))
  })
  const options = deskUI.derive(() =>
    entries.value.map((e) => inspect(e, environment.value.variables, location.origin)),
  )
  const filter = deskUI.cell('')
  const visible = deskUI.derive(() => {
    const term = filter.value.trim().toLowerCase()
    return options.value.flatMap((row, index) =>
      !term || [row.method, row.name, row.target].some((s) => s?.toLowerCase().includes(term))
        ? [
            {
              row,
              index,
            },
          ]
        : [],
    )
  })
  const selected = deskUI.cell([])
  const demo = deskUI.derive(() =>
    options.value.flatMap((row, i) => (!row.blocked && !row.external && row.method === 'GET' ? [i] : [])),
  )
  const results = deskUI.handle([])
  const plan = deskUI.handle()
  const stopOnFailure = deskUI.cell(true)
  const allowExternal = deskUI.cell(false)
  const allowWrite = deskUI.cell(false)
  const links = deskUI.handle<Transfer[]>([])
  const issue = deskUI.derive(() => reviewing.value ? plan.value?.validateLinks(links.value) : '')
  function setLinks(next: Transfer[]) {
    links.value = next
    allowExternal.value = allowWrite.value = false
  }
  const authorized = deskUI.derive(
    () => !issue.value && (!plan.value?.external || allowExternal.value) && (!plan.value?.write || allowWrite.value),
  )
  const warning = deskUI.cell('')
  const stats = deskUI.derive(() => {
    const list = results.value
    const passed = list.filter((row) => row.state === 'passed').length
    const failed = list.filter((row) => ['failed', 'error'].includes(row.state)).length
    const skipped = list.filter((row) => ['skipped', 'cancelled'].includes(row.state)).length
    const ms = list.reduce((sum, row) => sum + (row.ms || 0), 0)
    return {
      passed,
      failed,
      skipped,
      done: passed + failed + skipped,
      ms,
    }
  })
  function navigate(to) {
    stage.value = to
    deskUI.afterPaint(() => {
      if (main.value) main.value.scrollTop = 0
      heading.value?.focus()
    })
  }
  function choose(index) {
    source.value = index
    filter.value = ''
    selected.value = []
    warning.value = ''
    if (main.value) main.value.scrollTop = 0
  }
  function reset() {
    plan.value = null
    links.value = []
    results.value = []
    allowExternal.value = allowWrite.value = false
    warning.value = ''
  }
  function open(activeEnvId?: string) {
    if (dialog.value.open) return
    reset()
    environmentId.value = activeEnvId ?? 'local'
    if (activeEnvId) {
      // Start with the user's collection or open tabs, with no requests selected.
      choose(props.saved.length ? 1 : 2)
    } else {
      choose(0)
      selected.value = [...demo.value]
    }
    stopOnFailure.value = true
    navigate('选择请求')
    dialog.value.showModal()
  }
  function review() {
    if (!selecting.value || !selected.value.length) return
    try {
      const queue = selected.value.map((index) => entries.value[index])
      plan.value = planRun(queue, environment.value.variables, location.origin)
      results.value = plan.value.read()
      navigate('核对计划')
    } catch {
      warning.value = '请求或环境已变化，请重新选择。'
      selected.value = []
    }
  }
  function example() {
    selected.value = [1, 0]
    review()
    if (reviewing.value) setLinks([{ from: 0, path: '/data/status', to: 1, key: 'status' }])
  }
  function back() {
    reset()
    navigate('选择请求')
  }
  function retryFailed() {
    if (stage.value !== '运行报告') return
    // Report rows and selected indices move together when the plan is sorted.
    // Never include already successful, explicitly skipped or cancelled rows.
    selected.value = selected.value.filter((_, i) => ['error', 'failed'].includes(results.value[i].state))
    filter.value = ''
    back()
    review()
    if (reviewing.value)
      warning.value = plan.value.write
        ? '已仅选中失败项。先前的写入可能已经生效，请核实后再发送。'
        : '已仅选中失败项，请重新核对计划。'
  }
  function focusApproval() {
    main.value?.querySelector('.approvals .warn input:not(:checked)')?.focus()
  }
  function move(i, direction) {
    const j = i + direction
    const order = [...selected.value]
    order.splice(j, 0, ...order.splice(i, 1))
    selected.value = order
    const remap = n => n === i ? j : n === j ? i : n
    setLinks(links.value.map(link => ({ ...link, from: remap(link.from), to: remap(link.to) })))
    plan.value.move(i, j)
    results.value = plan.value.read()
    allowExternal.value = allowWrite.value = false
  }
  function skip(i) {
    plan.value.skip(i)
    results.value = plan.value.read()
  }
  function stop() {
    if (!running.value) return
    warning.value = '已停止运行。已发出的请求可能仍在服务端执行。'
    plan.value.stop()
  }
  function close() {
    if (running.value) return stop()
    dialog.value.close()
    reset()
    stage.value = 'closed'
  }
  async function start(event) {
    if (!reviewing.value || !authorized.value || event.detail > 1) return
    warning.value = ''
    navigate('运行中')
    try {
      results.value = await plan.value.run(sendHttp, {
        allowExternal: allowExternal.value,
        allowWrite: allowWrite.value,
        stopOnFailure: stopOnFailure.value,
        links: links.value,
        update(rows) {
          results.value = rows
        },
      })
      if (!warning.value && stats.value.failed) {
        if (stopOnFailure.value) warning.value = '遇到失败，已按计划停止。'
        if (links.value.length) warning.value += '本次使用了响应传值，请重新选择并核对依赖关系。'
      }
    } catch {
      warning.value = '运行中断，请重新选择请求。'
    }
    plan.value = null
    navigate('运行报告')
  }
  function download() {
    const blob = new Blob([exportReport(results.value)], {
      type: 'application/json',
    })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = 'apidesk-report.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  window.addEventListener('pagehide', stop)
  deskUI.cleanupEffect(() => {
    window.removeEventListener('pagehide', stop)
    stop()
  })
  deskUI.publish({
    open,
    running,
  })
  return () => (
    <>
      <dialog
        {...deskUI.attributeProps($input)}
        data-ui-a0ca52d5={''}
        ref={deskUI.attach(dialog)}
        aria-label={'集合运行器'}
        className={'api-runner'}
        onCancel={($event: any) => {
          $event.preventDefault()
          deskUI.invoke(close, $event)
        }}
      >
        {stage.value !== 'closed' ? (
          <React.Fragment>
            <header data-ui-a0ca52d5={''}>
              <span data-ui-a0ca52d5={''} className={'logo'}>
                <CirclePlay data-ui-a0ca52d5={''} size={21} />
              </span>
              <h2 data-ui-a0ca52d5={''} ref={deskUI.attach(heading)} tabIndex={-1}>
                {'集合运行器'}
              </h2>
              <span data-ui-a0ca52d5={''} className={'phase'}>
                {deskUI.text(stage.value)}
              </span>
              <span data-ui-a0ca52d5={''} className={'spacer'} />
              <button
                data-ui-a0ca52d5={''}
                aria-label={running.value ? '停止运行' : '关闭集合运行器'}
                onClick={close}
                className={'icon-btn'}
              >
                <X data-ui-a0ca52d5={''} size={18} />
              </button>
            </header>
            <div
              data-ui-a0ca52d5={''}
              ref={deskUI.attach(main)}
              tabIndex={0}
              role={'region'}
              aria-label={stage.value}
              className={'body'}
            >
              <div data-ui-a0ca52d5={''} className={'toolbar'}>
                {selecting.value ? (
                  <div data-ui-a0ca52d5={''} className={'sources'}>
                    {deskUI.entries(sources).map(([s, i], $index0) => (
                      <button
                        data-ui-a0ca52d5={''}
                        key={s}
                        aria-pressed={i === source.value}
                        onClick={($event: any) => {
                          if (i === source.value) return
                          if (i === 0) environmentId.value = 'local'
                          choose(i)
                        }}
                      >
                        {deskUI.text(s)}
                      </button>
                    ))}
                  </div>
                ) : (
                  <strong data-ui-a0ca52d5={''}>
                    {deskUI.text(sources[source.value])}
                    {' · '}
                    {deskUI.text(results.value.length)}
                    {' 个请求'}
                  </strong>
                )}
                <label data-ui-a0ca52d5={''} className={'env'}>
                  <Globe2 data-ui-a0ca52d5={''} size={15} />
                  {selecting.value ? (
                    <select
                      data-ui-a0ca52d5={''}
                      value={environmentId.value ?? ''}
                      aria-label={'运行环境'}
                      onChange={($event: any) => {
                        environmentId.value = $event.target.value
                        choose(source.value)
                      }}
                    >
                      {deskUI.entries($input.environments).map(([env], $index1) => (
                        <option data-ui-a0ca52d5={''} key={env.id} value={env.id}>
                          {deskUI.text(env.name)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span data-ui-a0ca52d5={''} className={'truncate'}>
                      {deskUI.text(environment.value.name)}
                    </span>
                  )}
                </label>
              </div>
              {selecting.value ? (
                <React.Fragment>
                  <div data-ui-a0ca52d5={''} className={'caption'}>
                    <span data-ui-a0ca52d5={''}>
                      {deskUI.text(
                        source.value === 2
                          ? '包含未保存修改，沿用各标签的校验规则。'
                          : '使用集合原始配置及默认校验。',
                      )}
                    </span>
                    {source.value === 0 && environmentId.value === 'local' && demo.value.includes(0) && demo.value.includes(1) && (
                      <button type="button" onClick={example}>试用订单传值</button>
                    )}
                    {source.value === 0 ? (
                      <button
                        data-ui-a0ca52d5={''}
                        disabled={!demo.value.length}
                        onClick={($event: any) => {
                          selected.value = [...demo.value]
                        }}
                      >
                        {'仅选本地 GET'}
                      </button>
                    ) : null}
                    <button
                      data-ui-a0ca52d5={''}
                      disabled={!selected.value.length}
                      onClick={($event: any) => {
                        selected.value = []
                      }}
                    >
                      {'清空'}
                    </button>
                  </div>
                  {source.value && options.value.length ? (
                    <label data-ui-a0ca52d5={''} className={'filter'}>
                      <Search data-ui-a0ca52d5={''} size={15} />
                      <input
                        data-ui-a0ca52d5={''}
                        type={'search'}
                        aria-label={'筛选请求'}
                        value={filter.value ?? ''}
                        maxLength={120}
                        placeholder={'按名称、方法或显示的地址筛选'}
                        onChange={($event: any) => {
                          filter.value = $event.target.value
                        }}
                      />
                      <span data-ui-a0ca52d5={''}>
                        {deskUI.text(visible.value.length)}
                        {' / '}
                        {deskUI.text(options.value.length)}
                      </span>
                    </label>
                  ) : null}
                  {!options.value.length ? (
                    <div data-ui-a0ca52d5={''} className={'empty'}>
                      {'暂无已保存请求。可切换到「打开的标签」选择草稿。'}
                    </div>
                  ) : !visible.value.length ? (
                    <div data-ui-a0ca52d5={''} className={'empty'}>
                      {'没有匹配的请求。'}
                      <button
                        data-ui-a0ca52d5={''}
                        onClick={($event: any) => {
                          filter.value = ''
                        }}
                      >
                        {'清除筛选'}
                      </button>
                    </div>
                  ) : (
                    <div data-ui-a0ca52d5={''} className={'list'}>
                      {deskUI.entries(visible.value).map(([{ row, index: i }], $index2) => (
                        <label
                          data-ui-a0ca52d5={''}
                          key={i}
                          className={deskUI.classes('item', {
                            chosen: selected.value.includes(i),
                            blocked: row.blocked,
                          })}
                        >
                          <input
                            data-ui-a0ca52d5={''}
                            checked={deskUI.contains(selected.value, i)}
                            type={'checkbox'}
                            value={i}
                            disabled={
                              !!row.blocked ||
                              (!selected.value.includes(i) && selected.value.length >= requestLimit)
                            }
                            aria-label={'选择' + row.name}
                            onChange={($event: any) => {
                              selected.value = deskUI.checked(selected.value, i, $event.target.checked)
                            }}
                          />
                          <span data-ui-a0ca52d5={''} className={deskUI.classes('api-method', row.method)}>
                            {deskUI.text(row.method)}
                          </span>
                          <span data-ui-a0ca52d5={''} title={row.name} className={'name truncate'}>
                            {deskUI.text(row.name)}
                          </span>
                          {row.blocked ? (
                            <span data-ui-a0ca52d5={''} className={'warn target'}>
                              {deskUI.text(row.blocked)}
                            </span>
                          ) : (
                            <code
                              data-ui-a0ca52d5={''}
                              className={deskUI.classes('target', {
                                warn: row.external,
                              })}
                            >
                              {deskUI.text(row.target)}
                            </code>
                          )}
                          {!row.blocked ? (
                            <span data-ui-a0ca52d5={''} className={'count'}>
                              {deskUI.text(row.total)}
                              {' 项校验'}
                            </span>
                          ) : null}
                        </label>
                      ))}
                    </div>
                  )}
                  <p data-ui-a0ca52d5={''} className={'hint'}>
                    <ShieldCheck data-ui-a0ca52d5={''} size={16} />
                    {'仅允许地址前缀变量 baseUrl。请单独发送含凭证、自定义请求头或自由文本的请求。'}
                  </p>
                </React.Fragment>
              ) : (
                <React.Fragment>
                  {reviewing.value ? (
                    <React.Fragment>
                      <p data-ui-a0ca52d5={''} className={'caption'}>
                        {'按下列顺序逐个发送一次。已锁定请求、环境和校验规则，地址省略查询参数。'}
                      </p>
                    </React.Fragment>
                  ) : (
                    <React.Fragment>
                      <div data-ui-a0ca52d5={''} role={'status'} className={'metrics'}>
                        <div data-ui-a0ca52d5={''}>
                          {'进度'}
                          <strong data-ui-a0ca52d5={''}>
                            {deskUI.text(stats.value.done)}
                            {' / '}
                            {deskUI.text(results.value.length)}
                          </strong>
                        </div>
                        <div data-ui-a0ca52d5={''}>
                          {'通过'}
                          <strong data-ui-a0ca52d5={''} className={'passed'}>
                            {deskUI.text(stats.value.passed)}
                          </strong>
                        </div>
                        <div data-ui-a0ca52d5={''}>
                          {'失败'}
                          <strong data-ui-a0ca52d5={''} className={'failed'}>
                            {deskUI.text(stats.value.failed)}
                          </strong>
                        </div>
                        <div data-ui-a0ca52d5={''}>
                          {'跳过/中止'}
                          <strong data-ui-a0ca52d5={''}>{deskUI.text(stats.value.skipped)}</strong>
                        </div>
                        <div data-ui-a0ca52d5={''}>
                          {'总耗时'}
                          <strong data-ui-a0ca52d5={''}>
                            {deskUI.text(stats.value.ms)} <small data-ui-a0ca52d5={''}>{'ms'}</small>
                          </strong>
                        </div>
                      </div>
                      <div data-ui-a0ca52d5={''} aria-hidden={'true'} className={'progress'}>
                        {deskUI.entries(results.value).map(([row, i], $index3) => (
                          <span data-ui-a0ca52d5={''} key={i} className={deskUI.classes(row.state)} />
                        ))}
                      </div>
                    </React.Fragment>
                  )}
                  <div data-ui-a0ca52d5={''} className={'list'}>
                    {deskUI.entries(results.value).map(([row, i], $index4) => (
                      <div data-ui-a0ca52d5={''} key={i} className={deskUI.classes('item result', row.state)}>
                        <span data-ui-a0ca52d5={''} className={'num'}>
                          {deskUI.text(i + 1)}
                        </span>
                        <span data-ui-a0ca52d5={''} className={deskUI.classes('api-method', row.method)}>
                          {deskUI.text(row.method)}
                        </span>
                        <div data-ui-a0ca52d5={''} className={'description'}>
                          <strong data-ui-a0ca52d5={''}>{deskUI.text(row.name)}</strong>
                          <code
                            data-ui-a0ca52d5={''}
                            className={deskUI.classes('target', {
                              warn: row.external,
                            })}
                          >
                            {deskUI.text(row.target)}
                          </code>
                          {row.linked ? <div className="api-link-count">已应用 {row.linked} 条传值</div> : null}
                          {row.reason ? (
                            <div data-ui-a0ca52d5={''} className={'failed'}>
                              {deskUI.text(row.reason)}
                            </div>
                          ) : null}
                          {row.failed.length ? (
                            <div data-ui-a0ca52d5={''} className={'failed'}>
                              {'未通过 · '}
                              {deskUI.text(row.failed.map((n) => (n ? '字段 ' + n : '状态码')).join('、'))}
                            </div>
                          ) : null}
                        </div>
                        {reviewing.value ? (
                          <React.Fragment>
                            <span data-ui-a0ca52d5={''} className={'count'}>
                              {'预期 '}
                              {deskUI.text(row.expected)}
                              {' · '}
                              {deskUI.text(row.total)}
                              {' 项校验'}
                            </span>
                            <div data-ui-a0ca52d5={''} className={'sort'}>
                              <button
                                data-ui-a0ca52d5={''}
                                disabled={!i}
                                aria-label={'上移' + row.name}
                                className={'icon-btn'}
                                onClick={($event: any) => {
                                  move(i, -1)
                                }}
                              >
                                <ArrowUp data-ui-a0ca52d5={''} size={15} />
                              </button>
                              <button
                                data-ui-a0ca52d5={''}
                                disabled={i === results.value.length - 1}
                                aria-label={'下移' + row.name}
                                className={'icon-btn'}
                                onClick={($event: any) => {
                                  move(i, 1)
                                }}
                              >
                                <ArrowDown data-ui-a0ca52d5={''} size={15} />
                              </button>
                            </div>
                          </React.Fragment>
                        ) : (
                          <React.Fragment>
                            <span data-ui-a0ca52d5={''} className={'time mono'}>
                              {deskUI.text(row.ms === undefined ? '—' : row.ms + ' ms')}
                            </span>
                            <div data-ui-a0ca52d5={''} className={deskUI.classes('outcome', row.state)}>
                              <span data-ui-a0ca52d5={''}>
                                {row.state === 'passed' ? (
                                  <CircleCheck data-ui-a0ca52d5={''} size={14} />
                                ) : ['error', 'failed'].includes(row.state) ? (
                                  <CircleX data-ui-a0ca52d5={''} size={14} />
                                ) : row.state === 'running' ? (
                                  <LoaderCircle data-ui-a0ca52d5={''} size={14} className={'api-spin'} />
                                ) : null}{' '}
                                {deskUI.text(row.status)} {deskUI.text(states[row.state])}
                              </span>
                              {row.status ? (
                                <small data-ui-a0ca52d5={''}>
                                  {deskUI.text(row.total - row.failed.length)}
                                  {' / '}
                                  {deskUI.text(row.total)}
                                  {' 项校验'}
                                </small>
                              ) : null}
                              {running.value && ['running', 'waiting'].includes(row.state) ? (
                                <button
                                  data-ui-a0ca52d5={''}
                                  aria-label={'跳过' + row.name}
                                  className={'skip'}
                                  onClick={($event: any) => {
                                    skip(i)
                                  }}
                                >
                                  <SkipForward data-ui-a0ca52d5={''} size={12} />
                                  {'跳过'}
                                </button>
                              ) : null}
                            </div>
                          </React.Fragment>
                        )}
                      </div>
                    ))}
                  </div>
                  {reviewing.value && (
                    <Links rows={results.value} links={links.value} issue={issue.value} onChange={setLinks} />
                  )}
                  {reviewing.value ? (
                    <div data-ui-a0ca52d5={''} className={'approvals'}>
                      <label data-ui-a0ca52d5={''}>
                        <input
                          data-ui-a0ca52d5={''}
                          checked={!!stopOnFailure.value}
                          type={'checkbox'}
                          onChange={($event: any) => {
                            stopOnFailure.value = $event.target.checked
                          }}
                        />
                        {'遇到失败立即停止'}
                      </label>
                      {plan.value.external ? (
                        <label data-ui-a0ca52d5={''} className={'warn'}>
                          <input
                            data-ui-a0ca52d5={''}
                            checked={!!allowExternal.value}
                            type={'checkbox'}
                            onChange={($event: any) => {
                              allowExternal.value = $event.target.checked
                            }}
                          />
                          {'已核对标记的目标，同意向本地示例以外的地址发送请求'}
                        </label>
                      ) : null}
                      {plan.value.write ? (
                        <label data-ui-a0ca52d5={''} className={'warn'}>
                          <input
                            data-ui-a0ca52d5={''}
                            checked={!!allowWrite.value}
                            type={'checkbox'}
                            onChange={($event: any) => {
                              allowWrite.value = $event.target.checked
                            }}
                          />
                          {'同意发送非 GET 请求，可能会修改或删除数据'}
                        </label>
                      ) : null}
                    </div>
                  ) : (
                    <p data-ui-a0ca52d5={''} className={'hint'}>
                      <ShieldCheck data-ui-a0ca52d5={''} size={16} />
                      {deskUI.text(
                        running.value
                          ? '停止或跳过无法撤回已发出的请求。'
                          : '报告仅保留在此窗口。导出文件不含地址、名称、请求内容和响应正文。',
                      )}
                    </p>
                  )}
                </React.Fragment>
              )}
              {warning.value ? (
                <p data-ui-a0ca52d5={''} role={'alert'} className={'warn'}>
                  {deskUI.text(warning.value)}
                </p>
              ) : null}
            </div>
            <footer data-ui-a0ca52d5={''}>
              {selecting.value ? (
                <React.Fragment>
                  <strong data-ui-a0ca52d5={''}>
                    {'已选 '}
                    {deskUI.text(selected.value.length)}
                    {' 个请求'}
                    {selected.value.length >= requestLimit ? (
                      <span data-ui-a0ca52d5={''} className={'warn'}>
                        {'（已达上限）'}
                      </span>
                    ) : null}
                  </strong>
                  <span data-ui-a0ca52d5={''} className={'spacer'} />
                  <button
                    data-ui-a0ca52d5={''}
                    disabled={!selected.value.length}
                    onClick={review}
                    className={'btn primary'}
                  >
                    {'核对计划 '}
                    <ArrowRight data-ui-a0ca52d5={''} size={15} />
                  </button>
                </React.Fragment>
              ) : reviewing.value ? (
                <React.Fragment>
                  <button data-ui-a0ca52d5={''} onClick={back} className={'btn'}>
                    {'返回选择'}
                  </button>
                  <span data-ui-a0ca52d5={''} className={'spacer'} />
                  {issue.value ? (
                    <button type="button" className="approval-link" data-ui-a0ca52d5=""
                      onClick={() => main.value?.querySelector('.api-flow-rule input')?.focus()}>检查传值</button>
                  ) : !authorized.value ? (
                    <button data-ui-a0ca52d5={''} onClick={focusApproval} className={'approval-link'}>
                      {'核对授权 '}
                      <ArrowDown data-ui-a0ca52d5={''} size={13} />
                    </button>
                  ) : null}
                  <button
                    data-ui-a0ca52d5={''}
                    disabled={!authorized.value}
                    onClick={start}
                    className={'btn primary'}
                  >
                    <Play data-ui-a0ca52d5={''} size={14} />
                    {'开始运行'}
                  </button>
                </React.Fragment>
              ) : running.value ? (
                <React.Fragment>
                  <span data-ui-a0ca52d5={''} role={'status'}>
                    {'正在顺序执行'}
                  </span>
                  <span data-ui-a0ca52d5={''} className={'spacer'} />
                  <button data-ui-a0ca52d5={''} onClick={stop} className={'btn failed'}>
                    <Square data-ui-a0ca52d5={''} size={14} />
                    {'全部停止'}
                  </button>
                </React.Fragment>
              ) : (
                <React.Fragment>
                  <button data-ui-a0ca52d5={''} onClick={back} className={'btn'}>
                    {'重新选择'}
                  </button>
                  {stats.value.failed && !links.value.length ? (
                    <button data-ui-a0ca52d5={''} onClick={retryFailed} className={'btn'}>
                      <RotateCcw data-ui-a0ca52d5={''} size={14} />
                      {'核对失败项'}
                    </button>
                  ) : null}
                  <span data-ui-a0ca52d5={''} className={'spacer'} />
                  <button data-ui-a0ca52d5={''} onClick={download} className={'btn'}>
                    <Download data-ui-a0ca52d5={''} size={14} />
                    {'导出报告'}
                  </button>
                  <button data-ui-a0ca52d5={''} onClick={close} className={'btn primary'}>
                    <Check data-ui-a0ca52d5={''} size={14} />
                    {'完成'}
                  </button>
                </React.Fragment>
              )}
            </footer>
          </React.Fragment>
        ) : null}
      </dialog>
    </>
  )
})
