import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import { ChevronDown, ChevronUp, CaseSensitive, Search, X } from 'lucide-react'
import { formatJSON } from './api-model.mjs'

export default deskUI.view(
  'api-Code',
  ($input, $send) => {
    const props = $input

    // Render tokens as React text nodes. Keep raw number literals intact for large IDs.
    function tokenize(line) {
      const parts = []
      const re = /"(?:[^"\\]|\\.)*"(?=:)|"(?:[^"\\]|\\.)*"|true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g
      let pos = 0
      for (const hit of line.matchAll(re)) {
        const t = hit[0]
        const end = hit.index + t.length
        const kind = t.startsWith('"') ? (line[end] === ':' ? 'key' : 'str') : 'literal'
        if (hit.index > pos)
          parts.push({
            text: line.slice(pos, hit.index),
          })
        parts.push({
          text: t,
          kind,
        })
        pos = end
      }
      parts.push({
        text: line.slice(pos),
      })
      return parts
    }
    const preview = deskUI.derive(() => {
      const raw = props.response.body
      let text = raw.slice(0, 120000)
      let json = false
      if (props.pretty && raw.length === text.length && !props.response.binary) {
        try {
          text = formatJSON(raw)
          json = true
        } catch {
          /* Display plain text for non-JSON payloads. */
        }
      }
      const lines = text.slice(0, 120000).split('\n', 801)
      const clipped = lines.length > 800 || raw.length > 120000 || text.length > 120000
      return {
        clipped,
        lines: lines.slice(0, 800).map((line) =>
          json
            ? tokenize(line)
            : [
                {
                  text: line,
                },
              ],
        ),
      }
    })
    const finding = deskUI.cell(false)
    const term = deskUI.cell('')
    const exact = deskUI.cell(false)
    const selected = deskUI.cell(0)
    const input = deskUI.cell()
    const viewport = deskUI.cell()
    const maxMatches = 1000
    const results = deskUI.derive(() => {
      const { lines } = preview.value
      if (!finding.value || !term.value)
        return {
          count: 0,
          lines,
        }
      const escaped = term.value.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&')
      const regexp = new RegExp(escaped, exact.value ? 'gu' : 'giu')
      let count = 0
      let limited = false
      const output = lines.map((parts) => {
        if (limited) return parts
        const text = parts.map((p) => p.text).join('')
        const hits = []
        for (const match of text.matchAll(regexp)) {
          if (count >= maxMatches) {
            limited = true
            break
          }
          hits.push({
            start: match.index,
            end: match.index + match[0].length,
            id: count++,
          })
        }
        if (!hits.length) return parts
        // Split syntax tokens at hit boundaries so a phrase can span JSON keys,
        // punctuation and values without stripping highlighting or injecting HTML.
        const spans = []
        let index = 0
        let offset = 0
        for (const part of parts) {
          const end = offset + part.text.length
          while (offset < end) {
            const hit = hits[index]
            const inside = hit && offset >= hit.start
            const stop = hit ? Math.min(end, inside ? hit.end : hit.start) : end
            spans.push({
              text: text.slice(offset, stop),
              kind: part.kind,
              hit: inside ? hit.id : undefined,
            })
            offset = stop
            if (hit && offset === hit.end) index++
          }
        }
        return spans
      })
      return {
        count,
        limited,
        lines: output,
      }
    })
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
    function step(delta) {
      const n = results.value.count
      if (n) {
        selected.value = (selected.value + n + delta) % n
        reveal()
      }
    }
    deskUI.track(results, () => {
      selected.value = 0
      reveal()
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
                <span aria-live={'polite'}>
                  {deskUI.text(results.value.count ? selected.value + 1 : 0)}
                  {' / '}
                  {deskUI.text(results.value.count)}
                  {deskUI.text(results.value.limited ? '+' : '')}
                </span>
              ) : preview.value.clipped ? (
                <span>{'仅预览区'}</span>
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
              disabled={!results.value.count}
              title={'上一个匹配项'}
              className={'icon-btn'}
              onClick={($event: any) => {
                step(-1)
              }}
            >
              <ChevronUp size={16} />
            </button>
            <button
              disabled={!results.value.count}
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
        {$input.response.body ? (
          <div
            {...deskUI.attributeProps($input)}
            ref={deskUI.attach(viewport)}
            tabIndex={0}
            className={'api-code mono'}
          >
            {preview.value.clipped ? (
              <div className={'api-note'}>{'仅预览部分内容，可下载完整响应。'}</div>
            ) : null}
            {deskUI.entries(results.value.lines).map(([line, i], $index0) => (
              <div key={i} className={'code-line'}>
                <span aria-hidden={'true'} className={'code-no'}>
                  {deskUI.text(i + 1)}
                </span>
                {deskUI.entries(line).map(([part, k], $index1) => (
                  <React.Fragment key={k}>
                    {part.hit !== undefined ? (
                      <mark
                        className={deskUI.classes({
                          current: selected.value === part.hit,
                        })}
                      >
                        {deskUI.text(part.text)}
                      </mark>
                    ) : (
                      <span className={deskUI.classes(part.kind)}>{deskUI.text(part.text)}</span>
                    )}
                  </React.Fragment>
                ))}
              </div>
            ))}
          </div>
        ) : null}
      </>
    )
  },
  () => ({ pretty: false }),
)
