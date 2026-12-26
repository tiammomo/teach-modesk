// Only explicitly enabled local documents register. No tab enumeration or storage.
const receivers = new Set();
chrome.runtime.onConnect.addListener((port) => {
  const s = port.sender;
  if (
    port.name !== "landesk-ready" ||
    s?.id !== chrome.runtime.id ||
    s.frameId !== 0 ||
    !["http://127.0.0.1:4314", "http://127.0.0.1:14314"].includes(s.origin) ||
    s.url !== s.origin + "/" ||
    !s.tab?.id ||
    !s.documentId
  ) {
    port.disconnect();
    return;
  }
  receivers.add(port);
  port.onMessage.addListener(() => {});
  port.onDisconnect.addListener(() => receivers.delete(port));
});

chrome.runtime.onMessage.addListener((msg, s, reply) => {
  if (
    s.id !== chrome.runtime.id ||
    !s.tab?.id ||
    s.frameId !== 0 ||
    !["http://192.168.31.1", "https://192.168.31.1"].includes(s.origin)
  )
    return;
  if (receivers.size !== 1) {
    reply({
      ok: false,
      error: receivers.size
        ? "请只保留一个正在接收的 LanDesk 页面"
        : "请先在本机 LanDesk 中开启接收",
    });
    return;
  }
  if (msg?.type === "landesk:check") {
    reply({ ok: true });
    return;
  }
  if (
    msg?.type !== "landesk:router:v1" ||
    !Array.isArray(msg.rows) ||
    !msg.rows.length ||
    msg.rows.length > 512
  )
    return;
  const [{ sender }] = receivers;
  const rows = msg.rows.map(
    ({ mac, ip, name, link, online, downMbps, upMbps, node }) => ({
      mac,
      ip,
      name,
      link,
      online,
      downMbps,
      upMbps,
      node,
    }),
  );
  chrome.tabs
    .sendMessage(
      sender.tab.id,
      { type: "landesk:router:v1", rows },
      { documentId: sender.documentId },
    )
    .then((answer) => reply({ ok: answer?.ok === true }))
    .catch(() => reply({ ok: false }));
  return true;
});
