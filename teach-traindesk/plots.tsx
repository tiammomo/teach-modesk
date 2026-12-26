import * as React from 'react'
import * as deskUI from '../classroom/desk/state'
import './plots.module-view.css'

export default deskUI.view('plots', ($input, $send) => {
  const props = $input
  const scale = deskUI.derive(() => Math.ceil(Math.max(...props.history.map((x) => x.loss)) * 10) / 10)
  const total = deskUI.derive(() => props.epochs || Math.max(1, props.history.length - 1))
  const px = (i) => 44 + (505 * i) / total.value
  const py = (v, max) => 174 - (v / max) * 148
  const points = (key, max) => props.history.map((p, i) => [px(i), py(p[key], max)].join(',')).join(' ')
  return () => (
    <>
      <div {...deskUI.attributeProps($input)} data-ui-4ed89ef1={''} className={'chart'}>
        <div data-ui-4ed89ef1={''} className={'legend'}>
          <span data-ui-4ed89ef1={''}>{'训练损失 · 左轴'}</span>
          <span data-ui-4ed89ef1={''}>{'测试准确率 · 右轴'}</span>
        </div>
        <svg
          data-ui-4ed89ef1={''}
          viewBox={'0 0 602 204'}
          role={'img'}
          aria-label={'训练损失和测试准确率随轮次变化'}
        >
          {deskUI.entries([0, 0.25, 0.5, 0.75, 1]).map(([tick], $index0) => (
            <g data-ui-4ed89ef1={''} key={tick}>
              <line
                data-ui-4ed89ef1={''}
                x1={'44'}
                x2={'549'}
                y1={py(tick, 1)}
                y2={py(tick, 1)}
                stroke={'var(--line)'}
                strokeDasharray={'4 3'}
              />
              <text data-ui-4ed89ef1={''} x={'36'} textAnchor={'end'} y={py(tick, 1) + 4}>
                {deskUI.text((scale.value * tick).toFixed(2))}
              </text>
              <text data-ui-4ed89ef1={''} x={'558'} y={py(tick, 1) + 4}>
                {deskUI.text(tick * 100)}
                {'%'}
              </text>
            </g>
          ))}
          {deskUI.entries([0, 1, 2, 3, 4]).map(([i], $index1) => (
            <g data-ui-4ed89ef1={''} key={i}>
              <text data-ui-4ed89ef1={''} x={px((total.value * i) / 4)} textAnchor={'middle'} y={'195'}>
                {deskUI.text((total.value * i) / 4)}
              </text>
            </g>
          ))}
          <polyline data-ui-4ed89ef1={''} points={points('loss', scale.value)} stroke={'var(--accent)'} />
          <polyline data-ui-4ed89ef1={''} points={points('accuracy', 1)} stroke={'var(--green)'} />
          {deskUI.entries($input.history).map(([record, i], $index2) => (
            <g data-ui-4ed89ef1={''} key={i}>
              <circle
                data-ui-4ed89ef1={''}
                cx={px(i)}
                cy={py(record.loss, scale.value)}
                r={'3.5'}
                fill={'var(--accent)'}
              />
              <circle
                data-ui-4ed89ef1={''}
                cx={px(i)}
                cy={py(record.accuracy, 1)}
                r={'3.5'}
                fill={'var(--green)'}
              />
              <rect
                data-ui-4ed89ef1={''}
                x={px(i) - 220 / (total.value + 1)}
                y={'16'}
                width={440 / (total.value + 1)}
                height={'164'}
                fill={'transparent'}
              >
                <title data-ui-4ed89ef1={''}>
                  {'第 '}
                  {deskUI.text(i)}
                  {' 轮 · 损失 '}
                  {deskUI.text(record.loss.toFixed(3))}
                  {' · 准确率 '}
                  {deskUI.text((record.accuracy * 100).toFixed(1))}
                  {'%'}
                </title>
              </rect>
            </g>
          ))}
        </svg>
        <details data-ui-4ed89ef1={''}>
          <summary data-ui-4ed89ef1={''}>{'查看每轮数据'}</summary>
          <div data-ui-4ed89ef1={''} tabIndex={0} className={'values'}>
            <table data-ui-4ed89ef1={''}>
              <thead data-ui-4ed89ef1={''}>
                <tr data-ui-4ed89ef1={''}>
                  <th data-ui-4ed89ef1={''}>{'轮次'}</th>
                  <th data-ui-4ed89ef1={''}>{'训练损失'}</th>
                  <th data-ui-4ed89ef1={''}>{'测试准确率'}</th>
                </tr>
              </thead>
              <tbody data-ui-4ed89ef1={''}>
                {deskUI.entries($input.history).map(([record, i], $index3) => (
                  <tr data-ui-4ed89ef1={''} key={i}>
                    <td data-ui-4ed89ef1={''}>{deskUI.text(i)}</td>
                    <td data-ui-4ed89ef1={''}>{deskUI.text(record.loss.toFixed(4))}</td>
                    <td data-ui-4ed89ef1={''}>
                      {deskUI.text((record.accuracy * 100).toFixed(2))}
                      {'%'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </>
  )
})
