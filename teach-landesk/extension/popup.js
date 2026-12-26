const el = (id) => document.getElementById(id);
let tabId;
function show({ deadline = 0, notice = "", busy = false } = {}) {
  const active = deadline > Date.now();
  el("state").textContent = !tabId
    ? "等待终端页面"
    : active
      ? "同步中 · 剩余 " + Math.ceil((deadline - Date.now()) / 60000) + " 分钟"
      : "单次或定时同步";
  el("notice").textContent = notice;
  el("once").disabled = el("timed").disabled = !tabId || active || busy;
  el("stop").disabled = !tabId || !active;
}
async function invoke(action) {
  for (const id of ["once", "timed", "stop"]) el(id).disabled = true;
  try {
    if (action === "once" || action === "timed") {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ["read.js", "router.js"],
      });
    }
    const state = await chrome.tabs.sendMessage(
      tabId,
      { action },
      { frameId: 0 },
    );
    show(state);
  } catch {
    show({
      notice:
        action === "status"
          ? "请选择同步方式。"
          : "操作未完成，请检查页面状态。",
    });
  }
}
async function init() {
  // Browser-side filtering. The extension never reads the URL or its parameters.
  const [tab] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
    url: ["http://192.168.31.1/*", "https://192.168.31.1/*"],
  });
  tabId = tab?.id;
  if (!tabId)
    return show({ notice: "请在 192.168.31.1 的终端管理标签页打开此扩展。" });
  for (const id of ["once", "timed", "stop"]) el(id).onclick = () => invoke(id);
  await invoke("status");
}
init().catch(() => show({ notice: "请在小米终端管理标签页重试。" }));
