import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { CirclePlus, CircleMinus } from 'lucide-react'
import { api, notify } from '../../packages/shared/client'
import './StageButton.module-view.css'

export default deskUI.view('StageButton', ($input, $send) => {
  const props = $input
  const emit = $send
  const modal = deskUI.cell(),
    busy = deskUI.cell(false),
    error = deskUI.cell(''),
    plan = deskUI.cell(null)
  const undo = deskUI.derive(() => props.file.group === 'staged')
  const action = deskUI.derive(() => (undo.value ? '取消暂存' : '暂存文件'))
  const signal = new AbortController()
  deskUI.cleanupEffect(() => signal.abort())
  async function prepare() {
    busy.value = true
    error.value = ''
    plan.value = null
    modal.value.showModal()
    const { path, group, status } = props.file
    try {
      plan.value = props.repo
        ? await api(
            '/api/git/prepare',
            {
              repo: props.repo,
              path,
              group,
              expectedDiff: props.diff,
              branch: props.branch,
            },
            {
              signal: signal.signal,
            },
          )
        : {
            path,
            group,
            status: undo.value ? status + ' ' : ' ' + status,
          }
    } catch (err) {
      error.value = err.message
    } finally {
      busy.value = false
    }
  }
  async function confirm() {
    if (busy.value || !plan.value || error.value) return
    const { path, group, token } = plan.value
    busy.value = true
    try {
      if (props.repo)
        await api(
          '/api/git/stage',
          {
            repo: props.repo,
            path,
            group,
            token,
            confirm: true,
          },
          {
            signal: signal.signal,
          },
        )
      if (!signal.signal.aborted) {
        modal.value.close()
        notify(undo.value ? '已取消暂存，工作区文件未改动。' : '已暂存选定文件。')
        emit('updated', {
          path,
          group,
        })
      }
    } catch (err) {
      error.value = err.message + ' 请关闭后刷新，核对实际状态。'
    } finally {
      busy.value = false
    }
  }
  return () => (
    <>
      <button
        {...deskUI.attributeProps($input)}
        data-ui-6e9119e4={''}
        onClick={prepare}
        disabled={busy.value}
        className={'btn sm stage'}
      >
        <deskUI.Dynamic data-ui-6e9119e4={''} as={undo.value ? CircleMinus : CirclePlus} size={14} />
        {deskUI.text(action.value)}
      </button>
      <dialog
        {...deskUI.attributeProps($input)}
        data-ui-6e9119e4={''}
        aria-labelledby={'stage-title'}
        ref={deskUI.attach(modal)}
        className={'modal stage-dialog'}
        onCancel={($event: any) => {
          $event.preventDefault()
          !busy.value && modal.value.close()
        }}
      >
        <h2 data-ui-6e9119e4={''} id={'stage-title'}>
          {deskUI.text($input.repo ? '' : '演示 · ')}
          {deskUI.text(action.value)}
        </h2>
        <p data-ui-6e9119e4={''}>
          {deskUI.text($input.repo || 'order-service 教学示例')}
          {' · '}
          {deskUI.text($input.branch)}
        </p>
        <code data-ui-6e9119e4={''}>{deskUI.text($input.file.path)}</code>
        {busy.value ? (
          <p data-ui-6e9119e4={''} role={'status'}>
            {'正在处理…'}
          </p>
        ) : null}
        {error.value ? (
          <p data-ui-6e9119e4={''} role={'alert'}>
            {deskUI.text(error.value)}
          </p>
        ) : plan.value ? (
          <React.Fragment>
            <p data-ui-6e9119e4={''}>
              {deskUI.text(
                undo.value
                  ? '将此路径在索引中的内容还原到 HEAD。若这是新增文件，它将变为未跟踪文件。'
                  : plan.value.status[1] === 'D'
                    ? '将此文件的删除记录加入索引。'
                    : '将整个文件的当前内容加入索引，替换此文件之前暂存的内容。',
              )}
            </p>
            {$input.repo ? (
              <p data-ui-6e9119e4={''}>{'仅更新此文件的暂存状态，保留工作区内容。确认有效期为 90 秒。'}</p>
            ) : (
              <p data-ui-6e9119e4={''}>{'只更改此页教学数据，刷新页面即可恢复。'}</p>
            )}
            {plan.value.group === 'untracked' && $input.repo ? (
              <React.Fragment>
                <p data-ui-6e9119e4={''}>
                  {'未跟踪文件 · '}
                  {deskUI.text(plan.value.bytes)}
                  {' 字节。请确认文件可提交且不含敏感信息。'}
                </p>
                {plan.value.sample ? (
                  <pre data-ui-6e9119e4={''} tabIndex={0}>
                    {deskUI.text(plan.value.sample)}
                  </pre>
                ) : null}
                {plan.value.bytes > 4096 ? <small data-ui-6e9119e4={''}>{'预览前 4 KiB'}</small> : null}
              </React.Fragment>
            ) : null}
          </React.Fragment>
        ) : null}
        <footer data-ui-6e9119e4={''}>
          <button
            data-ui-6e9119e4={''}
            autoFocus={true}
            disabled={busy.value}
            className={'btn'}
            onClick={($event: any) => {
              modal.value.close()
            }}
          >
            {deskUI.text(error.value ? '关闭' : '取消')}
          </button>
          {!error.value ? (
            <button
              data-ui-6e9119e4={''}
              disabled={busy.value || !plan.value}
              onClick={confirm}
              className={'btn primary'}
            >
              {deskUI.text(undo.value ? '确认取消暂存' : '确认暂存')}
            </button>
          ) : null}
        </footer>
      </dialog>
    </>
  )
})
