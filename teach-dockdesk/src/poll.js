import * as deskUI from "../../packages/web/state"

// One active read per viewer. Schedule after completion, and cancel both
// the timer and the current HTTP request when a tab is hidden or switched.
export function usePoll(read, receive, {
  auto = false,
  delay = 5000,
  initial = true
} = {}) {
  const following = deskUI.cell(auto);
  const pending = deskUI.cell(false);
  const failure = deskUI.cell('');
  const time = deskUI.cell('');
  let request,
    timer,
    resume = false;
  function cancel() {
    clearTimeout(timer);
    request?.abort();
    request = undefined;
    pending.value = false;
    resume = false;
  }
  async function refresh() {
    cancel();
    if (document.hidden) {
      resume = true;
      return;
    }
    const active = new AbortController();
    request = active;
    const signal = AbortSignal.any([active.signal, AbortSignal.timeout(15000)]);
    pending.value = true;
    try {
      const result = await read(signal);
      signal.throwIfAborted();
      if (active !== request) return;
      receive(result);
      time.value = new Date().toLocaleTimeString('zh-CN', {
        hour12: false
      });
      failure.value = '';
    } catch (err) {
      if (active !== request) return;
      failure.value = signal.aborted ? '读取超时，请重新读取。' : err.message;
      following.value = false;
    } finally {
      if (active === request) {
        request = undefined;
        pending.value = false;
        if (following.value) timer = setTimeout(refresh, delay);
      }
    }
  }
  function visibility() {
    if (document.hidden) {
      const wasPending = pending.value;
      cancel();
      resume = wasPending;
    } else if (following.value || resume) refresh();
  }
  deskUI.track(following, on => on ? refresh() : cancel(), {
    flush: 'sync'
  });
  deskUI.mountEffect(() => {
    document.addEventListener('visibilitychange', visibility);
    if (following.value || initial) refresh();
  });
  deskUI.cleanupEffect(() => {
    cancel();
    document.removeEventListener('visibilitychange', visibility);
  });
  return {
    following,
    pending,
    failure,
    time,
    refresh,
    cancel
  };
}
