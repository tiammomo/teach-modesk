import * as React from 'react'
import * as deskUI from '../packages/web/state'
import {
  ArrowLeft,
  ArrowUpRight,
  ArrowRight,
  ChevronRight,
  ChevronDown,
  BookOpen,
  CheckCircle2,
  CircleAlert,
  Clock3,
  Sun,
  Moon,
  X,
  CodeXml,
  RotateCcw,
  GraduationCap,
} from 'lucide-react'
import { byId, courses, routeFor } from './catalog.mjs'
import Symbol from './Symbol.tsx'
import './Workspace.module-view.css'

export default deskUI.view('Workspace', ($input, $send) => {
  const props = $input
  const emit = $send
  const id = props.course.id
  const track = routeFor(id)
  const next = deskUI.derive(() => {
    const others = track.list
      .slice(track.list.indexOf(id) + 1)
      .concat(track.list.slice(0, track.list.indexOf(id)))
    const key = [...others, ...courses.map((c) => c.id)].find(
      (key) => key !== id && !props.progress.done.includes(key),
    )
    return byId[key]
  })
  const complete = deskUI.derive(() => props.progress.done.includes(id))
  const selected = deskUI.cell(null)
  const submitted = deskUI.cell(false)
  const showGuide = deskUI.cell(new URLSearchParams(location.search).has('lesson'))
  const showSwitch = deskUI.cell(false)
  const taskButton = deskUI.cell(),
    closeTask = deskUI.cell(),
    switchButton = deskUI.cell(),
    switchMenu = deskUI.cell()
  const frame = deskUI.cell()
  const address = deskUI.cell('')
  const frameState = deskUI.cell('loading')
  const frameRequest = new AbortController()
  let frameTimeout
  const local = import.meta.glob('../teach-*desk/App.tsx')
  const current = local['../teach-' + id + 'desk/App.tsx']
  const component = current && deskUI.lazyView(current)
  const mobile = matchMedia('(max-width:820px)')
  const compact = deskUI.cell(mobile.matches)
  const overlay = deskUI.derive(() => compact.value && showGuide.value)
  function layout() {
    compact.value = mobile.matches
  }
  deskUI.track(overlay, async (open) => {
    await deskUI.afterPaint()
    if (open) closeTask.value?.focus()
    else if (compact.value) taskButton.value?.focus()
  })
  deskUI.track(
    showSwitch,
    (open) => {
      if (open) switchMenu.value?.querySelector('[aria-current]')?.focus()
    },
    {
      flush: 'post',
    },
  )
  function dismissSwitch() {
    showSwitch.value = false
  }
  function focusChanged(e) {
    if (showSwitch.value && e.target !== switchButton.value && !switchMenu.value?.contains(e.target))
      dismissSwitch()
  }
  function validate() {
    if (selected.value === null) return
    submitted.value = true
    if (selected.value === props.course.answer) emit('complete')
  }
  function receive(e) {
    if (props.course.live && e.detail === id) {
      emit('complete')
      if (!mobile.matches) showGuide.value = true
    }
  }
  function applyTheme() {
    if (frameState.value === 'ready' && id !== 'lan')
      frame.value?.contentWindow?.postMessage(
        {
          type: 'classroom-theme',
          theme: props.theme,
        },
        address.value,
      )
  }
  function frameFailed() {
    clearTimeout(frameTimeout)
    frameRequest.abort()
    frameState.value = 'error'
  }
  function frameReady() {
    clearTimeout(frameTimeout)
    frameState.value = 'ready'
    applyTheme()
  }
  function frameMessage(e) {
    if (
      id === 'lan' ||
      !frame.value ||
      e.source !== frame.value.contentWindow ||
      e.origin !== address.value
    )
      return
    if (e.data?.type === 'desk-ready') frameReady()
  }
  function frameLoaded() {
    // Even a failed iframe navigation dispatches load. Cross-origin tools confirm via desk-ready.
    if (id !== 'lan') return
    const doc = frame.value?.contentDocument
    if (doc?.querySelector('#filters [data-filter]')) frameReady()
    else frameFailed()
  }
  function key(e) {
    // Global keyboard shortcuts of an inline tool must not open dialogs under a drawer.
    if (overlay.value || showSwitch.value) e.stopImmediatePropagation()
    if (e.isComposing || e.key !== 'Escape' || document.querySelector('dialog[open]')) return
    if (showSwitch.value) {
      dismissSwitch()
      switchButton.value?.focus()
    } else showGuide.value = false
  }
  deskUI.track(() => props.theme, applyTheme)
  deskUI.mountEffect(async () => {
    window.addEventListener('desk-complete', receive)
    window.addEventListener('keydown', key)
    window.addEventListener('blur', dismissSwitch)
    window.addEventListener('message', frameMessage)
    mobile.addEventListener('change', layout)
    if (overlay.value) closeTask.value?.focus()
    if (component) return
    frameTimeout = setTimeout(frameFailed, 8000)
    if (id === 'lan') address.value = '/lan-demo/index.html'
    else {
      try {
        const response = await fetch('/classroom.json', {
          mode: 'same-origin',
          redirect: 'error',
          signal: frameRequest.signal,
        })
        if (!response.ok) throw Error()
        const mapping = await response.json()
        if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(mapping[id])) throw Error()
        address.value = mapping[id]
      } catch {
        if (!frameRequest.signal.aborted) frameFailed()
      }
    }
  })
  deskUI.cleanupEffect(() => {
    window.removeEventListener('desk-complete', receive)
    window.removeEventListener('keydown', key)
    window.removeEventListener('blur', dismissSwitch)
    window.removeEventListener('message', frameMessage)
    mobile.removeEventListener('change', layout)
    clearTimeout(frameTimeout)
    frameRequest.abort()
  })
  return () => (
    <>
      <div
        {...deskUI.attributeProps($input)}
        data-ui-4e707a74={''}
        onClick={dismissSwitch}
        onFocus={focusChanged}
        className={props.panel ? 'stage in-bench' : 'stage'}
      >
        <header data-ui-4e707a74={''} className={'classhead'}>
          {props.panel ? (
            <a
              className="bench-pop"
              href={'/' + id + '/'}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={'单独打开 ' + props.course.name}
              title="在新标签页打开，不带入草稿"
            >
              <Symbol name={props.course.icon} size={16} />
              {props.course.title}
              <ArrowUpRight size={14} />
            </a>
          ) : (
            <>
              {' '}
              <a data-ui-4e707a74={''} href={'/courses/'} aria-label={'返回实训室'} className={'back'}>
                <ArrowLeft data-ui-4e707a74={''} size={17} />
                <img data-ui-4e707a74={''} src={'/icon.svg'} alt={''} />
                <span data-ui-4e707a74={''}>{'实训室'}</span>
              </a>
              <i data-ui-4e707a74={''} />
              <button
                data-ui-4e707a74={''}
                ref={deskUI.attach(switchButton)}
                aria-expanded={showSwitch.value}
                aria-label={'切换工作台'}
                className={'choose'}
                onClick={($event: any) => {
                  $event.stopPropagation()
                  showSwitch.value = !showSwitch.value
                }}
              >
                <Symbol data-ui-4e707a74={''} name={$input.course.icon} size={20} />
                <b data-ui-4e707a74={''}>{deskUI.text($input.course.name)}</b>
                <span data-ui-4e707a74={''}>{deskUI.text($input.course.title)}</span>
                <ChevronDown data-ui-4e707a74={''} size={15} />
              </button>
            </>
          )}
          <span data-ui-4e707a74={''} className={'spacer'} />
          {complete.value ? (
            <span data-ui-4e707a74={''} className={'finished'}>
              <CheckCircle2 data-ui-4e707a74={''} size={15} />
              {' 已完成'}
            </span>
          ) : (
            <span data-ui-4e707a74={''} className={'local'}>
              {deskUI.text(['compute', 'visual'].includes(track.id) ? '本机实验' : '课堂示例')}
            </span>
          )}
          {id !== 'lan' && !props.panel ? (
            <button
              data-ui-4e707a74={''}
              aria-label={'切换主题'}
              title={'切换主题'}
              className={'theme'}
              onClick={($event: any) => {
                $send('toggle')
              }}
            >
              <deskUI.Dynamic data-ui-4e707a74={''} as={$input.theme === 'dark' ? Sun : Moon} size={17} />
            </button>
          ) : null}
          <button
            data-ui-4e707a74={''}
            ref={deskUI.attach(taskButton)}
            aria-expanded={showGuide.value}
            aria-controls={'study-task'}
            className={'taskbutton'}
            onClick={($event: any) => {
              showGuide.value = !showGuide.value
            }}
          >
            <BookOpen data-ui-4e707a74={''} size={16} />
            {deskUI.text(showGuide.value ? '收起任务' : '练习任务')}
          </button>
          {showSwitch.value ? (
            <nav
              data-ui-4e707a74={''}
              ref={deskUI.attach(switchMenu)}
              aria-label={'选择工作台'}
              onClick={($event: any) => {
                $event.stopPropagation()
              }}
            >
              {deskUI.entries(courses).map(([item], $index0) => (
                <a
                  data-ui-4e707a74={''}
                  key={item.id}
                  href={'/' + item.id + '/'}
                  aria-current={id === item.id ? 'page' : undefined}
                >
                  <Symbol data-ui-4e707a74={''} name={item.icon} size={18} />
                  <b data-ui-4e707a74={''}>{deskUI.text(item.name)}</b>
                  <span data-ui-4e707a74={''}>{deskUI.text(item.title)}</span>
                  {$input.progress.done.includes(item.id) ? (
                    <CheckCircle2 data-ui-4e707a74={''} size={14} />
                  ) : null}
                </a>
              ))}
            </nav>
          ) : null}
        </header>
        <div
          data-ui-4e707a74={''}
          className={deskUI.classes('body', {
            guided: showGuide.value,
          })}
        >
          <div data-ui-4e707a74={''} inert={overlay.value} className={'tool'}>
            {component ? (
              <deskUI.Dynamic data-ui-4e707a74={''} as={component} />
            ) : frameState.value === 'error' ? (
              <div data-ui-4e707a74={''} role={'alert'} className={'issue'}>
                <CircleAlert data-ui-4e707a74={''} size={30} />
                <h2 data-ui-4e707a74={''}>{'暂时无法打开工作台'}</h2>
                <p data-ui-4e707a74={''}>{'请检查本机的课堂服务是否已启动，再重新加载页面。'}</p>
                <button
                  data-ui-4e707a74={''}
                  className={'primary'}
                  onClick={($event: any) => {
                    $event.currentTarget.ownerDocument.location.reload()
                  }}
                >
                  <RotateCcw data-ui-4e707a74={''} size={15} />
                  {'重新加载'}
                </button>
              </div>
            ) : (
              <div data-ui-4e707a74={''} className={'frame-host'}>
                {address.value ? (
                  <iframe
                    data-ui-4e707a74={''}
                    ref={deskUI.attach(frame)}
                    title={$input.course.name}
                    src={address.value}
                    inert={frameState.value === 'loading'}
                    allow={'clipboard-read; clipboard-write'}
                    onLoad={frameLoaded}
                  />
                ) : null}
                {frameState.value === 'loading' ? (
                  <div data-ui-4e707a74={''} role={'status'} className={'issue'}>
                    {'正在打开 '}
                    {deskUI.text($input.course.name)}
                    {'…'}
                  </div>
                ) : null}
              </div>
            )}
          </div>
          {overlay.value ? (
            <div
              data-ui-4e707a74={''}
              aria-hidden={'true'}
              className={'shade'}
              onClick={($event: any) => {
                showGuide.value = false
              }}
            />
          ) : null}
          <aside
            data-ui-4e707a74={''}
            id={'study-task'}
            aria-label={'练习任务'}
            style={deskUI.styles(showGuide.value ? {} : { display: 'none' })}
          >
            <div data-ui-4e707a74={''} className={'top'}>
              <GraduationCap data-ui-4e707a74={''} size={19} />
              {deskUI.text(track.name)}
              <button
                data-ui-4e707a74={''}
                ref={deskUI.attach(closeTask)}
                aria-label={'关闭练习任务'}
                onClick={($event: any) => {
                  showGuide.value = false
                }}
              >
                <X data-ui-4e707a74={''} size={18} />
              </button>
            </div>
            <h1 data-ui-4e707a74={''}>{deskUI.text($input.course.goal)}</h1>
            <div data-ui-4e707a74={''} className={'time'}>
              <Clock3 data-ui-4e707a74={''} size={14} />
              {'约 '}
              {deskUI.text($input.course.minutes)}
              {' 分钟 '}
              <span data-ui-4e707a74={''}>{'·'}</span>
              {' 第 '}
              {deskUI.text(track.list.indexOf(id) + 1)}
              {' / '}
              {deskUI.text(track.list.length)}
              {' 站'}
            </div>
            <ol data-ui-4e707a74={''}>
              {deskUI.entries($input.course.steps).map(([step, i], $index1) => (
                <li data-ui-4e707a74={''} key={step}>
                  <b data-ui-4e707a74={''}>{deskUI.text(i + 1)}</b>
                  {deskUI.text(step)}
                </li>
              ))}
            </ol>
            <div data-ui-4e707a74={''} className={'review'}>
              {complete.value ? (
                <React.Fragment>
                  <strong data-ui-4e707a74={''} className={'pass'}>
                    <CheckCircle2 data-ui-4e707a74={''} size={19} />
                    {'练习已完成'}
                  </strong>
                  <p data-ui-4e707a74={''}>{deskUI.text($input.course.reason)}</p>
                  <a
                    data-ui-4e707a74={''}
                    target={props.panel ? '_blank' : undefined}
                    rel={props.panel ? 'noopener noreferrer' : undefined}
                    href={next.value ? '/' + next.value.id + '/?lesson=1' : '/courses/'}
                    className={'primary'}
                  >
                    {deskUI.text(next.value ? '继续学习 · ' + next.value.name : '返回实训室')}
                    <ArrowRight data-ui-4e707a74={''} size={16} />
                  </a>
                </React.Fragment>
              ) : $input.course.live ? (
                <React.Fragment>
                  <strong data-ui-4e707a74={''}>{'操作验收'}</strong>
                  <p data-ui-4e707a74={''}>{'完成以上操作后，系统会自动记录本次练习进度。'}</p>
                  <button
                    data-ui-4e707a74={''}
                    className={'primary'}
                    onClick={($event: any) => {
                      showGuide.value = false
                    }}
                  >
                    {'返回工作台'}
                    <ArrowRight data-ui-4e707a74={''} size={16} />
                  </button>
                </React.Fragment>
              ) : (
                <form
                  data-ui-4e707a74={''}
                  onSubmit={($event: any) => {
                    $event.preventDefault()
                    deskUI.invoke(validate, $event)
                  }}
                >
                  <strong data-ui-4e707a74={''}>{deskUI.text($input.course.question)}</strong>
                  {deskUI.entries($input.course.options).map(([answer, i], $index2) => (
                    <label
                      data-ui-4e707a74={''}
                      key={answer}
                      className={deskUI.classes({
                        checked: selected.value === i,
                      })}
                    >
                      <input
                        data-ui-4e707a74={''}
                        type={'radio'}
                        checked={selected.value === i}
                        value={i}
                        onChange={($event: any) => {
                          selected.value = i
                          submitted.value = false
                        }}
                      />
                      {deskUI.text(answer)}
                    </label>
                  ))}
                  {submitted.value ? (
                    <p data-ui-4e707a74={''} role={'alert'}>
                      {'再检查一下第 '}
                      {deskUI.text($input.course.steps.length)}
                      {' 步中的结果，然后重试。'}
                    </p>
                  ) : null}
                  <button data-ui-4e707a74={''} disabled={selected.value === null} className={'primary'}>
                    {deskUI.text(submitted.value ? '再次核对' : '核对答案')}
                    <ChevronRight data-ui-4e707a74={''} size={16} />
                  </button>
                </form>
              )}
            </div>
            <div data-ui-4e707a74={''} className={'source'}>
              <CodeXml data-ui-4e707a74={''} size={16} />
              {'源码阅读'}
            </div>
            <code data-ui-4e707a74={''}>
              {'teach-'}
              {deskUI.text(id)}
              {'desk/'}
              {deskUI.text($input.course.source)}
            </code>
            <button
              data-ui-4e707a74={''}
              className={'practice'}
              onClick={($event: any) => {
                showGuide.value = false
              }}
            >
              <RotateCcw data-ui-4e707a74={''} size={14} />
              {'返回操作区'}
            </button>
          </aside>
        </div>
      </div>
    </>
  )
})
