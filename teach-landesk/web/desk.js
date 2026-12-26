"use strict";
let receivingUntil = 0,
  receiverTimeout = 0,
  approvedSender = false,
  receivingBusy = false,
  lastReceived = 0,
  topologyNode = "",
  sortRate = "downMbps",
  question = "",
  receiveGeneration = 0;
const viewOnly = () => !!data?.access?.readOnly;
const nowSeconds = () => Math.floor(Date.now() / 1000);
const activeEntry = (c) =>
  !!c &&
  !data.problem &&
  !viewOnly() &&
  nowSeconds() - c.at <= 90 &&
  c.at <= nowSeconds() + 2;
const client = (d) => data.router?.clients?.[d.mac];
const kind = (v) =>
  ({
    wired: "有线",
    wifi: "无线",
    "2.4G": "2.4 GHz",
    "5G": "5 GHz",
    "6G": "6 GHz",
  })[v] || "链路未知";
const speedText = (x) => (Number.isFinite(x) ? x.toFixed(2) : "—");
function reported(c) {
  if (!activeEntry(c)) return c ? "历史快照" : "未报告";
  return c.online === true ? "在线" : c.online === false ? "离线" : "状态未知";
}
function renderConnection(d) {
  const c = client(d);
  if (c)
    return `<span class="chip ${activeEntry(c) && c.online === true ? "" : "neutral"}">${reported(c)}</span><small>${esc(c.node || kind(c.link))} · ${time(c.at, false)}</small>`;
  return `<span class="chip ${["stale", "record"].includes(d.status) ? "neutral" : ""}">${statusNames[d.status]}</span><small>${d.imported ? "已导入清单" : d.status === "self" ? "本地网卡" : "邻居缓存"}</small>`;
}
function recordPanel(d) {
  const c = client(d);
  if (!c) return "";
  const rows = (c.samples || []).slice(-12).reverse();
  return `<details class="record"><summary>${esc(c.node || "节点未知")} · ${kind(c.link)} · ${reported(c)}</summary>
 <p>最近快照 ${time(c.at)} · 速率单位 Mbps</p>
 ${rows.length ? `<table><thead><tr><th>采样时间</th><th>下载</th><th>上传</th></tr></thead><tbody>${rows.map((s) => `<tr><td>${time(s.at, false)}</td><td>${speedText(s.downMbps)}</td><td>${speedText(s.upMbps)}</td></tr>`).join("")}</tbody></table>` : "暂无速率样本"}</details>`;
}
function viewRecord(d) {
  dialog(
    "查看设备",
    `<div class="detail">${esc(label(d))} · ${esc(d.mac)}<p>${esc(d.ip || "未记录 IP")} · ${esc(d.owner || "未指定")} · ${esc(d.group || "未分组")}</p><p>${esc(d.note || "")}</p></div>${recordPanel(d)}<p>观察模式保留历史读数，不更新真实网络。</p>`,
  );
}
function renderDesk() {
  const read = viewOnly();
  if (tab === "topology") {
    $("#actions").innerHTML = demo
      ? action("load", "模拟高负载", "pulse", "primary")
      : read
        ? action("profiles", "网络工作区", "server")
        : action("profiles", "网络工作区", "server") +
          action("join", "接入路由器", "wifi", "primary");
    drawTopology();
  }
  if (tab === "advisor") {
    $("#actions").innerHTML = action("guide", "使用说明", "info");
    drawAdvisor();
  }
  if (tab === "events" && !read)
    $("#actions").insertAdjacentHTML(
      "beforeend",
      action("audit", "导出全部记录", "enter"),
    );
  const bar = $("#connectionBar");
  bar.hidden = !["topology", "devices"].includes(tab) || read || demo;
  if (!bar.hidden) {
    const last = data.router?.last;
    const summary = last
      ? `上次快照 ${time(last)} · ${data.router.count} 台 · ${activeEntry({ at: last }) ? "90 秒内" : "已过期"}`
      : "尚未收到路由器快照，仅有缓存和已导入的资料";
    bar.innerHTML = receivingUntil
      ? `<span class="syncMode"><i class="dot"></i> ${approvedSender ? "自动接收中" : "等待首次预览"} · ${time(Math.floor(receivingUntil / 1000), false)} 结束</span>${action("stopReceive", "停止接收", "close", "link")}`
      : `<span>${summary}</span>${action("gotoTopology", "查看节点与带宽", "external", "link")}`;
    if (tab === "topology" && !receivingUntil)
      bar.querySelector("button").remove();
  }
}
function profileDialog() {
  if (demo) return help();
  const entries = data.access?.sites || [];
  dialog(
    "网络工作区",
    `<p>按网关分别保存资料。每次只读取当前连接的物理网络，其他工作区可查看上次保存的台账。</p>
 ${entries.map((s) => `<div class="profile"><div><strong>${esc(s.name || "默认网络")}</strong><small> ${s.count} 台 · ${s.pending} 台待确认</small></div>${s.name === data.access.site ? '<span class="chip">当前</span>' : `<button class="minor" data-action="useSite" data-label="${esc(s.name)}">查看</button>`}</div>`).join("")}
 ${
   viewOnly()
     ? "<p>当前为只读观察模式。</p>"
     : `<h3>绑定另一台路由器</h3><p>连接到另一台网关同为 192.168.31.1 的授权路由器后，可按其物理地址建立独立工作区。并非远程控制。</p>
 <label>工作区名称<input id="siteName" maxlength="24" placeholder="例如 办公室"></label><div class="rowActions">${action("createSite", "识别并绑定", "add", "primary")}</div>`
 }`,
  );
}
function auditExport() {
  const b = new Blob(
    [
      JSON.stringify(
        { format: "LanDesk-events-1", events: data.events || [] },
        null,
        2,
      ),
    ],
    { type: "application/json" },
  );
  const ref = URL.createObjectURL(b);
  const a = document.createElement("a");
  a.href = ref;
  a.download = `LanDesk-events-${Date.now()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(ref), 1000);
}
function parseReadings(value) {
  const raw = value.trim();
  if (!raw || raw.length > 262144) throw Error("请粘贴不超过 256 KiB 的快照");
  if (raw.startsWith("[")) {
    const rows = JSON.parse(raw);
    if (!Array.isArray(rows)) throw Error("请选择数组形式的快照");
    return rows;
  }
  const lines = raw
    .replaceAll("\r", "")
    .split("\n")
    .filter((s) => s.trim());
  const columns = lines
    .shift()
    .split("\t")
    .map((s) => s.trim());
  const names = new Map(
    Object.entries({
      名称: "name",
      设备名称: "name",
      MAC: "mac",
      MAC地址: "mac",
      IP: "ip",
      IP地址: "ip",
      节点: "node",
      接入节点: "node",
      连接: "link",
      接入方式: "link",
      在线: "online",
      状态: "online",
      下载Mbps: "downMbps",
      上传Mbps: "upMbps",
    }),
  );
  const keys = columns.map((k) => names.get(k) || k);
  if (
    !keys.includes("mac") ||
    new Set(keys).size !== keys.length ||
    keys.some(
      (k) =>
        ![
          "name",
          "ip",
          "mac",
          "online",
          "link",
          "node",
          "downMbps",
          "upMbps",
        ].includes(k),
    )
  )
    throw Error("请按照下方列名使用制表符分隔，或使用 JSON 数组");
  return lines.map((line, i) => {
    const parts = line.split("\t");
    if (parts.length > keys.length) throw Error(`第 ${i + 2} 行比表头多出字段`);
    return Object.fromEntries(
      keys.map((k, j) => {
        let v = parts[j]?.trim() || "";
        if (["downMbps", "upMbps"].includes(k)) {
          if (!v || v === "—") v = null;
          else if (!/^\d+(?:\.\d+)?$/.test(v))
            throw Error(`第 ${i + 2} 行的速率须为非负数字，单位 Mbps`);
          else v = Number(v);
        }
        if (k === "online") {
          const t = new Map([
            ["在线", true],
            ["离线", false],
            ["true", true],
            ["false", false],
            ["1", true],
            ["0", false],
            ["", null],
            ["未知", null],
          ]);
          if (!t.has(v)) throw Error("在线状态只接受 在线、离线、未知 或留空");
          v = t.get(v);
        }
        if (k === "link")
          v =
            new Map([
              ["有线", "wired"],
              ["无线", "wifi"],
              ["Wi-Fi", "wifi"],
            ]).get(v) || v;
        return [k, v];
      }),
    );
  });
}
function endReceiving() {
  clearTimeout(receiverTimeout);
  receivingUntil = 0;
  approvedSender = false;
  receiveGeneration++;
  lastReceived = 0;
  if (!demo)
    window.postMessage(
      { type: "landesk:receiver:v1", ready: false },
      location.origin,
    );
}
function listenRouter() {
  endReceiving();
  receivingUntil = Date.now() + 30 * 60 * 1000;
  window.postMessage(
    { type: "landesk:receiver:v1", ready: true },
    location.origin,
  );
  receiverTimeout = setTimeout(
    () => {
      endReceiving();
      renderDesk();
      notice("接收时间已到，请重新开启");
    },
    30 * 60 * 1000,
  );
  modal.close();
  renderDesk();
  notice("已允许接收 30 分钟，请在同一浏览器打开小米终端列表并点击扩展");
}
function join() {
  if (demo || viewOnly()) return;
  if (data.problem) return notice(data.problem);
  dialog(
    "接入路由器",
    `<p>在同一个 Chrome 或 Edge 窗口中打开本机工作台与 <a href="http://192.168.31.1/" target="_blank" rel="noopener noreferrer">小米路由器后台 ↗</a>。扩展只读取可见表格，不需要提供密码。</p>
 <div class="detail"><h3>浏览器扩展同步</h3><p>先确认工作台端口是 4314 或 14314。从本机交付目录加载「extension」文件夹，刷新本页。点开启接收，再在已登录的终端列表页点击扩展。第一次须预览确认，之后可选择自动合并。</p>
 ${receivingUntil ? action("stopReceive", "停止接收", "close", "minor") : action("allow", "开启接收 30 分钟", "wifi", "primary")}</div>
 <h3>手动录入快照</h3><p>支持从表格粘贴带表头的数据，或粘贴 JSON 数组。仅 MAC 必填。速率用 Mbps，未报告的值留空。简易清单可用「导入设备」。</p>
 <label>制表符分隔的快照<textarea rows="4" id="telemetry" placeholder="粘贴终端快照，不要粘贴密码或会话信息"></textarea></label>
 <small>可使用以下列名。名称、MAC、IP、节点、连接、在线、下载Mbps、上传Mbps。连接可填有线、无线、2.4G、5G、6G。</small>
 <div class="rowActions">${action("header", "填入表头", "", "link")}${action("review", "预览快照", "enter", "primary")}</div>`,
  );
}
async function previewSnapshot(input) {
  const generation = receiveGeneration;
  const v = await api("router/preview", input);
  const fromExt = input.source === "browser";
  if (fromExt && (!receivingUntil || generation !== receiveGeneration)) return;
  dialog(
    "核对终端快照",
    `<p>共 ${v.total} 台，新增 ${v.added} 台。只合并本次明确上报的字段，已有备注和归属会保留。</p><div class="preview">
 ${v.rows.map((r) => `<div><strong>${esc(r.name || "未命名")}</strong>　${esc(r.mac)}　${esc(r.ip)}<br>${esc(r.node || "节点未知")} · ${kind(r.link)} · ${r.online === true ? "在线" : r.online === false ? "离线" : "状态未知"} · ↓ ${speedText(r.downMbps)} / ↑ ${speedText(r.upMbps)} Mbps</div>`).join("")}
 </div>
 ${fromExt ? '<label class="checkline"><input id="ongoing" type="checkbox">本次接收期间自动合并后续快照</label>' : ""}
 <div class="rowActions">${action("close", "取消")}<button id="commitSnap" class="primary">确认同步 ${v.total} 台</button></div>`,
  );
  const submit = $("#commitSnap");
  submit.onclick = async () => {
    submit.disabled = true;
    const keep = fromExt && $("#ongoing").checked;
    try {
      if (
        fromExt &&
        (!receivingUntil ||
          generation !== receiveGeneration ||
          Date.now() >= receivingUntil)
      )
        throw Error("本次接收已过期");
      await api("router/sync", input);
      if (fromExt) {
        if (keep) approvedSender = true;
        else endReceiving();
      }
      modal.close();
      await sync();
      notice(`已同步 ${v.total} 台，新增 ${v.added} 台`);
    } catch (e) {
      showError(e);
    } finally {
      submit.disabled = false;
    }
  };
}
window.addEventListener("message", async (e) => {
  if (
    e.source !== window ||
    e.origin !== location.origin ||
    e.data?.type !== "landesk:router:v1"
  )
    return;
  if (
    !data ||
    demo ||
    viewOnly() ||
    data.problem ||
    stopped ||
    !receivingUntil ||
    Date.now() >= receivingUntil ||
    receivingBusy ||
    Date.now() - lastReceived < 3000 ||
    (!approvedSender && modal.open)
  )
    return;
  if (
    !Array.isArray(e.data.rows) ||
    !e.data.rows.length ||
    e.data.rows.length > 512
  )
    return;
  const input = { source: "browser", rows: e.data.rows };
  receivingBusy = true;
  lastReceived = Date.now();
  try {
    if (approvedSender) {
      await api("router/sync", input);
      await sync();
    } else await previewSnapshot(input);
  } catch (e) {
    notice(e.message);
    endReceiving();
  } finally {
    receivingBusy = false;
  }
});
window.addEventListener("pagehide", () => {
  if (receivingUntil) endReceiving();
});

function drawAdvisor() {
  const el = $("#advisor");
  if (el.children.length) return;
  const prompts = [
    "谁在占用上传带宽？",
    "网络卡顿怎么排查？",
    "有哪些待确认设备？",
    "哪些设备已经离线？",
    "最近发生了什么变化？",
    "网络可以怎么优化？",
  ];
  el.innerHTML = `<div class="adviceLayout">
 <div class="card assistantCard"><div class="sectionHead"><h2>问问当前网络</h2><span class="chip">本地规则</span></div>
 <form id="askForm"><input maxlength="120" required id="question" aria-label="网络问题" placeholder="例如，哪台设备下载最多？" autocomplete="off"><button class="primary">查询</button></form>
 <div class="promptList">${prompts.map((q) => `<button data-action="suggest" data-q="${q}">${q}</button>`).join("")}</div>
 <div id="answer"></div></div>
 <aside>
 <div class="card notebook"><span class="tile teal">${icon("pulse")}</span><h3>判断依据</h3>
 <p>查询只读取当前工作区。问答会列出依据和可复查的操作，不会更改配置。</p>
 <p>${demo ? "演示使用合成数据。可在网络拓扑中模拟高负载后重新提问。" : "速率依据最近 90 秒的终端快照。未接入路由器时，只能分析本机数据。"}</p></div>
 ${demo || viewOnly() ? "" : `<div class="card notebook"><h3>本机 AI 解读</h3><p>可选 Ollama。只向本机 11434 端口提交汇总数字，不传设备标识、备注和问题原文。只使用可信的本机离线模型。</p>${action("models", "查找已安装模型", "server")}<div id="models"></div><div id="interpret" class="answerText"></div></div>`}
 </aside></div>`;
  $("#askForm").onsubmit = (e) => {
    e.preventDefault();
    askQuestion($("#question").value);
  };
  askQuestion(question || prompts[1]);
}
function askQuestion(value) {
  question = value.trim();
  if (!question) return;
  $("#question").value = question;
  const result = window.LanAdvisor.ask(
    viewOnly() ? { ...data, problem: "当前为观察模式，仅展示历史数据" } : data,
    question,
  );
  const list = (arr) => arr.map((v) => `<li>${esc(v)}</li>`).join("");
  const rows = result.macs
    .map((mac) => data.devices.find((d) => d.mac === mac))
    .filter(Boolean)
    .slice(0, 10);
  $("#answer").innerHTML =
    `<div class="answerHead"><strong>${esc(result.title)}</strong><small>${time(nowSeconds(), false)} 的结果</small></div>
 <p class="answerText">${esc(result.answer)}</p>
 <div class="match">${rows.map((d) => `<button data-action="look" data-key="${esc(d.mac)}">${esc(label(d))} ${icon("external")}</button>`).join("")}</div>
 ${result.evidence.length ? `<h3>依据</h3><ul>${list(result.evidence)}</ul>` : ""}
 ${result.suggestions.length ? `<h3>下一步</h3><ol>${list(result.suggestions)}</ol>` : ""}<div>${action("repeat", "重新查询", "update", "link")}</div>`;
}
async function deskAction(k, p) {
  if (k === "profiles") profileDialog();
  if (k === "node" || k === "allNodes") {
    mapOffset = 0;
    pickedNode = "";
    rateLimit = 30;
    topologyNode =
      k === "node" && topologyNode !== p.dataset.label ? p.dataset.label : "";
    drawTopology();
  }
  if (k === "byUp" || k === "byDown") {
    sortRate = k === "byUp" ? "upMbps" : "downMbps";
    drawTopology();
  }
  if (k === "useSite" || k === "createSite") {
    const name = k === "createSite" ? $("#siteName").value : p.dataset.label;
    endReceiving();
    await api("site", { name, create: k === "createSite" });
    modal.close();
    question = "";
    await sync();
  }
  if (k === "guide") help();
  if (k === "join") join();
  if (k === "audit") auditExport();
  if (k === "allow") listenRouter();
  if (k === "stopReceive") {
    endReceiving();
    modal.close();
    renderDesk();
    notice("已停止接收");
  }
  if (k === "header") {
    $("#telemetry").value =
      "名称\tMAC\tIP\t节点\t连接\t在线\t下载Mbps\t上传Mbps\n";
    $("#telemetry").focus();
  }
  if (k === "review")
    await previewSnapshot({
      source: "manual",
      rows: parseReadings($("#telemetry").value),
    });
  if (k === "look") {
    const d = data.devices.find((d) => d.mac === p.dataset.key);
    if (d) edit(d);
  }
  if (k === "gotoTopology") {
    navigate("topology");
  }
  if (k === "suggest") askQuestion(p.dataset.q);
  if (k === "repeat") askQuestion(question);
  if (demo && (k === "load" || k === "toggleDemo")) {
    await api(k === "load" ? "load" : "disconnect", { mac: p.dataset.key });
    await sync();
    notice(
      k === "load"
        ? "已模拟持续上传，请在诊断助手查询带宽。"
        : "已更新模拟连接状态",
    );
  }
  if (k === "models" && !demo) {
    p.disabled = true;
    const panel = $("#models");
    try {
      const result = await api("ollama/models");
      panel.innerHTML = result.models.length
        ? `<select id="localModel" aria-label="本地模型">${result.models.map((m) => `<option>${esc(m)}</option>`).join("")}</select>${action("infer", "解读汇总数据", "pulse", "primary")}`
        : "没有可用的本机模型";
    } catch (e) {
      panel.textContent = e.message;
    } finally {
      p.disabled = false;
    }
  }
  if (k === "infer" && !demo) {
    const panel = $("#interpret");
    panel.textContent = "正在生成…";
    p.disabled = true;
    try {
      const r = await api("ollama/interpret", {
        model: $("#localModel").value,
      });
      panel.textContent = "模型建议，请核对实际数据。\n" + r.text;
    } catch (e) {
      panel.textContent = e.message;
    } finally {
      p.disabled = false;
    }
  }
}
