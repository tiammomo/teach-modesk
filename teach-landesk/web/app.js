"use strict";
const $ = (s) => document.querySelector(s);
const token = $("meta[name=landesk-local]")?.content;
const demo = !token;
const icons = {
  update:
    "M3 11a9 9 0 0 1 15-6l3 3m0-6v6h-6M21 13a9 9 0 0 1-15 6l-3-3m0 6v-6h6",
  add: "M12 5v14M5 12h14",
  enter: "M12 3v13M7 11l5 5 5-5M4 16v4h16v-4",
  external: "M7 17 18 6M7 6h11v11",
  exit: "M12 2v9m-6-6a9 9 0 1 0 12 0",
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4 2.8c-1 .4-1 1.2-1 2M12 17h.1",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6",
  laptop: "M4 16V5h16v11M2 17h20l-2 3H4z",
  screen: "M3 4h18v13H3zM12 17v4m-5 0h10",
  phone: "M7 2h10v20H7zM11 19h2",
  box: "M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5m-9 5v10",
  wifi: "M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0M8 16a6 6 0 0 1 8 0m-4 3h.1",
  server: "M3 4h18v6H3zm0 10h18v6H3zM7 7h.2M7 17h.2",
  print: "M6 8V3h12v5M6 18H3V8h18v10h-3M6 14h12v7H6zm11-3h.1",
  save: "M5 12l4 4L19 6",
  close: "M6 6l12 12M6 18 18 6",
  edit: "M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4",
  pulse: "M2 12h5l3-8 4 16 3-8h5",
  clock: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2",
};
const icon = (k) =>
  `<svg aria-hidden="true" class="i" viewBox="0 0 24 24"><path d="${icons[k] || icons.box}"/></svg>`;
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const time = (t, date = true) =>
  t
    ? new Date(t * 1000).toLocaleString("zh-CN", {
        ...(date ? { month: "2-digit", day: "2-digit" } : {}),
        hour: "2-digit",
        minute: "2-digit",
        ...(!date ? { second: "2-digit" } : {}),
        hour12: false,
      })
    : "—";
const label = (d) => d.name || `设备 ${d.mac.slice(-5)}`;
const statusNames = {
  self: "本机",
  reachable: "近期可达",
  stale: "缓存记录",
  record: "历史记录",
};
const paths = {
  home: "网络概览",
  devices: "设备管理",
  topology: "网络拓扑",
  quality: "网络诊断",
  events: "事件记录",
  advisor: "诊断助手",
};
const modal = $("#modal");
let data,
  tab = demo ? "devices" : "home",
  filter = "all",
  eventFilter = "all",
  timer,
  pollID,
  revision = 0,
  stopped = false;
function notice(s) {
  clearTimeout(timer);
  const t = $("#toast");
  t.textContent = s;
  t.hidden = false;
  timer = setTimeout(() => (t.hidden = true), 4000);
}
function showError(e) {
  if (modal.open && $("#formError")) $("#formError").textContent = e.message;
  else notice(e.message);
}
async function api(path, body = {}) {
  if (demo) return window.demoApi(path, body);
  const res = await fetch("/api/" + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-LanDesk": token,
      "X-LanDesk-Site": encodeURIComponent(data?.access?.site || ""),
    },
    body: JSON.stringify(body),
  });
  if (res.status === 403) throw Error("会话已过期，请刷新页面");
  const value = await res.json();
  if (!res.ok) throw Error(value.error || "操作未完成");
  return value;
}
function action(id, text, ic, cls = "minor") {
  return `<button type="button" data-action="${id}" class="${cls}">${ic ? icon(ic) : ""}${text}</button>`;
}
async function sync(force = false) {
  const request = ++revision;
  clearTimeout(pollID);
  try {
    const next = await api(force ? "refresh" : "state");
    if (request !== revision || stopped) return;
    const prev = data;
    if (prev && prev.access?.site !== next.access?.site) {
      endReceiving();
      resetFilters();
      modal.close();
      $("#advisor").replaceChildren();
      topologyNode = "";
      question = "";
      sortRate = "downMbps";
      notice("已切换网络工作区");
    }
    data = next;
    if (
      !prev ||
      prev.access?.site !== next.access?.site ||
      (prev.testing && !next.testing)
    ) {
      metricIndex = 0;
      compareIndex = 1;
    }
    if (prev?.access?.site !== next.access?.site) {
      mapOffset = 0;
      pickedNode = "";
      eventFilter = "all";
      $("#logQuery").value = "";
      $("#logPeriod").value = "0";
    }
    const valid = new Set(data.devices.map((d) => d.mac));
    for (const k of selected) if (!valid.has(k)) selected.delete(k);
    if (data.problem && receivingUntil) endReceiving();
    if (
      prev &&
      next.events?.[0]?.at !== prev.events?.[0]?.at &&
      next.events?.[0]?.kind === "alert"
    )
      notice(next.events[0].text);
    const remembered = new Set(prev?.devices.map((d) => d.mac));
    const added = prev
      ? next.devices.filter((d) => !d.known && !remembered.has(d.mac)).length
      : 0;
    if (added) notice(`新发现 ${added} 台待确认设备，已在事件记录中登记`);
    else if (prev?.testing && !data.testing) notice("诊断完成，已保存本次结果");
    else if (force) notice("设备记录已刷新");
    if (
      !force &&
      tab === "quality" &&
      prev?.testing === next.testing &&
      document.activeElement.matches("#quality select")
    )
      return;
    paint();
  } catch (e) {
    console.error(e);
    if (!stopped) {
      $("#warning").hidden = false;
      $("#warning").textContent = demo
        ? "演示模块加载失败，请重新打开完整的演示目录。"
        : "无法同步，请检查本地 LanDesk 服务并刷新页面。";
    }
  } finally {
    if (request === revision && !stopped)
      pollID = setTimeout(() => sync(), data?.testing ? 1000 : 5000);
  }
}
function deviceIcon(d) {
  const n = d.name || "";
  if (d.status === "self") return ["laptop", "teal"];
  if (/手机|平板|phone|ipad|android/i.test(n)) return ["phone", "blue"];
  if (/打印|printer/i.test(n)) return ["print", "teal"];
  if (/电视|显示|电脑|笔记本|pc|tv|macbook/i.test(n)) return ["screen", "blue"];
  if (/NAS|服务|存储/i.test(n)) return ["server", "teal"];
  if (d.group === "智能家居") return ["wifi", "rose"];
  return ["box", d.known ? "" : "amber"];
}
function dialog(title, content) {
  modal.classList.toggle("sheet", ["管理设备", "查看设备"].includes(title));
  modal.scrollTop = 0;
  $("#body").innerHTML =
    `<div class="title"><h2 id="modalTitle">${title}</h2><button aria-label="关闭" class="square" data-action="close">${icon("close")}</button></div>${content}<div class="error" role="alert" id="formError"></div>`;
  if (!modal.open) modal.showModal();
}
function edit(d) {
  if (viewOnly()) return viewRecord(d);
  dialog(
    "管理设备",
    `<div class="detail">${esc(d.ip || "未记录 IP")}　·　${esc(d.mac)}
 <p>${statusNames[d.status]}　·　首次记录 ${time(d.first)}</p>
 ${d.imported ? `<p>最近导入 ${time(d.imported)}</p>` : ""}</div>
 ${client(d) ? directionPair(d) : ""}${recordPanel(d)}<form id="edit"><label>设备名称<input name="name" value="${esc(d.name)}" placeholder="例如，书房的打印机" maxlength="80"></label>
 <div class="two"><label>归属人<input name="owner" value="${esc(d.owner)}" maxlength="48" placeholder="姓名或部门"></label>
 <label>分组<input name="group" value="${esc(d.group)}" list="suggest" maxlength="48" placeholder="选择或输入">
 <datalist id="suggest">${Array.from(
   new Set([
     "办公",
     "个人",
     "智能家居",
     "访客",
     ...data.devices.map((d) => d.group).filter(Boolean),
   ]),
 )
   .map((v) => `<option value="${esc(v)}"></option>`)
   .join("")}</datalist></label></div>
 <label>备注<textarea name="note" rows="3" maxlength="300">${esc(d.note)}</textarea></label>
 <label class="checkline"><input type="checkbox" name="known" ${d.known ? "checked" : ""} ${d.status === "self" ? "disabled" : ""}>已确认设备归属</label><p>确认标签只保存在本机，不会修改上网权限。</p>
 <div class="rowActions">${d.status !== "self" ? action("askRemove", "移除记录", "", "danger") : ""}${action("close", "取消")}<button class="primary">保存修改</button></div></form>`,
  );
  const form = $("#edit");
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api("edit", {
        mac: d.mac,
        ...Object.fromEntries(new FormData(form)),
        known: form.elements.known.checked,
      });
      modal.close();
      await sync();
      notice("设备资料已保存");
    } catch (e) {
      showError(e);
    }
  };
  const rm = $("[data-action=askRemove]");
  if (rm)
    rm.onclick = () => {
      dialog(
        "移除这条记录？",
        `<p>${esc(label(d))} 的本地资料将被移除。设备仍能上网，若它留在本机缓存中，下次读取时可能再次出现。</p>
  <div class="rowActions">${action("close", "取消")}${action("remove", "确认移除", "", "primary")}</div>`,
      );
      $("[data-action=remove]").onclick = async () => {
        try {
          await api("remove", { mac: d.mac });
          modal.close();
          await sync();
          notice("已移除记录");
        } catch (e) {
          showError(e);
        }
      };
    };
}
function importDevices() {
  if (demo) return;
  if (data.problem) {
    notice("请先连接已绑定的路由器");
    return;
  }
  dialog(
    "从路由器导入设备",
    `<p>登录 <a href="http://192.168.31.1/" target="_blank" rel="noopener noreferrer">小米路由器后台 ↗</a>，在终端设备页面选中设备列表并复制到下方。只粘贴设备行，请勿粘贴密码、会话链接或完整网页源码。</p>
 <label>设备列表<textarea id="raw" rows="5" placeholder="名称,MAC,IP,归属人,分组,备注&#10;会议室电视,02:00:00:00:10:01,192.168.31.30,行政,办公,"></textarea></label>
 <label>或选择 UTF-8 文件<input type="file" accept=".csv,.tsv,.txt" id="file"></label>
 <small>每条需有 MAC 地址。支持 192.168.31.2–254 或留空。最多 512 台，文件上限 256 KiB。</small>
 <div id="preview"></div><div class="rowActions">${action("close", "取消")}<button class="primary" id="submitImport">预览清单</button></div>`,
  );
  const raw = $("#raw"),
    submit = $("#submitImport");
  let preview = null;
  function reset() {
    preview = null;
    $("#preview").innerHTML = "";
    submit.textContent = "预览清单";
    $("#formError").textContent = "";
  }
  raw.oninput = reset;
  $("#file").onchange = async (e) => {
    reset();
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 262144) {
      showError(Error("文件不能超过 256 KiB"));
      return;
    }
    raw.value = await f.text();
  };
  submit.onclick = async () => {
    submit.disabled = true;
    $("#formError").textContent = "";
    try {
      const value = raw.value;
      if (preview !== value) {
        const rows = await api("preview", { raw: value });
        if (raw.value !== value) return;
        preview = value;
        const added = rows.filter(
          (r) => !data.devices.some((d) => d.mac === r.mac),
        ).length;
        $("#preview").innerHTML =
          `<div class="tip">识别 ${rows.length} 台，新增 ${added} 台。按 MAC 合并，只补充空白资料。请核对名称、地址和归属。</div>
    <div class="preview">${rows.map((d) => `<div>${esc(d.name || "未命名")} · ${esc(d.mac)} · ${esc(d.ip || "—")} ${esc(d.owner)} ${esc(d.group)} ${esc(d.note)}</div>`).join("")}</div>`;
        submit.textContent = `确认导入 ${rows.length} 台`;
        submit.scrollIntoView({ block: "nearest" });
      } else {
        const v = await api("import", { raw: value });
        modal.close();
        resetFilters();
        await sync();
        notice(`已合并 ${v.total} 条记录，新增 ${v.added} 台`);
      }
    } catch (e) {
      showError(e);
    } finally {
      submit.disabled = false;
    }
  };
}
function exportList(rows = data.devices) {
  const quote = (x) => {
    let s = String(x || "");
    if (/^[\s\u200b\ufeff]*[=+@\-＝＋＠－]/.test(s)) s = "'" + s;
    return `"${s.replaceAll('"', '""')}"`;
  };
  const csv = [
    "名称,MAC,IP,归属人,分组,备注",
    ...rows.map((d) =>
      [d.name, d.mac, d.ip, d.owner, d.group, d.note].map(quote).join(","),
    ),
  ].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }),
  );
  a.download = `LanDesk-${demo ? "示例" : "设备"}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function help() {
  dialog(
    demo ? "课堂练习" : "使用说明",
    demo
      ? `<p>这是独立的课堂沙盒。在「网络拓扑」中模拟高负载、切换设备的模拟在线状态，然后在「诊断助手」中查询谁占带宽。所有设备、流量和延迟均为合成数据，刷新页面即可重新开始。</p>
 <h3>01　核实新设备</h3><p>点击「模拟新设备」，用「待确认」筛选。打开管理，给设备命名、设置归属和分组，勾选确认并保存。在事件记录中核对变更。</p>
 <h3>02　区分缓存和在线状态</h3><p>找到书房打印机和工作手机。哪台只有历史缓存？为什么不能把缓存设备数当成在线设备数？</p>
 <h3>03　诊断公网延迟</h3><p>比较网络诊断里的两次结果。仅有公网 B 丢失一次响应时，是否足以判断网线损坏？再运行一次模拟检测验证。</p>`
      : `<h3>补齐设备清单</h3><p>本机版每 5 秒读取系统已有的邻居缓存。使用「接入路由器」连接浏览器扩展或导入带速率的快照。也可以从后台复制基础清单至「导入设备」。手机使用私有地址时，同一台设备可能出现多条记录。</p>
 <h3>理解连接记录</h3><p>「近期可达」表示系统近期确认过连接。「缓存记录」与「历史记录」不能证明此刻在线。最近记录是本应用的记录时间。新 MAC 会触发页面提醒并保留为待确认。</p>
 <h3>本机权限和数据</h3><p>本应用不会扫描网段、收集路由器密码或执行断网。设备资料和历史记录按工作区保存在本机，具体位置见显示设置。CSV 包含可识别设备的信息，请勿公开。导出清单仅包含符合筛选条件的设备。</p><p>在侧栏底部退出应用可关闭本地服务。</p>`,
  );
}
function resetFilters() {
  selected.clear();
  offset = 0;
  order = "normal";
  desc = false;
  $("#connection").value = "";
  filter = "all";
  $("#search").value = "";
  $("#group").value = "";
}
async function act(k) {
  if (k === "close") modal.close();
  if (k === "refresh") return sync(!viewOnly());
  if (k === "clear") {
    resetFilters();
    drawRows();
  }
  if (k === "lab") help();
  if (k === "import") importDevices();
  if (k === "test" || k === "discover" || k === "reset") {
    await api(k);
    if (k !== "test") {
      resetFilters();
      tab = "devices";
      eventFilter = "all";
    }
    await sync();
    if (k === "reset") {
      mapOffset = 0;
      pickedNode = "";
      mapScale = 1;
      closeNav();
      $("#logQuery").value = "";
      $("#logPeriod").value = "0";
      topologyNode = "";
      question = "";
      sortRate = "downMbps";
      $("#advisor").replaceChildren();
    }
    if (k === "reset") notice("已重置课堂演示");
  }
  if (k === "quit") {
    endReceiving();
    stopped = true;
    clearTimeout(pollID);
    await api("quit").catch(() => {});
    modal.close();
    document.body.innerHTML =
      '<main class="wrap"><section class="card summary"><h2>LanDesk 已退出</h2><p>可以关闭此页面。需要再次使用时，重新启动 LanDesk。</p></section></main>';
  }
}
document.addEventListener("click", async (e) => {
  if (!data || stopped || e.target.closest("input,textarea,select,label"))
    return;
  const p = e.target.closest("button,tr[data-mac]");
  if (!p) return;
  const d = p.dataset;
  try {
    if (d.tab || d.jump) return navigate(d.tab || d.jump);
    if (d.filter) {
      offset = 0;
      filter = d.filter;
      drawRows();
    }
    if (d.event) {
      shownLogs = 30;
      eventFilter = d.event;
      events();
    }
    if (d.action) {
      await act(d.action);
      await deskAction(d.action, p);
      await uiAction(d.action, p);
    }
    const mac = p.closest("[data-mac]")?.dataset.mac;
    if (mac) edit(data.devices.find((d) => d.mac === mac));
  } catch (err) {
    showError(err);
  }
});
$("#searchBox").insertAdjacentHTML("afterbegin", icon("search"));
$("#help").onclick = help;
$("#export").innerHTML = icon("enter") + "导出清单";
$("#export").onclick = () => exportList(inventoryList());
$("#exit").innerHTML = icon(demo ? "update" : "exit");
$("#exit").title = demo ? "重置演示" : "退出应用";
$("#exit").setAttribute("aria-label", $("#exit").title);
$("#exit").onclick = () =>
  dialog(
    demo ? "重置演示？" : "退出 LanDesk？",
    `<p>${demo ? "当前演练数据将恢复到初始状态。" : "将停止本机采集并关闭本地服务。已保存的设备资料会保留。"}</p><div class="rowActions">${action("close", "取消")}${action(demo ? "reset" : "quit", demo ? "重置演示" : "退出应用", "", "primary")}</div>`,
  );
modal.addEventListener("click", (e) => {
  if (e.target.closest("[data-action=reset]")) modal.close();
});
modal.addEventListener("close", () => {
  $("#body").replaceChildren();
});
setupShell();
sync();
