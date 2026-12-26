import {notify} from '../../packages/shared/client'
import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { Database, X, ShieldCheck, Loader2 } from 'lucide-react'
import { engines } from './db'
import { openProfile } from './dbSession'
import ProfilePicker from '../../packages/web/ProfilePicker'

import type { Cell, Engine, Connection, Profile } from './App'

type Inputs = Omit<Profile, 'needsCA'> & { password: string; ca: string; needsCA?: boolean }
function defaults(engine: Engine): Inputs {
  return {
    path: '',
    host: 'localhost',
    port: engine === 'mysql' ? 3306 : 5432,
    user: '',
    password: '',
    database: '',
    tls: true,
    ca: '',
  }
}
export default deskUI.view('dbConnect', ($input, $send) => {
  const emit = $send
  const dialog: Cell<HTMLDialogElement> = deskUI.cell()
  const engine: Cell<Engine> = deskUI.cell('sqlite')
  const fields: Cell<Inputs> = deskUI.cell(defaults('sqlite'))
  const busy = deskUI.cell(false)
  const allowImport = deskUI.cell(false)
  const allowEdit = deskUI.cell(false)
  const source: Cell<Connection> = deskUI.cell()
  const error = deskUI.cell('')
  let controller: AbortController
  function change(next: Engine) {
    allowImport.value = false
    allowEdit.value = false
    engine.value = next
    error.value = ''
    fields.value = defaults(next)
  }
  function loadProfile(saved: Inputs & {engine: Engine}) {
    if (!['sqlite', 'postgres', 'mysql'].includes(saved.engine)) throw new Error()
    change(saved.engine)
    const { path, host, port, user, database, password, ca, tls } = saved
    if (![path, host, user, database, password, ca].every(v => typeof v === 'string') ||
        !['string', 'number'].includes(typeof port) || typeof tls !== 'boolean') throw new Error()
    // Import consent is never saved, loaded or carried into a reconnect.
    fields.value = {path, host, port, user, database, password, ca, tls}
  }
  function open(previous?: Connection) {
  if (import.meta.env.MODE === 'classroom') return notify('当前为内存示例库。如需连接自己的数据库，请从完整版工作台打开本机 DataDesk。', 'info')
    source.value = previous
    change(previous?.engine || 'sqlite')
    Object.assign(fields.value, previous?.profile)
    dialog.value.showModal()
  }
  function close() {
    controller?.abort()
    controller = null
    busy.value = false
    source.value = null
    change('sqlite')
    dialog.value.close()
  }
  async function connect() {
    if (busy.value) return
    busy.value = true
    error.value = ''
    const request = new AbortController()
    controller = request
    const input = fields.value
    const { path, host, port, user, database, tls } = input
    // Credentials and private CA material must be re-entered on reconnect.
    const profile: Profile = {
      path,
      host,
      port,
      user,
      database,
      tls,
      needsCA: tls && !!input.ca,
    }
    const name = engine.value === 'sqlite' ? path.split(/[\\/]/).pop() : database
    try {
      const data = await openProfile(
        {
          ...input,
          ca: tls ? input.ca : '',
          engine: engine.value,
          allowImport: engine.value === 'sqlite' && allowImport.value,
          allowEdit: engine.value === 'sqlite' && allowEdit.value,
        },
        request.signal,
      )
      if (request.signal.aborted) return
      emit(
        'connected',
        {
          ...data,
          name,
          engine: engine.value,
          profile,
        },
        source.value,
      )
      close()
    } catch (e) {
      if (!request.signal.aborted) error.value = e.message
    } finally {
      if (controller === request) busy.value = false
    }
  }
  deskUI.cleanupEffect(() => controller?.abort())
  deskUI.publish({
    open,
  })
  return () => (
    <>
      <dialog
        {...deskUI.attributeProps($input)}
        ref={deskUI.attach(dialog)}
        aria-labelledby="db-connect-title"
        className="modal db-dialog"
        onCancel={($event) => {
          $event.preventDefault()
          close()
        }}
      >
        <form
          autoComplete="off"
          onSubmit={($event) => {
            $event.preventDefault()
            connect()
          }}
        >
          <div className="db-flex">
            <Database color="var(--accent)" size={19} />
            <strong id="db-connect-title">{deskUI.text(source.value ? '重新连接' : '新建连接')}</strong>
            <span className="spacer" />
            <button
              type="button"
              title="关闭"
              className="icon-btn"
              onClick={() => {
                close()
              }}
            >
              <X size={17} />
            </button>
          </div>
          <fieldset disabled={busy.value}>
            {!source.value && import.meta.env.MODE !== 'classroom' ? (
              <ProfilePicker kind="data" value={{ ...fields.value, engine: engine.value }} onLoad={loadProfile} />
            ) : null}
            {!source.value ? (
              <div className="db-choice">
                {deskUI.entries(['sqlite', 'postgres', 'mysql']).map(([id], $index0) => (
                  <button
                    key={id}
                    type="button"
                    className={deskUI.classes({
                      on: engine.value === id,
                    })}
                    onClick={() => {
                      change(id)
                    }}
                  >
                    {deskUI.text(engines[id])}
                  </button>
                ))}
              </div>
            ) : null}
            {engine.value === 'sqlite' ? (
              <>
                <label>
                  {'本机数据库文件 '}
                  <input
                    readOnly={!!source.value}
                    required={true}
                    value={fields.value.path ?? ''}
                    placeholder={'请输入服务所在电脑的绝对路径，例如 /data/store.db'}
                    className="input"
                    onChange={($event) => {
                      fields.value.path = $event.target.value.trim()
                      allowImport.value = false
                      allowEdit.value = false
                    }}
                  />
                </label>
                {import.meta.env.MODE !== 'classroom' && (
                  <label className="db-tls">
                    <input
                      type="checkbox"
                      checked={allowImport.value}
                      disabled={!fields.value.path}
                      onChange={e => { allowImport.value = e.target.checked }}
                    />
                    允许本次连接从 CSV 新建表
                  </label>
                )}
                {import.meta.env.MODE !== 'classroom' && (
                  <label className="db-tls">
                    <input
                      type="checkbox"
                      checked={allowEdit.value}
                      disabled={!fields.value.path}
                      onChange={e => { allowEdit.value = e.target.checked }}
                    />
                    允许本次连接编辑已有表数据
                  </label>
                )}
              </>
            ) : (
              <React.Fragment>
                <div className="db-flex">
                  <label style={deskUI.styles('flex:1')}>
                    {'主机'}
                    <input
                      readOnly={!!source.value}
                      required={true}
                      value={fields.value.host ?? ''}
                      placeholder="数据库地址"
                      className="input"
                      onChange={($event) => {
                        fields.value.password = ''
                        fields.value.host = $event.target.value.trim()
                      }}
                    />
                  </label>
                  <label style={deskUI.styles('max-width:95px')}>
                    {'端口'}
                    <input
                      type="number"
                      readOnly={!!source.value}
                      min="1"
                      max="65535"
                      required={true}
                      value={fields.value.port ?? ''}
                      className="input"
                      onChange={($event) => {
                        fields.value.password = ''
                        fields.value.port = deskUI.numberInput($event.target.value)
                      }}
                    />
                  </label>
                </div>
                <label>
                  {'数据库'}
                  <input
                    readOnly={!!source.value}
                    required={true}
                    value={fields.value.database ?? ''}
                    placeholder="数据库名"
                    className="input"
                    onChange={($event) => {
                      fields.value.database = $event.target.value.trim()
                    }}
                  />
                </label>
                <div className="db-flex">
                  <label>
                    {'用户名'}
                    <input
                      readOnly={!!source.value}
                      required={true}
                      value={fields.value.user ?? ''}
                      placeholder="只读账号"
                      className="input"
                      onChange={($event) => {
                        fields.value.password = ''
                        fields.value.user = $event.target.value.trim()
                      }}
                    />
                  </label>
                  <label>
                    {'密码'}
                    <input
                      type="password"
                      required={true}
                      autoComplete="new-password"
                      value={fields.value.password ?? ''}
                      placeholder="本次连接使用"
                      className="input"
                      onChange={($event) => {
                        fields.value.password = $event.target.value
                      }}
                    />
                  </label>
                </div>
                <label className="db-tls">
                  <input
                    type="checkbox"
                    disabled={!!source.value}
                    checked={!!fields.value.tls}
                    onChange={($event) => {
                      fields.value.password = ''
                      fields.value.tls = $event.target.checked
                    }}
                  />
                  {'使用 TLS 并校验证书'}
                </label>
                {fields.value.tls ? (
                  <label>
                    {'CA 证书'}
                    {deskUI.text(source.value?.profile.needsCA ? '（请重新填写）' : '（可选）')}{' '}
                    <textarea
                      required={!!source.value?.profile.needsCA}
                      value={fields.value.ca ?? ''}
                      maxLength={65536}
                      rows={2}
                      spellCheck="false"
                      placeholder={'使用私有 CA 时粘贴 PEM 证书，请勿填写私钥'}
                      className="input mono"
                      onChange={($event) => {
                        fields.value.ca = $event.target.value.trim()
                      }}
                    />
                  </label>
                ) : (
                  <div className="db-error-text">{'关闭 TLS 将失去传输保护，请仅用于本机测试。'}</div>
                )}
              </React.Fragment>
            )}
          </fieldset>
          {source.value ? (
            <p className="muted">{'重新连接将保留 SQL 页签与收藏，清除上次结果。请手动运行查询。'}</p>
          ) : null}
          <div className="db-hint">
            <ShieldCheck size={16} />
            <span>
              {deskUI.text(
                engine.value === 'sqlite'
                  ? allowEdit.value
                    ? 'SQL 编辑器仍只读。可在「编辑数据」中新增、修改或删除行，预览并确认表名后才会提交。'
                    : allowImport.value
                    ? '查询编辑器保持只读。导入前需预览并确认新表名，不会覆盖已有表。'
                    : '以只读模式打开文件，数据库留在本机。'
                  : '请使用仅有查询权限的账号。空闲 15 分钟后连接过期。',
              )}
            </span>
          </div>
          {error.value ? (
            <p role="alert" className="db-error-text">
              {deskUI.text(error.value)}
            </p>
          ) : null}
          <div className="db-flex">
            <span className="spacer" />
            <button
              type="button"
              className="btn"
              onClick={() => {
                close()
              }}
            >
              {'取消'}
            </button>
            <button type="submit" disabled={busy.value} className="btn primary">
              {busy.value ? <Loader2 size={14} className="db-spin" /> : null}
              {deskUI.text(busy.value ? '连接中' : '连接数据库')}
            </button>
          </div>
        </form>
      </dialog>
    </>
  )
})
