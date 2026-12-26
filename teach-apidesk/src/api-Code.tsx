import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { ChevronDown, ChevronUp, ChevronLeft, ChevronRight, WrapText, CaseSensitive, Search, X } from 'lucide-react'
import { findBody, indexBody, renderPage } from './api-preview.mjs'

type Page = ReturnType<typeof renderPage>
type LinesProps = { page: Page; active?: number; viewport: { value: HTMLDivElement | null } }

// The same hit may span several syntax tokens. Reuse the page while stepping
// through matches and only change the marks for the old and current hits.
function ResponseLines({ page, active, viewport }: LinesProps) {
  React.useLayoutEffect(() => {
    if (active === undefined) return
    const marks = viewport.value?.querySelectorAll('mark[data-hit="' + active + '"]')
    marks?.forEach(mark => mark.classList.add('current'))
    return () => marks?.forEach(mark => mark.classList.remove('current'))
  }, [page, active, viewport])

  return React.useMemo(() => page.lines.map((line, i) => (
    <div key={i} className="code-line">
      <span aria-hidden="true" className="code-no">{page.line + i}</span>
      {line.map((part, k) => part.hit !== undefined ? (
        <mark key={k} data-hit={part.hit}>{part.text}</mark>
      ) : (
        <span key={k} className={part.kind}>{part.text}</span>
      ))}
    </div>
  )), [page])
}

export default deskUI.view(
  'api-Code',
  ($input, $send) => {
    const preview = deskUI.derive(() =>
      indexBody($input.response.body, $input.pretty && !$input.response.binary),
    )
    const index = deskUI.cell(0)
    const wrap = deskUI.cell(false)
    const pageCount = deskUI.derive(() => preview.value.pages.length)
    const page = deskUI.derive(() => Math.min(index.value, pageCount.value - 1))
    const finding = deskUI.cell(false)
    const term = deskUI.cell('')
    const exact = deskUI.cell(false)
    const selected = deskUI.cell(0)
    const input = deskUI.cell()
    const viewport = deskUI.cell()
    const results = deskUI.derive(() => ({
      source: preview.value,
      ...findBody(preview.value, term.value, exact.value),
    }))
    const count = deskUI.derive(() => results.value.hits.length)
    const visible = deskUI.derive(() => renderPage(preview.value, page.value, results.value.hits))
    const current = deskUI.derive(() => results.value.hits[selected.value]?.page === page.value)
    function jump(next) {
      if (!Number.isInteger(next) || next < 0 || next >= pageCount.value) return
      index.value = next
      const first = results.value.hits.findIndex(hit => hit.page >= next)
      selected.value = first < 0 ? count.value : first
      viewport.value?.scrollTo(0, 0)
    }
    function openFind() {
      finding.value = true
      deskUI.afterPaint(() => {
        input.value?.focus()
        input.value?.select()
      })
    }
    function closeFind() {
      term.value = ''
      finding.value = false
      viewport.value?.focus({
        preventScroll: true,
      })
    }
    function reveal() {
      deskUI.afterPaint(() =>
        viewport.value?.querySelector('.current')?.scrollIntoView({
          block: 'nearest',
          inline: 'nearest',
        }),
      )
    }
    function selectHit(n) {
      selected.value = n
      index.value = results.value.hits[n].page
      reveal()
    }
    function step(delta) {
      const n = count.value
      // A manual page change may land between adjacent matches.
      if (n) selectHit((selected.value + n + (delta > 0 && !current.value ? 0 : delta)) % n)
    }
    deskUI.track(results, (next, previous) => {
      if (next.hits.length) selectHit(0)
      else if (next.source !== previous.source) jump(0)
    })
    deskUI.publish({
      openFind,
    })
    return () => (
      <>
        {!$input.response.body ? (
          <div {...deskUI.attributeProps($input)} className={'api-empty'}>
            {'此响应没有正文'}
          </div>
        ) : null}
        {finding.value ? (
          <div
            {...deskUI.attributeProps($input)}
            role={'search'}
            className={'api-find'}
            onKeyDown={($event: any) => {
              if ($event.key === 'Escape') {
                $event.stopPropagation()
                $event.preventDefault()
                deskUI.invoke(closeFind, $event)
              }
            }}
          >
            <label>
              <Search size={14} />
              <input
                ref={deskUI.attach(input)}
                value={term.value ?? ''}
                aria-label={'查找响应正文'}
                placeholder={'查找响应正文'}
                maxLength={200}
                autoComplete={'off'}
                spellCheck={'false'}
                onChange={($event: any) => {
                  term.value = $event.target.value
                }}
                onKeyDown={($event: any) => {
                  if ($event.key === 'Enter') {
                    $event.stopPropagation()
                    $event.preventDefault()
                    step($event.shiftKey ? -1 : 1)
                  }
                }}
              />
              {term.value ? (
                <span aria-live="polite" title={results.value.limited ? '仅定位前 1000 个匹配项，可输入更长的关键词' : undefined}>
                  {deskUI.text(count.value ? (current.value ? selected.value + 1 : '–') : 0)}
                  {' / '}
                  {deskUI.text(count.value)}
                  {deskUI.text(results.value.limited ? '+' : '')}
                </span>
              ) : pageCount.value > 1 ? (
                <span>全文</span>
              ) : null}
            </label>
            <button
              aria-pressed={exact.value}
              title={'区分大小写'}
              className={'icon-btn'}
              onClick={($event: any) => {
                exact.value = !exact.value
              }}
            >
              <CaseSensitive size={16} />
            </button>
            <button
              disabled={!count.value}
              title={'上一个匹配项'}
              className={'icon-btn'}
              onClick={($event: any) => {
                step(-1)
              }}
            >
              <ChevronUp size={16} />
            </button>
            <button
              disabled={!count.value}
              title={'下一个匹配项'}
              className={'icon-btn'}
              onClick={($event: any) => {
                step(1)
              }}
            >
              <ChevronDown size={16} />
            </button>
            <button title={'关闭查找'} onClick={closeFind} className={'icon-btn'}>
              <X size={15} />
            </button>
          </div>
        ) : null}
        {pageCount.value > 1 ? (
          <div className="api-pages" role="group" aria-label="响应分页">
            <span aria-live="polite">
              {preview.value.json ? '格式化' : $input.response.binary ? 'Base64' : '原始'}
              {' · 第 '}{visible.value.line} 行{visible.value.continued ? '（续）' : ''}
            </span>
            <button
              title="响应自动换行"
              className="icon-btn"
              aria-pressed={wrap.value}
              onClick={() => {
                wrap.value = !wrap.value
                if (current.value) reveal()
              }}
            >
              <WrapText size={16} />
            </button>
            <button title="响应上一页" disabled={!page.value} className="icon-btn" onClick={() => jump(page.value - 1)}>
              <ChevronLeft size={16} />
            </button>
            <label>
              <input
                key={page.value}
                aria-label="响应页码"
                title="输入页码后按回车跳转"
                type="text"
                inputMode="numeric"
                maxLength={6}
                defaultValue={page.value + 1}
                onFocus={e => e.target.select()}
                onBlur={e => { e.target.value = String(page.value + 1) }}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    jump(Number(e.currentTarget.value) - 1)
                    e.currentTarget.value = String(page.value + 1)
                  }
                }}
              />
              / {pageCount.value}
            </label>
            <button title="响应下一页" disabled={page.value + 1 >= pageCount.value} className="icon-btn" onClick={() => jump(page.value + 1)}>
              <ChevronRight size={16} />
            </button>
          </div>
        ) : null}
        {$input.response.body ? (
          <div
            {...deskUI.attributeProps($input)}
            ref={deskUI.attach(viewport)}
            tabIndex={0}
            className={deskUI.classes('api-code mono', { 'api-wrap': wrap.value && pageCount.value > 1 })}
          >
            <ResponseLines
              page={visible.value}
              active={current.value ? selected.value : undefined}
              viewport={viewport}
            />
          </div>
        ) : null}
      </>
    )
  },
  () => ({ pretty: false }),
)
