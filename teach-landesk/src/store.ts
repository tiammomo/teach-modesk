import { makeAutoObservable, observableRef, runInAction } from 'mobx'
import { label, nowSeconds, pref, setPref } from './format'
import type { Device, Host, Snapshot, Reading, Preview, Client, Dialog, Tab, SortBy, Rate } from './types'

export const pageSize = 12
export type Props = { desk: Desk }
export class Desk {
  data: Snapshot = { checked: 0, network: {}, devices: [] }
  ready = false
  tab: Tab
  stopped = false
  error = ''
  toast = ''
  modal: Dialog | null = null
  formError = ''
  busy = false
  dark = pref('theme') === 'dark'
  tight = pref('density') === 'tight'
  slim = pref('nav') === 'slim'
  drawer = false
  revision = 0
  generation = 0
  siteVersion = 0
  trialVersion = 0
  selected = new Set<string>()
  filter = 'all'
  query = ''
  group = ''
  connection = ''
  sort: SortBy = 'normal'
  desc = false
  page = 0
  receivingUntil = 0
  approved = false
  receiverBusy = false
  lastReceived = 0
  pollID = 0
  receiverTimeout = 0
  toastTimeout = 0
  constructor(readonly host: Host) {
    this.tab = host.initial
    makeAutoObservable(
      this,
      {
        host: false,
        data: observableRef,
        modal: observableRef,
        pollID: false,
        toastTimeout: false,
        receiverTimeout: false,
      },
      { autoBind: true },
    )
  }
  get demo() {
    return this.host.demo
  }
  get read() {
    return !!this.data.access?.readOnly
  }
  get devices() {
    return this.data.devices
  }
  get pending() {
    return this.devices.filter((d) => !d.known).length
  }
  get groups() {
    return Array.from(new Set(this.devices.map((d) => d.group || '未分组'))).sort()
  }
  get inventory() {
    const q = this.query.trim().toLowerCase()
    const value = (d: Device) =>
      ({
        normal: d.status === 'self' ? 0 : d.known ? 2 : 1,
        name: label(d),
        ip: d.ip,
        owner: d.owner,
        group: d.group,
        status: this.onlineKind(d),
        last: d.last,
        rate: this.mux(d, 'downMbps') ?? -1,
      })[this.sort]
    return this.devices
      .filter(
        (d) =>
          (this.filter === 'all' || (this.filter === 'known') === d.known) &&
          (!this.group || this.group === (d.group || '未分组')) &&
          (!this.connection || this.onlineKind(d) === this.connection) &&
          [label(d), d.group, d.mac, d.ip, d.owner, d.note, this.client(d)?.node]
            .join(' ')
            .toLowerCase()
            .includes(q),
      )
      .sort((a, b) => {
        const x = value(a),
          y = value(b)
        const diff =
          typeof x === 'number'
            ? x - Number(y)
            : String(x || '').localeCompare(String(y || ''), 'zh-CN', { numeric: true })
        return (
          diff * (this.desc ? -1 : 1) ||
          b.first - a.first ||
          (a.ip || '').localeCompare(b.ip || '', 'en', { numeric: true })
        )
      })
  }
  client(d: Device) {
    return this.data.router?.clients?.[d.mac]
  }
  active(c?: Pick<Client, 'at'>) {
    return !!c && !this.data.problem && !this.read && nowSeconds() - c.at <= 90 && c.at <= nowSeconds() + 2
  }
  reported(c: Client) {
    if (!this.active(c)) return '历史快照'
    return c.online === true ? '在线' : c.online === false ? '离线' : '状态未知'
  }
  mux(d: Device, key: Rate) {
    const c = this.client(d)
    return c && this.active(c) && c.online !== false && Number.isFinite(c[key]) ? c[key] : null
  }
  onlineKind(d: Device) {
    const c = this.client(d)
    return !this.active(c) || typeof c?.online !== 'boolean' ? 'unknown' : c.online ? 'online' : 'offline'
  }
  node(d: Device) {
    return this.client(d)?.node || (d.status === 'self' ? '本机接口' : '未报告节点')
  }
  get nodes() {
    return [...new Set(this.devices.map(this.node))].sort((x, y) => x.localeCompare(y, 'zh-CN'))
  }
  selection(rows: Device[], checked: boolean) {
    if (this.read) return
    for (const d of rows) {
      if (!checked) this.selected.delete(d.mac)
      else if (this.selected.size < 512) this.selected.add(d.mac)
      else {
        this.notice('单次最多选择 512 台设备')
        break
      }
    }
  }
  clearSelection() {
    this.selected.clear()
  }
  resetFilters() {
    this.clearSelection()
    this.page = 0
    this.sort = 'normal'
    this.desc = false
    this.filter = 'all'
    this.query = this.group = this.connection = ''
  }
  changeSort(by: SortBy) {
    this.desc = this.sort === by ? !this.desc : by === 'last'
    this.sort = by
    this.page = 0
  }
  changeFilter(key: 'filter' | 'query' | 'group' | 'connection', value: string) {
    this[key] = value
    this.page = 0
  }
  setPage(p: number) {
    this.page = p
  }
  toggleTheme() {
    this.dark = !this.dark
    setPref('theme', this.dark ? 'dark' : 'light')
  }
  setDensity(tight: boolean) {
    this.tight = tight
    setPref('density', tight ? 'tight' : 'regular')
  }
  toggleNav() {
    if (matchMedia('(max-width: 900px)').matches) this.drawer = !this.drawer
    else {
      this.slim = !this.slim
      setPref('nav', this.slim ? 'slim' : 'full')
    }
  }
  closeNav() {
    this.drawer = false
  }
  navigate(tab: Tab) {
    this.closeNav()
    this.close()
    if (this.tab !== tab) {
      this.tab = tab
      if (tab === 'quality') this.trialVersion++
      window.scrollTo(0, 0)
    }
  }
  showDevices(filter: string) {
    this.resetFilters()
    this.filter = filter
    this.navigate('devices')
  }
  show(modal: Dialog) {
    this.modal = modal
    this.formError = ''
    this.busy = false
  }
  edit(device: Device) {
    this.show({ id: 'edit', device })
  }
  close() {
    this.modal = null
    this.formError = ''
    this.busy = false
  }
  clearError() {
    this.formError = ''
  }
  stopReceiving() {
    this.endReceiving()
    this.close()
    this.notice('已停止接收')
  }
  notice(text: string) {
    clearTimeout(this.toastTimeout)
    this.toast = text
    this.toastTimeout = window.setTimeout(
      () =>
        runInAction(() => {
          this.toast = ''
        }),
      4000,
    )
  }
  api<T = unknown>(path: string, body: object = {}): Promise<T> {
    return this.host.request(path, body, this.data.access?.site || '') as Promise<T>
  }
  async run(task: () => Promise<void>) {
    const opened = this.modal
    if (opened && this.busy) return
    if (opened) {
      this.busy = true
      this.formError = ''
    }
    try {
      await task()
    } catch (err) {
      const message = err instanceof Error ? err.message : '操作未完成'
      runInAction(() => {
        if (opened && this.modal === opened) this.formError = message
        else this.notice(message)
      })
    } finally {
      runInAction(() => {
        if (this.modal === opened) this.busy = false
      })
    }
  }
  async sync(force = false) {
    const revision = ++this.revision
    clearTimeout(this.pollID)
    try {
      const next = await this.api<Snapshot>(force && !this.read ? 'refresh' : 'state')
      if (revision !== this.revision || this.stopped) return
      this.applySnapshot(next, force)
    } catch {
      if (!this.stopped && revision === this.revision)
        runInAction(() => {
          this.error = this.demo
            ? '演示模块加载失败，请重新打开完整的演示目录。'
            : '无法同步，请检查本地 LanDesk 服务并刷新页面。'
        })
    } finally {
      if (revision === this.revision && !this.stopped)
        this.pollID = window.setTimeout(() => this.sync(), this.data.testing ? 1000 : 5000)
    }
  }
  applySnapshot(next: Snapshot, force: boolean) {
    const prev = this.data
    const switched =
      this.ready &&
      (prev.access?.site !== next.access?.site || !!prev.access?.readOnly !== !!next.access?.readOnly)
    if (switched) {
      this.endReceiving()
      this.resetFilters()
      this.close()
      this.siteVersion++
      this.notice('已切换网络工作区')
    }
    if (prev.testing && !next.testing) this.trialVersion++
    this.error = ''
    this.data = next
    const valid = new Set(next.devices.map((d) => d.mac))
    for (const k of this.selected) if (!valid.has(k)) this.selected.delete(k)
    if (this.group && !this.groups.includes(this.group)) this.group = ''
    if (this.page && this.page * pageSize >= this.inventory.length) this.page = 0
    if (next.problem && this.receivingUntil) this.endReceiving()
    if (this.ready && !switched) {
      const latest = next.events?.[0]
      if (latest?.kind === 'alert' && latest.at !== prev.events?.[0]?.at) this.notice(latest.text)
      const known = new Set(prev.devices.map((d) => d.mac))
      const added = next.devices.filter((d) => !d.known && !known.has(d.mac)).length
      if (added) this.notice(`新发现 ${added} 台待确认设备，已在事件记录中登记`)
      else if (prev.testing && !next.testing) this.notice('诊断完成，已保存本次结果')
      else if (force) this.notice('设备记录已刷新')
    }
    this.ready = true
  }
  command(command: 'test' | 'discover' | 'reset' | 'quit' | 'load' | 'disconnect', body = {}) {
    return this.run(async () => {
      if (!this.demo && ['discover', 'reset', 'load', 'disconnect'].includes(command)) return
      if (command === 'quit') {
        if (this.demo) return
        this.endReceiving()
        await this.api(command)
        this.close()
        this.stop()
        return
      }
      if (this.read) return
      if (command === 'test') this.navigate('quality')
      await this.api(command, body)
      if (command === 'discover' || command === 'reset') {
        this.resetFilters()
        this.navigate('devices')
        if (command === 'reset')
          runInAction(() => {
            this.siteVersion++
          })
      }
      await this.sync()
      if (command === 'reset') this.notice('已重置离线示例')
      if (command === 'load') this.notice('已模拟持续上传，请在诊断助手查询带宽。')
      if (command === 'disconnect') this.notice('已更新模拟连接状态')
    })
  }
  stop() {
    this.stopped = true
    this.revision++
    clearTimeout(this.pollID)
    clearTimeout(this.toastTimeout)
    if (this.receivingUntil) this.endReceiving()
  }
  endReceiving() {
    clearTimeout(this.receiverTimeout)
    this.receivingUntil = 0
    this.approved = false
    this.generation++
    this.lastReceived = 0
    if (!this.demo) window.postMessage({ type: 'landesk:receiver:v1', ready: false }, location.origin)
  }
  listenRouter() {
    if (this.demo || this.read || this.data.problem) return
    this.endReceiving()
    this.receivingUntil = Date.now() + 30 * 60 * 1000
    window.postMessage({ type: 'landesk:receiver:v1', ready: true }, location.origin)
    this.receiverTimeout = window.setTimeout(
      () => {
        this.endReceiving()
        this.notice('接收时间已到，请重新开启')
      },
      30 * 60 * 1000,
    )
    this.close()
    this.notice('已允许接收 30 分钟，请在同一浏览器打开小米终端列表并点击扩展')
  }
  async preview(input: Reading) {
    if (this.demo || this.read || this.data.problem) return
    const generation = this.generation
    const opened = this.modal
    const preview = await this.api<Preview>('router/preview', input)
    if (this.stopped || this.modal !== opened || generation !== this.generation) return
    this.show({ id: 'preview', input, generation, preview })
  }
  async commit(preview: Extract<Dialog, { id: 'preview' }>, keep: boolean) {
    const { input, generation } = preview
    if (
      this.demo ||
      this.read ||
      this.data.problem ||
      generation !== this.generation ||
      (input.source === 'browser' && Date.now() >= this.receivingUntil)
    )
      throw Error('本次接收已过期')
    await this.api('router/sync', input)
    if (generation !== this.generation) return
    if (input.source === 'browser') {
      if (keep)
        runInAction(() => {
          this.approved = true
        })
      else this.endReceiving()
    }
    if (this.modal === preview) this.close()
    await this.sync()
    this.notice(`已同步 ${preview.preview.total} 台，新增 ${preview.preview.added} 台`)
  }
  async onSnapshot(e: MessageEvent) {
    if (e.source !== window || e.origin !== location.origin || e.data?.type !== 'landesk:router:v1') return
    if (
      !this.ready ||
      this.demo ||
      this.read ||
      this.data.problem ||
      this.stopped ||
      Date.now() >= this.receivingUntil ||
      this.receiverBusy ||
      Date.now() - this.lastReceived < 3000 ||
      (!this.approved && this.modal)
    )
      return
    if (!Array.isArray(e.data.rows) || !e.data.rows.length || e.data.rows.length > 512) return
    const input: Reading = { source: 'browser', rows: e.data.rows }
    this.receiverBusy = true
    this.lastReceived = Date.now()
    try {
      if (this.approved) {
        await this.api('router/sync', input)
        await this.sync()
      } else await this.preview(input)
    } catch (e) {
      this.notice(e instanceof Error ? e.message : '接收失败')
      this.endReceiving()
    } finally {
      runInAction(() => {
        this.receiverBusy = false
      })
    }
  }
}
