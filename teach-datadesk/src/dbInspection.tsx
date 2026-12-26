import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { Copy, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { exportData } from './dbLayout'
import { notify } from '../../packages/shared/client'

export default deskUI.view('dbInspection', ($input, $send) => {
  const props = $input
  const dialog = deskUI.cell()
  const index = deskUI.cell(-1)
  const column = deskUI.cell(-1)
  const row = deskUI.derive(() => props.rows[index.value])
  const cell = deskUI.derive(() => row.value?.[column.value])
  const failed = deskUI.cell(false)
  function inspect(i, col = -1) {
    index.value = i
    column.value = col
    failed.value = false
    dialog.value.showModal()
  }
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text)
      if (dialog.value?.open) dialog.value.close()
      notify('已复制到剪贴板')
    } catch {
      failed.value = true
    }
  }
  function copyJSON() {
    copy(
      column.value < 0
        ? exportData(props.columns, [row.value], props.visible, 'json')
        : JSON.stringify(cell.value),
    )
  }
  function move(step) {
    index.value += step
    dialog.value.querySelector('.db-record')?.scrollTo(0, 0)
  }
  deskUI.publish({
    inspect,
  })
  return () => (
    <>
      <dialog
        {...deskUI.attributeProps($input)}
        ref={deskUI.attach(dialog)}
        aria-label="查看数据"
        className="modal db-dialog db-inspect"
        onClose={() => {
          index.value = -1
        }}
      >
        {row.value ? (
          <React.Fragment>
            <div className="db-flex">
              <strong className="truncate">
                {deskUI.text(column.value < 0 ? '行详情' : $input.columns[column.value])}
              </strong>
              <span className="spacer" />
              <button
                title="上一行"
                disabled={index.value === 0}
                className="icon-btn"
                onClick={() => {
                  move(-1)
                }}
              >
                <ChevronLeft size={16} />
              </button>
              <span className="muted">
                {deskUI.text(index.value + 1)}
                {' / '}
                {deskUI.text($input.rows.length)}
              </span>
              <button
                title="下一行"
                disabled={index.value >= $input.rows.length - 1}
                className="icon-btn"
                onClick={() => {
                  move(1)
                }}
              >
                <ChevronRight size={16} />
              </button>
              <button
                title="关闭"
                className="icon-btn"
                onClick={() => {
                  dialog.value.close()
                }}
              >
                <X size={16} />
              </button>
            </div>
            {column.value < 0 ? (
              <div className="db-record">
                {deskUI.entries($input.visible).map(([i], $index0) => (
                  <div key={i}>
                    <div className="db-flex">
                      <small>{deskUI.text(i + 1)}</small>
                      <span className="mono">{deskUI.text($input.columns[i])}</span>
                    </div>
                    {row.value[i] === null ? (
                      <em>{'NULL'}</em>
                    ) : row.value[i] === '' ? (
                      <em>{'空字符串'}</em>
                    ) : (
                      <span>{deskUI.text(row.value[i])}</span>
                    )}
                    <button
                      title={'复制第 ' + (i + 1) + ' 列的值'}
                      className="icon-btn"
                      onClick={() => {
                        copy(String(row.value[i] ?? 'NULL'))
                      }}
                    >
                      <Copy size={14} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <pre>
                {cell.value === null ? (
                  <em>{'NULL'}</em>
                ) : cell.value === '' ? (
                  <em>{'空字符串'}</em>
                ) : (
                  <React.Fragment>{deskUI.text(cell.value)}</React.Fragment>
                )}
              </pre>
            )}
            {failed.value ? (
              <p role="alert" className="db-error-text">
                {'无法访问剪贴板，请选中文字手动复制。'}
              </p>
            ) : null}
            <div className="db-flex">
              {column.value >= 0 ? (
                <button
                  className="btn ghost"
                  onClick={() => {
                    column.value = -1
                  }}
                >
                  {'查看整行'}
                </button>
              ) : null}
              <span className="spacer" />
              {column.value >= 0 ? (
                <button
                  className="btn"
                  onClick={() => {
                    copy(String(cell.value ?? 'NULL'))
                  }}
                >
                  {'复制值'}
                </button>
              ) : null}
              <button
                className="btn primary"
                onClick={() => {
                  copyJSON()
                }}
              >
                <Copy size={14} />
                {'复制 JSON'}
              </button>
            </div>
          </React.Fragment>
        ) : null}
      </dialog>
    </>
  )
})
