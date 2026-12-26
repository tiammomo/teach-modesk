import * as deskUI from "../../packages/web/state"
import { notify } from '../../packages/shared/client';
export async function copyText(text, message) {
  try {
    await navigator.clipboard.writeText(text);
    notify(message);
  } catch {
    notify('无法写入剪贴板，请手动复制。', 'error');
  }
}
export function useInspection(kind, source, options = deskUI.store({})) {
  const result = deskUI.handle(null);
  const error = deskUI.cell('');
  const pending = deskUI.cell(false);
  let worker,
    debounce,
    timer,
    sequence = 0;
  function stop() {
    ++sequence;
    clearTimeout(debounce);
    debounce = undefined;
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
  }
  function abort() {
    stop();
    error.value = '处理时间过长或工作线程不可用，请缩小输入后重试。';
    result.value = null;
    pending.value = false;
  }
  function schedule() {
    if (pending.value) stop();
    if (!source.value && kind !== 'stats') {
      result.value = null;
      error.value = '';
      pending.value = false;
      return;
    }
    const id = ++sequence;
    pending.value = true;
    debounce = setTimeout(() => {
      try {
        if (!worker) worker = new Worker(new URL('./inspect.worker.js', import.meta.url), {
          type: 'module'
        });
        worker.onerror = () => {
          if (id === sequence) abort();
        };
        worker.onmessage = ({
          data
        }) => {
          if (data.sequence !== sequence) return;
          clearTimeout(timer);
          result.value = data.result;
          error.value = data.error || '';
          pending.value = false;
        };
        timer = setTimeout(abort, 6000);
        worker.postMessage({
          kind,
          source: source.value,
          options: {
            ...options
          },
          sequence: id
        });
      } catch {
        abort();
      }
    }, 130);
  }
  deskUI.track([source, options], schedule, {
    immediate: true,
    deep: true
  });
  deskUI.cleanupEffect(stop);
  deskUI.whenHidden(stop);
  deskUI.whenShown(() => {
    if (pending.value && !debounce) schedule();
  });
  return {
    result,
    error,
    pending
  };
}
