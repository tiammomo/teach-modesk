import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { Filter, Search, X } from 'lucide-react'
import { columnChoices, matchRows } from './dbResults'
import './dbColumnFilter.module-view.css'

export default deskUI.view('dbColumnFilter', ($input, $send) => {
  const props = $input
  const emit = $send
  const dialog = deskUI.cell()
  const column = deskUI.cell(props.initialColumn)
  const search = deskUI.cell('')
  const draft = deskUI.cell(new Map(props.filters))
  const choices = deskUI.derive(() => columnChoices(props.rows, draft.value, column.value))
  const count = deskUI.derive(() => matchRows(props.rows, draft.value).length)
  const selected = deskUI.derive(() => draft.value.get(column.value))
  const visible = deskUI.derive(() => {
    const term = search.value.toLowerCase()
    return choices.value.filter((item) => item.label.toLowerCase().includes(term))
  })
  deskUI.mountEffect(() => dialog.value.showModal())
  function toggle(value) {
    // Replace the set so cancelling the dialog leaves the applied selections untouched.
    const values = new Set(selected.value)
    if (values.has(value)) values.delete(value)
    else values.add(value)
    if (values.size) draft.value.set(column.value, values)
    else draft.value.delete(column.value)
  }
  function apply() {
    emit('apply', draft.value)
    dialog.value.close()
  }
  return () => (
    <>
      <dialog
        {...deskUI.attributeProps($input)}
        data-ui-6766f2c8={''}
        ref={deskUI.attach(dialog)}
        aria-labelledby="filter-title"
        className="modal db-dialog db-column-dialog"
        onClose={() => {
          emit('close')
        }}
      >
        <div data-ui-6766f2c8={''} className="db-flex">
          <Filter data-ui-6766f2c8={''} size={17} color="var(--accent)" />
          <strong data-ui-6766f2c8={''} id="filter-title">
            {'按列筛选'}
          </strong>
          <span data-ui-6766f2c8={''} className="spacer" />
          <button
            data-ui-6766f2c8={''}
            aria-label="关闭筛选"
            className="icon-btn"
            onClick={() => {
              dialog.value.close()
            }}
          >
            <X data-ui-6766f2c8={''} size={17} />
          </button>
        </div>
        <p data-ui-6766f2c8={''} className="muted">
          {'同一列可选多个值，不同列的条件需同时满足。'}
        </p>
        <select
          data-ui-6766f2c8={''}
          value={column.value ?? ''}
          aria-label="筛选列"
          autoFocus={true}
          className="input"
          onChange={($event) => {
            column.value = $event.target.value
            search.value = ''
          }}
        >
          {deskUI.entries($input.labels).map(([name, i], $index0) => (
            <option data-ui-6766f2c8={''} key={i} value={i}>
              {deskUI.text(name)}
              {deskUI.text(draft.value.has(i) ? ' · 已选 ' + draft.value.get(i).size + ' 项' : '')}
            </option>
          ))}
        </select>
        <label data-ui-6766f2c8={''} className="db-filter">
          <Search data-ui-6766f2c8={''} size={15} />
          <input
            data-ui-6766f2c8={''}
            value={search.value ?? ''}
            type="search"
            aria-label="查找列值"
            placeholder="查找列值"
            onChange={($event) => {
              search.value = $event.target.value
            }}
          />
        </label>
        <div data-ui-6766f2c8={''} className="db-flex db-choice-head">
          <span data-ui-6766f2c8={''}>
            {'已选 '}
            {deskUI.text(selected.value?.size || 0)}
            {' / '}
            {deskUI.text(choices.value.length)}
            {' 项'}
          </span>
          <button
            data-ui-6766f2c8={''}
            disabled={!selected.value}
            onClick={() => {
              draft.value.delete(column.value)
            }}
          >
            {'清空本列'}
          </button>
          <span data-ui-6766f2c8={''} className="spacer" />
          {'匹配行数 '}
        </div>
        <div
          data-ui-6766f2c8={''}
          role="group"
          aria-label={$input.labels[column.value]}
          key={column.value}
          className="db-values"
          style={deskUI.styles({
            '--items': choices.value.length,
          })}
        >
          {deskUI.entries(visible.value).map(([{ value, count, label }, i], $index1) => (
            <label data-ui-6766f2c8={''} key={i} title={label}>
              <input
                data-ui-6766f2c8={''}
                type="checkbox"
                checked={selected.value?.has(value) || false}
                aria-label={label}
                onChange={() => {
                  toggle(value)
                }}
              />
              <span data-ui-6766f2c8={''} className="truncate">
                {deskUI.text(label)}
              </span>
              <span data-ui-6766f2c8={''} className="db-value-meter">
                <i
                  data-ui-6766f2c8={''}
                  style={deskUI.styles({
                    width: (100 * count) / (choices.value[0].count || 1) + '%',
                  })}
                />
              </span>
              <span data-ui-6766f2c8={''} className="db-value-count">
                {deskUI.text(count)}
              </span>
            </label>
          ))}
          {!visible.value.length ? (
            <p data-ui-6766f2c8={''} className="muted">
              {deskUI.text(search.value ? '找不到这个值' : '当前条件下没有可选值')}
            </p>
          ) : null}
        </div>
        <div data-ui-6766f2c8={''} className="db-flex db-apply">
          <span data-ui-6766f2c8={''} role="status">
            {deskUI.text(draft.value.size)}
            {' 列 · 匹配 '}
            {deskUI.text(count.value)}
            {' 行'}
          </span>
          <span data-ui-6766f2c8={''} className="spacer" />
          <button
            data-ui-6766f2c8={''}
            className="btn"
            onClick={() => {
              dialog.value.close()
            }}
          >
            {'取消'}
          </button>
          <button
            data-ui-6766f2c8={''}
            className="btn primary"
            onClick={() => {
              apply()
            }}
          >
            {'应用'}
          </button>
        </div>
      </dialog>
    </>
  )
})
