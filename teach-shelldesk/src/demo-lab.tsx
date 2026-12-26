import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { ArrowUpToLine, CircleCheck, RotateCcw, X } from 'lucide-react'
import { accessLog } from './ssh-demo.js'
import './demo-lab.module-view.css'

export default deskUI.view('demo-lab', ($input, $send) => {
  const tasks = [
    {
      event: 'entered-logs',
      command: 'cd ~/logs',
      goal: '进入主目录下的日志目录',
    },
    {
      event: 'verified-path',
      command: 'pwd',
      goal: '确认当前路径为 /home/demo/logs',
    },
    {
      event: 'read-log',
      command: 'cat access.log',
      goal: '读取日志，留意每条路径后的状态码',
    },
  ]
  const step = deskUI.cell(0)
  const task = deskUI.derive(() => tasks[step.value])
  const choice = deskUI.cell(null)
  const solved = deskUI.derive(() => choice.value?.status === 404)
  function reset() {
    step.value = 0
    choice.value = null
  }
  function observe(event) {
    if (!task.value) return
    if (event === 'left-logs') reset()
    else if (event === task.value.event) step.value++
  }
  deskUI.publish({
    observe,
  })
  return () => (
    <>
      <section
        {...deskUI.attributeProps($input)}
        data-ui-c83ae838={''}
        aria-label={'日志排查练习'}
        className={'lab'}
      >
        <header data-ui-c83ae838={''}>
          <strong data-ui-c83ae838={''}>{'定位 404 请求'}</strong>
          <div data-ui-c83ae838={''} aria-hidden={'true'} className={'track'}>
            {deskUI.entries(tasks.length + 1).map(([n], $index0) => (
              <i
                data-ui-c83ae838={''}
                key={n}
                className={deskUI.classes({
                  done: solved.value || step.value >= n,
                  current: step.value + 1 === n,
                })}
              />
            ))}
          </div>
          <span data-ui-c83ae838={''} className={'mono'}>
            {deskUI.text(solved.value ? '已完成' : step.value + 1 + ' / ' + (tasks.length + 1))}
          </span>
          <button
            data-ui-c83ae838={''}
            title={'收起练习'}
            className={'icon-btn'}
            onClick={($event: any) => {
              $send('close')
            }}
          >
            <X data-ui-c83ae838={''} size={15} />
          </button>
        </header>
        <div data-ui-c83ae838={''} aria-live={'polite'} className={'exercise'}>
          {task.value ? (
            <React.Fragment>
              <p data-ui-c83ae838={''}>
                {deskUI.text(task.value.goal)}
                {'。填入后按回车执行。'}
              </p>
              <button
                data-ui-c83ae838={''}
                className={'action'}
                onClick={($event: any) => {
                  $send('insert', task.value.command)
                }}
              >
                <ArrowUpToLine data-ui-c83ae838={''} size={14} />
                {'填入 '}
                <code data-ui-c83ae838={''}>{deskUI.text(task.value.command)}</code>
              </button>
            </React.Fragment>
          ) : solved.value ? (
            <React.Fragment>
              <p data-ui-c83ae838={''} className={'success'}>
                <CircleCheck data-ui-c83ae838={''} size={16} />
                <span data-ui-c83ae838={''}>
                  <code data-ui-c83ae838={''}>{deskUI.text(choice.value.route)}</code>
                  {' 返回 404，未找到该资源。'}
                </span>
              </p>
              <button data-ui-c83ae838={''} onClick={reset} className={'action'}>
                <RotateCcw data-ui-c83ae838={''} size={14} />
                {'再练一次'}
              </button>
            </React.Fragment>
          ) : (
            <React.Fragment>
              <p data-ui-c83ae838={''}>
                {deskUI.text(
                  choice.value
                    ? '这条请求返回 ' + choice.value.status + '。请再看状态码。'
                    : '哪条请求返回了 404？请选择路径的最后一段。',
                )}
              </p>
              <div data-ui-c83ae838={''} className={'answers'}>
                {deskUI.entries(accessLog).map(([row], $index1) => (
                  <button
                    data-ui-c83ae838={''}
                    key={row.route}
                    aria-pressed={choice.value?.route === row.route}
                    className={'answer mono'}
                    onClick={($event: any) => {
                      choice.value = row
                    }}
                  >
                    {deskUI.text(row.route.split('/').at(-1))}
                  </button>
                ))}
              </div>
            </React.Fragment>
          )}
        </div>
      </section>
    </>
  )
})
