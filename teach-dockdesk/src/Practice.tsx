import * as React from 'react'
import * as deskUI from './desk/state'
import { X, CheckCircle2, ArrowRight, SquareArrowOutUpRight, Lightbulb, CircleAlert } from 'lucide-react'
import { exercises } from './exercises.js'
import './Practice.module-view.css'

export default deskUI.view('Practice', ($input, $send) => {
  const modal = deskUI.cell(null)
  const key = document.querySelector<HTMLMetaElement>('meta[name="desk-app"]').content + '.practice.v1'
  const index = deskUI.cell(0)
  const done = deskUI.cell([])
  const checked = deskUI.cell(null)
  const task = deskUI.derive(() => exercises[index.value])
  function load() {
    try {
      const stored = JSON.parse(localStorage.getItem(key))
      if (Array.isArray(stored))
        done.value = exercises.filter((ex) => stored.includes(ex.id)).map((ex) => ex.id)
    } catch {
      /* The panel works in memory if storage is unavailable. */
    }
  }
  function select(i) {
    index.value = i
    checked.value = null
    deskUI.afterPaint(() => modal.value.querySelector('h3')?.focus())
  }
  function open() {
    load()
    const pending = exercises.findIndex((ex) => !done.value.includes(ex.id))
    select(pending < 0 ? 0 : pending)
    modal.value.showModal()
  }
  function check(i) {
    checked.value = i
    if (task.value.correct === i) {
      load()
      if (!done.value.includes(task.value.id)) {
        done.value.push(task.value.id)
        try {
          localStorage.setItem(key, JSON.stringify(done.value))
        } catch {
          /* Private browser */
        }
      }
    }
  }
  function next() {
    const pending = exercises.findIndex((ex) => !done.value.includes(ex.id))
    if (pending >= 0) select(pending)
    else modal.value.close()
  }
  deskUI.publish({
    open,
  })
  return () => (
    <>
      <dialog
        {...deskUI.attributeProps($input)}
        data-ui-d2a3b642={''}
        ref={deskUI.attach(modal)}
        aria-labelledby={'practice-title'}
        className={'desk-dialog practice'}
        onClick={($event: any) => {
          if ($event.target === $event.currentTarget) {
            modal.value.close()
          }
        }}
      >
        <div data-ui-d2a3b642={''} className={'practice-body'}>
          <header data-ui-d2a3b642={''}>
            <h2 data-ui-d2a3b642={''} id={'practice-title'}>
              {'订单实训'}
            </h2>
            <span data-ui-d2a3b642={''} className={'muted'}>
              {deskUI.text(done.value.length)}
              {' / '}
              {deskUI.text(exercises.length)}
              {' 已掌握'}
            </span>
            <div data-ui-d2a3b642={''} className={'spacer'} />
            <button
              data-ui-d2a3b642={''}
              aria-label={'关闭实训'}
              className={'icon-btn'}
              onClick={($event: any) => {
                modal.value.close()
              }}
            >
              <X data-ui-d2a3b642={''} size={17} />
            </button>
          </header>
          <nav data-ui-d2a3b642={''} aria-label={'选择练习'}>
            {deskUI.entries(exercises).map(([ex, i], $index0) => (
              <button
                data-ui-d2a3b642={''}
                key={ex.id}
                aria-pressed={i === index.value}
                onClick={($event: any) => {
                  select(i)
                }}
              >
                {done.value.includes(ex.id) ? (
                  <CheckCircle2 data-ui-d2a3b642={''} size={15} aria-label={'已答对'} />
                ) : (
                  <span data-ui-d2a3b642={''}>{deskUI.text(i + 1)}</span>
                )}
                {deskUI.text(ex.label)}
              </button>
            ))}
          </nav>
          <p data-ui-d2a3b642={''} className={'muted'}>
            {'题目使用默认演示数据。'}
            <a data-ui-d2a3b642={''} href={'/#demo'} target={'_blank'} rel={'noopener noreferrer'}>
              {'另开示例页 '}
              <SquareArrowOutUpRight data-ui-d2a3b642={''} size={13} />
            </a>
          </p>
          <h3 data-ui-d2a3b642={''} tabIndex={-1}>
            {deskUI.text(task.value.title)}
          </h3>
          <p data-ui-d2a3b642={''} className={'guide'}>
            {deskUI.text(task.value.step)}
          </p>
          <div data-ui-d2a3b642={''} className={'answers'}>
            {deskUI.entries(task.value.options).map(([option, i], $index1) => (
              <button
                data-ui-d2a3b642={''}
                key={i}
                aria-pressed={checked.value === i}
                className={deskUI.classes({
                  right: checked.value === i && i === task.value.correct,
                  wrong: checked.value === i && i !== task.value.correct,
                })}
                onClick={($event: any) => {
                  check(i)
                }}
              >
                <span data-ui-d2a3b642={''}>{deskUI.text(String.fromCharCode(65 + i))}</span>
                {deskUI.text(option)}
              </button>
            ))}
          </div>
          <div data-ui-d2a3b642={''} aria-live={'polite'} className={'tip'}>
            {checked.value === null ? (
              <React.Fragment>
                <Lightbulb data-ui-d2a3b642={''} size={16} />
                {'选一个答案核对。进度只在本机浏览器保存。'}
              </React.Fragment>
            ) : checked.value === task.value.correct ? (
              <React.Fragment>
                <CheckCircle2 data-ui-d2a3b642={''} size={16} className={'ok'} />
                {'答对了。'}
                {deskUI.text(task.value.explain)}
              </React.Fragment>
            ) : (
              <React.Fragment>
                <CircleAlert data-ui-d2a3b642={''} size={16} className={'bad'} />
                {'再试一次。'}
                {deskUI.text(task.value.hint)}
              </React.Fragment>
            )}
          </div>
          <footer data-ui-d2a3b642={''}>
            <button
              data-ui-d2a3b642={''}
              className={'btn'}
              onClick={($event: any) => {
                modal.value.close()
              }}
            >
              {'回到工作台'}
            </button>
            <div data-ui-d2a3b642={''} className={'spacer'} />
            <button
              data-ui-d2a3b642={''}
              disabled={checked.value !== task.value.correct}
              onClick={next}
              className={'btn primary'}
            >
              {deskUI.text(done.value.length === exercises.length ? '完成实训' : '下一题')}
              <ArrowRight data-ui-d2a3b642={''} size={15} />
            </button>
          </footer>
        </div>
      </dialog>
    </>
  )
})
