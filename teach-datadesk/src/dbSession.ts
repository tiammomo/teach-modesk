import { api } from '../../packages/shared/client'

// The browser can leave after the server stored a profile but before the
// schema JSON has been decoded. A ticket can only cancel that connection,
// never authorize a query. Normal use still requires the server-issued ID.
export async function openProfile(input: object, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const ticket = crypto.randomUUID()
  const request = new AbortController()
  function cancel() {
    if (request.signal.aborted) return
    request.abort()
    releaseProfile({ ticket })
  }
  function leave(event: PageTransitionEvent) {
    if (!event.persisted) cancel()
  }
  signal?.addEventListener('abort', cancel)
  window.addEventListener('pagehide', leave)
  try {
    const profile = await api('/api/connect', { ...input, ticket }, { signal: request.signal })
    request.signal.throwIfAborted()
    return profile
  } catch (error) {
    // A lost or truncated response can also leave a profile behind.
    if (!error.status) cancel()
    throw error
  } finally {
    signal?.removeEventListener('abort', cancel)
    window.removeEventListener('pagehide', leave)
  }
}

export function releaseProfile(key: { id: string } | { ticket: string }) {
  void api('/api/disconnect', key, { keepalive: true }).catch(() => {
    // The server's idle timeout is the fallback if the browser is terminated.
  })
}
