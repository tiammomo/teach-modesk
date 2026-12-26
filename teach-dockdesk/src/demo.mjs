import { actionsFor, verbs } from './docker.mjs'

const examples = [
  ['93bfa6b7d831','orders-api','moyuan/orders-api:1.8.2','8080:8080','226 MB','api','moyuan-store'],
  ['ad21c56e29ac','store-web','nginx:1.27-alpine','8088:80','47 MB','web','moyuan-store'],
  ['85e4512c75af','orders-db','postgres:16-alpine','5432:5432','276 MB','db','moyuan-store'],
  ['46c90bdcfae7','orders-cache','redis:7.4-alpine','6379:6379','41 MB','cache','moyuan-store'],
  ['9f03be8c6772','notify-worker','moyuan/worker:1.4.0','','193 MB','worker','moyuan-store'],
  ['cf50ee9256f7','metrics','prom/prometheus:v3.0.1','9090:9090','302 MB','metrics','observability'],
  ['8b344f45265f','dashboard','grafana/grafana:11.4.0','3000:3000','468 MB','grafana','observability']
]

const sampleLines = {
  api: [
    'INFO  server listening on :8080',
    'INFO  postgres pool ready · max_connections=20',
    'INFO  GET /healthz 200 · 2 ms',
    'INFO  GET /v1/orders/MO20261208108 200 · 12 ms',
    'WARN  GET /v1/orders/unknown 404 · 3 ms',
    'INFO  GET /v1/orders?status=shipping 200 · 7 ms',
    'WARN  notification queue lag · pending=8',
    'ERROR notify-worker offline · delivery deferred · retry in 30s'
  ],
  web: ['INFO  nginx ready on :80', 'INFO  GET /orders 200', 'INFO  GET /api/orders 200'],
  db: ['INFO  accepting connections on :5432','INFO  checkpoint complete · 8 buffers written'],
  cache: ['INFO  ready to accept TCP connections','INFO  snapshot saved'],
  worker: ['INFO  reading delivery queue', 'ERROR smtp service unavailable · retries exhausted', 'ERROR process exited with code 1'],
  metrics: ['INFO  loading scrape targets', 'INFO  TSDB ready'],
  grafana: ['INFO  migrations complete','INFO  dashboard service ready on :3000']
}

export function demo() {
  const now = Date.now()
  const containers = examples.map(([id, name, image, ports, , service, project], i) => ({
    id, name, image, ports, service, project, state:service === 'worker' ? 'exited' : 'running',
    exit:service==='worker' ? 1 : null, restarts:service==='worker' ? 3 : 0,
    status:service === 'worker' ? 'Exited (1) 2 minutes ago' : 'Up ' + (i < 2 ? '3 hours' : '2 days'),
    lines: sampleLines[service].map((line, n) =>
      new Date(now - (service === 'worker' ? 120000 : 0) - (sampleLines[service].length - n)*6000).toISOString()+' '+line)
  }))
  const images = examples.map(([id,,image,,size], i) => {
    const [repository, tag] = image.split(':')
    return { id:'sha256:'+id.split('').reverse().join(''), repository, tag, size, age:(i+2)+' days ago' }
  })
  const networks = [
    { id:'e1d2b5398ca4', name:'moyuan-store_default', driver:'bridge', scope:'local', project:'moyuan-store' },
    { id:'3814757f0ae2', name:'observability_default', driver:'bridge', scope:'local', project:'observability' },
    { id:'5162299f9c10', name:'bridge', driver:'bridge', scope:'local', project:'' },
    { id:'3f6f32ac84dc', name:'host', driver:'host', scope:'local', project:'' }
  ]
  const volumes = [
    { name:'moyuan-store_orders-data', driver:'local', scope:'local', project:'moyuan-store' },
    { name:'moyuan-store_cache', driver:'local', scope:'local', project:'moyuan-store' },
    { name:'observability_metrics-data', driver:'local', scope:'local', project:'observability' }
  ]
  return { containers, images, networks, volumes, control:true, host:'本地演示' }
}
export function simulate(container, action) {
  if (!container.lines || !actionsFor(container.state).includes(action)) return
  const stopped = action === 'stop'
  container.state = stopped ? 'exited' : 'running'
  container.exit = stopped ? 0 : null
  if (!stopped) container.restarts = 0
  container.status = stopped ? 'Exited (0) · 演示' : 'Up · 演示'
  container.lines.push(new Date().toISOString()+' INFO  '+container.name+' 已'+verbs[action]+' · 本地演示')
  if (!stopped && container.service === 'worker') {
    container.lines.push(new Date().toISOString()+' INFO  delivery queue drained · pending=0')
  }
}

export function demoHeartbeat(c, containers) {
  if (!c.lines || c.state !== 'running') return
  let text = 'INFO  '+c.name+' · heartbeat ok'
  if (c.service === 'api') {
    const online = containers.some(i=>i.service==='worker' && i.state==='running')
    text = online ? 'INFO  delivery queue healthy · pending=0' : 'WARN  notify-worker offline · retry pending'
  }
  c.lines.push(new Date().toISOString()+' '+text)
  if (c.lines.length > 500) c.lines.splice(0, c.lines.length - 500)
}

export function demoDiagnostic(c) {
  const running = c.state==='running'
  const worker = c.service==='worker'
  const volumes = { db:'moyuan-store_orders-data', cache:'moyuan-store_cache', metrics:'observability_metrics-data' }
  const mounts = []
  if (volumes[c.service]) mounts.push({type:'volume', name:volumes[c.service], writable:true})
  if (c.service==='web' || c.service==='api') mounts.push({type:'bind',name:'',writable:false})
  const [published, target] = c.ports.split(':')
  return {
    id:c.id, state:c.state, exit:running ? null : c.exit, oom:false,
    health:worker ? 'none' : !running ? 'none' : c.service==='metrics' ? 'unhealthy' : 'healthy',
    failures:running && c.service==='metrics' ? 3 : 0,
    restarts:c.restarts, policy:worker ? 'on-failure' : 'unless-stopped', retries:worker ? 3 : 0,
    ports:running && target ? [{target:target+'/tcp',published,scope:c.service==='web'?'all':'loopback'}] : [],
    networks:[c.project+'_default'], mounts
  }
}
