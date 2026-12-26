"use strict";
const pref = (k) => {
  try {
    return localStorage.getItem("ld8-" + k) || "";
  } catch {
    return "";
  }
};
function setPref(k, v) {
  try {
    localStorage.setItem("ld8-" + k, v);
  } catch {}
}
const pageSize = 12;
let offset = 0,
  order = "normal",
  desc = false,
  currentRows = [],
  rateLimit = 30,
  shownLogs = 30,
  metricIndex = 0,
  compareIndex = 1;
const selected = new Set();
let rankKey = "downMbps";
function clampNum(x) {
  return Number.isFinite(x) ? x.toFixed(1) : "—";
}
function empty(title) {
  return `<div class="empty">${icon("box")}<span>${esc(title)}</span></div>`;
}
function countBy(rows, test) {
  return rows.reduce((n, d) => n + Number(Boolean(test(d))), 0);
}
function age(t) {
  if (!t) return "—";
  const v = Math.max(0, nowSeconds() - t);
  if (v < 60) return "刚刚";
  if (v < 3600) return Math.floor(v / 60) + " 分钟前";
  if (v < 86400) return Math.floor(v / 3600) + " 小时前";
  return time(t);
}
function deviceBadge(d) {
  const [ic, c] = deviceIcon(d);
  return `<span class="tile ${c}">${icon(ic)}</span>`;
}
function deviceTitle(d, sub) {
  return `<div class="device">${deviceBadge(d)}<div><strong title="${esc(label(d))}">${esc(label(d))}</strong><small>${esc(sub ?? (d.ip || "未记录 IP"))}</small></div></div>`;
}
function statusBadge(d) {
  const c = client(d);
  return `<span class="status ${c ? onlineKind(d) : d.status === "record" ? "historical" : d.status}">${c ? reported(c) : statusNames[d.status]}</span>`;
}
function pageControls(prefix, start, size, total) {
  return `<div class="pager"><button aria-label="上一页" data-action="${prefix}Prev" ${start === 0 ? "disabled" : ""}>${icon("left")}</button><span>${1 + Math.floor(start / size)} / ${Math.max(1, Math.ceil(total / size))}</span><button aria-label="下一页" data-action="${prefix}Next" ${start + size >= total ? "disabled" : ""}>${icon("right")}</button></div>`;
}
function theme() {
  const dark = document.documentElement.dataset.theme === "dark";
  $("#theme").innerHTML = icon(dark ? "sun" : "moon");
  $("#theme").title = dark ? "切换到浅色" : "切换到深色";
}
function changeTheme() {
  const mode =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = mode;
  setPref("theme", mode);
  theme();
}
function setupShell() {
  Object.assign(icons, glyphs);
  document.documentElement.dataset.theme = pref("theme") || "light";
  document.documentElement.dataset.density = pref("density") || "regular";
  document.body.classList.toggle("slim", pref("nav") === "slim");
  document.querySelectorAll("nav button").forEach((btn) => {
    const k = btn.dataset.tab;
    btn.title = paths[k];
    btn.setAttribute("aria-label", paths[k]);
    btn.innerHTML =
      icon(k) +
      `<span>${paths[k]}</span>` +
      (k === "devices" ? '<b id="pendingBadge" hidden></b>' : "");
  });
  $("#hamburger").innerHTML = icon("panel");
  $("#alerts").innerHTML = icon("bell");
  $("#identity").textContent = demo ? "教" : "本";
  $(".spotlight").innerHTML =
    icon("search") + "<span>搜索设备或功能</span><kbd>Ctrl K</kbd>";
  $("#settings").innerHTML = icon("gear") + "<span>显示设置</span>";
  $("#settings").title = "显示设置";
  $("#help").innerHTML = icon("info") + "<span>使用说明</span>";
  $("#help").title = "使用说明";
  $("#logLabel").insertAdjacentHTML("afterbegin", icon("search"));
  $("#logQuery").oninput = $("#logPeriod").onchange = () => {
    shownLogs = 30;
    events();
  };
  $("#group").onchange =
    $("#search").oninput =
    $("#connection").onchange =
      () => {
        offset = 0;
        drawRows();
      };
  $("#shade").onclick = () => closeNav();
  theme();
}
function closeNav() {
  document.body.classList.remove("drawerOpen");
  $("#shade").hidden = true;
}
function navigate(target) {
  if (!Object.hasOwn(paths, target)) return;
  const last = tab;
  tab = target;
  closeNav();
  if (modal.open) modal.close();
  if (last !== target) {
    window.scrollTo(0, 0);
    if (target === "quality") {
      metricIndex = 0;
      compareIndex = 1;
    }
  }
  paint();
}
function shortcut(k, text, ic, options = "") {
  return `<button ${options} class="shortcut">${icon(ic)}<span>${esc(text)}</span>${icon("right")}</button>`;
}
function spotlight() {
  dialog(
    "快速查找",
    `<label class="search big">${icon("search")}<input id="spotQ" type="search" autocomplete="off" placeholder="输入页面名称、设备、IP 或备注" aria-label="全局搜索"></label><div id="choices"></div><small>↑ ↓ 选择　Enter 打开　Esc 关闭</small>`,
  );
  const q = $("#spotQ"),
    choices = $("#choices");
  let active = 0;
  q.focus();
  const render = () => {
    const term = q.value.trim().toLowerCase();
    const routes = Object.entries(paths).filter(([k, v]) =>
      (v + k).toLowerCase().includes(term),
    );
    const matches = data.devices.filter((d) =>
      [d.ip, d.mac, label(d), d.owner, d.group, d.note]
        .join(" ")
        .toLowerCase()
        .includes(term),
    );
    choices.innerHTML =
      routes.map(([k, v]) => shortcut(k, v, k, `data-jump="${k}"`)).join("") +
        matches
          .slice(0, 16)
          .map((d) =>
            shortcut(
              "look",
              label(d) + " · " + (d.ip || d.mac),
              deviceIcon(d)[0],
              `data-action="look" data-key="${esc(d.mac)}"`,
            ),
          )
          .join("") || empty("没有匹配的设备或页面");
    active = 0;
    choices.firstElementChild?.classList.add("highlight");
  };
  q.oninput = render;
  render();
  q.onkeydown = (e) => {
    const items = [...choices.querySelectorAll("button")];
    if (!items.length) return;
    if (e.key === "Enter") {
      e.preventDefault();
      items[active].click();
      return;
    }
    if (!["ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    items[active].classList.remove("highlight");
    active =
      (active + (e.key === "ArrowUp" ? -1 : 1) + items.length) % items.length;
    items[active].classList.add("highlight");
    items[active].scrollIntoView({ block: "nearest" });
  };
}
function preferences() {
  dialog(
    "显示设置",
    `<h3>外观</h3><p>偏好保存在当前浏览器。</p><div class="settingsRow"><span>深色模式</span><button class="minor" data-action="theme">${icon("moon")} 切换主题</button></div>
 <div class="settingsRow"><label for="density">表格间距</label><select id="density"><option value="regular">标准</option><option value="tight">紧凑</option></select></div>
 <div class="settingsRow"><span>程序版本</span><b>${demo ? "静态教学版" : esc(data.platform)} · ${esc(data.version || "0.8.0")}</b></div>
 <h3>快捷键</h3><p>Ctrl / ⌘ + K 快速查找设备或页面<br>Alt + 1 至 6 切换页面<br>Esc 关闭面板</p>
 ${demo ? "<p>教学数据只保留在当前页面。</p>" : `<p>${viewOnly() ? "观察模式只显示已保存的记录。" : "局域网数据仅保存在本机。"}<br>${data.platform === "linux" ? "默认数据目录为 ~/.local/share/landesk" : "数据目录为 %LOCALAPPDATA%\\LanDesk"}</p>`}`,
  );
  $("#density").value = document.documentElement.dataset.density;
  $("#density").onchange = (e) => {
    document.documentElement.dataset.density = e.target.value;
    setPref("density", e.target.value);
  };
}
function shellState() {
  const pending = countBy(data.devices, (d) => !d.known);
  const mainLabel = demo ? "课堂实验室" : data.access?.site || "默认网络";
  $("#mode").innerHTML =
    `<i class="workIcon">${icon("globe")}</i><span><b>${esc(mainLabel)}</b><small>${demo ? "教学演示" : viewOnly() ? "只读观察" : "本地工作区"}</small></span>${icon("more")}`;
  $("#mode").title = demo ? "查看课堂练习" : "管理网络工作区";
  $("#pendingBadge").textContent = pending;
  $("#pendingBadge").hidden = !pending;
  $("#alerts").classList.toggle("withDot", pending > 0);
  $("#alerts").title = `${pending} 台待确认设备`;
  $("#platform").innerHTML =
    `<i class="dot ${data.problem ? "off" : ""}"></i><span>${demo ? "演示环境" : data.platform === "linux" ? "Linux" : "Windows"} <small>v${esc(data.version || "0.8.0")}</small></span>`;
  $("#crumb strong").textContent = paths[tab];
  const status = demo
    ? "模拟网络"
    : viewOnly()
      ? "只读模式"
      : data.problem
        ? "暂停采集"
        : "采集中";
  $("#stateLabel").innerHTML =
    `<span class="status ${data.problem ? "unknown" : "online"}">${status}</span>`;
  $("#stateLabel").hidden = tab !== "home";
  document.querySelectorAll("[data-tab]").forEach((button) => {
    const on = button.dataset.tab === tab;
    button.classList.toggle("current", on);
    if (on) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
}
function headerLine(name, next, dest) {
  return `<div class="tools"><h2>${name}</h2><button class="link" data-jump="${dest}">${next}${icon("right")}</button></div>`;
}
const logKinds = {
  all: "全部事件",
  new: "新设备",
  edit: "资料变动",
  change: "IP 变化",
  online: "上线",
  offline: "离线",
  node: "节点变化",
  alert: "带宽提醒",
  site: "工作区",
  import: "导入",
  test: "诊断",
};
function logItem(e, short = false) {
  const ic =
    {
      new: "box",
      online: "check",
      offline: "exit",
      change: "swap",
      edit: "edit",
      node: "topology",
      alert: "alert",
      site: "folder",
      import: "enter",
      test: "pulse",
    }[e.kind] || "clock";
  const c =
    {
      alert: "amber",
      new: "amber",
      offline: "rose",
      online: "teal",
      test: "blue",
      edit: "blue",
    }[e.kind] || "";
  return `<div class="event"><span class="tile ${c}">${icon(ic)}</span><div><div class="logTitle"><strong>${esc(logKinds[e.kind] || "记录")}</strong><small title="${time(e.at)}">${short ? age(e.at) : time(e.at)}</small></div><p>${esc(e.text)}</p></div></div>`;
}
function statsCards() {
  const total = data.devices.length,
    n = nodesOf(data.devices).filter(
      (k) => !["本机接口", "未报告节点"].includes(k),
    ).length;
  const pending = countBy(data.devices, (d) => !d.known);
  const last = data.tests?.[0]?.results?.[0];
  const latency = last?.received ? clampNum(last.avg) : "—";
  const nums = [
    [
      "devices",
      "设备总数",
      total,
      "台",
      `${total - pending} 台已确认`,
      "all",
      "blue",
    ],
    [
      "shield",
      "待确认",
      pending,
      "台",
      pending ? "需要核对归属" : "暂无待办",
      "pending",
      "amber",
    ],
    [
      "topology",
      "接入节点",
      n || "—",
      n ? "个" : "",
      n
        ? `${countBy(data.devices, (d) => onlineKind(d) === "online")} 台报告在线`
        : "等待终端快照",
      "topology",
      "purple",
    ],
    [
      "pulse",
      "网关延迟",
      latency,
      latency === "—" ? "" : "ms",
      last ? `收到 ${last.received} / ${last.sent} 次响应` : "尚未检测",
      "quality",
      "teal",
    ],
  ];
  return `<div class="stats">${nums.map(([ic, label, n, unit, sub, t, c]) => `<button class="stat card" data-action="stat" data-value="${t}"><span class="tile ${c}">${icon(ic)}</span><span><span class="statValue">${n}<small>${unit}</small></span><span class="statName">${label}</span></span><span class="statFoot">${sub}</span>${icon("right")}</button>`).join("")}</div>`;
}
function renderHome() {
  const n = data.network;
  const link =
    n.linkMbps >= 1000
      ? n.linkMbps / 1000 + " Gbps"
      : n.linkMbps
        ? n.linkMbps + " Mbps"
        : "未报告";
  const title = demo
    ? "实验室网关"
    : !n.gateway
      ? "当前网关"
      : data.access?.site || "局域网网关";
  const more = demo
    ? `<button class="link" data-jump="topology">查看拓扑 ${icon("arrow")}</button>`
    : n.gateway
      ? `<a target="_blank" href="http://192.168.31.1/" rel="noopener noreferrer">路由器后台 ${icon("external")}</a>`
      : "";
  const summary = `<div class="card gate"><div class="line"><h2>网关信息</h2>${more}</div>
 <div class="artWrap">${gatewayArt()}</div>
 <div class="gateNote"><div><h3>${esc(title)}</h3><p>${esc(n.gateway || "未连接目标网关")}</p></div><span class="status ${n.gateway && !data.problem && !viewOnly() ? "online" : "unknown"}">${viewOnly() ? "历史记录" : n.gateway && !data.problem ? "已连接" : "未连接"}</span></div>
 <div class="gateData"><span>${icon("wire")}${esc(n.name || "—")}</span><span>${link}</span></div></div>`;
  const active = data.devices.some((d) => mux(d, rankKey) != null);
  const list = data.devices
    .slice()
    .sort((a, b) =>
      active
        ? (mux(b, rankKey) ?? -1) - (mux(a, rankKey) ?? -1)
        : b.last - a.last,
    );
  const rows = list
    .slice(0, 5)
    .map((d) => {
      const c = client(d);
      return `<button class="smallDevice" data-action="look" data-key="${esc(d.mac)}">${deviceTitle(d)}<div class="homeCol">${statusBadge(d)}</div><div class="sparkCol">${active ? speedSpark(c?.samples, rankKey) : esc(d.owner || "未指定")}</div><div class="unitCol">${active ? speedText(mux(d, rankKey)) : age(d.last)}</div>${icon("right")}</button>`;
    })
    .join("");
  $("#home").innerHTML =
    `<div class="heroPair">${trafficGraph()}${summary}</div>${statsCards()}<div class="homeColumns">
 <section class="card shortList">${headerLine(active ? "终端带宽排行" : "最近记录的设备", "全部设备", "devices")}
 <div class="smallDevice tableHeader"><span>设备名称</span><span class="homeCol">连接记录</span><span class="sparkCol">${active ? "近期趋势" : "归属"}</span>${active ? `<button class="rankBtn" data-action="rank">${rankKey === "downMbps" ? "下载" : "上传"} Mbps ${icon("swap")}</button>` : "<span>记录时间</span>"}<span></span></div>
 ${rows || empty("暂无设备记录")}${!active && !viewOnly() && !demo ? `<div class="foot"><span>接入终端快照后可查看设备速率。</span>${action("join", "接入路由器", "", "link")}</div>` : ""}</section>
 <section class="card quickLog">${headerLine("近期动态", "全部事件", "events")}<div class="timeline">${
   (data.events || [])
     .slice(0, 4)
     .map((e) => logItem(e, true))
     .join("") || empty("暂无事件")
 }</div></section></div>`;
  wirePlot();
}
function inventoryList() {
  return data.devices
    .filter(
      (d) =>
        (filter === "all" || (filter === "known") === d.known) &&
        (!$("#group").value || $("#group").value === (d.group || "未分组")) &&
        (!$("#connection").value || onlineKind(d) === $("#connection").value) &&
        [label(d), d.group, d.mac, d.ip, d.owner, d.note, client(d)?.node]
          .join(" ")
          .toLowerCase()
          .includes($("#search").value.trim().toLowerCase()),
    )
    .sort((a, b) => {
      const val = (d) =>
        ({
          normal: d.status === "self" ? 0 : d.known ? 2 : 1,
          name: label(d),
          ip: d.ip,
          owner: d.owner,
          group: d.group,
          status: onlineKind(d),
          last: d.last,
          rate: mux(d, "downMbps") ?? -1,
        })[order];
      const v = val(a),
        w = val(b);
      const diff =
        typeof v === "number"
          ? v - w
          : String(v || "").localeCompare(w || "", "zh-CN", { numeric: true });
      return (
        diff * (desc ? -1 : 1) ||
        b.first - a.first ||
        a.ip.localeCompare(b.ip, "en", { numeric: true })
      );
    });
}
function drawRows() {
  const total = data.devices.length,
    k = countBy(data.devices, (d) => d.known),
    sel = $("#group");
  const groups = Array.from(
    new Set(data.devices.map((d) => d.group || "未分组")),
  ).sort();
  if (sel.dataset.groups !== JSON.stringify(groups)) {
    const old = sel.value;
    sel.dataset.groups = JSON.stringify(groups);
    sel.innerHTML =
      '<option value="">全部分组</option>' +
      groups.map((g) => `<option>${esc(g)}</option>`).join("");
    sel.value = groups.includes(old) ? old : "";
  }
  $("#filters").innerHTML = [
    ["all", "全部设备", total],
    ["pending", "待确认", total - k],
    ["known", "已确认", k],
  ]
    .map(
      ([id, title, n]) =>
        `<button data-filter="${id}" class="${filter === id ? "active" : ""}" aria-pressed="${filter === id}">${title} <b>${n}</b></button>`,
    )
    .join("");
  const list = inventoryList();
  if (offset >= list.length) offset = 0;
  currentRows = list.slice(offset, offset + pageSize);
  const ro = viewOnly();
  const header = (id, t) =>
    `<th aria-sort="${order !== id ? "none" : desc ? "descending" : "ascending"}"><button data-action="sort" data-value="${id}">${t}${icon(order === id ? (desc ? "down" : "up") : "sort")}</button></th>`;
  const allSelected =
    currentRows.length && currentRows.every((d) => selected.has(d.mac));
  $("#rows").innerHTML = list.length
    ? `<table class="inventory"><thead><tr><th>${ro ? "" : `<input type="checkbox" aria-label="选择本页" id="allOnPage" ${allSelected ? "checked" : ""}>`}</th>${header("name", "设备名称")}${header("ip", "网络地址")}${header("owner", "归属与分组")}${header("status", "连接记录")}${header("last", "最近记录")}<th>操作</th></tr></thead><tbody>${currentRows
        .map(
          (
            d,
          ) => `<tr data-mac="${esc(d.mac)}" class="${selected.has(d.mac) ? "selected" : ""}"><td>${ro ? "" : `<input class="pick" aria-label="选择 ${esc(label(d))}" type="checkbox" ${selected.has(d.mac) ? "checked" : ""}>`}</td>
 <td>${deviceTitle(d, d.known ? "已确认" : "待确认")}</td>
 <td><span class="addr">${esc(d.ip || "—")}</span><small class="addr">${esc(d.mac)}</small></td>
 <td>${esc(d.owner || "未指定")}<small>${esc(d.group || "未分组")}</small></td>
 <td>${renderConnection(d)}</td><td>${time(d.last)}</td><td><button aria-label="${ro ? "查看" : "管理"} ${esc(label(d))}" class="link">${ro ? "查看" : "管理"}${icon("right")}</button></td>
 </tr>`,
        )
        .join("")}</tbody></table>`
    : empty(total ? "未找到匹配的设备" : "尚无设备记录") +
      `<center>${total ? action("clear", "重置筛选", "", "link") : ""}</center>`;
  $("#explain").textContent =
    `共 ${list.length} 台 · ${demo ? "合成数据" : "缓存记录不代表在线"}`;
  $("#pager").innerHTML = pageControls("page", offset, pageSize, list.length);
  $("#export").hidden = ro;
  const bar = $("#selection");
  bar.hidden = ro || !selected.size;
  if (!bar.hidden)
    bar.innerHTML = `<b>已选 ${selected.size} 台</b><div>${action("bulk", "批量编辑", "edit", "primary")}${action("selectedCSV", "导出所选", "enter")}${action("unselect", "清空", "", "link")}</div>`;
}
function bulkDialog() {
  const keys = [...selected];
  dialog(
    "批量编辑",
    `<p>将修改选中的 ${keys.length} 台设备。只有勾选的字段会更改；勾选后留空可清除原值。</p>
 <form id="multi">${[
   ["owner", "归属人"],
   ["group", "分组"],
 ]
   .map(
     ([k, t]) =>
       `<label class="checkline"><input type="checkbox" name="${k}On">修改${t}</label><input disabled name="${k}" aria-label="新${t}" maxlength="48" placeholder="输入${t}">`,
   )
   .join("")}
 <label>确认状态<select name="known"><option value="">保持不变</option><option value="y">已确认</option><option value="n">待确认（本机除外）</option></select></label>
 <div class="rowActions">${action("close", "取消")}<button class="primary">应用更改</button></div></form>`,
  );
  const form = $("#multi");
  for (const k of ["owner", "group"])
    form.elements[k + "On"].onchange = (e) => {
      form.elements[k].disabled = !e.target.checked;
      if (e.target.checked) form.elements[k].focus();
    };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fields = new FormData(form),
      payload = { macs: keys };
    for (const k of ["owner", "group"])
      if (fields.has(k)) payload[k] = fields.get(k).trim();
    if (fields.get("known")) payload.known = fields.get("known") === "y";
    try {
      if (Object.keys(payload).length === 1)
        throw Error("请先选择至少一项修改");
      const result = await api("bulk", payload);
      selected.clear();
      modal.close();
      await sync();
      notice(`已更新 ${result.changed} 台设备`);
    } catch (e) {
      showError(e);
    }
  };
}
function events() {
  const term = $("#logQuery").value.toLowerCase().trim(),
    period = Number($("#logPeriod").value);
  const list = (data.events || []).filter(
    (e) =>
      (eventFilter === "all" || eventFilter === e.kind) &&
      (!period || nowSeconds() - e.at <= period) &&
      [e.text, logKinds[e.kind]].join(" ").toLowerCase().includes(term),
  );
  $("#logs").innerHTML = `<div class="filters">${Object.entries(logKinds)
    .map(
      ([k, v]) =>
        `<button class="${eventFilter === k ? "active" : ""}" data-event="${k}" aria-pressed="${eventFilter === k}">${v}</button>`,
    )
    .join("")}</div><div class="timeline">${
    list
      .slice(0, shownLogs)
      .map((e) => logItem(e))
      .join("") || empty("没有匹配的事件")
  }</div><div class="foot">共 ${list.length} 条${list.length > shownLogs ? action("moreLogs", "加载更多", "", "link") : ""}</div>`;
}
function sampleBars(r, baseline) {
  const samples = r?.samples || [];
  if (!samples.length)
    return `<div class="noTrial">${esc(r?.error || "等待采样")}</div>`;
  const max = Math.max(...samples, baseline?.avg || 0, 1);
  const baseY = 60 - ((baseline?.avg || 0) * 51) / max;
  const bars = samples
    .map((v, i) => {
      const step = 280 / samples.length,
        h = v < 0 ? 4 : Math.max(3, (v * 51) / max);
      return `<rect x="${(i + 0.16) * step}" y="${60 - h}" height="${h}" width="${step * 0.68}" rx="3" class="${v < 0 ? "loss" : ""}"><title>第 ${i + 1} 次 · ${v < 0 ? "无响应" : v + " ms"}</title></rect>`;
    })
    .join("");
  return `<svg class="sampleBars" role="img" aria-label="逐次延迟，红色为未响应" viewBox="0 0 280 64" preserveAspectRatio="none">${bars}${baseline?.received ? `<path d="M0 ${baseY}H280" stroke="currentColor" stroke-width="1.6" stroke-dasharray="4 4"/>` : ""}</svg>`;
}
function quality() {
  const tests = data.tests || [],
    n = data.network;
  const main = tests[metricIndex],
    base = tests[compareIndex];
  const choice = (id, idx, text) =>
    `<label>${text}<select id="${id}" ${tests.length < 2 ? "disabled" : ""}>${tests.length ? tests.map((t, i) => `<option value="${i}" ${i === idx ? "selected" : ""}>第 ${tests.length - i} 次 · ${time(t.at)}</option>`).join("") : "<option>暂无记录</option>"}${id === "baseline" ? `<option value="-1" ${idx < 0 || !base ? "selected" : ""}>不对比</option>` : ""}</select></label>`;
  const overview = ["本地网关", "公网 A", "公网 B"]
    .map((k, i) => {
      const r = main?.results[i],
        b = base?.results[i];
      const diff =
        r?.received && b?.received ? +(r.avg - b.avg).toFixed(1) : null;
      const times =
        r?.samples?.filter((v) => v >= 0).sort((a, b) => a - b) || [];
      const p95 = times[Math.ceil(times.length * 0.95) - 1];
      return `<section class="card result"><div class="line"><h2>${k}</h2><small>${esc(r?.target || ["192.168.31.1", "223.5.5.5", "1.1.1.1"][i])}</small></div>
  <div class="resultValue"><b>${r?.received ? clampNum(r.avg) : "—"}</b> ms ${diff != null ? `<span class="delta ${diff > 0 ? "rise" : diff < 0 ? "fall" : ""}">${diff > 0 ? "+" : ""}${diff.toFixed(1)} ms</span>` : ""}</div>
  ${sampleBars(r, b)}
  <div class="resultStats"><span>响应<b>${r ? `${r.received}/${r.sent}` : "—"}</b></span><span>P95<b>${p95 != null ? p95 + " ms" : "—"}</b></span><span>峰值<b>${r?.received ? r.max + " ms" : "—"}</b></span></div>${r?.error && r?.samples?.length ? `<p>${esc(r.error)}</p>` : ""}</section>`;
    })
    .join("");
  const guide = data.testing
    ? "正在采集新样本，完成后将自动切换到本次结果。"
    : !main
      ? "先在空闲时测一次，然后在上传大文件时复测。对比两次的网关和公网延迟。"
      : main.results.some((r) => !r.received || r.error)
        ? "部分目标没有有效应答。目标可能限制 ICMP，请结合实际应用的连接情况判断。"
        : main.results[0].received < main.results[0].sent
          ? "网关有未响应样本。建议检查本机连接，换用网线复测，再与公网目标对比。"
          : main.results.some((r) => r.received < r.sent)
            ? "网关响应完整，部分公网请求未收到应答。请在不同时段重复检测，单次未响应不足以确定故障。"
            : "本轮三个目标均完整响应。如果只有两个公网目标的延迟一起升高，建议对比空闲与上传时段的结果，检查带宽占用和代理路径。";
  $("#quality").innerHTML =
    `<div class="compareHead">${choice("focusRun", metricIndex, "查看结果")}${choice("baseline", compareIndex, "对比基准")}<small>柱高为单次延迟，虚线为基准均值</small></div>
 <div class="qualityGrid">${overview}</div><section class="card summary"><span class="tile blue">${icon("pulse")}</span><div><h3>${data.testing ? "正在检测" : "诊断建议"}</h3><p>${guide}</p>
 <p>${demo ? "课堂演示采用合成样本。" : `仅向三个固定目标各发送 10 次 ping。${n.tunnel ? ` 检测到虚拟网卡 ${esc(n.tunnel)}，公网结果可能受代理影响。` : ""}`} </p>
 <p class="sysNote">网卡 ${esc(n.adapter || n.name || "—")}　·　本机 ${esc(n.ip || "—")}　·　累计错误 ${n.errors ?? "—"}　·　累计丢弃 ${n.discards ?? "—"}</p></div></section>
 <section class="card history"><div class="tools"><h2>检测历史</h2><small>最近 ${tests.length} 次</small></div>${tests.length ? `<table><thead><tr><th>检测时间</th><th>网关均值</th><th>公网 A</th><th>公网 B</th></tr></thead><tbody>${tests.map((t, i) => `<tr class="${i === metricIndex ? "selected" : ""}"><td><button class="link" data-action="trial" data-value="${i}">${time(t.at)}</button><small>${i === metricIndex ? "当前结果" : i === compareIndex ? "对比基准" : "第 " + (tests.length - i) + " 次"}</small></td>${t.results.map((r) => `<td>${r.received ? clampNum(r.avg) + " ms" : "—"}<small>响应 ${r.received}/${r.sent}</small></td>`).join("")}</tr>`).join("")}</tbody></table>` : empty(viewOnly() ? "未保存检测记录" : "点击「开始检测」，记录第一组延迟样本。")}</section>`;
  $("#focusRun").onchange = (e) => switchTrial(+e.target.value);
  $("#baseline").onchange = (e) => {
    const v = +e.target.value;
    if (v === metricIndex && compareIndex >= 0) metricIndex = compareIndex;
    compareIndex = v === metricIndex ? -1 : v;
    quality();
  };
}
function switchTrial(i) {
  if (compareIndex === i) compareIndex = metricIndex;
  metricIndex = i;
  quality();
}
function paint() {
  $("#warning").hidden = !(data.problem || data.storage);
  $("#warning").textContent = [data.problem, data.storage]
    .filter(Boolean)
    .join(" ");
  $("#pageTitle").textContent = paths[tab];
  document.title = paths[tab] + " · LanDesk";
  const read = viewOnly();
  const stamp = `${time(data.checked, false)} 更新`;
  $("#sub").textContent = {
    home: read
      ? "只读观察 · 已暂停采集"
      : `${demo ? "课堂演练 · 数据均为模拟" : "本机采样 · 每 5 秒刷新"}　·　${stamp}`,
    devices: read
      ? "只读工作区 · 已暂停采集和写入"
      : `${demo ? "合成设备 · 刷新页面可重置" : "本机记录与导入清单"}　·　${stamp}`,
    topology: "选择接入节点筛选设备，点击终端查看详情与速率",
    quality: "对比网关与公网的往返延迟，保留最近 30 次检测",
    events: "查看设备变化和操作历史，最多保留 500 条",
    advisor: "根据本地样本和已保存的检测结果排查网络问题",
  }[tab];
  for (const id of Object.keys(paths)) $("#" + id).hidden = id !== tab;
  shellState();
  const refresh = action("refresh", "刷新", "update");
  const test = action(
    tab === "quality" ? "test" : "quickTest",
    data.testing ? "正在检测…" : tab === "quality" ? "开始检测" : "快速检测",
    "pulse",
    "primary",
  );
  $("#actions").innerHTML = read
    ? action("profiles", "网络工作区", "server")
    : {
        home: refresh + test,
        devices:
          refresh +
          (demo
            ? action("discover", "模拟新设备", "add", "primary")
            : action("import", "导入设备", "enter") +
              action("join", "接入路由器", "wifi", "primary")),
        quality: test,
        events: refresh,
      }[tab] || "";
  const run = $("#actions [data-action=test],#actions [data-action=quickTest]");
  if (run) run.disabled = data.testing || !!data.problem;
  renderDesk();
  if (tab === "home") renderHome();
  if (tab === "devices") drawRows();
  if (tab === "quality") quality();
  if (tab === "events") events();
}
async function uiAction(k, p) {
  const name = p.dataset.value;
  if (k === "toggleNav") {
    if (matchMedia("(max-width: 900px)").matches)
      $("#shade").hidden = !document.body.classList.toggle("drawerOpen");
    else
      setPref("nav", document.body.classList.toggle("slim") ? "slim" : "full");
  }
  if (k === "settings") preferences();
  if (k === "spot") spotlight();
  if (k === "theme") changeTheme();
  if (k === "stat" || k === "showPending") {
    if (name === "quality" || name === "topology") return navigate(name);
    resetFilters();
    filter = name || "pending";
    navigate("devices");
  }
  if (k === "quickTest") {
    navigate("quality");
    await act("test");
  }
  if (k === "trial") {
    switchTrial(+name);
    window.scrollTo(0, 0);
  }
  if (k === "period") {
    windowSize = +name;
    renderHome();
  }
  if (k === "rank") {
    rankKey = rankKey === "downMbps" ? "upMbps" : "downMbps";
    renderHome();
  }
  if (k === "sort") {
    desc = order === name ? !desc : name === "last";
    order = name;
    offset = 0;
    drawRows();
  }
  if (k === "pageNext" || k === "pagePrev") {
    offset = Math.max(0, offset + (k === "pageNext" ? pageSize : -pageSize));
    drawRows();
  }
  if (k === "mapNext" || k === "mapPrev") {
    mapOffset = Math.max(0, mapOffset + (k === "mapNext" ? 12 : -12));
    pickedNode = "";
    drawTopology();
  }
  if (k === "fit" || k === "zoomIn" || k === "zoomOut") {
    mapScale =
      k === "fit"
        ? 1
        : Math.max(0.8, Math.min(2, mapScale + (k === "zoomIn" ? 0.2 : -0.2)));
    drawTopology();
  }
  if (k === "fit") $(".board").scrollTo(0, 0);
  if (k === "moreLogs") {
    shownLogs += 30;
    events();
  }
  if (k === "moreRates") {
    rateLimit += 30;
    drawTopology();
  }
  if (k === "bulk" && !viewOnly()) bulkDialog();
  if (k === "unselect") {
    selected.clear();
    drawRows();
  }
  if (k === "selectedCSV" && !viewOnly())
    exportList(data.devices.filter((d) => selected.has(d.mac)));
}
document.addEventListener("change", (e) => {
  const el = e.target;
  if (!el.matches(".pick,#allOnPage") || viewOnly()) return;
  const keys =
    el.id === "allOnPage"
      ? currentRows.map((d) => d.mac)
      : [el.closest("tr").dataset.mac];
  for (const k of keys) {
    if (!el.checked) selected.delete(k);
    else if (selected.size < 512) selected.add(k);
    else {
      notice("单次最多选择 512 台设备");
      break;
    }
  }
  drawRows();
});
document.addEventListener("keydown", (e) => {
  if (stopped || !data) return;
  if (e.key === "Escape") {
    e.preventDefault();
    if (modal.open) modal.close();
    else closeNav();
    return;
  }
  if (modal.open) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    spotlight();
  }
  if (e.altKey && /^[1-6]$/.test(e.key)) {
    e.preventDefault();
    navigate(Object.keys(paths)[+e.key - 1]);
  }
});
window.addEventListener("resize", () => {
  if (innerWidth > 900) closeNav();
});
