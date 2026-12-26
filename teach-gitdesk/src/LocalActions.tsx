import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { GitBranchPlus, GitCommitHorizontal, GitPullRequest, Loader2, X } from 'lucide-react'
import { api, notify } from '../../packages/shared/client'
import './LocalActions.css'

type Props = {
  repo: string
  head: string
  branch: string
  disabled: boolean
  refresh: () => Promise<boolean>
}
type Plan = { token: string; author: string; email: string; patch: string }

export default function LocalActions(props: Props) {
  const [open, show] = useState(false)
  return (
    <>
      <button
        type="button"
        className="btn git-local-open"
        title="本地操作"
        aria-label="本地操作"
        disabled={props.disabled}
        onClick={() => show(true)}
      >
        <GitPullRequest size={15} />
        <span>本地操作</span>
      </button>
      {open && createPortal(<LocalDialog {...props} close={() => show(false)} />, document.body)}
    </>
  )
}

function LocalDialog({ repo, head, branch, refresh, close }: Props & { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const task = useRef<AbortController>(null)
  const [operation, pick] = useState<'commit' | 'branch'>('commit')
  const [title, rename] = useState('')
  const [name, setName] = useState('')
  const [plan, preview] = useState<Plan>(null)
  const [busy, pending] = useState(false)
  const [error, fail] = useState('')
  const commit = operation === 'commit'
  const value = (commit ? title : name).trim()
  const label = commit ? '提交已暂存变更' : '创建本地分支'
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => {
      task.current?.abort()
      el.close()
    }
  }, [])
  function edit() {
    preview(null)
    fail('')
  }
  async function submit() {
    if (!value || task.current) return
    const controller = new AbortController()
    task.current = controller
    const { signal } = controller
    pending(true)
    fail('')
    try {
      const body = { repo, head, branch, operation, value }
      if (!plan) {
        const checked = await api<Plan>('/api/git/prepare-local', body, { signal })
        if (!signal.aborted) preview(checked)
        return
      }
      const result = await api<{ head: string; branch: string }>(
        '/api/git/apply-local',
        { ...body, confirm: true, token: plan.token },
        { signal },
      )
      if (signal.aborted) return
      close()
      const loaded = await refresh()
      if (loaded)
        notify(commit ? '已提交到本地 · ' + result.head.slice(0, 8) : '已新建本地分支 ' + result.branch)
      else notify('操作已完成，仓库刷新失败，请手动核对。', 'info')
    } catch (e) {
      if (signal.aborted) return
      preview(null)
      fail(e.message + (plan ? ' 请先刷新并核对实际状态。' : ''))
    } finally {
      task.current = null
      if (!signal.aborted) pending(false)
    }
  }
  return (
    <dialog
      ref={ref}
      className="modal git-local"
      aria-labelledby="git-local-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <header>
        <GitPullRequest size={19} color="var(--accent)" />
        <h2 id="git-local-title">{plan ? '确认' + label : '本地操作'}</h2>
        <button type="button" aria-label="关闭本地操作" className="icon-btn" onClick={close} disabled={busy}>
          <X size={17} />
        </button>
      </header>
      <div className="git-local-source">
        <b>{branch}</b>
        <code>{head?.slice(0, 12) || '尚无提交'}</code>
        <small>{repo}</small>
      </div>
      {!plan && (
        <div className="git-local-choices">
          <button
            type="button"
            disabled={busy}
            aria-pressed={commit}
            onClick={() => {
              edit()
              pick('commit')
            }}
          >
            <GitCommitHorizontal size={16} />
            本地提交
          </button>
          <button
            type="button"
            disabled={busy}
            aria-pressed={!commit}
            onClick={() => {
              edit()
              pick('branch')
            }}
          >
            <GitBranchPlus size={16} />
            新建分支
          </button>
        </div>
      )}
      <label>
        {commit ? '提交标题' : '新分支名'}
        <input
          className="input"
          value={plan ? value : commit ? title : name}
          autoComplete="off"
          maxLength={commit ? 160 : 128}
          readOnly={busy || !!plan}
          placeholder={commit ? '简述这次修改' : '例如 feature/order-search'}
          onChange={(e) => {
            ;(commit ? rename : setName)(e.target.value)
            fail('')
          }}
        />
      </label>
      {plan && commit && (
        <>
          <p>
            提交者 · {plan.author} &lt;{plan.email}&gt;
          </p>
          <pre tabIndex={0} aria-label="全部已暂存变更">
            {plan.patch}
          </pre>
        </>
      )}
      <p>
        {commit
          ? '将全部已暂存的修改提交到当前本地分支。保留未暂存内容，不运行仓库钩子，不推送。'
          : '从当前分支最新提交创建本地分支，保持当前分支和工作区不变。'}
        {plan ? ' 确认在 90 秒内有效。' : ''}
      </p>
      {!head && <p role="alert">请先在终端完成首次提交。</p>}
      {error && <p role="alert">{error}</p>}
      <footer>
        <button type="button" className="btn" disabled={busy} onClick={plan ? edit : close}>
          {plan ? '返回修改' : '取消'}
        </button>
        <button type="button" className="btn primary" disabled={busy || !head || !value} onClick={submit}>
          {busy && <Loader2 size={14} />}
          {busy
            ? '处理中…'
            : plan
              ? commit
                ? '确认本地提交'
                : '确认新建分支'
              : commit
                ? '预览提交'
                : '预览分支'}
        </button>
      </footer>
    </dialog>
  )
}
