import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import {
  Search,
  Copy,
  ChevronDown,
  ChevronRight,
  Loader2,
  CircleAlert,
  ScanLine,
  KeyRound,
  ArrowDownWideNarrow,
  Table2,
  Combine,
  Layers,
  Sigma,
  ListTree,
  Braces,
  Database,
  Workflow,
  PanelRight,
} from 'lucide-react'
import { notify } from '../../packages/shared/client'
import { engines } from './db'
import { kindTitle, kindHint, parsePlan, planRows } from './dbPlan'
import './dbPlan.module-view.css'

export default deskUI.view('dbPlan', ($input, $send) => {
  const props = $input
  const icons = {
    scan: ScanLine,
    index: KeyRound,
    walk: KeyRound,
    sort: ArrowDownWideNarrow,
    temp: Table2,
    join: Combine,
    group: Sigma,
    part: Layers,
    other: Workflow,
  }
  const view = deskUI.derive(() => props.plan.data && parsePlan(props.engine, props.plan.data))
  const rows = deskUI.derive(() => planRows(view.value.nodes, props.plan.search, props.plan.collapsed))
  const selected = deskUI.derive(() => rows.value.find((n) => n.id === props.plan.selected) || rows.value[0])
  const raw = deskUI.cell(false)
  deskUI.track(
    () => props.plan,
    () => {
      raw.value = false
    },
  )
  const totals = deskUI.derive(() => {
    const counts = new Map()
    for (const node of view.value.nodes) counts.set(node.kind, (counts.get(node.kind) || 0) + 1)
    return counts
  })
  function fold(row) {
    if (!props.plan.collapsed.delete(row.id)) {
      props.plan.collapsed.add(row.id)
      if (!rows.value.some((n) => n.id === props.plan.selected)) props.plan.selected = row.id
    }
  }
  async function copy() {
    const source = props.plan
    try {
      await navigator.clipboard.writeText(view.value.raw)
      notify('已复制原始计划')
    } catch {
      if (source !== props.plan) return
      raw.value = true
      notify('无法访问剪贴板，请在原文中手动复制。', 'error')
    }
  }
  return () => (
    <>
      {$input.plan.error ? (
        <div
          {...deskUI.attributeProps($input)}
          data-ui-4a9a13c1={''}
          role="alert"
          className="db-placeholder db-failure"
        >
          <CircleAlert data-ui-4a9a13c1={''} size={21} />
          {deskUI.text($input.plan.error)}
        </div>
      ) : !$input.plan.data ? (
        <div
          {...deskUI.attributeProps($input)}
          data-ui-4a9a13c1={''}
          role="status"
          className="db-placeholder"
        >
          <Loader2 data-ui-4a9a13c1={''} size={22} className="db-spin" />
          {'正在生成执行计划…'}
        </div>
      ) : (
        <React.Fragment>
          {$input.plan.at !== $input.sql ||
          $input.plan.sql !== $input.plan.at ||
          ($input.resultSQL && $input.resultSQL !== $input.plan.sql) ? (
            <div data-ui-4a9a13c1={''} className="db-truncated">
              {$input.plan.at !== $input.sql ? (
                <span data-ui-4a9a13c1={''}>{'SQL 已修改，当前计划来自上次分析。'}</span>
              ) : null}
              {$input.plan.sql !== $input.plan.at ? (
                <span data-ui-4a9a13c1={''}>{'仅分析了上次选中的 SQL。'}</span>
              ) : null}
              {$input.resultSQL && $input.resultSQL !== $input.plan.sql ? (
                <span data-ui-4a9a13c1={''}>{'计划与查询结果对应的 SQL 不同。'}</span>
              ) : null}
            </div>
          ) : null}
          <div data-ui-4a9a13c1={''} className="db-plan-bar db-flex">
            <strong data-ui-4a9a13c1={''} className="db-flex">
              <Database data-ui-4a9a13c1={''} size={14} />
              {deskUI.text(engines[$input.engine])}
            </strong>
            <span data-ui-4a9a13c1={''} className="muted">
              {deskUI.text(view.value.nodes.length)}
              {' 个节点'}
            </span>
            <span data-ui-4a9a13c1={''} className="spacer" />
            {!raw.value && !view.value.error ? (
              <label data-ui-4a9a13c1={''} className="db-filter">
                <Search data-ui-4a9a13c1={''} size={14} />
                <input
                  data-ui-4a9a13c1={''}
                  type="search"
                  value={$input.plan.search ?? ''}
                  aria-label="搜索计划"
                  placeholder="搜索节点或属性"
                  onChange={($event) => {
                    $input.plan.search = $event.target.value
                  }}
                />
              </label>
            ) : null}
            {!view.value.error ? (
              <button
                data-ui-4a9a13c1={''}
                className="btn sm"
                onClick={() => {
                  raw.value = !raw.value
                }}
              >
                <deskUI.Dynamic data-ui-4a9a13c1={''} as={raw.value ? ListTree : Braces} size={14} />
                {deskUI.text(raw.value ? '树形视图' : '原始计划')}
              </button>
            ) : null}
            <button
              data-ui-4a9a13c1={''}
              title="复制原始计划"
              aria-label="复制原始计划"
              className="btn sm"
              onClick={() => {
                copy()
              }}
            >
              <Copy data-ui-4a9a13c1={''} size={13} />
              <span data-ui-4a9a13c1={''}>{'复制'}</span>
            </button>
          </div>
          {view.value.error ? (
            <div data-ui-4a9a13c1={''} className="db-truncated">
              {deskUI.text(view.value.error)}
            </div>
          ) : null}
          {raw.value || view.value.error ? (
            <pre data-ui-4a9a13c1={''} tabIndex={0} className="db-plan-raw">
              {deskUI.text(view.value.raw)}
            </pre>
          ) : !rows.value.length ? (
            <div data-ui-4a9a13c1={''} className="db-placeholder">
              {deskUI.text(view.value.nodes.length ? '没有匹配的节点' : '优化器未返回计划节点')}{' '}
              {$input.plan.search ? (
                <button
                  data-ui-4a9a13c1={''}
                  className="btn sm"
                  onClick={() => {
                    $input.plan.search = ''
                  }}
                >
                  {'清空搜索'}
                </button>
              ) : null}
            </div>
          ) : (
            <div data-ui-4a9a13c1={''} className="db-plan">
              <div data-ui-4a9a13c1={''} className="plan-list">
                {deskUI.entries(rows.value).map(([row], $index0) => (
                  <div
                    data-ui-4a9a13c1={''}
                    key={row.id}
                    className={deskUI.classes('plan-node', [
                      row.kind,
                      {
                        current: row === selected.value,
                      },
                    ])}
                    style={deskUI.styles({
                      '--depth': $input.plan.search.trim() ? 0 : Math.min(7, row.depth),
                    })}
                  >
                    <span data-ui-4a9a13c1={''} className="mono seq">
                      {deskUI.text(String(row.id + 1).padStart(2, '0'))}
                    </span>
                    <span
                      data-ui-4a9a13c1={''}
                      className={deskUI.classes('branch', {
                        nested: row.depth && !$input.plan.search.trim(),
                      })}
                    >
                      {row.branch && !$input.plan.search.trim() ? (
                        <button
                          data-ui-4a9a13c1={''}
                          aria-expanded={!$input.plan.collapsed.has(row.id)}
                          title={$input.plan.collapsed.has(row.id) ? '展开子节点' : '折叠子节点'}
                          className="icon-btn"
                          onClick={() => {
                            fold(row)
                          }}
                        >
                          <deskUI.Dynamic
                            data-ui-4a9a13c1={''}
                            as={$input.plan.collapsed.has(row.id) ? ChevronRight : ChevronDown}
                            size={15}
                          />
                        </button>
                      ) : null}
                    </span>
                    <button
                      data-ui-4a9a13c1={''}
                      title={row.title}
                      aria-pressed={row === selected.value}
                      className="node-label"
                      onClick={() => {
                        $input.plan.selected = row.id
                      }}
                    >
                      <span data-ui-4a9a13c1={''} className="kind">
                        <deskUI.Dynamic data-ui-4a9a13c1={''} as={icons[row.kind]} size={15} />
                      </span>
                      <span data-ui-4a9a13c1={''} className="node-description">
                        <b data-ui-4a9a13c1={''}>{deskUI.text(kindTitle(row.kind))}</b>
                        <span data-ui-4a9a13c1={''} className="truncate mono">
                          {deskUI.text(row.title)}
                        </span>
                      </span>
                    </button>
                  </div>
                ))}
              </div>
              <div
                data-ui-4a9a13c1={''}
                key={selected.value.id}
                tabIndex={0}
                className={deskUI.classes('plan-info', selected.value.kind)}
              >
                <div data-ui-4a9a13c1={''} className="db-flex">
                  <PanelRight data-ui-4a9a13c1={''} size={15} />
                  {'节点详情 '}
                  <span data-ui-4a9a13c1={''} className="muted mono">
                    {'#'}
                    {deskUI.text(selected.value.id + 1)}
                  </span>
                </div>
                <div data-ui-4a9a13c1={''} className="plan-hint">
                  <strong data-ui-4a9a13c1={''}>
                    <deskUI.Dynamic data-ui-4a9a13c1={''} as={icons[selected.value.kind]} size={15} />
                    {deskUI.text(kindTitle(selected.value.kind))}
                  </strong>
                  <p data-ui-4a9a13c1={''}>{deskUI.text(kindHint(selected.value.kind))}</p>
                </div>
                <dl data-ui-4a9a13c1={''}>
                  {deskUI.entries(selected.value.properties).map(([value, key], $index1) => (
                    <React.Fragment key={key}>
                      <dt data-ui-4a9a13c1={''}>{deskUI.text(key)}</dt>
                      <dd data-ui-4a9a13c1={''} className="mono">
                        {deskUI.text(typeof value === 'object' ? JSON.stringify(value) : value)}
                      </dd>
                    </React.Fragment>
                  ))}
                </dl>
                <details data-ui-4a9a13c1={''}>
                  <summary data-ui-4a9a13c1={''}>{'本次分析的 SQL'}</summary>
                  <pre data-ui-4a9a13c1={''}>{deskUI.text($input.plan.sql)}</pre>
                </details>
              </div>
            </div>
          )}
          <div data-ui-4a9a13c1={''} className="plan-foot db-flex">
            {deskUI.entries(totals.value).map(([[kind, total]], $index2) => (
              <span data-ui-4a9a13c1={''} key={kind} className={deskUI.classes(kind, 'db-flex')}>
                <deskUI.Dynamic data-ui-4a9a13c1={''} as={icons[kind]} size={13} />
                {deskUI.text(kindTitle(kind))} {deskUI.text(total)}
              </span>
            ))}
            <span data-ui-4a9a13c1={''} className="spacer" />
            <span data-ui-4a9a13c1={''}>
              {'预估计划 · 生成耗时 '}
              {deskUI.text($input.plan.data.ms)}
              {' ms'}
            </span>
          </div>
        </React.Fragment>
      )}
    </>
  )
})
