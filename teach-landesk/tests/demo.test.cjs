"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = readFileSync(join(__dirname, "..", "web", "demo.js"), "utf8");

// A fresh page with a controllable clock and no network or storage APIs.
function page() {
  let clock = 1800000000000;
  const timers = [];
  const window = {};
  vm.runInNewContext(source, {
    window,
    Date: { now: () => clock },
    setTimeout(fn, delay) {
      timers.push({ at: clock + delay, fn });
    },
  });
  return {
    api: window.demoApi,
    advance(ms) {
      clock += ms;
      while (timers.length && timers[0].at <= clock) timers.shift().fn();
    },
  };
}

test("initial snapshots contain a complete, isolated demo inventory", async () => {
  const { api } = page();
  const s = await api("state");
  assert.ok(s.devices.length >= 7 && s.devices.length <= 9);
  const pending = s.devices.filter((d) => !d.known);
  assert.ok(pending.length >= 1 && pending.length <= 2);
  const self = s.devices.filter((d) => d.status === "self");
  assert.equal(self.length, 1);
  assert.equal(self[0].mac, s.network.selfMac);
  assert.equal(self[0].ip, s.network.ip);
  assert.equal(new Set(s.devices.map((d) => d.mac)).size, s.devices.length);
  for (const d of s.devices) {
    assert.match(d.mac, /^02(:[0-9A-F]{2}){5}$/);
    assert.match(d.ip, /^192\.168\.31\.\d+$/);
    assert.ok(["record", "self", "reachable", "stale"].includes(d.status));
    assert.ok(d.first <= d.last && d.last <= s.checked);
  }
  assert.equal(s.checked, 1800000000);
  assert.equal(s.points.length, 60);
  assert.equal(s.tests.length, 2);
  assert.ok(
    s.events.every((e) =>
      [
        "new",
        "edit",
        "change",
        "test",
        "import",
        "online",
        "offline",
        "alert",
        "node",
      ].includes(e.kind),
    ),
  );
  s.devices.length = 0;
  s.network.ip = "changed";
  s.tests[0].results[0].samples.length = 0;
  const next = await api("state");
  assert.ok(next.devices.length > 0);
  assert.equal(next.network.ip, self[0].ip);
  assert.equal(next.tests[0].results[0].samples.length, 10);
});

test("refresh advances counters and keeps the latest 60 points in chronological order", async () => {
  const { api, advance } = page();
  const first = await api("state");
  advance(5000);
  const next = await api("refresh");
  assert.equal(next.checked, first.checked + 5);
  assert.equal(next.points.length, 60);
  assert.equal(
    next.network.rxBytes - first.network.rxBytes,
    Math.round(next.points.at(-1).down * 625000),
  );
  assert.equal(
    next.network.txBytes - first.network.txBytes,
    Math.round(next.points.at(-1).up * 625000),
  );
  advance(3600000);
  const later = await api("state");
  assert.equal(later.points.length, 60);
  assert.equal(later.points.at(-1).at, later.checked);
  assert.ok(
    later.points.every(
      (p, i, a) => p.down > 0 && p.up > 0 && (!i || p.at > a[i - 1].at),
    ),
  );
});

test("discover, confirm, edit and remove change only the current page", async () => {
  const { api } = page();
  const initial = await api("state");
  assert.equal(JSON.stringify(await api("discover")), "{}");
  const found = await api("state");
  assert.equal(found.devices.length, initial.devices.length + 1);
  assert.equal(found.events[0].kind, "new");
  const { mac, ip } = found.devices.find(
    (d) => !initial.devices.some((row) => d.mac === row.mac),
  );
  const fields = {
    mac,
    name: "  平板  ",
    owner: "小林",
    group: "个人",
    note: "常用",
    known: true,
  };
  await api("edit", { ...fields, ip: "ignored", status: "self" });
  const updated = await api("state");
  const d = updated.devices.find((row) => row.mac === mac);
  assert.equal(d.name, "平板");
  assert.equal(d.owner, fields.owner);
  assert.equal(d.note, fields.note);
  assert.equal(d.group, fields.group);
  assert.equal(d.known, true);
  assert.equal(d.ip, ip);
  assert.equal(d.status, "reachable");
  assert.equal(updated.events[0].kind, "edit");
  await assert.rejects(
    api("edit", { ...fields, name: "拒绝写入", note: "长".repeat(301) }),
    /长度/,
  );
  assert.equal(
    (await api("state")).devices.find((row) => row.mac === mac).name,
    "平板",
  );
  assert.equal(
    (await page().api("state")).devices.length,
    initial.devices.length,
  );
  await api("remove", { mac });
  await assert.rejects(api("remove", { mac }), /找不到/);
  await api("reset");
  assert.deepEqual(await api("state"), initial);
});

test("self stays confirmed and unsupported operations have no effect", async () => {
  const { api } = page();
  const mac = (await api("state")).network.selfMac;
  await api("edit", { mac, known: false });
  const s = await api("state");
  assert.equal(s.devices.find((d) => d.mac === mac).known, true);
  await assert.rejects(api("remove", { mac }), /不能移除本机/);
  for (const path of ["import", "shutdown", "router", "unknown"]) {
    await assert.rejects(api(path), /不支持/);
  }
  assert.deepEqual(await api("state"), s);
});

test("a simulated test takes one second, excludes loss from averages and respects reset", async () => {
  const { api, advance } = page();
  await api("test");
  await assert.rejects(api("test"), /正在检测/);
  advance(999);
  assert.equal((await api("state")).testing, true);
  advance(1);
  const s = await api("state");
  assert.equal(s.testing, false);
  assert.equal(s.tests.length, 3);
  assert.equal(s.events[0].kind, "test");
  for (const { results } of s.tests) {
    assert.deepEqual(
      Array.from(results, (r) => r.target),
      ["192.168.31.1", "223.5.5.5", "1.1.1.1"],
    );
    for (const r of results) {
      const replies = r.samples.filter((x) => x !== -1);
      assert.equal(r.sent, 10);
      assert.equal(r.received, replies.length);
      assert.equal(r.avg, replies.reduce((a, b) => a + b, 0) / r.received);
      assert.equal(r.min, Math.min(...replies));
      assert.equal(r.max, Math.max(...replies));
    }
  }
  await api("test");
  await api("reset");
  advance(1000);
  const reset = await api("state");
  assert.equal(reset.tests.length, 2);
  assert.equal(reset.testing, false);
});

test("router samples preserve explicit connectivity, missing values and matching local rates", async () => {
  const { api, advance } = page();
  const initial = await api("state");
  const { router, devices, network } = initial;
  assert.equal(router.count, devices.length);
  assert.equal(router.last, initial.checked);
  const clients = Object.values(router.clients);
  assert.ok(new Set(clients.map((c) => c.node)).size > 1);
  for (const status of [true, false, null])
    assert.ok(clients.some((c) => c.online === status));
  for (const d of devices) {
    const c = router.clients[d.mac];
    assert.equal(c.at, router.last);
    assert.ok(c.samples.length > 0 && c.samples.length <= 60);
    assert.ok(
      c.samples.every(
        (s, i, a) => s.at >= d.first && (!i || s.at > a[i - 1].at),
      ),
    );
    assert.equal(c.samples.at(-1).upMbps, c.upMbps);
    assert.equal(c.samples.at(-1).downMbps, c.downMbps);
    if (c.online !== true) assert.equal(c.upMbps, null);
  }
  const copy = await api("state");
  copy.router.clients[network.selfMac].samples.length = 0;
  advance(3600000);
  const after = await api("state");
  for (const [key, c] of Object.entries(after.router.clients)) {
    assert.equal(c.online, router.clients[key].online);
    assert.equal(c.samples.length, 60);
    assert.equal(c.at, after.checked);
    if (c.online) assert.notDeepEqual(c.samples, router.clients[key].samples);
  }
  const self = after.router.clients[network.selfMac];
  assert.equal(self.downMbps, after.points.at(-1).down);
  assert.equal(self.upMbps, after.points.at(-1).up);
});

test("new, edited, disconnected, restored and removed devices stay consistent", async () => {
  const { api, advance } = page();
  advance(2100);
  await api("discover");
  const before = await api("state");
  const { mac } = before.devices.at(-1);
  assert.equal(before.router.count, before.devices.length);
  assert.equal(before.router.clients[mac].samples.length, 1);
  assert.equal(before.router.clients[mac].online, true);
  await api("edit", { mac, name: "备用手机", known: true });
  await api("disconnect", { mac });
  let s = await api("state");
  assert.equal(s.events[0].kind, "offline");
  assert.match(s.events[0].text, /备用手机/);
  assert.equal(s.router.clients[mac].upMbps, null);
  assert.equal(s.router.clients[mac].online, false);
  assert.equal(s.devices.at(-1).status, "stale");
  advance(90000);
  s = await api("refresh");
  assert.equal(s.router.clients[mac].online, false);
  await api("disconnect", { mac });
  s = await api("state");
  assert.equal(s.router.clients[mac].online, true);
  assert.equal(s.events[0].kind, "online");
  await assert.rejects(api("disconnect", { mac: s.network.selfMac }), /本机/);
  await api("remove", { mac });
  s = await api("state");
  assert.equal(s.router.clients[mac], undefined);
  assert.equal(s.router.count, s.devices.length);
  await assert.rejects(api("disconnect", { mac }), /找不到/);
});

test("load creates an alert and public delay rise, sustained until disconnect or reset", async () => {
  const { api, advance } = page();
  const before = await api("state");
  const nas = before.devices.find((d) => d.name.includes("NAS"));
  await api("load");
  let s = await api("state");
  assert.equal(s.events[0].kind, "alert");
  assert.match(s.events[0].text, /NAS/);
  assert.equal(s.tests.length, 3);
  assert.ok(s.tests[0].results[0].avg <= 2);
  assert.ok(
    s.tests[0].results
      .slice(1)
      .every((r, i) => r.avg > before.tests[0].results[i + 1].avg + 70),
  );
  assert.ok(s.router.clients[nas.mac].upMbps > 80);
  assert.equal(s.router.clients[nas.mac].samples.length, 60);
  advance(200000);
  await api("test");
  advance(1000);
  s = await api("state");
  assert.ok(s.tests[0].results[1].avg > 90);
  assert.ok(s.router.clients[nas.mac].upMbps > 80);
  await api("disconnect", { mac: nas.mac });
  await api("test");
  advance(1000);
  s = await api("state");
  assert.ok(s.tests[0].results[1].avg < 30);
  assert.equal(s.router.clients[nas.mac].upMbps, null);
  await api("load");
  s = await api("state");
  assert.ok(Object.values(s.router.clients).some((c) => c.upMbps > 80));
  await api("reset");
  s = await api("state");
  assert.equal(s.tests.length, 2);
  assert.ok(!s.events.some((e) => e.kind === "alert"));
  assert.ok(Object.values(s.router.clients).every((c) => c.upMbps < 10));
});
