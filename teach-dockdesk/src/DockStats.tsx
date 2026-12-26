import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { Pause, Play, RefreshCw, Cpu, MemoryStick, Network, HardDrive } from 'lucide-react'
import { api } from '../../packages/shared/client'
import { usePoll } from './poll'
import { demoStat, traces } from './metrics.mjs'
import './DockStats.module-view.css'

export default deskUI.view(
  'DockStats',
  ($input, $send) => {
    const props = $input
    const samples = deskUI.cell([])
    const latest = deskUI.derive(() => samples.value.at(-1))
    const chartData = [
      {
        title: 'CPU',
        icon: Cpu,
        key: 'cpu',
        series: ['cpu'],
      },
      {
        title: '内存用量 / 限额',
        icon: MemoryStick,
        key: 'memory',
        series: ['memory'],
      },
      {
        title: '网络累计',
        icon: Network,
        key: 'network',
        series: ['received', 'sent'],
        labels: ['接收', '发送'],
      },
      {
        title: '磁盘累计',
        icon: HardDrive,
        key: 'disk',
        series: ['read', 'written'],
        labels: ['读取', '写入'],
      },
    ]
    const charts = deskUI.derive(() =>
      chartData.map((chart) => ({
        ...chart,
        paths: traces(samples.value, chart.series),
      })),
    )
    let step = 0
    if (!props.local) {
      for (; step < 14; step++) samples.value.push(demoStat(props.container.id, step))
    }
    const { pending, failure, following, refresh, time } = usePoll(
      (signal) =>
        props.local
          ? api(
              '/api/docker/stats',
              {
                id: props.container.id,
              },
              {
                signal,
              },
            )
          : demoStat(props.container.id, step++),
      (sample) => {
        if (sample.id !== props.container.id) throw Error('容器已切换，请重新采样。')
        samples.value = [...samples.value.slice(-29), sample]
      },
      {
        auto: !props.local,
      },
    )
    deskUI.track(() => props.revision, refresh)
    return () => (
      <>
        <section
          {...deskUI.attributeProps($input)}
          data-ui-e9806673={''}
          aria-label={'资源监控'}
          tabIndex={0}
          className={'stats'}
        >
          <div data-ui-e9806673={''} className={'stats-head'}>
            <span data-ui-e9806673={''} className={'muted'}>
              {deskUI.text($input.local ? '本机' : '演示')}
              {' · '}
              {deskUI.text(samples.value.length)}
              {' 次采样'}
            </span>
            {latest.value ? (
              <span data-ui-e9806673={''} className={'optional muted'}>
                {'PID 数 '}
                {deskUI.text(latest.value.pids)}
                {' · '}
                {deskUI.text(time.value)}
              </span>
            ) : null}
            {pending.value ? (
              <span data-ui-e9806673={''} className={'muted optional'}>
                {'正在采样…'}
              </span>
            ) : null}
            <div data-ui-e9806673={''} className={'spacer'} />
            <button
              data-ui-e9806673={''}
              aria-pressed={following.value}
              className={'btn sm'}
              onClick={($event: any) => {
                following.value = !following.value
              }}
            >
              <deskUI.Dynamic data-ui-e9806673={''} as={following.value ? Pause : Play} size={13} />
              {deskUI.text(following.value ? '暂停采样' : '自动采样')}
              {' · 5s '}
            </button>
            <button
              data-ui-e9806673={''}
              title={'立即采样'}
              aria-label={'立即采样'}
              disabled={pending.value}
              onClick={refresh}
              className={'icon-btn'}
            >
              <RefreshCw data-ui-e9806673={''} size={15} />
            </button>
          </div>
          {failure.value ? (
            <p data-ui-e9806673={''} role={'alert'} className={'alert'}>
              {deskUI.text(failure.value)} {deskUI.text(latest.value ? '保留上次快照。' : '')}
            </p>
          ) : null}
          {latest.value ? (
            <div data-ui-e9806673={''} className={'stats-grid'}>
              {deskUI.entries(charts.value).map(([chart], $index0) => (
                <div data-ui-e9806673={''} key={chart.key} className={'chart'}>
                  <div data-ui-e9806673={''}>
                    <strong data-ui-e9806673={''}>
                      <deskUI.Dynamic data-ui-e9806673={''} as={chart.icon} size={15} />
                      {deskUI.text(chart.title)}
                    </strong>
                    {chart.labels ? (
                      <span data-ui-e9806673={''} className={'legend'}>
                        <i data-ui-e9806673={''} />
                        {deskUI.text(chart.labels[0])} <i data-ui-e9806673={''} />
                        {deskUI.text(chart.labels[1])}
                      </span>
                    ) : null}
                    {chart.key === 'memory' ? (
                      <span data-ui-e9806673={''} className={'muted'}>
                        {deskUI.text(latest.value.percent)}
                      </span>
                    ) : null}
                  </div>
                  <b data-ui-e9806673={''} className={'mono'}>
                    {deskUI.text(latest.value[chart.key])}
                  </b>
                  {samples.value.length > 1 && chart.paths.length ? (
                    <svg
                      data-ui-e9806673={''}
                      viewBox={'0 0 300 40'}
                      preserveAspectRatio={'none'}
                      role={'img'}
                      aria-label={chart.title + ' 最近 ' + samples.value.length + ' 个采样点的趋势'}
                    >
                      {deskUI.entries(chart.paths).map(([path, i], $index1) => (
                        <path
                          data-ui-e9806673={''}
                          key={i}
                          d={path}
                          fill={'none'}
                          vectorEffect={'non-scaling-stroke'}
                          strokeWidth={'1.8'}
                          stroke={i ? 'var(--orange)' : 'var(--accent)'}
                        />
                      ))}
                    </svg>
                  ) : (
                    <span data-ui-e9806673={''} className={'plot-empty'}>
                      {deskUI.text(chart.paths.length ? '再采样一次查看趋势' : '此引擎未提供该项数据')}
                    </span>
                  )}
                </div>
              ))}
            </div>
          ) : pending.value ? (
            <p data-ui-e9806673={''} className={'empty'}>
              {'正在读取容器资源…'}
            </p>
          ) : null}
          <p data-ui-e9806673={''} className={'stats-caption'}>
            {'保留当前视图最近 30 次采样。图线按采样顺序排列，纵轴随数值范围变化。'}
          </p>
        </section>
      </>
    )
  },
  () => ({ local: false }),
)
