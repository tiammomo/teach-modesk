import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { ArrowLeft, Box, CircleAlert, X } from 'lucide-react'
import { states } from './docker.mjs'
import './ComposeContainers.module-view.css'

export default deskUI.view(
  'ComposeContainers',
  ($input, $send) => {
    const service = deskUI.binding($input, 'service')
    const priority = deskUI.binding($input, 'priority')
    return () => (
      <>
        <section
          {...deskUI.attributeProps($input)}
          data-ui-b9fcc27c={''}
          aria-label={'Compose 服务筛选'}
          className={'project-toolbar'}
        >
          <button
            data-ui-b9fcc27c={''}
            title={'返回 Compose 项目'}
            aria-label={'返回 Compose 项目'}
            className={'icon-btn'}
            onClick={($event: any) => {
              $send('back')
            }}
          >
            <ArrowLeft data-ui-b9fcc27c={''} size={16} />
          </button>
          <button
            data-ui-b9fcc27c={''}
            title={'取消项目限定'}
            className={'btn sm project-label'}
            onClick={($event: any) => {
              $send('clear')
            }}
          >
            <span data-ui-b9fcc27c={''} className={'truncate'}>
              {deskUI.text($input.project)}
            </span>
            <X data-ui-b9fcc27c={''} size={13} />
          </button>
          <select
            data-ui-b9fcc27c={''}
            aria-label={'筛选 Compose 服务'}
            value={service.value ?? ''}
            className={'input'}
            onChange={($event: any) => {
              service.value = $event.target.value || null
            }}
          >
            <option data-ui-b9fcc27c={''} value={''}>
              {'全部服务'}
            </option>
            {deskUI.entries($input.groups).map(([g], $index0) => (
              <option data-ui-b9fcc27c={''} key={g.name} value={g.name}>
                {deskUI.text(g.name || '无服务标签')}
                {' · '}
                {deskUI.text(g.running)}
                {'/'}
                {deskUI.text(g.members.length)}
                {deskUI.text(g.issues ? ' · 异常 ' + g.issues : '')}
              </option>
            ))}
          </select>
          <label data-ui-b9fcc27c={''} className={'priority'}>
            <input
              data-ui-b9fcc27c={''}
              type={'checkbox'}
              checked={!!priority.value}
              onChange={($event: any) => {
                priority.value = $event.target.checked
              }}
            />
            {'异常优先'}
          </label>
          {$input.management}
          <div data-ui-b9fcc27c={''} className={'spacer'} />
          <span data-ui-b9fcc27c={''} className={'project-counter muted'}>
            {deskUI.text($input.entries.length)}
            {' 个容器 · '}
            {deskUI.text($input.entries.filter((e) => e.issue).length)}
            {' 个异常'}
          </span>
        </section>
        <section
          {...deskUI.attributeProps($input)}
          data-ui-b9fcc27c={''}
          aria-label={'容器列表'}
          tabIndex={0}
          className={deskUI.classes('container-list project-containers', {
            full: !$input.entries.length,
          })}
          style={deskUI.styles(!$input.focus || !$input.entries.length ? {} : { display: 'none' })}
        >
          <div data-ui-b9fcc27c={''} className={'service-grid service-heading'}>
            <span data-ui-b9fcc27c={''}>{'服务 · 运行数'}</span>
            <span data-ui-b9fcc27c={''}>{'容器名称'}</span>
            <span data-ui-b9fcc27c={''}>{'状态'}</span>
            <span data-ui-b9fcc27c={''}>{'镜像'}</span>
            <span data-ui-b9fcc27c={''}>{'端口'}</span>
          </div>
          {deskUI.entries($input.entries).map(([{ c, issue, group }], $index1) => (
            <button
              data-ui-b9fcc27c={''}
              key={c.id}
              aria-pressed={c.id === $input.selected}
              className={deskUI.classes('service-grid service-member', {
                picked: c.id === $input.selected,
              })}
              onClick={($event: any) => {
                $send('select', c.id)
              }}
            >
              <span data-ui-b9fcc27c={''} className={'service'}>
                <span data-ui-b9fcc27c={''} title={group.name} className={'truncate'}>
                  {deskUI.text(group.name || '无服务标签')}
                </span>
                <small
                  data-ui-b9fcc27c={''}
                  className={deskUI.classes({
                    warning: group.issues,
                  })}
                >
                  {deskUI.text(group.running)}
                  {' / '}
                  {deskUI.text(group.members.length)}
                  {' 运行'}
                </small>
              </span>
              <span data-ui-b9fcc27c={''} className={'member'}>
                <Box data-ui-b9fcc27c={''} size={16} />
                <span data-ui-b9fcc27c={''} title={c.name} className={'truncate'}>
                  {deskUI.text(c.name)}
                  <small data-ui-b9fcc27c={''} className={'mono'}>
                    {deskUI.text(c.id.slice(0, 12))}
                  </small>
                </span>
              </span>
              <span
                data-ui-b9fcc27c={''}
                className={deskUI.classes('status-cell', {
                  warning: issue,
                })}
              >
                <span
                  data-ui-b9fcc27c={''}
                  className={deskUI.classes('flag', {
                    running: c.state === 'running' && !issue,
                  })}
                >
                  {issue ? <CircleAlert data-ui-b9fcc27c={''} size={13} /> : null}
                  {deskUI.text(issue || states[c.state] || c.state)}
                </span>
                <small data-ui-b9fcc27c={''} title={c.status} className={'truncate'}>
                  {deskUI.text(c.status)}
                </small>
              </span>
              <span data-ui-b9fcc27c={''} title={c.image} className={'service-image truncate'}>
                {deskUI.text(c.image)}
              </span>
              <span data-ui-b9fcc27c={''} title={c.ports} className={'service-port mono truncate'}>
                {deskUI.text(c.ports || '未映射')}
              </span>
            </button>
          ))}
          {!$input.entries.length ? (
            <div data-ui-b9fcc27c={''} role={'status'} className={'empty'}>
              {'没有匹配的容器。请更改服务、状态或关键词。'}
            </div>
          ) : null}
          {$input.entries.length ? (
            <p data-ui-b9fcc27c={''} className={'project-note'}>
              {'按列表状态标出非零退出、重启中、已失效和健康检查失败的容器。服务运行数以项目快照为准。'}
            </p>
          ) : null}
        </section>
      </>
    )
  },
  () => ({ focus: false }),
)
