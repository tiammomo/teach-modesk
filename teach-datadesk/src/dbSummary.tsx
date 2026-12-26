import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { ChartNoAxesColumn, X, Filter } from 'lucide-react'
import { columnSummary } from './dbResults'
import './dbSummary.module-view.css'

export default deskUI.view('dbSummary', ($input, $send) => {
  const props = $input
  const emit = $send
  const dialog = deskUI.cell()
  const column = deskUI.cell()
  const stats = deskUI.derive(() => columnSummary(props.rows, column.value))
  function open() {
    if (!props.visible.includes(column.value)) {
      // Start with a useful categorical field when one is available.
      column.value = props.visible[0]
      let fewest = Math.min(13, props.rows.length)
      for (const i of props.visible) {
        const unique = new Set()
        for (const row of props.rows) {
          unique.add(row[i])
          if (unique.size >= fewest) break
        }
        const size = unique.size
        if (size > 1 && size < fewest) {
          column.value = i
          fewest = size
        }
      }
    }
    dialog.value.showModal()
  }
  function filter(value) {
    dialog.value.close()
    emit('filter', column.value, value)
  }
  deskUI.publish({
    open,
  })
  return () => (
    <>
      <dialog
        {...deskUI.attributeProps($input)}
        data-ui-9ce283c9={''}
        ref={deskUI.attach(dialog)}
        aria-label="列统计"
        className="modal db-dialog db-summary"
        onClose={() => {
          column.value = undefined
        }}
      >
        <div data-ui-9ce283c9={''} className="db-flex">
          <ChartNoAxesColumn data-ui-9ce283c9={''} color="var(--accent)" size={19} />
          <strong data-ui-9ce283c9={''}>{'列统计'}</strong>
          <span data-ui-9ce283c9={''} className="spacer" />
          <button
            data-ui-9ce283c9={''}
            title="关闭"
            className="icon-btn"
            onClick={() => {
              dialog.value.close()
            }}
          >
            <X data-ui-9ce283c9={''} size={16} />
          </button>
        </div>
        {column.value !== undefined ? (
          <React.Fragment>
            <p data-ui-9ce283c9={''}>
              {'基于当前筛选后的 '}
              {deskUI.text(stats.value.total)}
              {' 行，包含所有已加载页。'}
            </p>
            {$input.tab.result.truncated ||
            $input.tab.sql !== $input.tab.editorAtRun ||
            $input.tab.lastSQL !== $input.tab.editorAtRun ? (
              <p data-ui-9ce283c9={''} className="warning">
                {$input.tab.sql !== $input.tab.editorAtRun ? (
                  <span data-ui-9ce283c9={''}>{'SQL 已修改，统计来自上次结果。'}</span>
                ) : null}
                {$input.tab.lastSQL !== $input.tab.editorAtRun ? (
                  <span data-ui-9ce283c9={''}>{'仅统计上次执行的 SQL 选区。'}</span>
                ) : null}
                {$input.tab.result.truncated ? <span data-ui-9ce283c9={''}>{'结果已截断。'}</span> : null}
              </p>
            ) : null}
            <select
              data-ui-9ce283c9={''}
              aria-label="统计列"
              value={column.value ?? ''}
              className="input mono"
              onChange={($event) => {
                column.value = $event.target.value
              }}
            >
              {deskUI.entries($input.visible).map(([i], $index0) => (
                <option data-ui-9ce283c9={''} key={i} value={i}>
                  {deskUI.text($input.labels[i])}
                </option>
              ))}
            </select>
            <dl data-ui-9ce283c9={''}>
              <div data-ui-9ce283c9={''}>
                <dt data-ui-9ce283c9={''}>{'非 NULL 唯一值'}</dt>
                <dd data-ui-9ce283c9={''}>{deskUI.text(stats.value.distinct)}</dd>
              </div>
              <div data-ui-9ce283c9={''}>
                <dt data-ui-9ce283c9={''}>{'NULL'}</dt>
                <dd data-ui-9ce283c9={''}>{deskUI.text(stats.value.nulls)}</dd>
              </div>
              <div data-ui-9ce283c9={''}>
                <dt data-ui-9ce283c9={''}>{'空字符串'}</dt>
                <dd data-ui-9ce283c9={''}>{deskUI.text(stats.value.empty)}</dd>
              </div>
            </dl>
            {stats.value.min !== null ? (
              <div data-ui-9ce283c9={''} className="range">
                {stats.value.decimalText ? <span data-ui-9ce283c9={''}>{'按十进制文本比较 · '}</span> : null}
                {'最小值 '}
                <b data-ui-9ce283c9={''}>{deskUI.text(stats.value.min)}</b>
                {' 最大值 '}
                <b data-ui-9ce283c9={''}>{deskUI.text(stats.value.max)}</b>
              </div>
            ) : null}
            <div data-ui-9ce283c9={''} className="db-flex">
              <b data-ui-9ce283c9={''}>{'值分布'}</b>
              <span data-ui-9ce283c9={''} className="spacer" />
              <small data-ui-9ce283c9={''}>{'行数 / 占比'}</small>
            </div>
            <div data-ui-9ce283c9={''} key={column.value} className="chart">
              {deskUI.entries(stats.value.choices.slice(0, 12)).map(([item, i], $index1) => (
                <div data-ui-9ce283c9={''} key={i} className="bar">
                  <span data-ui-9ce283c9={''} title={item.label} className="truncate">
                    {deskUI.text(item.label)}
                  </span>
                  <div data-ui-9ce283c9={''} className="track">
                    <div
                      data-ui-9ce283c9={''}
                      style={deskUI.styles({
                        width: (item.count / stats.value.total) * 100 + '%',
                      })}
                    />
                  </div>
                  <b data-ui-9ce283c9={''}>{deskUI.text(item.count)}</b>
                  <small data-ui-9ce283c9={''}>
                    {deskUI.text(((item.count / stats.value.total) * 100).toFixed(1))}
                    {'%'}
                  </small>
                  <button
                    data-ui-9ce283c9={''}
                    title={'只看此值 · ' + item.label}
                    className="icon-btn"
                    onClick={() => {
                      filter(item.value)
                    }}
                  >
                    <Filter data-ui-9ce283c9={''} size={14} />
                  </button>
                </div>
              ))}
            </div>
            {stats.value.choices.length > 12 ? (
              <p data-ui-9ce283c9={''}>{'仅列出频率最高的 12 项。'}</p>
            ) : null}
            <p data-ui-9ce283c9={''}>{'点筛选图标只看此值，其他列条件保持不变。'}</p>
          </React.Fragment>
        ) : null}
      </dialog>
    </>
  )
})
