import { api } from '../../packages/shared/client'

// Shared by the individual request editor and the collection runner. Keep header
// order and repeated fields intact. Never coerce precision-sensitive bodies to JSON.
export interface HttpRequest {
  url: string
  method: string
  headers: Array<{ key: string; value: string }>
  body?: string
  timeoutMs: number
}
export interface HttpResponse {
  status: number
  statusText: string
  headers: Array<[string, string]>
  ttfb: number
  ms: number
  bytes: number
  binary: boolean
  body: string
  rawBase64?: string
}
export function sendHttp(request: HttpRequest, signal: AbortSignal): Promise<HttpResponse> {
  return api<HttpResponse>('/api/send', request, { signal })
}
