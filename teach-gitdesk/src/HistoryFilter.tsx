import * as React from 'react'
import { ListFilter, X } from 'lucide-react'
import { emptyFilters, filterCommits, invalidRange } from './history.mjs'

const kinds = { merge: '仅合并提交', single: '排除合并提交' }
const references = { heads: '本地分支尖端', remotes: '远程跟踪分支尖端', tags: '带标签的提交' }

export function describeFilters(filters) {
  const dates =
    filters.from || filters.until ? (filters.from || '不限') + ' 至 ' + (filters.until || '不限') : ''
  return [filters.author, kinds[filters.kind], references[filters.ref], dates].filter(Boolean).join(' · ')
}

export default function HistoryFilter({ filters, query, commits, refs, more, onApply }) {
  const dialog = React.useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = React.useState<Record<keyof typeof emptyFilters, string>>(emptyFilters)
  const count = Object.values(filters).filter(Boolean).length
  const authors = [...new Set<string>(commits.map((c) => c.author).filter(Boolean))]
  if (filters.author && !authors.includes(filters.author)) authors.push(filters.author)
  const hits = filterCommits(commits, refs, query, draft)
  const invalid = invalidRange(draft)
  return (
    <>
      <button
        type="button"
        className={'btn sm history-tool' + (count ? ' applied' : '')}
        aria-label="筛选提交"
        title="按作者、类型、引用或日期筛选提交"
        aria-haspopup="dialog"
        onClick={() => {
          setDraft(filters)
          dialog.current.showModal()
        }}
      >
        <ListFilter size={15} />
        <span>筛选</span>
        {count > 0 && <b>{count}</b>}
      </button>
      <dialog ref={dialog} className="modal history-filter" aria-labelledby="filter-title">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (invalid) return
            dialog.current.close()
            onApply(draft)
          }}
        >
          <header>
            <h2 id="filter-title">筛选提交</h2>
            <button
              type="button"
              className="icon-btn"
              aria-label="关闭筛选"
              onClick={() => dialog.current.close()}
            >
              <X size={17} />
            </button>
          </header>
          <p>条件同时生效，日期按提交记录中的作者时区计算，包含起止两天。</p>
          <div className="history-fields">
            <label className="history-author">
              作者
              <select
                className="input"
                value={draft.author}
                onChange={(e) => setDraft({ ...draft, author: e.target.value })}
              >
                <option value="">全部作者</option>
                {authors.map((author) => (
                  <option key={author} value={author}>
                    {author}
                  </option>
                ))}
              </select>
            </label>
            <label>
              提交类型
              <select
                className="input"
                value={draft.kind}
                onChange={(e) => setDraft({ ...draft, kind: e.target.value })}
              >
                <option value="">全部类型</option>
                {Object.entries(kinds).map(([key, title]) => (
                  <option key={key} value={key}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              引用标记
              <select
                className="input"
                value={draft.ref}
                onChange={(e) => setDraft({ ...draft, ref: e.target.value })}
              >
                <option value="">不限引用</option>
                {Object.entries(references).map(([key, title]) => (
                  <option key={key} value={key}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              起始日期
              <input
                type="date"
                className="input"
                max="9999-12-31"
                value={draft.from}
                onChange={(e) => setDraft({ ...draft, from: e.target.value })}
              />
            </label>
            <label>
              结束日期
              <input
                type="date"
                className="input"
                max="9999-12-31"
                value={draft.until}
                onChange={(e) => setDraft({ ...draft, until: e.target.value })}
              />
            </label>
          </div>
          {invalid ? (
            <p role="alert">结束日期不能早于起始日期。</p>
          ) : (
            <p role="status">
              已加载 {commits.length} 条{query.trim() ? '，结合搜索' : ''}，匹配 <b>{hits.length}</b> 条
              {more && '。还有更早的提交未加载。'}
            </p>
          )}
          <footer>
            <button type="button" className="btn ghost" onClick={() => setDraft(emptyFilters)}>
              重置条件
            </button>
            <span className="spacer" />
            <button type="button" className="btn" onClick={() => dialog.current.close()}>
              取消
            </button>
            <button className="btn primary" disabled={invalid}>
              应用筛选
            </button>
          </footer>
        </form>
      </dialog>
    </>
  )
}
