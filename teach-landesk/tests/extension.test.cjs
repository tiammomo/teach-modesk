"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const src = (file) =>
  readFileSync(join(__dirname, "../extension", file), "utf8");
const copy = (o) => JSON.parse(JSON.stringify(o));
const router = "http://192.168.31.1",
  local = "http://127.0.0.1:4314",
  alternate = "http://127.0.0.1:14314";
const mac = "02:AB:00:00:00:0F",
  ip = "192.168.31.45";
const sample = { name: "前台", mac, ip };
const event = () => ({
  addListener(fn) {
    this.fire = fn;
  },
});
const style = () => ({ visibility: "visible", opacity: "1" });
function script(file, context) {
  vm.runInNewContext(src(file), context, { filename: file });
  return context;
}
const read = script("read.js", { getComputedStyle: style }).lanDeskRead;

test("manifest exposes only the local receiver and on-click permissions", () => {
  const m = JSON.parse(src("manifest.json"));
  assert.equal(m.manifest_version, 3);
  assert.deepEqual(m.permissions, ["activeTab", "scripting"]);
  assert.ok(!m.host_permissions && !m.externally_connectable);
  assert.deepEqual(
    m.content_scripts.map((c) => c.matches),
    [[local + "/", alternate + "/"]],
  );
  for (const file of [
    "popup.js",
    "read.js",
    "router.js",
    "receiver.js",
    "relay.js",
  ]) {
    assert.doesNotMatch(
      src(file),
      /\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon|cookies|localStorage|sessionStorage|innerHTML|outerHTML)\b|\.search\b|\.pathname\b/,
    );
    // Only the local receiver and the registration guard compare root URLs.
    if (file !== "receiver.js") assert.doesNotMatch(src(file), /\.href\b/);
    if (file !== "relay.js") assert.doesNotMatch(src(file), /\.url\b/);
  }
});

test("units distinguish bits, bytes and binary prefixes", () => {
  for (const [s, n] of [
    ["800 kbps", 0.8],
    ["1 KB/s", 0.008],
    ["1 KiB/s", 0.008192],
    ["1.5 MB/s", 12],
    ["0 B/s", 0],
    ["2.4 Gbps", 2400],
    ["12", null],
    ["3M", null],
    ["--", null],
    ["2 MB/s 3MB/s", null],
  ]) {
    assert.equal(read.mbps(s), n, s);
  }
});
test("conservative parsing leaves unsupported status and unreadable speeds unknown", () => {
  assert.deepEqual(copy(read.parse(sample)), {
    ...sample,
    link: "",
    online: null,
    downMbps: null,
    upMbps: null,
    node: "",
  });
  const d = read.parse({
    name: "前台\nMAC：02-ab-00-00-00-0f\nIP：" + ip,
    link: "Wi-Fi 5GHz",
    online: "已连接",
    speed: "↓ 1.2 MB/s\n↑ 10 Kbps",
    node: "一层",
  });
  assert.deepEqual(copy(d), {
    ...sample,
    link: "5G",
    online: true,
    downMbps: 9.6,
    upMbps: 0.01,
    node: "一层",
  });
  assert.equal(
    read.parse({ ...sample, online: "离线", link: "有线" }).online,
    false,
  );
  assert.equal(read.parse({ ...sample, link: "网线" }).link, "wired");
  assert.equal(read.parse({ ...sample, link: "2.4G" }).link, "2.4G");
  assert.equal(read.parse({ ...sample, link: "6 GHz" }).link, "6G");
  assert.equal(read.parse({ ...sample, link: "Wi-Fi" }).link, "wifi");
  assert.equal(
    read.parse({ ...sample, online: "已允许上网", upMbps: "0 B/s" }).online,
    null,
  );
  assert.equal(read.parse({ ...sample, name: "=SUM(1)" }).name, "");
  for (const bad of [
    { mac: mac + ":12" },
    { mac: mac + " " + mac },
    { mac: "01:00:5E:00:00:01" },
    { mac: "00:00:00:00:00:00" },
    { ip: "192.168.31.1" },
    { ip: "192.168.5.10" },
    { ip: "192.168.31.255" },
  ]) {
    assert.equal(read.parse({ ...sample, ...bad }), null);
  }
});

function fakeDoc() {
  const box = () => ({
    closest() {
      return null;
    },
    getClientRects() {
      return [{}];
    },
  });
  const table = box();
  const row = (texts) => ({
    ...box(),
    closest: (s) => (s.startsWith("table") ? table : null),
    children: texts.map((text) => ({
      ...box(),
      get innerText() {
        if (text === null) throw Error("private cell");
        return text;
      },
      matches: () => true,
      querySelector: () => null,
    })),
  });
  const hidden = row([null, null, null, null, null, null, null, null, null]);
  hidden.getClientRects = () => [];
  table.querySelectorAll = () => [
    row([
      "设备名称",
      "MAC 地址",
      "IP 地址",
      "连接类型",
      "状态",
      "下行速率",
      "上行速率",
      "接入节点",
      "备注",
    ]),
    row(["前台", mac, ip, "有线", "在线", "3 MB/s", "1 Mbps", "一层", null]),
    row(["不确定", "--", "--", "", "", "", "", "", null]),
    hidden,
  ];
  return {
    visibilityState: "visible",
    querySelectorAll: (q) => (q.startsWith("input") ? [] : [table]),
  };
}
test("only rendered allowlisted cells are read, login and background pages rejected", () => {
  const doc = fakeDoc();
  assert.deepEqual(copy(read.read(doc)), {
    rows: [
      {
        ...sample,
        link: "wired",
        online: true,
        downMbps: 24,
        upMbps: 1,
        node: "一层",
      },
    ],
    skipped: 1,
  });
  assert.throws(() => read.read({ visibilityState: "hidden" }), /前台/);
  const pw = {
    closest: () => null,
    getClientRects: () => [{}],
    get value() {
      throw Error("password accessed");
    },
  };
  assert.throws(
    () => read.read({ ...doc, querySelectorAll: () => [pw] }),
    /登录/,
  );
  assert.throws(
    () => read.read({ ...doc, querySelectorAll: () => [] }),
    /终端表格/,
  );
});

function simulatePage(origin = router) {
  let time = 10_000,
    interval,
    intervalMs;
  const sent = [],
    listeners = {};
  const window = { addEventListener: (e, f) => (listeners[e] = f) };
  window.top = window;
  const runtime = {
    id: "test",
    onMessage: event(),
    sendMessage: async (m) => {
      sent.push(m);
      return { ok: true };
    },
  };
  const ctx = {
    window,
    location: { origin },
    document: fakeDoc(),
    chrome: { runtime },
    getComputedStyle: style,
    Date: { now: () => time },
    setInterval: (fn, ms) => {
      interval = fn;
      intervalMs = ms;
      return 1;
    },
    clearInterval: () => {
      interval = null;
    },
  };
  script("read.js", ctx);
  script("router.js", ctx);
  return {
    ctx,
    runtime,
    sent,
    listeners,
    interval: () => intervalMs,
    command: (action) =>
      new Promise((resolve) =>
        runtime.onMessage.fire({ action }, { id: "test" }, resolve),
      ),
    next: (ms) => {
      time += ms;
      return interval?.();
    },
    batches: () => sent.filter((s) => s.type === "landesk:router:v1").length,
  };
}
test("nothing before click, explicit once sends once and other origins are rejected", async () => {
  const p = simulatePage();
  assert.equal(p.sent.length, 0);
  await p.command("once");
  await p.next(60000);
  assert.equal(p.batches(), 1);
  assert.equal((await p.command("status")).deadline, 0);
  for (const origin of [
    "https://192.168.31.1:444",
    local,
    alternate,
    "http://192.168.31.10",
  ]) {
    assert.equal(simulatePage(origin).runtime.onMessage.fire, undefined);
  }
});
test("30-second interval, hidden tab pause, 30-minute ceiling, manual stop, pagehide and closed receiver", async () => {
  const p = simulatePage("https://192.168.31.1");
  await p.command("timed");
  assert.equal(p.interval(), 30000);
  await p.next(30000);
  assert.equal(p.batches(), 2);
  p.ctx.document.visibilityState = "hidden";
  await p.next(30000);
  assert.equal(p.batches(), 2);
  p.ctx.document.visibilityState = "visible";
  await p.next(29 * 60000);
  assert.equal(p.batches(), 2);
  assert.equal((await p.command("status")).deadline, 0);
  await p.command("timed");
  await p.command("stop");
  await p.next(30000);
  assert.equal(p.batches(), 3);
  await p.command("timed");
  p.listeners.pagehide();
  await p.next(30000);
  assert.equal(p.batches(), 4);
  p.runtime.sendMessage = async () => ({ ok: false });
  assert.equal((await p.command("timed")).deadline, 0);
});

const invalidReceivers = [
  ["http://127.0.0.1:4313", "/"],
  ["http://127.0.0.1:4316", "/"],
  ["http://localhost:4314", "/"],
  ["https://127.0.0.1:14314", "/"],
  [local, "/other"],
  [alternate, "/api/state"],
  [local, "/?extra=1"],
  [alternate, "/#section"],
];

test("relay requires one enabled receiver and a top-level router sender, restricts forwarded keys", async () => {
  const runtime = { id: "test", onMessage: event(), onConnect: event() };
  const sent = [];
  script("relay.js", {
    chrome: {
      runtime,
      tabs: {
        sendMessage: async (...args) => {
          sent.push(args);
          return { ok: true };
        },
      },
    },
  });
  const s = { id: "test", tab: { id: 8 }, origin: router, frameId: 0 };
  const m = {
    type: "landesk:router:v1",
    rows: [{ ...sample, other: "discard" }],
  };
  const send = () =>
    new Promise((resolve) => runtime.onMessage.fire(m, s, resolve));
  assert.equal((await send()).ok, false);
  const port = {
    name: "landesk-ready",
    sender: {
      ...s,
      origin: local,
      url: local + "/",
      tab: { id: 6 },
      documentId: "doc",
    },
    onMessage: event(),
    onDisconnect: event(),
  };
  for (const [origin, suffix] of invalidReceivers) {
    let rejected = false;
    runtime.onConnect.fire({
      ...port,
      sender: { ...port.sender, origin, url: origin + suffix },
      disconnect() {
        rejected = true;
      },
    });
    assert.equal(rejected, true, origin + suffix);
  }
  assert.equal((await send()).ok, false);
  runtime.onConnect.fire(port);
  assert.equal((await send()).ok, true);
  assert.equal(sent.length, 1);
  assert.deepEqual(copy(sent[0]), [
    6,
    { type: m.type, rows: [sample] },
    { documentId: "doc" },
  ]);
  for (const bad of [{ origin: local }, { frameId: 2 }, { id: "another" }]) {
    runtime.onMessage.fire(m, { ...s, ...bad }, () =>
      assert.fail("untrusted sender accepted"),
    );
  }
  const second = {
    ...port,
    sender: {
      ...port.sender,
      origin: alternate,
      url: alternate + "/",
      tab: { id: 9 },
      documentId: "alternate",
    },
    onMessage: event(),
    onDisconnect: event(),
  };
  runtime.onConnect.fire(second);
  assert.equal((await send()).ok, false);
  assert.equal(sent.length, 1);
  port.onDisconnect.fire();
  assert.equal((await send()).ok, true);
  assert.deepEqual(copy(sent[1]), [
    9,
    { type: m.type, rows: [sample] },
    { documentId: "alternate" },
  ]);
  second.onDisconnect.fire();
  assert.equal((await send()).ok, false);
  assert.equal(sent.length, 2);
});
test("receiver rejects non-root documents, wrong ports and child frames", () => {
  for (const [origin, suffix, child] of [
    ...invalidReceivers,
    [local, "/", true],
  ]) {
    const window = {};
    window.top = child ? {} : window;
    script("receiver.js", {
      window,
      location: { origin, href: origin + suffix },
    });
  }
});

for (const receiver of [local, alternate]) {
  test("receiver requires same-page explicit opt-in at " + receiver, () => {
    const sent = [],
      listeners = {};
    const window = {
      addEventListener: (e, f) => (listeners[e] = f),
      postMessage: (...args) => sent.push(args),
    };
    window.top = window;
    const runtime = {
      id: "test",
      onMessage: event(),
      connect: () => ({ onDisconnect: event(), disconnect() {} }),
    };
    const location = { origin: receiver, href: receiver + "/" };
    script("receiver.js", {
      window,
      location,
      chrome: { runtime },
      setInterval: () => 1,
      clearInterval() {},
    });
    const m = { type: "landesk:router:v1", rows: [sample] };
    const attempt = () => runtime.onMessage.fire(m, { id: "test" }, () => {});
    const broadcast = {
      source: window,
      origin: receiver,
      data: { type: "landesk:receiver:v1", ready: true },
    };
    attempt();
    listeners.message({ ...broadcast, origin: router });
    listeners.message({
      ...broadcast,
      origin: receiver === local ? alternate : local,
    });
    attempt();
    listeners.message({ ...broadcast, source: {} });
    attempt();
    assert.equal(sent.length, 0);
    listeners.message(broadcast);
    attempt();
    assert.deepEqual(copy(sent), [[m, receiver]]);
    listeners.message({
      ...broadcast,
      data: { type: "landesk:receiver:v1", ready: false },
    });
    attempt();
    assert.equal(sent.length, 1);
    listeners.message(broadcast);
    location.href = receiver + "/other";
    attempt();
    location.href = receiver + "/";
    attempt();
    assert.equal(sent.length, 1);
    listeners.message(broadcast);
    attempt();
    assert.equal(sent.length, 2);
    listeners.pagehide();
    attempt();
    assert.equal(sent.length, 2);
  });
}
