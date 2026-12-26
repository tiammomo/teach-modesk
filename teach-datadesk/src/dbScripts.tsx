import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { CircleAlert, CopyPlus, Ellipsis, FileInput, Save, X } from 'lucide-react'
import { dirty, scriptTitle, readScript } from './db'
import { downloadFile } from './dbLayout'
import { notify } from '../../packages/shared/client'

import type { Cell, Connection, QueryTab } from './App'
export default deskUI.view('dbScripts', ($input, $send) => {
  const props = $input as { source: Connection; item: QueryTab }
  const emit = $send
  const file: Cell<HTMLInputElement> = deskUI.cell()
  const rename = deskUI.cell()
  const discard = deskUI.cell()
  const target = deskUI.cell()
  const name = deskUI.cell('')
  const leaving = deskUI.cell(false)
  let selectedSource: Connection
  function releaseFile() {
    selectedSource = null
  }
  let picker: HTMLInputElement
  deskUI.mountEffect(() => {
    picker = file.value
    picker.addEventListener('cancel', releaseFile)
  })
  deskUI.cleanupEffect(() => picker.removeEventListener('cancel', releaseFile))
  function openFile() {
    selectedSource = props.source
    file.value.click()
  }
  async function read(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    const source = selectedSource
    selectedSource = null
    event.target.value = ''
    try {
      const script = await readScript(file)
      if (source !== props.source) return notify('当前连接已切换，请再次打开脚本。', 'info')
      emit('add', script.title, script.sql)
      notify('脚本已打开，未执行。', 'info')
    } catch (e) {
      notify(e.message, 'error')
    }
  }
  function saveFile(item = props.item) {
    downloadFile(scriptTitle(item.title) + '.sql', item.sql, 'application/sql')
    item.original = item.sql
  }
  function manage(item = props.item) {
    target.value = item
    name.value = item.title
    rename.value.showModal()
    rename.value.querySelector('input').select()
  }
  function changeTitle() {
    target.value.title = scriptTitle(name.value)
    rename.value.close()
  }
  function duplicate(item = props.item) {
    if (rename.value.open) rename.value.close()
    emit('add', item.title + ' 副本', item.sql, item.table, true)
  }
  function closeTab(item: QueryTab) {
    if (!dirty(item)) return emit('close', item)
    target.value = item
    leaving.value = false
    discard.value.showModal()
  }
  function disconnect(source: Connection) {
    target.value = source
    leaving.value = true
    discard.value.showModal()
  }
  function confirm() {
    discard.value.close()
    if (leaving.value) emit('disconnect', target.value)
    else emit('close', target.value)
  }
  deskUI.publish({
    manage,
    duplicate,
    closeTab,
    openFile,
    saveFile,
    disconnect,
  })
  return () => (
    <>
      <div {...deskUI.attributeProps($input)} className="db-script-buttons">
        <input
          ref={deskUI.attach(file)}
          type="file"
          hidden={true}
          accept={'.sql,.txt,text/plain,application/sql'}
          onChange={read}
        />
        <button
          title="打开 SQL 文件"
          className="icon-btn"
          onClick={() => {
            openFile()
          }}
        >
          <FileInput size={16} />
        </button>
        <button
          title="下载 SQL 文件"
          className="icon-btn"
          onClick={() => {
            saveFile()
          }}
        >
          <Save size={15} />
        </button>
        <button
          title="管理查询页签"
          className="icon-btn"
          onClick={() => {
            manage()
          }}
        >
          <Ellipsis size={17} />
        </button>
      </div>
      <dialog
        {...deskUI.attributeProps($input)}
        ref={deskUI.attach(rename)}
        aria-label="管理查询页签"
        className="modal db-dialog db-prompt"
        onClose={() => {
          target.value = null
        }}
      >
        <form
          onSubmit={($event) => {
            $event.preventDefault()
            changeTitle()
          }}
        >
          <div className="db-flex">
            <strong>{'管理查询页签'}</strong>
            <span className="spacer" />
            <button
              type="button"
              title="关闭"
              className="icon-btn"
              onClick={() => {
                rename.value.close()
              }}
            >
              <X size={16} />
            </button>
          </div>
          <label>
            {'查询名称'}
            <input
              value={name.value ?? ''}
              maxLength={100}
              required={true}
              autoFocus={true}
              className="input"
              onChange={($event) => {
                name.value = $event.target.value
              }}
            />
          </label>
          <div className="db-flex">
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                duplicate(target.value)
              }}
            >
              <CopyPlus size={15} />
              {'复制为新页签'}
            </button>
            <span className="spacer" />
            <button type="submit" disabled={!name.value.trim()} className="btn primary">
              {'重命名'}
            </button>
          </div>
        </form>
      </dialog>
      <dialog
        {...deskUI.attributeProps($input)}
        ref={deskUI.attach(discard)}
        aria-label="确认关闭"
        className="modal db-dialog db-prompt"
        onClose={() => {
          target.value = null
        }}
      >
        <div className="db-flex">
          <CircleAlert color="var(--orange)" size={18} />
          <strong>{deskUI.text(leaving.value ? '断开连接' : '查询有未下载的修改')}</strong>
        </div>
        {leaving.value && target.value ? (
          <p>
            {'断开「'}
            {deskUI.text(target.value.name)}
            {'」会停止正在执行的任务，并清空此连接的页签、结果、收藏和查询历史。'}
            {deskUI.text(target.value.tabs.some(dirty) ? '存在未下载的修改，请先保存脚本。' : '')}
          </p>
        ) : (
          <p>
            {'关闭后「'}
            {deskUI.text(target.value?.title)}
            {'」的修改将丢失。可以先下载 SQL 文件。'}
          </p>
        )}
        <div className="db-flex">
          <button
            autoFocus={true}
            className="btn"
            onClick={() => {
              discard.value.close()
            }}
          >
            {'取消'}
          </button>
          <span className="spacer" />
          <button
            className="btn ghost db-danger"
            onClick={() => {
              confirm()
            }}
          >
            {deskUI.text(leaving.value ? '断开并清空' : '放弃修改')}
          </button>
          {!leaving.value ? (
            <button
              className="btn primary"
              onClick={() => {
                saveFile(target.value)
                confirm()
              }}
            >
              {'下载并关闭'}
            </button>
          ) : null}
        </div>
      </dialog>
    </>
  )
})
