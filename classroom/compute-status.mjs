const engines = new Set(['gpu', 'train', 'vector', 'orbit', 'llm', 'video'])
const devices = new Set(['cpu', 'cuda'])
const states = new Set(['done', 'cancelled', 'error'])
const valid = (task) => engines.has(task?.id) && devices.has(task.device)
const positive = (ms) => Number.isSafeInteger(ms) && ms >= 0
const version = (text) => (typeof text === 'string' && /^[0-9.]{1,30}$/.test(text) ? text : '')

// Explicit projection keeps report downloads independent of device identifiers,
// job tokens, prompts, input files and any future additions to the status API.
export function computeSnapshot(data) {
  const history = []
  for (const task of Array.isArray(data?.history) ? data.history.slice(0, 20) : []) {
    if (
      !valid(task) ||
      !states.has(task.state) ||
      ![task.ms, task.waitMs, task.at].every(positive) ||
      task.at > 8640000000000000
    )
      continue
    const { id, device, at, state, ms, waitMs } = task
    history.push({ id, device, at, state, ms, waitMs })
  }
  const cpu = data?.cpu
  const ram =
    positive(cpu?.free) && positive(cpu?.total) && cpu.total > 0 && cpu.free <= cpu.total
      ? { free: cpu.free, total: cpu.total }
      : null
  const active = valid(data?.active) ? { id: data.active.id, device: data.active.device } : null
  return {
    ready: data?.ready === true,
    cuda: data?.cuda === true,
    python: version(data?.python),
    numpy: version(data?.numpy),
    threads: positive(cpu?.threads) && cpu.threads ? cpu.threads : null,
    ram,
    active,
    waiting: positive(data?.waiting) ? data.waiting : 0,
    history,
  }
}

export function duration(ms) {
  return ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(2) + ' s'
}
