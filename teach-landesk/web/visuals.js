"use strict";
let windowSize = 60,
  pickedNode = "",
  mapScale = 1,
  mapOffset = 0;
const glyphs = {
  home: "M4 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  devices: "M3 4h15v6M9 17H3V4M6 20h5M9 17v3m5-10h7v11h-7zm3 8h1",
  topology: "M9 3h6v5H9zM3 16h6v5H3zm12 0h6v5h-6zM12 8v4m-6 4v-4h12v4",
  quality: "M2 12h5l3-9 4 18 3-9h5",
  events: "M6 3h12v18H6zM9 8h6M9 12h6M9 16h3M3 7h3m-3 5h3m-3 5h3",
  advisor:
    "M10 3c.5 6 2.3 8 8 9-5.7 1-7.5 3-8 9-.7-6-2.5-8-8-9 5.5-1 7.3-3 8-9ZM19 2v6m-3-3h6m-3 12v4m-2-2h4",
  moon: "M21 14A9.3 9.3 0 0 1 10 3a9 9 0 1 0 11 11Z",
  sun: "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  panel: "M3 4h18v16H3zM9 4v16",
  gear: "M5 7h5m4 0h7M3 17h10m4 0h4M11 4v6H7V4zm6 10v6h-4v-6z",
  bell: "M6 9a6 6 0 0 1 12 0c0 5 2 6 2 8H4c0-2 2-3 2-8M10 20q2 2 4 0M12 2v1",
  down: "M12 4v16m-6-6 6 6 6-6",
  up: "M12 20V4m-6 6 6-6 6 6",
  swap: "M8 4v16m-4-4 4 4 4-4m4 4V4m-4 4 4-4 4 4",
  right: "m9 6 6 6-6 6",
  left: "m15 6-6 6 6 6",
  more: "m6 9 6 6 6-6",
  globe:
    "M22 12a10 10 0 1 0-20 0 10 10 0 1 0 20 0M2 12h20M12 2q-8 10 0 20M12 2q8 10 0 20",
  wire: "M4 3h16v13h-4v4H8v-4H4zm4 4v3m4-3v3m4-3v3",
  eye: "M2 12Q12 -3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  minus: "M5 12h14",
  focus: "M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6",
  shield: "M12 2 4 6v6q0 6 8 10 8-4 8-10V6zm-4 10 3 3 5-6",
  check: "M21 12a9 9 0 1 1-9-9m-4 9 3 3L21 4",
  transfer: "M7 3v18m-4-4 4 4 4-4m6 4V3m-4 4 4-4 4 4",
  bulb: "M8 17c0-4-3-4-3-8a7 7 0 1 1 14 0c0 4-3 4-3 8zM10 21h4",
  sort: "m8 9 4-4 4 4m0 6-4 4-4-4",
  timeline: "M4 5h16M4 12h16M4 19h16",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  alert: "M12 3 2 21h20zM12 9v5m0 3v.1",
  folder: "M3 5h7l2 3h9v12H3z",
  copy: "M9 9h12v12H9zm7-4V3H3v13h2",
};
function gatewayArt() {
  return `<svg class="hardware" viewBox="0 0 310 190" aria-hidden="true">
<defs>
<linearGradient id="slab" x2=".8" y2="1"><stop stop-color="#f4fbff"/><stop offset=".55" stop-color="#eaf1ff"/><stop offset="1" stop-color="#a6bbec"/></linearGradient>
<linearGradient id="bodywall"><stop stop-color="#acbfe6"/><stop offset=".15" stop-color="#e5efff"/><stop offset=".32" stop-color="#fff"/><stop offset=".56" stop-color="#f5f8ff"/><stop offset=".75" stop-color="#a9bfe9"/><stop offset="1" stop-color="#758dcb"/></linearGradient>
<linearGradient id="lid" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f0f8ff"/><stop offset="1" stop-color="#c7d8f8"/></linearGradient>
<linearGradient id="rim"><stop stop-color="#4a73ff"/><stop offset=".5" stop-color="#727aff"/><stop offset=".8" stop-color="#409fff"/><stop offset="1" stop-color="#1b4ddc"/></linearGradient>
<pattern id="mesh" width="3" height="3" patternUnits="userSpaceOnUse"><circle cx=".8" cy="1" r=".85" fill="#869bd1"/></pattern>
<pattern id="grid" width="62" height="32" patternUnits="userSpaceOnUse"><path d="m0 0 62 32m0-32L0 32" fill="none" stroke="#5881d5" stroke-width=".6" opacity=".27"/></pattern>
<radialGradient id="glow"><stop stop-color="#3466ff" stop-opacity=".42"/><stop offset="1" stop-color="#497aff" stop-opacity="0"/></radialGradient>
</defs>
<rect width="310" height="190" fill="url(#grid)"/>
<ellipse cx="155" cy="121" rx="145" ry="72" fill="url(#glow)"/>
<g fill="none" stroke="#6b97f8" stroke-width="1.1"><path d="M8 150l77-39h43M1 66l60 30h54M139 110h84l86 44M197 99l90-46M93 187l80-42h50l62 32"/><ellipse cx="154" cy="108" rx="118" ry="59" stroke-dasharray="3 5" opacity=".8"/></g>
${[
  [43, 132],
  [62, 96],
  [249, 72],
  [269, 133],
  [92, 56],
  [223, 145],
]
  .map(
    ([x, y]) =>
      `<circle cx="${x}" cy="${y}" r="6" opacity=".16" fill="#416af3"/><circle cx="${x}" cy="${y}" r="3" fill="#3968f4" stroke="white"/>`,
  )
  .join("")}
<g transform="translate(153 116)">
<path d="M-81 0q0 6 9 10l60 30q12 6 24 0l60-30q10-5 9-10v8q0 6-9 10L12 48q-12 6-24 0l-60-30q-9-4-9-10Z" fill="url(#rim)"/>
<path d="M-72-10l60-29q12-6 24 0l60 29q18 10 0 20L12 40q-12 6-24 0L-72 10q-18-10 0-20Z" fill="url(#slab)" stroke="#fff" stroke-width="1.4"/>
<path d="M-60-8l50-25q10-4 20 0L60-8q16 8 0 16L10 33q-10 4-20 0L-60 8q-16-8 0-16Z" fill="#7496ff" opacity=".4"/>
<ellipse cx="4" cy="0" rx="55" ry="27" fill="url(#glow)"/>
<path d="M-43-17v18q0 6 11 11l21 9q11 4 22 0l21-9Q43 7 43 1v-18" fill="#5e76ab"/>
<path d="M-46-76V-4q0 7 12 12l22 9q12 5 24 0l22-9q12-4 12-12v-72" fill="url(#bodywall)"/>
<path d="M-34-83l22-9q12-5 24 0l22 9q24 9 0 19l-22 9q-12 5-24 0l-22-9q-24-10 0-19Z" fill="url(#lid)" stroke="#fff" stroke-width="1.6"/>
<path d="M-28-80l19-8q9-4 18 0l19 8q17 6 0 13L9-59q-9 4-18 0l-19-8q-17-7 0-13Z" fill="url(#mesh)" stroke="#aec1ef"/>
<path d="M-34-73q34-11 68 0m-49 10q15 5 30 0" stroke="#c6d7f7" opacity=".5" fill="none"/>
<path d="M1-19V5" stroke="#9dabcd" stroke-width="3" stroke-linecap="round"/><path d="M1-17V4" stroke="#47a6ff" stroke-width="2" stroke-linecap="round"/><circle cx="1" cy="5" r="2" fill="#36eacf"/>
</g></svg>`;
}
function shortTime(t) {
  return time(t, false).slice(0, 5);
}
function graphPath(values) {
  if (!values.length) return "";
  let line = `M${values[0][0]} ${values[0][1]}`;
  for (let i = 1; i < values.length; i++) {
    const [x, y] = values[i],
      [x0, y0] = values[i - 1];
    const h = (x - x0) * 0.4;
    line += ` C${x0 + h} ${y0} ${x - h} ${y} ${x} ${y}`;
  }
  return line;
}
function trafficGraph() {
  const points = (data.points || []).slice(-windowSize);
  const latest = points.at(-1);
  const n = points.length;
  const peak = Math.max(0.01, ...points.flatMap((p) => [p.down, p.up]));
  const base = 10 ** Math.floor(Math.log10(peak));
  const cap =
    [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12]
      .map((m) => m * base)
      .find((m) => m >= peak * 1.08) || 12 * base;
  const x = (i) => (n === 1 ? 660 : (i * 660) / (n - 1));
  const y = (v) => 142 - (v * 137) / cap;
  const number = (v) =>
    v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(+v.toFixed(3));
  const line = (k) => {
    const coords = points.map((p, i) => [x(i), y(p[k])]);
    const path = graphPath(coords);
    return `<path d="${path} L660 143H0Z" fill="url(#gradient${k})"/><path d="${path}" class="${k} stroke" vector-effect="non-scaling-stroke" stroke-width="2.3" fill="none"/><circle cx="660" cy="${y(latest[k])}" r="4" class="${k} dotFill"/>`;
  };
  return `<section class="trafficHero"><div class="line"><h2>实时流量 <small>${demo ? "教学样本" : "本机网卡"}</small></h2><div class="segment">${[12, 36, 60].map((s) => `<button aria-pressed="${windowSize === s}" data-action="period" data-value="${s}">${s / 12} 分</button>`).join("")}</div></div>
 <div class="heroRates">${["down", "up"].map((k, i) => `<div class="${k}"><span>${icon(k)}${i ? "上传" : "下载"}</span><b>${speedText(latest?.[k])}</b><small>Mbps</small></div>`).join("")}</div>
 ${
   n < 2
     ? `<div class="waiting">${icon("quality")}${viewOnly() ? "观察模式不采集流量" : data.problem ? "等待本机连接" : "正在接收网卡计数，等待下一次采样"}</div>`
     : `<div class="plot"><div class="axisY">${[4, 3, 2, 1, 0].map((t) => `<span data-peak="${cap}">${number((cap * t) / 4)}</span>`).join("")}</div>
 <svg class="wave" viewBox="0 0 660 145" preserveAspectRatio="none" aria-label="上传与下载速率曲线" role="img">
 <defs>${["down", "up"].map((k) => `<linearGradient id="gradient${k}" x2="0" y2="1"><stop class="${k}" stop-color="currentColor" stop-opacity=".37"/><stop class="${k}" offset="1" stop-color="currentColor" stop-opacity=".01"/></linearGradient>`).join("")}</defs>
 ${[0, 1, 2, 3, 4].map((i) => `<path d="M0 ${5 + i * 34.25}h660" stroke="#ffffff26" stroke-dasharray="4 5"/>`).join("")}
 ${line("down")}${line("up")}<g class="cursor" opacity="0"><path d="M0 0v145" stroke="#ffffffab" stroke-dasharray="3 3"/><circle class="down dotFill" r="5"/><circle class="up dotFill" r="5"/></g></svg>
 <div class="axisX">${Array.from({ length: Math.min(6, n) }, (_, i) => `<span>${time(points[Math.round((i * (n - 1)) / (Math.min(n, 6) - 1))].at, false)}</span>`).join("")}</div>
 <div id="hoverBox" hidden></div></div>`
 }
 </section>`;
}
function wirePlot() {
  const svg = $(".wave"),
    box = $("#hoverBox");
  if (!svg) return;
  const ps = data.points.slice(-windowSize),
    n = ps.length;
  let current = n - 1;
  function selectPoint(i) {
    current = Math.min(n - 1, Math.max(0, i));
    const p = ps[current],
      rect = svg.getBoundingClientRect();
    const cx = (current * 660) / (n - 1);
    const g = svg.querySelector(".cursor");
    g.setAttribute("opacity", 1);
    g.setAttribute("transform", `translate(${cx})`);
    const top = Number($(".axisY span").dataset.peak);
    for (const k of ["down", "up"])
      g.querySelector("." + k).setAttribute("cy", 142 - (p[k] * 137) / top);
    box.hidden = false;
    box.innerHTML = `<b>${time(p.at, false)}</b><span class="down">↓ ${speedText(p.down)} Mbps</span><span class="up">↑ ${speedText(p.up)} Mbps</span>`;
    box.style.left =
      Math.min(rect.width - 120, Math.max(0, (rect.width * cx) / 660 - 59)) +
      "px";
  }
  svg.setAttribute("tabindex", "0");
  svg.onpointermove = (e) => {
    const r = svg.getBoundingClientRect();
    selectPoint(Math.round(((e.clientX - r.left) / r.width) * (n - 1)));
  };
  svg.onpointerleave = svg.onblur = () => {
    box.hidden = true;
    svg.querySelector(".cursor").setAttribute("opacity", 0);
  };
  svg.onfocus = () => selectPoint(current);
  svg.onkeydown = (e) => {
    if (["ArrowRight", "ArrowLeft"].includes(e.key)) {
      e.preventDefault();
      selectPoint(current + (e.key === "ArrowRight" ? 1 : -1));
    }
  };
}
function speedSpark(samples, k) {
  const values = (samples || [])
    .slice(-25)
    .map((s) => s[k])
    .filter(Number.isFinite);
  if (values.length < 2) return "";
  const max = Math.max(0.05, ...values);
  const shape = graphPath(
    values.map((v, i) => [
      (i * 104) / (values.length - 1),
      25 - (22 * v) / max,
    ]),
  );
  return `<svg class="spark" role="img" aria-label="最近 ${values.length} 条有效速率样本" viewBox="0 0 104 28"><path d="${shape}V28H0Z" fill="currentColor" opacity=".12"/><path d="${shape}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;
}
const mux = (d, k) => {
  const c = client(d);
  return activeEntry(c) && c.online !== false && Number.isFinite(c[k])
    ? c[k]
    : null;
};
const onlineKind = (d) => {
  const c = client(d);
  return !activeEntry(c) || typeof c.online !== "boolean"
    ? "unknown"
    : c.online
      ? "online"
      : "offline";
};
const topologyLabel = (d) =>
  client(d)?.node || (d.status === "self" ? "本机接口" : "未报告节点");
const nodesOf = (list) =>
  [...new Set(list.map(topologyLabel))].sort((a, b) =>
    a.localeCompare(b, "zh-CN"),
  );
function nodeFor(d) {
  return topologyLabel(d);
}
function drawTopology() {
  const all = data.devices,
    nodes = nodesOf(all);
  if (!nodes.includes(topologyNode)) topologyNode = "";
  const scoped = all.filter(
    (d) => !topologyNode || nodeFor(d) === topologyNode,
  );
  const ranking = scoped
    .slice()
    .sort(
      (a, b) =>
        (mux(b, sortRate) ?? -1) - (mux(a, sortRate) ?? -1) ||
        label(a).localeCompare(label(b), "zh-CN"),
    );
  if (mapOffset >= scoped.length) mapOffset = 0;
  const list = scoped.slice(mapOffset, mapOffset + 12);
  const focused =
    list.find((d) => d.mac === pickedNode) ||
    ranking.find((d) => list.includes(d));
  const activeMac = focused?.mac;
  const previousFocus = document.activeElement?.closest(".mapItem")?.dataset;
  const tabsScroll = $("#topology .filters")?.scrollLeft || 0;
  const buckets = nodesOf(list).map((node) => ({
    node,
    ds: list.filter((d) => nodeFor(d) === node),
  }));
  const h = Math.max(312, 22 + list.length * 52 + buckets.length * 14),
    center = Math.round(h / 2);
  let traces = "",
    boxes = "",
    y = (h - (h < 340 ? list.length * 52 + buckets.length * 14 : h - 22)) / 2;
  const drawLine = (x1, y1, x2, y2, state) =>
    `<path d="M${x1} ${y1} C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2} ${y2}" class="track ${state}"/>`;
  function mapBox(x, y, w, title, detail, ic, style, attrs = "") {
    return `<g transform="translate(${x} ${y - 21})" class="mapItem ${style}" ${attrs ? `tabindex="0" role="button" aria-label="${esc(title)}" ${attrs}` : ""}>
   <title>${esc(title)} · ${esc(detail)}</title><rect class="nodeBg" width="${w}" height="42" rx="10"/>
   <rect class="nodeIcon" x="7" y="7" width="28" height="28" rx="8"/>
   <g class="mapIcon" transform="translate(12.5 12.5) scale(.7)"><path d="${icons[ic] || icons.box}"/></g>
   <text x="43" y="17.5">${esc(elide(title, Math.floor((w - 51) / 7)))}</text>
   <text x="43" y="32.5" class="nodeInfo">${esc(elide(detail, Math.floor((w - 50) / 6)))}</text></g>`;
  }
  const router = data.access?.site || (demo ? "课堂实验室" : "网络出口");
  boxes += mapBox(
    22,
    center,
    169,
    router,
    data.network.gateway || "无活动网关",
    "server",
    "gateway",
  );
  for (const { node, ds } of buckets) {
    const ny = y + ds.length * 26;
    traces += drawLine(
      191,
      center,
      288,
      ny,
      topologyNode === node ? "active" : "",
    );
    boxes += mapBox(
      288,
      ny,
      171,
      node,
      `${all.filter((d) => nodeFor(d) === node).length} 台记录`,
      "wifi",
      topologyNode === node ? "chosen" : "",
      `data-node="${esc(node)}"`,
    );
    for (const d of ds) {
      const yy = y + 26,
        state = onlineKind(d);
      const rate = mux(d, sortRate);
      traces += drawLine(
        459,
        ny,
        584,
        yy,
        activeMac === d.mac ? "active" : state,
      );
      boxes += mapBox(
        584,
        yy,
        211,
        label(d),
        `${client(d) ? reported(client(d)) : statusNames[d.status]} · ${rate == null ? kind(client(d)?.link) : speedText(rate) + " Mbps"}`,
        deviceIcon(d)[0],
        activeMac === d.mac ? "chosen" : state,
        `data-endpoint="${esc(d.mac)}"`,
      );
      y += 52;
    }
    y += 14;
  }
  const nodeButtons = nodes
    .map(
      (k) =>
        `<button class="branch ${topologyNode === k ? "active" : ""}" data-action="node" data-label="${esc(k)}">${esc(k)} <b>${all.filter((d) => nodeFor(d) === k).length}</b></button>`,
    )
    .join("");
  const d = focused;
  const summary = d
    ? `${deviceBadge(d)}<div class="endpointName"><strong>${esc(label(d))}</strong>${statusBadge(d)}</div>
 <dl class="facts">${[
   ["所在节点", nodeFor(d)],
   ["接入方式", kind(client(d)?.link)],
   ["IP 地址", d.ip],
   ["归属人", d.owner],
 ]
   .map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v || "—")}</dd></div>`)
   .join("")}</dl>
 ${directionPair(d)}
 <button class="minor fill" data-action="look" data-key="${esc(d.mac)}">设备详情 ${icon("arrow")}</button>`
    : empty("暂无记录");
  const old = $(".board");
  const prev = [old?.scrollTop || 0, old?.scrollLeft || 0];
  $("#topology").innerHTML =
    `<div class="card graph"><div class="tools"><div class="filters">${action("allNodes", "查看全部", "", "" + (!topologyNode ? "active" : ""))}${nodeButtons}</div>
   <div class="mapControls"><button aria-label="缩小" data-action="zoomOut">${icon("minus")}</button><button aria-label="适应画布" data-action="fit">${Math.round(mapScale * 100)}%</button><button aria-label="放大" data-action="zoomIn">${icon("add")}</button></div></div>
   <div class="treeLayout"><div class="board" tabindex="0"><svg class="map" viewBox="0 0 820 ${h}" width="${mapScale * 100}%" role="group" aria-label="网关、接入节点与终端的连接图">${traces}${boxes}</svg></div><aside class="endpoint">${summary}</aside></div>
   <div class="foot"><span class="legendLine"><i></i>报告在线 <i></i>离线或未确认 · 按终端上报归属连线</span>${pageControls("map", mapOffset, 12, scoped.length)}</div></div>
   <section class="card traffic"><div class="tools"><h2>终端速率 <small>${ranking.length} 台</small></h2><div class="segment">${action("byDown", "下载排序", "", sortRate === "downMbps" ? "active" : "")}${action("byUp", "上传排序", "", sortRate === "upMbps" ? "active" : "")}</div></div>
    <div class="rateRow head"><span>设备 / 节点</span><span>状态</span><span>下载 Mbps</span><span>上传 Mbps</span><span>操作</span></div>
    ${
      ranking
        .slice(0, rateLimit)
        .map(
          (
            d,
          ) => `<div class="rateRow">${deviceTitle(d, nodeFor(d))}<div>${statusBadge(d)}</div>${["downMbps", "upMbps"].map((k) => `<div class="metric"><small>${k === "downMbps" ? "下载" : "上传"}</small>${speedText(mux(d, k))}${sortRate === k ? speedSpark(client(d)?.samples, k) : ""}</div>`).join("")}
    <div class="rowBtns">${demo && d.status !== "self" ? `<button class="link" data-action="toggleDemo" data-key="${esc(d.mac)}">${client(d)?.online ? "模拟离线" : "模拟上线"}</button>` : ""}<button class="link" data-action="look" data-key="${esc(d.mac)}">详情</button></div></div>`,
        )
        .join("") || empty("等待设备记录")
    }
    <div class="foot">仅展示最近 90 秒内有效的快照速率。${ranking.length > rateLimit ? action("moreRates", "显示更多", "", "link") : ""}</div>
   </section>`;
  const board = $(".board");
  board.querySelector(".map").style.setProperty("--scale", mapScale);
  $("#topology .filters").scrollLeft = tabsScroll;
  if (previousFocus) {
    const target = [...board.querySelectorAll(".mapItem[tabindex]")].find(
      (g) =>
        previousFocus.node
          ? g.dataset.node === previousFocus.node
          : g.dataset.endpoint === previousFocus.endpoint,
    );
    target?.focus({ preventScroll: true });
  }
  board.scrollTop = prev[0];
  board.scrollLeft = prev[1];
  board.onkeydown = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      chooseMap(e.target);
    }
  };
  board.onclick = (e) => chooseMap(e.target);
}
function chooseMap(el) {
  const element = el.closest("[data-endpoint],[data-node]");
  if (!element) return;
  if (element.dataset.node) {
    topologyNode =
      element.dataset.node === topologyNode ? "" : element.dataset.node;
    mapOffset = 0;
    pickedNode = "";
  } else pickedNode = element.dataset.endpoint;
  drawTopology();
}
function elide(s, max) {
  let total = 0,
    text = "";
  for (const ch of String(s)) {
    total += ch.codePointAt(0) > 255 ? 1.9 : 1;
    if (total > max - 1) return text + "…";
    text += ch;
  }
  return text;
}
function directionPair(d) {
  return `<div class="ratePair">${["downMbps", "upMbps"].map((k, i) => `<div><small>${i ? "上传" : "下载"} Mbps</small><strong>${speedText(mux(d, k))}</strong>${speedSpark(client(d)?.samples, k)}</div>`).join("")}</div>`;
}
