(() => {
  if (
    globalThis.lanDeskMounted ||
    window !== window.top ||
    !["http://192.168.31.1", "https://192.168.31.1"].includes(location.origin)
  )
    return;
  globalThis.lanDeskMounted = true;
  const period = 30_000;
  const limit = 30 * 60_000;
  let deadline = 0,
    timer,
    busy = false,
    generation = 0;
  let notice = "尚未发送";
  function stop(reason) {
    generation++;
    clearInterval(timer);
    deadline = 0;
    notice = reason;
  }
  function status() {
    if (deadline && Date.now() >= deadline) stop("已到 30 分钟上限，已停止");
    return { deadline, notice, busy };
  }
  async function send() {
    if (busy) return status();
    if (deadline && Date.now() >= deadline) return status();
    if (document.visibilityState !== "visible") {
      notice = "标签页在后台，暂停读取";
      return status();
    }
    busy = true;
    const current = generation;
    try {
      const ack = await chrome.runtime.sendMessage({ type: "landesk:check" });
      if (current !== generation || (deadline && Date.now() >= deadline))
        return status();
      if (!ack?.ok) throw new Error(ack?.error || "请在本机开启接收");
      const { rows, skipped } = globalThis.lanDeskRead.read(document);
      const result = await chrome.runtime.sendMessage({
        type: "landesk:router:v1",
        rows,
      });
      if (current === generation) {
        if (!result?.ok) throw new Error("接收已关闭，请重新开启");
        const unknown = rows.filter(
          (r) =>
            r.online === null ||
            !r.link ||
            r.downMbps === null ||
            r.upMbps === null,
        ).length;
        notice =
          "已发送 " +
          rows.length +
          " 行" +
          (skipped ? "，略过 " + skipped + " 行" : "") +
          (unknown ? "，" + unknown + " 行有未知字段" : "") +
          "。请到 LanDesk 核对。";
      }
    } catch (e) {
      if (current === generation)
        stop(e instanceof Error ? e.message : "未发送，请检查本机接收状态");
    } finally {
      busy = false;
    }
    return status();
  }
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (
      sender.id !== chrome.runtime.id ||
      sender.tab ||
      !["once", "timed", "stop", "status"].includes(msg?.action)
    )
      return;
    if (msg.action === "stop") stop("已停止同步");
    if (msg.action === "status" || msg.action === "stop" || busy) {
      reply(status());
      return;
    }
    stop("准备同步");
    if (msg.action === "timed") {
      deadline = Date.now() + limit;
      timer = setInterval(send, period);
    }
    send().then(reply);
    return true;
  });
  window.addEventListener("pagehide", () => stop("已离开页面"));
})();
