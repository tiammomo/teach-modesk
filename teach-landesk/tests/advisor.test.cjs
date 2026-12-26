"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { ask } = require("../web/advisor.js");
const source = (name) =>
  readFileSync(join(__dirname, "..", "web", name + ".js"), "utf8");
const text = (r) =>
  [r.title, r.answer, ...r.evidence, ...r.suggestions].join(" ");
const now = () => Math.floor(Date.now() / 1000);
const [phone, nas, print, other] = ["11", "22", "33", "44"].map(
  (id) => "02:00:00:00:00:" + id,
);

function inventory() {
  const at = now();
  return {
    network: { gateway: "192.168.31.1", linkMbps: 1000 },
    devices: [
      {
        mac: phone,
        name: "工作手机",
        owner: "小林",
        group: "个人",
        ip: "192.168.31.11",
        known: true,
        status: "reachable",
      },
      {
        mac: nas,
        name: "家庭 NAS",
        owner: "我",
        group: "办公",
        ip: "192.168.31.12",
        known: true,
        status: "self",
      },
      {
        mac: print,
        name: "打印机",
        owner: "",
        group: "办公",
        ip: "192.168.31.13",
        known: false,
        status: "stale",
      },
      {
        mac: other,
        name: "",
        owner: "",
        group: "",
        ip: "192.168.31.14",
        known: false,
        status: "record",
      },
    ],
    router: {
      last: at,
      source: "合成",
      count: 4,
      clients: {
        [phone]: {
          at,
          online: true,
          link: "5G",
          node: "客厅节点",
          downMbps: 72,
          upMbps: 2,
          samples: [],
        },
        [nas]: {
          at,
          online: true,
          link: "wired",
          node: "书房主路由",
          downMbps: 4,
          upMbps: 35,
          samples: [
            { at: at - 20, downMbps: 2, upMbps: 1 },
            { at, downMbps: 4, upMbps: 35 },
          ],
        },
        [print]: {
          at,
          online: false,
          link: "wifi",
          node: "客厅节点",
          downMbps: 99,
          upMbps: 99,
          samples: [],
        },
        [other]: {
          at,
          online: null,
          link: "",
          node: "",
          downMbps: null,
          upMbps: null,
          samples: [],
        },
      },
    },
    points: [{ at, down: 9999, up: 9999 }],
    events: [],
    tests: [],
  };
}

function trial(at, values) {
  return {
    at,
    results: ["192.168.31.1", "223.5.5.5", "1.1.1.1"].map((target, i) => ({
      target,
      avg: values[i],
      sent: 10,
      received: 10,
      error: "",
    })),
  };
}

test("browser and CommonJS APIs are plain local functions and leave inputs intact", () => {
  const data = inventory();
  const before = structuredClone(data);
  const window = {};
  vm.runInNewContext(source("advisor"), { window });
  for (const q of [
    "",
    "谁占带宽",
    "设备归属",
    "网络卡怎么办",
    "最近变化",
    "怎么优化",
    "代理有问题吗",
  ]) {
    const r = ask(data, q);
    assert.deepEqual(
      JSON.parse(JSON.stringify(window.LanAdvisor.ask(data, q))),
      r,
    );
    assert.equal(typeof r.title, "string");
    assert.equal(typeof r.answer, "string");
    for (const key of ["evidence", "suggestions", "macs"])
      assert.ok(
        Array.isArray(r[key]) && r[key].every((v) => typeof v === "string"),
      );
  }
  assert.deepEqual(data, before);
});

test("rates use only fresh router readings, not local interface totals", () => {
  const data = inventory();
  assert.deepEqual(ask(data, "谁占带宽最多？").macs, [phone, nas]);
  assert.deepEqual(ask(data, "请问谁的上传最高").macs, [nas, phone]);
  assert.match(text(ask(data, "看看上传速率")), /20 秒前为 1.00 Mbps/);
  assert.match(ask(data, "下载速度最高的是谁").answer, /工作手机/);
  assert.match(ask(data, "分别谁上传和下载最多").answer, /家庭 NAS.*工作手机/);
  assert.match(ask(data, "今天累计流量最多的是谁").answer, /不足/);
  data.router.clients[nas].at -= 91;
  data.router.clients[phone].upMbps = null;
  assert.deepEqual(ask(data, "谁上传最多").macs, []);
  assert.deepEqual(ask(data, "谁占带宽").macs, []);
  assert.deepEqual(ask(data, "谁下载最多").macs, [phone]);
  data.router.clients[other].upMbps = 0;
  assert.deepEqual(ask(data, "谁上传最多").macs, [other]);
  assert.match(text(ask(data, "上传")), /未标明在线/);
  assert.deepEqual(ask(data, "哪些设备在线").macs, [phone]);
  data.router.last -= 91;
  assert.match(ask(data, "谁在下载").answer, /过期/);
  assert.deepEqual(ask(data, "哪些设备离线").macs, []);
  delete data.router;
  assert.match(ask(data, "谁在下载").answer, /授权/);
  assert.deepEqual(ask(data, "哪些设备在线").macs, []);
  assert.doesNotMatch(text(ask(data, "谁占带宽")), /9999/);
});

test("90 seconds is inclusive and missing data stays separate from offline", () => {
  const data = inventory();
  const fixed = now();
  data.router.last = fixed - 90;
  data.router.clients[phone].at = fixed - 90;
  data.router.clients[nas].at = fixed - 91;
  delete data.router.clients[print];
  const window = {};
  vm.runInNewContext(source("advisor"), {
    window,
    Date: { now: () => fixed * 1000 },
  });
  const read = (q) => Array.from(window.LanAdvisor.ask(data, q).macs);
  assert.deepEqual(read("在线设备"), [phone]);
  assert.deepEqual(read("离线设备"), []);
  assert.deepEqual(read("状态未知的设备"), [nas, print, other]);
});

test("ownership is distinct from connectivity, and device, group and address searches compose", () => {
  const data = inventory();
  assert.deepEqual(ask(data, "有哪些未知设备？").macs, [print, other]);
  assert.deepEqual(ask(data, "哪些设备在线？").macs, [phone, nas]);
  assert.deepEqual(ask(data, "哪些设备离线？").macs, [print]);
  assert.deepEqual(ask(data, "哪些设备状态未知").macs, [other]);
  assert.deepEqual(ask(data, "离线的办公设备").macs, [print]);
  assert.deepEqual(ask(data, "小林有哪些设备？").macs, [phone]);
  assert.deepEqual(ask(data, "未分组").macs, [other]);
  assert.deepEqual(ask(data, "办公分组").macs, [nas, print]);
  assert.deepEqual(ask(data, "客厅节点有哪些设备").macs, [phone, print]);
  assert.deepEqual(ask(data, "有哪些 5G 设备").macs, [phone]);
  assert.match(ask(data, "打印机在线吗").answer, /离线/);
  assert.match(ask(data, "工作手机是谁的").answer, /小林/);
  assert.match(ask(data, "192.168.31.11 归谁？").answer, /小林/);
  assert.deepEqual(ask(data, "张三的设备").macs, []);
  assert.deepEqual(ask(data, "张三有哪些设备").macs, []);
  assert.deepEqual(ask(data, "我有哪些设备").macs, [nas]);
  assert.deepEqual(ask(data, "谁的设备 02-00-00-00-00-22").macs, [nas]);
  assert.deepEqual(ask(data, "家庭nas的上传").macs, [nas]);
});

test("diagnostics compare targets by address, qualify ICMP, and flag tunnels without claiming a route", () => {
  const data = inventory(),
    t = now();
  assert.match(ask(data, "网络为什么这么卡").answer, /缺少/);
  data.network.tunnel = "LabTun";
  data.tests = [trial(t, [1, 16, 45])];
  data.tests[0].results[2].received = 0;
  const one = ask(data, "是不是代理导致丢包？");
  assert.match(text(one), /LabTun/);
  assert.match(text(one), /无法确认代理/);
  assert.match(text(one), /只有一个公网/);
  assert.match(text(one), /ICMP/);
  assert.match(text(one), /只有一次检测/);
  data.tests[0].results[0].received = 8;
  assert.match(ask(data, "网速慢").answer, /网关.*未响应/);
  data.tests = [trial(t - 600, [1, 15, 45]), trial(t, [2, 114, 180])];
  data.tests[0].results.reverse();
  assert.match(ask(data, "网络卡怎么办").answer, /两个公网目标.*升高/);
  assert.match(text(ask(data, "丢包")), /114.0 ms（前次 15.0 ms）/);
  data.tests[0].results.pop();
  assert.match(ask(data, "网络卡怎么办").answer, /缺少可对比的网关/);
  assert.match(text(ask(data, "可以做什么优化")), /家庭 NAS/);
  assert.ok(ask(data, "怎么提速").suggestions.length >= 2);
  data.tests = [trial(t - 3600, [1, 15, 45])];
  data.network = { adapter: "Hyper-V Virtual Ethernet Adapter" };
  assert.match(text(ask(data, "延迟")), /历史参考/);
  assert.match(text(ask(data, "延迟")), /虚拟网卡/);
});

test("events are ordered, plain text and limited to available history", () => {
  assert.match(ask(null, "最近变化").answer, /没有/);
  const data = inventory();
  data.events = [
    { at: now() - 500, kind: "node", text: "切换节点" },
    { at: now(), kind: "alert", text: "上传升高 <b>不能当作页面</b>" },
  ];
  const r = ask(data, "最近发生了什么变化？");
  assert.match(r.evidence[0], /上传升高/);
  assert.doesNotMatch(text(r), /[<>]/);
  assert.equal(ask(data, "最近告警").evidence.length, 1);
});

test("end-to-end synthetic load and explicitly toggled connectivity", async () => {
  const window = {};
  vm.runInNewContext(source("demo"), { window });
  await window.demoApi("load");
  let data = await window.demoApi("state");
  const leader = ask(data, "谁占带宽").macs[0];
  assert.equal(data.devices.find((d) => d.mac === leader).name, "家庭 NAS");
  assert.match(text(ask(data, "卡顿怎么排查")), /两个公网目标.*升高.*家庭 NAS/);
  await window.demoApi("disconnect", { mac: leader });
  data = await window.demoApi("state");
  assert.ok(!ask(data, "谁占带宽").macs.includes(leader));
  assert.ok(ask(data, "离线设备").macs.includes(leader));
  assert.match(ask(data, "最近变化").evidence[0], /家庭 NAS 已离线/);
});

test("paused, archived or future observations cannot answer live questions", () => {
  const data = inventory();
  data.problem = "当前连接不属于该工作区";
  assert.deepEqual(ask(data, "谁在占用上传带宽？").macs, []);
  assert.match(ask(data, "哪些设备已经离线？").answer, /暂停/);
  delete data.problem;
  data.access = { readOnly: true };
  assert.deepEqual(ask(data, "哪些设备在线").macs, []);
  assert.match(ask(data, "谁的上传最高").answer, /观察模式/);
  assert.deepEqual(ask(data, "有哪些待确认设备？").macs, [print, other]);
  delete data.access;
  data.router.clients[nas].at += 60;
  assert.deepEqual(ask(data, "谁在占用上传带宽？").macs, [phone]);
});
