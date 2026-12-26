import * as React from 'react'
import * as deskUI from '../classroom/desk/state'
import {
  ArrowLeft,
  Bell,
  Box,
  Braces,
  Check,
  CheckCheck,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Clock3,
  Copy,
  GraduationCap,
  History,
  Inbox,
  Layers3,
  Mail,
  PackageOpen,
  Play,
  Radio,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Server,
  X,
  XCircle,
} from 'lucide-react'
import {
  act,
  counts,
  filterMessages,
  incident,
  makeLab,
  maxAttempts,
  maxMessages,
  parseBody,
  prettyTime,
  publish,
  queues,
  stages,
} from './model.mjs'
import './App.module-view.css'

export default deskUI.view('App', ($input, $send) => {
  const queueIcons = [Bell, Box, Receipt]
  const icons = {
    ready: Inbox,
    pending: Clock3,
    acked: CheckCheck,
    retry: RefreshCw,
    dead: CircleAlert,
  }
  const stageOrder = ['ready', 'pending', 'acked', 'retry', 'dead']
  const stageTips = {
    ready: '消息可以投递给消费者。',
    pending: '消费者已处理，等待确认或拒绝。',
    acked: '已确认的消息仅做记录，不会再次投递。',
    retry: '本轮还有投递机会，可手动重新入队。',
    dead: '已达本轮投递上限。修复故障后，手动重新入队可启动新一轮。',
  }
  const lab = deskUI.cell(makeLab())
  const current = deskUI.cell(queues[0].id)
  const queue = deskUI.derive(() => queues.find((q) => q.id === current.value))
  const active = deskUI.cell(incident)
  const stage = deskUI.cell('')
  const query = deskUI.cell('')
  const timeline = deskUI.cell(false)
  const detailOpen = deskUI.cell(false)
  const detailTitle = deskUI.cell(null)
  const list = deskUI.cell(null)
  const detail = deskUI.cell(null)
  const draft = deskUI.cell(null)
  const editor = deskUI.cell(null)
  const resetDialog = deskUI.cell(null)
  const error = deskUI.cell('')
  const notice = deskUI.cell('')
  let timer
  const groups = deskUI.derive(() =>
    queues.map((q) => {
      const all = lab.value.messages.filter((m) => m.queue === q.id)
      const size = counts(all)
      return {
        ...q,
        all,
        size,
        unfinished: all.length - size.acked,
      }
    }),
  )
  const group = deskUI.derive(() => groups.value.find((g) => g.id === current.value))
  const visible = deskUI.derive(() => filterMessages(group.value.all, stage.value, query.value))
  const selected = deskUI.derive(() => visible.value.find((m) => m.id === active.value) || visible.value[0])
  const events = deskUI.derive(() => (selected.value ? [...selected.value.events].reverse() : []))
  const broken = deskUI.derive(() => current.value === 'notify.order' && lab.value.mailDown)
  const lesson = deskUI.derive(() => lab.value.messages.find((m) => m.id === incident))
  const steps = deskUI.derive(() => [
    {
      label: '恢复邮件服务',
      done: !lab.value.mailDown || lab.value.completed,
    },
    {
      label: '将死信重新入队',
      done: lesson.value.rounds > 0 && lesson.value.stage !== 'dead',
    },
    {
      label: '模拟消费成功',
      done: ['pending', 'acked'].includes(lesson.value.stage),
    },
    {
      label: '确认 ACK',
      done: lab.value.completed,
    },
  ])
  const nextStep = deskUI.derive(() => steps.value.findIndex((s) => !s.done))
  const sample = {
    'notify.order': {
      orderId: 'MO20261208125',
      amount: 599,
      channel: 'email',
      traceId: 'tr-order-125',
    },
    'inventory.sync': {
      sku: 'KB-21',
      quantity: 2,
    },
    'billing.events': {
      orderId: 'MO20261208125',
      amount: 599,
      currency: 'CNY',
    },
  }
  const bodyText = deskUI.derive(() => JSON.stringify(selected.value?.body, null, 2))
  const tokens = deskUI.derive(() => {
    // Body is normalized JSON. Render every piece as text, including angle brackets.
    const parts = bodyText.value.split(
      /("(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/g,
    )
    return parts.map((text, i) => ({
      text,
      kind: i % 2 ? (parts[i + 1].startsWith(':') ? 'property' : text[0] === '"' ? 'string' : 'literal') : '',
    }))
  })
  function feedback(message) {
    clearTimeout(timer)
    notice.value = message
    timer = setTimeout(() => {
      notice.value = ''
    }, 2700)
  }
  deskUI.cleanupEffect(() => clearTimeout(timer))
  deskUI.track(
    () => selected.value?.id,
    () => {
      timeline.value = false
      if (detail.value) detail.value.scrollTop = 0
    },
  )
  function clearFilters() {
    query.value = ''
    stage.value = ''
    detailOpen.value = false
    if (list.value) list.value.scrollTop = 0
  }
  function selectQueue(id) {
    current.value = id
    clearFilters()
    active.value = visible.value[0]?.id
  }
  function showStage(id) {
    stage.value = id === stage.value ? '' : id
    detailOpen.value = false
    if (list.value) list.value.scrollTop = 0
  }
  function selectMessage(id) {
    active.value = id
    detailOpen.value = true
    deskUI.afterPaint(() => {
      if (!list.value?.offsetWidth)
        detailTitle.value?.focus({
          preventScroll: true,
        })
    })
  }
  function showLesson() {
    selectQueue(queues[0].id)
    selectMessage(incident)
    timeline.value = false
  }
  function back() {
    detailOpen.value = false
    deskUI.afterPaint(() => list.value?.querySelector('[aria-pressed=true]')?.focus())
  }
  function changeService() {
    lab.value.mailDown = !lab.value.mailDown
    feedback(lab.value.mailDown ? '邮件服务将返回 HTTP 503' : '邮件服务已恢复，可继续投递')
  }
  function transition(action) {
    const id = selected.value.id
    const { earned } = act(lab.value, id, action)
    const msg = lab.value.messages.find((m) => m.id === id)
    if (stage.value !== msg.stage) stage.value = ''
    active.value = id
    if (list.value) list.value.scrollTop = 0
    if (detail.value) detail.value.scrollTop = 0
    deskUI.afterPaint(() =>
      detailTitle.value?.focus({
        preventScroll: true,
      }),
    )
    if (earned) {
      clearTimeout(timer)
      notice.value = ''
      window.dispatchEvent(
        new CustomEvent('desk-complete', {
          detail: 'queue',
        }),
      )
    } else {
      feedback(id + ' · ' + msg.events.at(-1).title)
    }
  }
  function startDraft() {
    error.value = ''
    draft.value = {
      name: queue.value.event,
      body: JSON.stringify(sample[current.value], null, 2),
    }
    editor.value.showModal()
  }
  function format() {
    try {
      draft.value.body = JSON.stringify(parseBody(draft.value.body), null, 2)
      error.value = ''
    } catch (e) {
      error.value = e.message
    }
  }
  function submit() {
    try {
      const msg = publish(lab.value, current.value, draft.value.name, draft.value.body)
      editor.value.close()
      clearFilters()
      selectMessage(msg.id)
      feedback(msg.id + ' 已发布，请手动投递')
    } catch (e) {
      error.value = e.message
    }
  }
  function reset() {
    lab.value = makeLab()
    selectQueue(queues[0].id)
    timeline.value = false
    resetDialog.value.close()
    feedback('已恢复初始示例')
  }
  async function copyBody() {
    try {
      await navigator.clipboard.writeText(bodyText.value)
      feedback('已复制消息体')
    } catch {
      feedback('请手动选择消息体并复制')
    }
  }
  return () => (
    <>
      <div {...deskUI.attributeProps($input)} data-ui-4584ddd1={''} className={'queue-viewport'}>
        <div data-ui-4584ddd1={''} className={'qd'}>
          <aside data-ui-4584ddd1={''} className={'sidebar'}>
            <div data-ui-4584ddd1={''} className={'side-title'}>
              <Layers3 data-ui-4584ddd1={''} size={16} />
              {'消息队列 '}
              <span data-ui-4584ddd1={''}>{deskUI.text(groups.value.length)}</span>
            </div>
            <nav data-ui-4584ddd1={''} aria-label={'选择队列'}>
              {deskUI.entries(groups.value).map(([q, i], $index0) => (
                <button
                  data-ui-4584ddd1={''}
                  key={q.id}
                  aria-pressed={q.id === current.value}
                  className={'queue-item'}
                  onClick={($event: any) => {
                    selectQueue(q.id)
                  }}
                >
                  <deskUI.Dynamic data-ui-4584ddd1={''} as={queueIcons[i]} size={17} />
                  <span data-ui-4584ddd1={''}>
                    {deskUI.text(q.name)}
                    <code data-ui-4584ddd1={''}>{deskUI.text(q.id)}</code>
                  </span>
                  <b data-ui-4584ddd1={''} title={q.unfinished + ' 条未确认'}>
                    {deskUI.text(q.unfinished)}
                  </b>
                </button>
              ))}
            </nav>
            <section data-ui-4584ddd1={''} aria-label={'死信恢复练习'} className={'lesson'}>
              <div data-ui-4584ddd1={''} className={'side-title'}>
                <GraduationCap data-ui-4584ddd1={''} size={17} />
                {'恢复一条死信'}
              </div>
              <button
                data-ui-4584ddd1={''}
                className={'lesson-link'}
                onClick={($event: any) => {
                  showLesson()
                }}
              >
                <code data-ui-4584ddd1={''}>{deskUI.text(incident)}</code>
                <ChevronRight data-ui-4584ddd1={''} size={15} />
              </button>
              <p data-ui-4584ddd1={''}>{'一条订单通知连续投递失败。先排查依赖，再确认处理结果。'}</p>
              <ol data-ui-4584ddd1={''}>
                {deskUI.entries(steps.value).map(([step, index], $index1) => (
                  <li
                    data-ui-4584ddd1={''}
                    key={step.label}
                    className={deskUI.classes({
                      done: step.done,
                      now: index === nextStep.value,
                    })}
                  >
                    <span data-ui-4584ddd1={''}>
                      {step.done ? (
                        <Check data-ui-4584ddd1={''} size={12} strokeWidth={3} />
                      ) : (
                        <React.Fragment>{deskUI.text(index + 1)}</React.Fragment>
                      )}
                    </span>{' '}
                    {deskUI.text(step.label)}
                  </li>
                ))}
              </ol>
              {lab.value.completed ? (
                <p data-ui-4584ddd1={''} role={'status'} className={'passed'}>
                  {'已完成死信恢复练习'}
                </p>
              ) : null}
            </section>
            <div data-ui-4584ddd1={''} className={'storage'}>
              <div data-ui-4584ddd1={''}>
                <Server data-ui-4584ddd1={''} size={14} />
                {' 内存沙箱 '}
                <code data-ui-4584ddd1={''}>
                  {deskUI.text(lab.value.messages.length)}
                  {' / '}
                  {deskUI.text(maxMessages)}
                </code>
              </div>
              <p data-ui-4584ddd1={''}>{'仅使用当前页面内存，刷新即复原。'}</p>
            </div>
          </aside>
          <section
            data-ui-4584ddd1={''}
            className={deskUI.classes('workspace', {
              'show-detail': detailOpen.value,
            })}
            onKeyDown={($event: any) => {
              if ($event.key === 'Escape') {
                deskUI.invoke(back, $event)
              }
            }}
          >
            <div data-ui-4584ddd1={''} className={'toolbar'}>
              <div data-ui-4584ddd1={''} className={'queue-name'}>
                <h2 data-ui-4584ddd1={''}>{deskUI.text(queue.value.name)}</h2>
                <code data-ui-4584ddd1={''}>{deskUI.text(queue.value.id)}</code>
              </div>
              <select
                data-ui-4584ddd1={''}
                aria-label={'当前队列'}
                value={current.value}
                className={'queue-select'}
                onChange={($event: any) => {
                  selectQueue($event.target.value)
                }}
              >
                {deskUI.entries(queues).map(([item], $index2) => (
                  <option data-ui-4584ddd1={''} key={item.id} value={item.id}>
                    {deskUI.text(item.name)}
                  </option>
                ))}
              </select>
              <div data-ui-4584ddd1={''} className={'stretch'} />
              <button
                data-ui-4584ddd1={''}
                title={'定位死信练习'}
                aria-label={'定位死信练习'}
                onClick={showLesson}
                className={'icon mobile-lesson'}
              >
                <GraduationCap data-ui-4584ddd1={''} size={18} />
              </button>
              <button
                data-ui-4584ddd1={''}
                aria-label={'重置示例'}
                title={'重置示例'}
                className={'secondary reset'}
                onClick={($event: any) => {
                  resetDialog.value.showModal()
                }}
              >
                <RotateCcw data-ui-4584ddd1={''} size={15} />
                <span data-ui-4584ddd1={''}>{'重置示例'}</span>
              </button>
              <button data-ui-4584ddd1={''} onClick={startDraft} className={'primary'}>
                <Send data-ui-4584ddd1={''} size={15} />
                {'发布消息'}
              </button>
            </div>
            <div data-ui-4584ddd1={''} className={'flow-wrap'}>
              <div data-ui-4584ddd1={''} className={'flow-head'}>
                <Radio data-ui-4584ddd1={''} size={16} />
                <h3 data-ui-4584ddd1={''}>{'消息流转'}</h3>
                <button
                  data-ui-4584ddd1={''}
                  aria-pressed={!stage.value}
                  className={'all'}
                  onClick={($event: any) => {
                    showStage('')
                  }}
                >
                  {'全部 '}
                  {deskUI.text(group.value.all.length)}
                </button>
                <span data-ui-4584ddd1={''} className={'flow-tip'}>
                  {'选择节点筛选消息'}
                </span>
                <div data-ui-4584ddd1={''} className={'stretch'} />
                <div
                  data-ui-4584ddd1={''}
                  className={deskUI.classes('service', {
                    down: broken.value,
                  })}
                >
                  <i data-ui-4584ddd1={''} />
                  {deskUI.text(queue.value.dependency)} {deskUI.text(broken.value ? '503' : '正常')}
                </div>
                {current.value === 'notify.order' ? (
                  <button data-ui-4584ddd1={''} onClick={changeService} className={'fault-btn'}>
                    {deskUI.text(broken.value ? '恢复服务' : '模拟故障')}
                  </button>
                ) : null}
              </div>
              <div data-ui-4584ddd1={''} role={'group'} aria-label={'按状态筛选'} className={'diagram'}>
                <div data-ui-4584ddd1={''} aria-hidden={'true'} className={'paths'}>
                  <div data-ui-4584ddd1={''} className={'path top left'}>
                    <span data-ui-4584ddd1={''}>{'投递'}</span>
                  </div>
                  <div data-ui-4584ddd1={''} className={'path bottom left'}>
                    <span data-ui-4584ddd1={''}>{'失败 / NACK'}</span>
                    <i data-ui-4584ddd1={''} />
                  </div>
                  <div data-ui-4584ddd1={''} className={'path top right'}>
                    <span data-ui-4584ddd1={''}>{'ACK'}</span>
                  </div>
                  <div data-ui-4584ddd1={''} className={'path bottom right'}>
                    <span data-ui-4584ddd1={''}>{'达到上限'}</span>
                  </div>
                </div>
                {deskUI.entries(stageOrder).map(([id], $index3) => (
                  <button
                    data-ui-4584ddd1={''}
                    key={id}
                    title={stageTips[id]}
                    aria-label={stages[id] + ' ' + group.value.size[id] + ' 条'}
                    aria-pressed={stage.value === id}
                    className={deskUI.classes('node', id)}
                    onClick={($event: any) => {
                      showStage(id)
                    }}
                  >
                    <span data-ui-4584ddd1={''} className={'node-icon'}>
                      <deskUI.Dynamic data-ui-4584ddd1={''} as={icons[id]} size={18} />
                    </span>
                    <span data-ui-4584ddd1={''}>{deskUI.text(stages[id])}</span>
                    <b data-ui-4584ddd1={''}>{deskUI.text(group.value.size[id])}</b>
                  </button>
                ))}
              </div>
            </div>
            <div data-ui-4584ddd1={''} className={'panes'}>
              <section data-ui-4584ddd1={''} className={'messages'}>
                <div data-ui-4584ddd1={''} className={'messages-head'}>
                  <h3 data-ui-4584ddd1={''}>
                    {deskUI.text(stage.value ? stages[stage.value] : '消息列表')}
                    <span data-ui-4584ddd1={''}>{deskUI.text(visible.value.length)}</span>
                  </h3>
                  <label data-ui-4584ddd1={''} className={'search'}>
                    <Search data-ui-4584ddd1={''} size={15} />
                    <input
                      data-ui-4584ddd1={''}
                      type={'search'}
                      value={query.value ?? ''}
                      aria-label={'搜索消息'}
                      placeholder={'搜索 ID、事件或正文'}
                      maxLength={150}
                      onChange={($event: any) => {
                        deskUI.invoke(($event: any) => {
                          query.value = $event.target.value
                        }, $event)
                        deskUI.invoke(($event: any) => {
                          list.value.scrollTop = 0
                        }, $event)
                      }}
                    />
                  </label>
                </div>
                <div data-ui-4584ddd1={''} className={'columns labels'}>
                  <span data-ui-4584ddd1={''}>{'消息 ID'}</span>
                  <span data-ui-4584ddd1={''}>{'事件'}</span>
                  <span data-ui-4584ddd1={''}>{'状态'}</span>
                  <span data-ui-4584ddd1={''}>{'投递次数'}</span>
                  <span data-ui-4584ddd1={''}>{'更新时间'}</span>
                </div>
                <div data-ui-4584ddd1={''} ref={deskUI.attach(list)} className={'message-list'}>
                  {deskUI.entries(visible.value).map(([msg], $index4) => (
                    <button
                      data-ui-4584ddd1={''}
                      key={msg.id}
                      aria-pressed={msg.id === selected.value?.id}
                      className={'columns row'}
                      onClick={($event: any) => {
                        selectMessage(msg.id)
                      }}
                    >
                      <code data-ui-4584ddd1={''}>{deskUI.text(msg.id)}</code>
                      <span data-ui-4584ddd1={''} title={msg.name} className={'event-name'}>
                        {deskUI.text(msg.name)}
                      </span>
                      <span data-ui-4584ddd1={''} className={deskUI.classes('badge', msg.stage)}>
                        <i data-ui-4584ddd1={''} />
                        {deskUI.text(stages[msg.stage])}
                      </span>
                      <code data-ui-4584ddd1={''} className={'tries'}>
                        {deskUI.text(msg.attempts)}
                        {'/'}
                        {deskUI.text(maxAttempts)}
                      </code>
                      <code data-ui-4584ddd1={''} className={'time'}>
                        {deskUI.text(prettyTime(msg.time))}
                      </code>
                    </button>
                  ))}
                  {!visible.value.length ? (
                    <div data-ui-4584ddd1={''} className={'empty'}>
                      <PackageOpen data-ui-4584ddd1={''} size={32} strokeWidth={'1.4'} />
                      <strong data-ui-4584ddd1={''}>{'没有符合条件的消息'}</strong>
                      <button data-ui-4584ddd1={''} onClick={clearFilters}>
                        {'清除筛选'}
                      </button>
                    </div>
                  ) : null}
                </div>
                <div data-ui-4584ddd1={''} className={'table-info'}>
                  {'每轮最多 '}
                  {deskUI.text(maxAttempts)}
                  {' 次投递 '}
                  <span data-ui-4584ddd1={''}>{'·'}</span>
                  {' 选中消息后手动推进'}
                </div>
              </section>
              {selected.value ? (
                <section data-ui-4584ddd1={''} aria-label={'消息详情'} className={'detail'}>
                  <div data-ui-4584ddd1={''} className={'detail-head'}>
                    <button
                      data-ui-4584ddd1={''}
                      aria-label={'返回消息列表'}
                      onClick={back}
                      className={'icon back'}
                    >
                      <ArrowLeft data-ui-4584ddd1={''} size={17} />
                    </button>
                    <h3 data-ui-4584ddd1={''} ref={deskUI.attach(detailTitle)} tabIndex={-1}>
                      {deskUI.text(selected.value.id)}
                    </h3>
                    <span data-ui-4584ddd1={''} className={deskUI.classes('badge', selected.value.stage)}>
                      <i data-ui-4584ddd1={''} />
                      {deskUI.text(stages[selected.value.stage])}
                    </span>
                    <span data-ui-4584ddd1={''} className={'stretch'} />
                    <span data-ui-4584ddd1={''} className={'attempt'}>
                      {'本轮 '}
                      {deskUI.text(selected.value.attempts)}
                      {' / '}
                      {deskUI.text(maxAttempts)}
                      {' 次'}
                    </span>
                  </div>
                  <div
                    data-ui-4584ddd1={''}
                    ref={deskUI.attach(detail)}
                    tabIndex={0}
                    aria-label={'消息内容'}
                    className={'detail-scroll'}
                  >
                    <div data-ui-4584ddd1={''} className={'worker'}>
                      <Server data-ui-4584ddd1={''} size={14} />
                      <code data-ui-4584ddd1={''}>{deskUI.text(queue.value.worker)}</code>
                      <span data-ui-4584ddd1={''}>{'·'}</span>
                      <span data-ui-4584ddd1={''}>{deskUI.text(selected.value.name)}</span>
                    </div>
                    <div
                      data-ui-4584ddd1={''}
                      role={'status'}
                      className={deskUI.classes('result', selected.value.stage)}
                    >
                      <deskUI.Dynamic
                        data-ui-4584ddd1={''}
                        as={
                          events.value[0].failure
                            ? CircleAlert
                            : selected.value.stage === 'acked'
                              ? CircleCheck
                              : icons[selected.value.stage]
                        }
                        size={16}
                      />
                      <div data-ui-4584ddd1={''}>
                        <strong data-ui-4584ddd1={''}>{deskUI.text(events.value[0].title)}</strong>
                        <p data-ui-4584ddd1={''}>{deskUI.text(events.value[0].note)}</p>
                        {broken.value && ['dead', 'retry', 'ready'].includes(selected.value.stage) ? (
                          <p data-ui-4584ddd1={''}>{'先恢复邮件服务，避免再次失败。'}</p>
                        ) : selected.value.stage === 'dead' ? (
                          <p data-ui-4584ddd1={''}>{'重新入队将重置本轮投递次数。'}</p>
                        ) : null}
                      </div>
                    </div>
                    <div data-ui-4584ddd1={''} className={'detail-tabs'}>
                      <button
                        data-ui-4584ddd1={''}
                        aria-pressed={!timeline.value}
                        onClick={($event: any) => {
                          timeline.value = false
                        }}
                      >
                        <Braces data-ui-4584ddd1={''} size={15} />
                        {'消息体'}
                      </button>
                      <button
                        data-ui-4584ddd1={''}
                        aria-pressed={timeline.value}
                        onClick={($event: any) => {
                          timeline.value = true
                        }}
                      >
                        <History data-ui-4584ddd1={''} size={15} />
                        {'投递轨迹'}
                      </button>
                      <span data-ui-4584ddd1={''} className={'stretch'} />
                      {!timeline.value ? (
                        <button
                          data-ui-4584ddd1={''}
                          aria-label={'复制消息体'}
                          title={'复制消息体'}
                          onClick={copyBody}
                          className={'icon'}
                        >
                          <Copy data-ui-4584ddd1={''} size={14} />
                        </button>
                      ) : null}
                    </div>
                    {timeline.value ? (
                      <ol data-ui-4584ddd1={''} className={'history'}>
                        {deskUI.entries(events.value).map(([event], $index5) => (
                          <li data-ui-4584ddd1={''} key={event.time} className={deskUI.classes(event.stage)}>
                            <span data-ui-4584ddd1={''}>{deskUI.text(event.title)}</span>
                            <code data-ui-4584ddd1={''}>{deskUI.text(prettyTime(event.time))}</code>
                            <p data-ui-4584ddd1={''}>{deskUI.text(event.note)}</p>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <pre data-ui-4584ddd1={''} className={'payload'}>
                        {deskUI.entries(tokens.value).map(([token, i], $index6) => (
                          <span data-ui-4584ddd1={''} key={i} className={deskUI.classes(token.kind)}>
                            {deskUI.text(token.text)}
                          </span>
                        ))}
                      </pre>
                    )}
                  </div>
                  <div data-ui-4584ddd1={''} className={'actions'}>
                    {selected.value.stage === 'ready' ? (
                      <button
                        data-ui-4584ddd1={''}
                        className={'primary'}
                        onClick={($event: any) => {
                          transition('deliver')
                        }}
                      >
                        <Play data-ui-4584ddd1={''} size={15} />
                        {'模拟消费'}
                      </button>
                    ) : selected.value.stage === 'pending' ? (
                      <React.Fragment>
                        <button
                          data-ui-4584ddd1={''}
                          className={'secondary nack'}
                          onClick={($event: any) => {
                            transition('nack')
                          }}
                        >
                          <XCircle data-ui-4584ddd1={''} size={15} />
                          {'拒绝 NACK'}
                        </button>
                        <button
                          data-ui-4584ddd1={''}
                          className={'primary'}
                          onClick={($event: any) => {
                            transition('ack')
                          }}
                        >
                          <Check data-ui-4584ddd1={''} size={16} />
                          {'确认 ACK'}
                        </button>
                      </React.Fragment>
                    ) : selected.value.stage === 'acked' ? (
                      <span data-ui-4584ddd1={''} className={'confirmed'}>
                        <CheckCheck data-ui-4584ddd1={''} size={17} />
                        {'已完成，无需再次消费'}
                      </span>
                    ) : (
                      <button
                        data-ui-4584ddd1={''}
                        className={'primary'}
                        onClick={($event: any) => {
                          transition('requeue')
                        }}
                      >
                        <RefreshCw data-ui-4584ddd1={''} size={15} />
                        {'重新入队'}
                      </button>
                    )}
                  </div>
                </section>
              ) : (
                <div data-ui-4584ddd1={''} className={'detail empty'}>
                  <Mail data-ui-4584ddd1={''} size={30} />
                  {'选择消息查看投递信息'}
                </div>
              )}
            </div>
          </section>
          <dialog
            data-ui-4584ddd1={''}
            ref={deskUI.attach(editor)}
            aria-label={'发布消息'}
            onClose={($event: any) => {
              draft.value = null
            }}
          >
            {draft.value ? (
              <form
                data-ui-4584ddd1={''}
                onSubmit={($event: any) => {
                  $event.preventDefault()
                  deskUI.invoke(submit, $event)
                }}
              >
                <div data-ui-4584ddd1={''} className={'dialog-head'}>
                  <h2 data-ui-4584ddd1={''}>{'发布消息'}</h2>
                  <button
                    data-ui-4584ddd1={''}
                    type={'button'}
                    aria-label={'关闭'}
                    className={'icon'}
                    onClick={($event: any) => {
                      editor.value.close()
                    }}
                  >
                    <X data-ui-4584ddd1={''} size={17} />
                  </button>
                </div>
                <p data-ui-4584ddd1={''}>
                  {'目标 '}
                  <code data-ui-4584ddd1={''}>{deskUI.text(queue.value.id)}</code>
                  {' · 仅发送至本页沙箱'}
                </p>
                <label data-ui-4584ddd1={''}>
                  {'事件名'}
                  <input
                    data-ui-4584ddd1={''}
                    value={draft.value.name ?? ''}
                    maxLength={48}
                    autoComplete={'off'}
                    onChange={($event: any) => {
                      deskUI.invoke(($event: any) => {
                        draft.value.name = $event.target.value
                      }, $event)
                      deskUI.invoke(($event: any) => {
                        error.value = ''
                      }, $event)
                    }}
                  />
                </label>
                <div data-ui-4584ddd1={''} className={'json-label'}>
                  <label data-ui-4584ddd1={''} htmlFor={'qd-json'}>
                    {'消息体 · JSON'}
                  </label>
                  <button data-ui-4584ddd1={''} type={'button'} onClick={format}>
                    <Braces data-ui-4584ddd1={''} size={14} />
                    {'格式化'}
                  </button>
                </div>
                <textarea
                  data-ui-4584ddd1={''}
                  id={'qd-json'}
                  value={draft.value.body ?? ''}
                  spellCheck={'false'}
                  maxLength={8193}
                  onChange={($event: any) => {
                    deskUI.invoke(($event: any) => {
                      draft.value.body = $event.target.value
                    }, $event)
                    deskUI.invoke(($event: any) => {
                      error.value = ''
                    }, $event)
                  }}
                />
                {error.value ? (
                  <p data-ui-4584ddd1={''} role={'alert'}>
                    {deskUI.text(error.value)}
                  </p>
                ) : (
                  <p data-ui-4584ddd1={''}>{'最多 8 KiB。请使用虚构数据，长编号建议加双引号。'}</p>
                )}
                <div data-ui-4584ddd1={''} className={'dialog-foot'}>
                  <button
                    data-ui-4584ddd1={''}
                    type={'button'}
                    className={'secondary'}
                    onClick={($event: any) => {
                      editor.value.close()
                    }}
                  >
                    {'取消'}
                  </button>
                  <button data-ui-4584ddd1={''} type={'submit'} className={'primary'}>
                    <Send data-ui-4584ddd1={''} size={15} />
                    {'确认发布'}
                  </button>
                </div>
              </form>
            ) : null}
          </dialog>
          <dialog data-ui-4584ddd1={''} ref={deskUI.attach(resetDialog)} aria-label={'重置示例'}>
            <h2 data-ui-4584ddd1={''}>{'重置全部队列？'}</h2>
            <p data-ui-4584ddd1={''}>
              {'当前页面新建的消息和练习操作会被清空，所有队列与邮件服务将恢复初始状态。'}
            </p>
            <div data-ui-4584ddd1={''} className={'dialog-foot'}>
              <button
                data-ui-4584ddd1={''}
                className={'secondary'}
                onClick={($event: any) => {
                  resetDialog.value.close()
                }}
              >
                {'取消'}
              </button>
              <button data-ui-4584ddd1={''} onClick={reset} className={'primary'}>
                {'确认重置'}
              </button>
            </div>
          </dialog>
          {notice.value ? (
            <div data-ui-4584ddd1={''} role={'status'} className={'toast'}>
              {deskUI.text(notice.value)}
            </div>
          ) : null}
        </div>
      </div>
    </>
  )
})
