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
  devices: "设备管理",
  topology: "网络拓扑",
  quality: "网络诊断",
  events: "事件记录",
  advisor: "诊断助手",
};
const modal = $("#modal");
let data,
  tab = "devices",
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
    paint();
  } catch (e) {
    if (!stopped) {
      $("#warning").hidden = false;
      $("#warning").textContent = demo
        ? "演示模块加载失败，请重新打开完整的演示目录。"
        : "连接已断开。请双击 LanDesk.exe，再刷新页面。";
    }
  } finally {
    if (request === revision && !stopped)
      pollID = setTimeout(() => sync(), data?.testing ? 1000 : 5000);
  }
}
function chart(points) {
  if (!points?.length) return '<p class="muted">等待下一次采样…</p>';
  const cap = Math.max(0.05, ...points.flatMap((p) => [p.up, p.down])) * 1.18;
  const path = (k) =>
    points
      .map(
        (p, i) =>
          `${i ? "L" : "M"}${((60 - points.length + i) * 600) / 59},${55 - (p[k] * 52) / cap}`,
      )
      .join(" ");
  const start = ((60 - points.length) * 600) / 59;
  return `<svg viewBox="0 0 600 58" preserveAspectRatio="none" class="chart" role="img" aria-label="最近五分钟本机收发速率折线图">
 <defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#3abf9c" stop-opacity=".25"/><stop offset="1" stop-color="#3abf9c" stop-opacity=".02"/></linearGradient></defs>
 <path d="M0 9H600M0 31H600M0 55H600" stroke="#ebf0f1" stroke-dasharray="4 5"/>
 <path fill="url(#fill)" d="${path("down")}L600 55H${start}Z"/>
 ${["down", "up"].map((k, i) => `<path fill="none" d="${path(k)}" stroke="${i ? "#7788e7" : "#09a389"}" stroke-linejoin="round" stroke-width="1.8" vector-effect="non-scaling-stroke"/>`).join("")}</svg>`;
}
function overview() {
  const n = data.network,
    q = data.points?.at(-1);
  const link = n.linkMbps
    ? n.linkMbps >= 1000
      ? n.linkMbps / 1000 + " Gbps"
      : n.linkMbps + " Mbps"
    : "";
  $("#routerText").innerHTML =
    `<div class="sync"><i class="dot ${data.problem ? "off" : ""}"></i>${data.problem ? "暂停采集" : demo ? "模拟网络" : "已连接本地网络"}</div>
 <h2>${demo ? "课堂实验室" : data.access?.site ? esc(data.access.site) : "小米 BE6500 Pro"}</h2><p>${esc(n.gateway || "未识别网关")}${link ? `<small>${link} · 本机链路</small>` : ""}</p>
 ${demo ? action("lab", "查看课堂练习", "external", "walk") : data.problem ? "" : `<a href="http://192.168.31.1/" rel="noreferrer noopener" target="_blank">打开路由器后台 ${icon("external")}</a>`}`;
  $("#speed").innerHTML =
    `<div class="line"><h3>本机流量</h3><small>最近 5 分钟 · 每 5 秒采样</small></div>
 <div class="speeds">${["down", "up"].map((k, i) => `<div><div class="legend ${k}">${i ? "上传" : "下载"}</div><b>${q ? q[k].toFixed(2) : "—"}</b><small>Mbps</small></div>`).join("")}</div>${chart(data.points)}`;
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
function drawRows() {
  const all = data.devices,
    known = all.filter((d) => d.known).length;
  const filters = [
    ["all", "全部设备", all.length],
    ["pending", "待确认", all.length - known],
    ["known", "已确认", known],
  ];
  $("#filters").innerHTML = filters
    .map(
      ([k, t, n]) =>
        `<button class="${filter === k ? "active" : ""}" data-filter="${k}" aria-pressed="${filter === k}">${t} <b class="${n && k === "pending" ? "flag" : ""}">${n}</b></button>`,
    )
    .join("");
  const groups = Array.from(new Set(all.map((d) => d.group || "未分组")));
  const select = $("#group");
  if (select.dataset.groups !== JSON.stringify(groups.sort())) {
    select.dataset.groups = JSON.stringify(groups);
    const old = select.value;
    select.innerHTML =
      '<option value="">全部分组</option>' +
      groups.map((g) => `<option>${esc(g)}</option>`).join("");
    select.value = groups.includes(old) ? old : "";
  }
  const q = $("#search").value.trim().toLowerCase();
  const priority = (d) => (d.status === "self" ? 0 : d.known ? 2 : 1);
  const list = all
    .filter(
      (d) =>
        (filter === "all" || (filter === "known") === d.known) &&
        (!select.value || (d.group || "未分组") === select.value) &&
        [
          label(d),
          d.owner,
          d.mac,
          d.ip,
          d.group,
          d.note,
          data.router?.clients?.[d.mac]?.node,
        ]
          .join(" ")
          .toLowerCase()
          .includes(q),
    )
    .sort(
      (a, b) =>
        priority(a) - priority(b) ||
        b.first - a.first ||
        a.ip.localeCompare(b.ip, "en", { numeric: true }),
    );
  $("#rows").innerHTML = list.length
    ? `<table class="inventory"><thead><tr><th>设备名称</th><th>IP / MAC 地址</th><th>归属与分组</th><th>连接记录</th><th>最近记录</th><th>操作</th></tr></thead><tbody>
 ${list
   .map((d) => {
     const [ic, c] = deviceIcon(d);
     return `<tr data-mac="${esc(d.mac)}"><td><div class="device"><span class="tile ${c}">${icon(ic)}</span><div><strong>${esc(label(d))}</strong><small>${d.known ? "已确认" : '<span class="chip check">待确认</span>'}</small></div></div></td>
  <td class="addr">${esc(d.ip || "—")}<small>${esc(d.mac)}</small></td>
  <td>${esc(d.owner || "未指定")}<small>${esc(d.group || "未分组")}</small></td>
<td>${renderConnection(d)}</td>
  <td>${time(d.last)}</td><td><button class="link" aria-label="${viewOnly() ? "查看" : "管理"} ${esc(label(d))}">${viewOnly() ? "查看" : "管理"}</button></td></tr>`;
   })
   .join("")}</tbody></table>`
    : `<div class="empty">${all.length ? "没有符合条件的设备" : "暂无设备记录"} ${all.length ? action("clear", "重置筛选", "", "link") : ""}</div>`;
  $("#explain").textContent =
    `显示 ${list.length} 台 · ${demo ? "仅含课堂示例，刷新页面即可重置" : "缓存不代表实时在线，完整名单请从路由器后台核对"}`;
}
function quality() {
  const tests = data.tests || [],
    latest = tests[0],
    n = data.network;
  const hint = latest?.results.some((r) => r.error || !r.received)
    ? "部分目标没有有效结果，可能未响应 ICMP。请结合实际应用的连通性判断。"
    : latest?.results[0]?.received < latest?.results[0]?.sent
      ? "本次网关有未响应样本。请先核对本机连接，再复测。"
      : "空闲和上传大文件时各测一次。若网关延迟稳定、两个公网目标同时明显变慢，再检查宽带占用和代理路径。";
  $("#quality").innerHTML = `<div class="qualityGrid">${[
    "本地网关",
    "公网 A",
    "公网 B",
  ]
    .map((name, i) => {
      const r = latest?.results[i];
      return `<section class="card result"><div class="line"><h3>${name}</h3><small>${["192.168.31.1", "223.5.5.5", "1.1.1.1"][i]}</small></div><p><b>${r?.received ? r.avg.toFixed(1) : "—"}</b> ms · 平均延迟</p>
 <p>${r ? `响应 ${r.received}/${r.sent} 次 · 峰值 ${r.received ? r.max + " ms" : "—"}` : "等待首次检测"}</p>${r?.error ? `<p>${esc(r.error)}</p>` : ""}</section>`;
    })
    .join("")}</div>
 <section class="card summary"><h3>${data.testing ? "正在采集样本，完成后自动更新" : "如何判断延迟"}</h3><p>${hint}</p>
 <p>${demo ? "本次演练使用合成样本。" : `仅测固定三个目标，各发 10 次 ping。${n.tunnel ? "检测到虚拟网络接口 " + esc(n.tunnel) + "，公网成绩可能受代理影响。" : ""}`}</p>
 <p>网卡 ${esc(n.adapter || "—")}　·　本机 IP ${esc(n.ip || "—")}　·　累计错误 ${n.errors}　·　累计丢弃 ${n.discards}</p></section>
 <section class="card history"><h2>检测历史</h2>${tests.length ? `<table><thead><tr><th>检测时间</th><th>网关均值</th><th>公网 A 均值</th><th>公网 B 均值</th></tr></thead><tbody>${tests.map((t) => `<tr><td>${time(t.at)}</td>${t.results.map((r) => `<td>${r.received ? r.avg.toFixed(1) + " ms" : "—"}<small>响应 ${r.received}/${r.sent}</small></td>`).join("")}</tr>`).join("")}</tbody></table>` : '<div class="empty">点击「开始检测」，记录第一组延迟样本。</div>'}</section>`;
}
function events() {
  const names = {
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
  const list = (data.events || []).filter(
    (e) => eventFilter === "all" || e.kind === eventFilter,
  );
  $("#events").innerHTML =
    `<div class="tools"><div class="filters">${Object.entries(names)
      .map(
        ([k, v]) =>
          `<button data-event="${k}" class="${k === eventFilter ? "active" : ""}">${v}</button>`,
      )
      .join("")}</div></div>` +
    (list
      .map(
        (e) =>
          `<div class="event"><span class="tile ${["new", "alert"].includes(e.kind) ? "amber" : "teal"}">${icon({ new: "box", alert: "pulse", node: "wifi", online: "save", offline: "exit", site: "server", import: "enter", test: "pulse", edit: "edit", change: "update" }[e.kind])}</span><span>${esc(e.text)}</span><small>${time(e.at)}</small></div>`,
      )
      .join("") || '<div class="empty">暂无相关事件</div>');
}
function paint() {
  $("#warning").hidden = !(data.problem || data.storage);
  $("#warning").textContent = [data.problem, data.storage]
    .filter(Boolean)
    .join(" ");
  document
    .querySelectorAll("[data-tab]")
    .forEach((btn) => btn.classList.toggle("current", btn.dataset.tab === tab));
  $("#pageTitle").textContent = paths[tab];
  $("#sub").textContent = {
    devices: viewOnly()
      ? "只读工作区 · 已暂停采集和写入"
      : `${demo ? "合成设备 · 刷新页面可重置" : "本机记录与导入清单"}　·　${time(data.checked, false)} 更新`,
    topology: "按接入节点查看设备与带宽，未报告的速率显示为横线",
    advisor: "基于本机采样和已保存的诊断结果回答问题",
    quality: "比较局域网和公网延迟，保留最近 30 次结果",
    events: "按时间查看设备发现、资料变更和检测记录，最多保留 500 条",
  }[tab];
  for (const id of Object.keys(paths)) $("#" + id).hidden = id !== tab;
  $("#overview").hidden = !["quality", "devices"].includes(tab);
  const refresh = action("refresh", "刷新", "update");
  $("#actions").innerHTML =
    tab === "devices"
      ? refresh +
        (demo
          ? action("discover", "模拟新设备", "add", "primary")
          : action("import", "导入设备", "enter", "primary"))
      : tab === "events"
        ? refresh
        : action(
            "test",
            data.testing ? "正在检测…" : "开始检测",
            "pulse",
            "primary",
          );
  if (tab === "quality")
    $("[data-action=test]").disabled = data.testing || !!data.problem;
  if (!$("#overview").hidden) overview();
  renderDesk();
  if (tab === "devices") drawRows();
  if (tab === "quality") quality();
  if (tab === "events") events();
}
function dialog(title, content) {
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
 ${recordPanel(d)}<form id="edit"><label>设备名称<input name="name" value="${esc(d.name)}" placeholder="例如，书房的打印机" maxlength="80"></label>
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
function exportList() {
  const quote = (x) => {
    let s = String(x || "");
    if (/^[\s\u200b\ufeff]*[=+@\-＝＋＠－]/.test(s)) s = "'" + s;
    return `"${s.replaceAll('"', '""')}"`;
  };
  const csv = [
    "名称,MAC,IP,归属人,分组,备注",
    ...data.devices.map((d) =>
      [
        d.name,
        d.mac,
        d.ip,
        d.owner,
        d.group,
        d.note,
        data.router?.clients?.[d.mac]?.node,
      ]
        .map(quote)
        .join(","),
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
      : `<h3>补齐设备清单</h3><p>本机版每 5 秒读取 Windows 已有的网络缓存。使用「接入路由器」连接浏览器扩展或导入带速率的快照。也可以从后台复制基础清单至「导入设备」。手机使用私有地址时，同一台设备可能出现多条记录。</p>
 <h3>理解连接记录</h3><p>「近期可达」表示系统近期确认过连接。「缓存记录」与「历史记录」不能证明此刻在线。最近记录是本应用的记录时间。新 MAC 会触发页面提醒并保留为待确认。</p>
 <h3>本机权限和数据</h3><p>本应用不会扫描网段、收集路由器密码或执行断网。设备资料和历史记录在 %LOCALAPPDATA%\\LanDesk 下存储。CSV 会包含设备标识，请勿公开。导出包含全部设备资料，不包含诊断历史和确认状态。</p><p>右上角可退出应用。关闭所有页面后，服务约 10 分钟自动停止。</p>`,
  );
}
function resetFilters() {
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
      '<main class="wrap"><section class="card summary"><h2>LanDesk 已退出</h2><p>可以关闭此页面。需要再次使用时，双击 LanDesk.exe。</p></section></main>';
  }
}
document.addEventListener("click", async (e) => {
  if (!data || stopped) return;
  const p = e.target.closest("button,tr[data-mac]");
  if (!p) return;
  const d = p.dataset;
  try {
    if (d.tab) {
      tab = d.tab;
      paint();
    }
    if (d.filter) {
      filter = d.filter;
      drawRows();
    }
    if (d.event) {
      eventFilter = d.event;
      events();
    }
    if (d.action) {
      await act(d.action);
      await deskAction(d.action, p);
    }
    const mac = p.closest("[data-mac]")?.dataset.mac;
    if (mac) edit(data.devices.find((d) => d.mac === mac));
  } catch (err) {
    showError(err);
  }
});
$("#searchBox").insertAdjacentHTML("afterbegin", icon("search"));
$("#search").oninput = drawRows;
$("#group").onchange = drawRows;
$("#mode").innerHTML =
  icon(demo ? "laptop" : "server") + (demo ? "教学演示" : "本机运行");
$("#help").innerHTML = icon("info");
$("#help").onclick = help;
$("#export").innerHTML = icon("enter") + "导出清单";
$("#export").onclick = exportList;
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
sync();
