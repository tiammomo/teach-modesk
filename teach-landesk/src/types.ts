import type { paths } from './format'
export type Tab = keyof typeof paths
export interface Device {
  mac: string
  name?: string
  ip: string
  first: number
  last: number
  owner?: string
  group?: string
  note?: string
  known: boolean
  imported?: number
  status: 'self' | 'stale' | 'reachable' | 'record'
}
export type Rate = 'downMbps' | 'upMbps'
export interface Sample {
  at: number
  downMbps?: number | null
  upMbps?: number | null
}
export interface Client extends Sample {
  node?: string
  online?: boolean | null
  link?: string
  samples?: Sample[]
}
export interface Point {
  at: number
  down: number
  up: number
}
export interface Result {
  target: string
  sent: number
  received: number
  avg: number
  max: number
  error?: string
  samples?: number[]
}
export interface Trial {
  at: number
  results: Result[]
}
export interface Entry {
  at: number
  kind: string
  text: string
}
export interface Snapshot {
  version?: string
  platform?: string
  checked: number
  problem?: string
  storage?: string
  testing?: boolean
  network: {
    name?: string
    linkMbps?: number
    gateway?: string
    tunnel?: string
    adapter?: string
    ip?: string
    errors?: number
    discards?: number
  }
  access?: { site: string; sites?: { name: string; count: number; pending: number }[]; readOnly?: boolean }
  router?: { clients?: Record<string, Client>; count: number; last: number }
  devices: Device[]
  events?: Entry[]
  points?: Point[]
  tests?: Trial[]
}
export interface Answer {
  title: string
  answer: string
  macs: string[]
  evidence: string[]
  suggestions: string[]
}
export interface Reading {
  source: 'browser' | 'manual'
  rows: unknown[]
}
export interface Preview {
  total: number
  added: number
  rows: (Pick<Device, 'name' | 'ip' | 'mac'> & Client)[]
}
export interface Host {
  demo: boolean
  initial: Tab
  request(path: string, body: object, site: string): Promise<unknown>
  ask(data: Snapshot, question: string): Answer
}
export type Dialog =
  | { id: 'edit' | 'remove'; device: Device }
  | { id: 'preview'; input: Reading; generation: number; preview: Preview }
  | { id: 'spot' | 'settings' | 'help' | 'bulk' | 'exit' | 'profiles' | 'import' | 'join' }
export type SortBy = 'normal' | 'name' | 'ip' | 'owner' | 'group' | 'status' | 'last' | 'rate'
