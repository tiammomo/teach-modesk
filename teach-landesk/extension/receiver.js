// Installed only on the local LanDesk root document. It never reads its DOM.
(() => {
  const local = location.origin;
  const atRoot = () => location.href === local + "/";
  if (
    window !== window.top ||
    !["http://127.0.0.1:4314", "http://127.0.0.1:14314"].includes(local) ||
    !atRoot()
  )
    return;
  let enabled = false;
  let port, heartbeat;
  const advertise = () => {
    if (!enabled || port || !chrome.runtime?.id || !atRoot()) return;
    port = chrome.runtime.connect({ name: "landesk-ready" });
    const current = port;
    // Keep the worker's in-memory registration alive only during reception.
    heartbeat = setInterval(() => {
      if (port === current) current.postMessage({ ready: true });
    }, 15000);
    port.onDisconnect.addListener(() => {
      if (current !== port) return;
      clearInterval(heartbeat);
      port = null;
      if (enabled) setTimeout(advertise, 1000);
    });
  };
  function toggle(ready) {
    enabled = ready;
    if (enabled) advertise();
    else {
      clearInterval(heartbeat);
      port?.disconnect();
      port = null;
    }
  }
  window.addEventListener("message", (e) => {
    if (
      e.source !== window ||
      e.origin !== local ||
      e.data?.type !== "landesk:receiver:v1"
    )
      return;
    toggle(e.data.ready === true && atRoot());
  });
  window.addEventListener("pagehide", () => toggle(false));
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (
      sender.id !== chrome.runtime.id ||
      sender.tab ||
      msg?.type !== "landesk:router:v1"
    )
      return;
    // A same-document navigation can leave the original script running.
    if (!atRoot()) toggle(false);
    if (
      !enabled ||
      !port ||
      !Array.isArray(msg.rows) ||
      !msg.rows.length ||
      msg.rows.length > 512
    ) {
      reply({ ok: false });
      return;
    }
    window.postMessage({ type: "landesk:router:v1", rows: msg.rows }, local);
    reply({ ok: true });
  });
})();
