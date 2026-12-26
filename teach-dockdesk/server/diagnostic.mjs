// Never ask the CLI to serialize an entire inspection object. In particular,
// health logs and bind paths must not cross the CLI-to-Node boundary.
const template = [
  '["status",{{json .Id}},{{json .State.Status}},{{json .State.ExitCode}},{{json .State.OOMKilled}},',
  '{{with index .State "Health"}}{{json .Status}},{{json .FailingStreak}}{{else}}"none",0{{end}},',
  '{{json .RestartCount}},{{json .HostConfig.RestartPolicy.Name}},{{json .HostConfig.RestartPolicy.MaximumRetryCount}}]\n',
  '{{range $port, $bindings := .NetworkSettings.Ports}}',
  '{{range $bindings}}["port",{{json $port}},{{json .HostPort}},',
  '{{if or (eq .HostIp "0.0.0.0") (eq .HostIp "::")}}"all"',
  '{{else if or (eq .HostIp "127.0.0.1") (eq .HostIp "::1")}}"loopback"',
  '{{else}}"specific"{{end}}]\n{{else}}["port",{{json $port}},"","internal"]\n{{end}}{{end}}',
  '{{range $name, $_ := .NetworkSettings.Networks}}["network",{{json $name}}]\n{{end}}',
  '{{range .Mounts}}["mount",{{json .Type}},{{if eq .Type "volume"}}{{json .Name}}{{else}}""{{end}},{{json .RW}}]\n{{end}}'
].join('')

function check(condition) {
  if (!condition) throw new Error('Unexpected container metadata')
}

function nameOf(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,254}$/.test(value) ? value : ''
}
const count = value => Number.isSafeInteger(value) && value >= 0
const portNumber = value => typeof value === 'string' && /^\d{1,5}$/.test(value) && +value > 0 && +value <= 65535

function parse(text, id) {
  const [first,...rest] = text.split(/\r?\n/).filter(Boolean)
  const [kind, actualId, state, code, oom, health, failures, restarts, policy, retries] = JSON.parse(first)
  check(kind === 'status' && actualId === id)
  check(['created','running','restarting','removing','paused','exited','dead'].includes(state))
  check(Number.isSafeInteger(code) && typeof oom === 'boolean')
  check(['none','starting','unhealthy','healthy'].includes(health))
  check(count(failures) && count(restarts) && count(retries))
  check(['','no','always','on-failure','unless-stopped'].includes(policy))
  const ports = [], networks = [], mounts = []
  for (const line of rest) {
    const [type,a,b,c] = JSON.parse(line)
    if (type==='port') {
      check(typeof a === 'string' && /^\d{1,5}\/(tcp|udp|sctp)$/.test(a) && portNumber(a.split('/')[0]))
      check(c==='internal' ? b==='' : ['all','loopback','specific'].includes(c) && portNumber(b))
      ports.push({target:a, published:b, scope:c})
    } else if (type==='network') {
      networks.push(nameOf(a))
    } else if (type==='mount') {
      check(typeof c === 'boolean')
      const mount = ['volume','bind','tmpfs','npipe','cluster','image'].includes(a) ? a : 'other'
      mounts.push({type:mount, name:mount==='volume' ? nameOf(b) : '', writable:c})
    } else check(false)
  }
  const exit = ['exited','restarting','dead'].includes(state) ? code : null
  return {id, state, exit, oom, health, failures, restarts, policy:policy || 'no', retries, ports, networks, mounts}
}

export async function inspect(run, id, signal) {
  const text = await run(['inspect','--type','container','--format',template,id],signal)
  try {
    return parse(text,id)
  } catch {
    throw Object.assign(new Error('诊断快照不完整或容器已变化，请刷新列表后重试。'),{status:502})
  }
}
