// Stable local origins keep saved data accessible after restart. The host and
// the entire per-tool port allowlist are shared by the browser and Node.
export const endpoints = Object.freeze({
  api:4311, data:4312, shell:4313, lan:4314, git:4315, dock:4316, dev:4317
})
export const offsets = Object.freeze([0, 30000, 40000, 50000])
export function validPort(id, port) {
  return Object.hasOwn(endpoints, id) && Number.isInteger(port) && offsets.includes(port - endpoints[id])
}
