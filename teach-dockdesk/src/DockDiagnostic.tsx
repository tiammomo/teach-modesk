import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import {
  Activity,
  ArrowUpRight,
  CircleAlert,
  CircleCheck,
  Download,
  HardDrive,
  Info,
  Network,
  RefreshCw,
  X,
} from 'lucide-react'
import { api } from '../../packages/shared/client'
import { demoDiagnostic } from './demo.mjs'
import { states } from './docker.mjs'
import { diagnose, healthLabels, policies, redactedReport, scopes } from './diagnostic.mjs'
import { usePoll } from './poll'
import './DockDiagnostic.module-view.css'

export default deskUI.view(
  'DockDiagnostic',
  ($input, $send) => {
    const props = $input
    const emit = $send
    const snapshot = deskUI.cell(null)
    const captured = deskUI.cell(null)
    const canceled = deskUI.cell(false)
    const alerts = deskUI.derive(() => (snapshot.value ? diagnose(snapshot.value) : []))
    const { pending, failure, refresh, cancel } = usePoll(
      (signal) =>
        props.local
          ? api(
              '/api/docker/diagnostic',
              {
                id: props.container.id,
              },
              {
                signal,
              },
            )
          : demoDiagnostic(props.container),
      (result) => {
        if (result.id !== props.container.id) throw Error('容器已切换，请刷新列表重试。')
        snapshot.value = result
        captured.value = new Date()
        canceled.value = false
      },
    )
    function reload() {
      canceled.value = false
      refresh()
    }
    function abort() {
      cancel()
      canceled.value = true
    }
    deskUI.track([() => props.revision, () => props.container.state], reload)
    function download() {
      const report = redactedReport(snapshot.value, !props.local, captured.value)
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(report, null, 2) + '\n'], {
          type: 'application/json',
        }),
      )
      const link = document.createElement('a')
      link.href = url
      link.download = 'dockdesk-diagnostic.json'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
    return () => (
      <>
        <section
          {...deskUI.attributeProps($input)}
          data-ui-b84726c3={''}
          aria-label={'容器诊断'}
          tabIndex={0}
          className={'diagnostic'}
        >
          <header data-ui-b84726c3={''}>
            {pending.value ? (
              <span data-ui-b84726c3={''} role={'status'}>
                {'正在读取诊断…'}
              </span>
            ) : (
              <span data-ui-b84726c3={''}>
                {deskUI.text($input.local ? '本机' : '演示')}
                {deskUI.text(
                  captured.value
                    ? ' · ' +
                        captured.value.toLocaleTimeString('zh-CN', {
                          hour12: false,
                        })
                    : '',
                )}
              </span>
            )}
            <div data-ui-b84726c3={''} className={'spacer'} />
            {pending.value ? (
              <button data-ui-b84726c3={''} onClick={abort} className={'btn sm'}>
                <X data-ui-b84726c3={''} size={14} />
                {'取消读取'}
              </button>
            ) : (
              <button
                data-ui-b84726c3={''}
                title={'重新诊断'}
                aria-label={'重新诊断'}
                onClick={reload}
                className={'icon-btn'}
              >
                <RefreshCw data-ui-b84726c3={''} size={14} />
              </button>
            )}
            <button
              data-ui-b84726c3={''}
              disabled={!snapshot.value || pending.value || !!failure.value || canceled.value}
              onClick={download}
              className={'btn sm'}
            >
              <Download data-ui-b84726c3={''} size={14} />
              {'导出脱敏报告 '}
            </button>
          </header>
          {canceled.value || failure.value ? (
            <p data-ui-b84726c3={''} role={'alert'} className={'alert'}>
              {deskUI.text(canceled.value ? '已取消读取。' : failure.value)}{' '}
              {deskUI.text(snapshot.value ? '保留上次快照，重新诊断后可导出。' : '')}
            </p>
          ) : null}
          {snapshot.value ? (
            <React.Fragment>
              <div data-ui-b84726c3={''} className={'fields'}>
                <div data-ui-b84726c3={''}>
                  {'运行状态'}
                  <strong data-ui-b84726c3={''}>{deskUI.text(states[snapshot.value.state])}</strong>
                </div>
                <div data-ui-b84726c3={''}>
                  {'健康检查'}
                  <strong data-ui-b84726c3={''}>
                    {deskUI.text(healthLabels[snapshot.value.health])}
                    {snapshot.value.health !== 'none' ? (
                      <small data-ui-b84726c3={''}>
                        {' · 连续失败 '}
                        {deskUI.text(snapshot.value.failures)}
                        {' 次'}
                      </small>
                    ) : null}
                  </strong>
                </div>
                <div data-ui-b84726c3={''}>
                  {'退出码'}
                  <strong data-ui-b84726c3={''}>
                    {deskUI.text(snapshot.value.exit ?? '—')}
                    {deskUI.text(snapshot.value.oom ? ' · OOM' : '')}
                  </strong>
                </div>
                <div data-ui-b84726c3={''}>
                  {'自动重启'}
                  <strong data-ui-b84726c3={''}>
                    {deskUI.text(snapshot.value.restarts)}
                    {' 次 · '}
                    {deskUI.text(policies[snapshot.value.policy])}
                    {snapshot.value.policy === 'on-failure' ? (
                      <small data-ui-b84726c3={''}>
                        {' · '}
                        {deskUI.text(
                          snapshot.value.retries ? '最多 ' + snapshot.value.retries + ' 次' : '不限次数',
                        )}
                      </small>
                    ) : null}
                  </strong>
                </div>
              </div>
              <div data-ui-b84726c3={''} className={'findings'}>
                {$input.container.state !== snapshot.value.state ? (
                  <p data-ui-b84726c3={''} className={'warn'}>
                    <CircleAlert data-ui-b84726c3={''} size={15} />
                    {'列表状态已变化，请刷新列表再操作。'}
                  </p>
                ) : null}
                {deskUI.entries(alerts.value).map(([item], $index0) => (
                  <p data-ui-b84726c3={''} key={item.message} className={deskUI.classes(item.level)}>
                    <deskUI.Dynamic
                      data-ui-b84726c3={''}
                      as={item.level === 'ok' ? CircleCheck : item.level === 'info' ? Info : CircleAlert}
                      size={15}
                    />
                    {deskUI.text(item.message)}
                  </p>
                ))}
              </div>
              <div data-ui-b84726c3={''} className={'connections'}>
                <div data-ui-b84726c3={''}>
                  <h3 data-ui-b84726c3={''}>
                    <Activity data-ui-b84726c3={''} size={15} />
                    {'端口映射'}
                  </h3>
                  {!snapshot.value.ports.length ? <p data-ui-b84726c3={''}>{'当前无端口记录'}</p> : null}
                  {deskUI.entries(snapshot.value.ports).map(([port, i], $index1) => (
                    <p data-ui-b84726c3={''} key={i}>
                      <code data-ui-b84726c3={''}>
                        {deskUI.text(port.published ? port.published + ' → ' : '')}
                        {deskUI.text(port.target)}
                      </code>
                      {' · '}
                      {deskUI.text(scopes[port.scope])}
                    </p>
                  ))}
                </div>
                <div data-ui-b84726c3={''}>
                  <h3 data-ui-b84726c3={''}>
                    <Network data-ui-b84726c3={''} size={15} />
                    {'网络'}
                  </h3>
                  {!snapshot.value.networks.length ? <p data-ui-b84726c3={''}>{'当前无关联网络'}</p> : null}
                  {deskUI.entries(snapshot.value.networks).map(([name, i], $index2) => (
                    <p data-ui-b84726c3={''} key={i}>
                      {name ? (
                        <button
                          data-ui-b84726c3={''}
                          className={'link'}
                          onClick={($event: any) => {
                            emit('resource', 'networks', name)
                          }}
                        >
                          {deskUI.text(name)}
                          <ArrowUpRight data-ui-b84726c3={''} size={13} />
                        </button>
                      ) : (
                        <span data-ui-b84726c3={''}>{'名称已隐藏'}</span>
                      )}
                    </p>
                  ))}
                </div>
                <div data-ui-b84726c3={''}>
                  <h3 data-ui-b84726c3={''}>
                    <HardDrive data-ui-b84726c3={''} size={15} />
                    {'挂载'}
                  </h3>
                  {!snapshot.value.mounts.length ? <p data-ui-b84726c3={''}>{'当前无挂载'}</p> : null}
                  {deskUI.entries(snapshot.value.mounts).map(([mount, i], $index3) => (
                    <p data-ui-b84726c3={''} key={i}>
                      {mount.name ? (
                        <button
                          data-ui-b84726c3={''}
                          className={'link'}
                          onClick={($event: any) => {
                            emit('resource', 'volumes', mount.name)
                          }}
                        >
                          {deskUI.text(mount.name)}
                          <ArrowUpRight data-ui-b84726c3={''} size={13} />
                        </button>
                      ) : (
                        <span data-ui-b84726c3={''}>
                          {deskUI.text(mount.type === 'bind' ? '绑定挂载' : mount.type)}
                        </span>
                      )}
                      {' · '}
                      {deskUI.text(mount.writable ? '可写' : '只读')}
                    </p>
                  ))}
                </div>
              </div>
              <p data-ui-b84726c3={''} className={'notice'}>
                {'报告只保留采样时间、状态、计数与诊断提示。资源名称、标识、地址、路径和端口号均不导出。'}
              </p>
            </React.Fragment>
          ) : null}
        </section>
      </>
    )
  },
  () => ({ local: false }),
)
