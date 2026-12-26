// Loaded only by the static demo. All records belong to this page instance.
(() => {
  "use strict";

  const now = () => Math.floor(Date.now() / 1000);
  const interval = 5;
  const ip = (host) => "192.168.31." + host;
  const mac = (host) =>
    "02:4C:44:31:00:" + host.toString(16).padStart(2, "0").toUpperCase();
  const label = (d) => d.name || "设备 " + d.mac.slice(-5);

  function device(
    host,
    status,
    first,
    last,
    name = "",
    owner = "",
    group = "",
    note = "",
  ) {
    return {
      ip: ip(host),
      mac: mac(host),
      name,
      owner,
      group,
      note,
      first,
      last,
      imported: status === "record" ? last : 0,
      known: !!owner,
      status,
    };
  }

  function point(at) {
    const t = at / interval;
    const down =
      5 +
      2.8 * Math.sin(t * 0.39) +
      1.4 * Math.sin(t * 2.27) +
      15 * Math.sin(t * 0.18) ** 8 +
      4 * Math.cos(t * 0.67) ** 6;
    const up =
      0.4 +
      down * 0.09 +
      2.1 * Math.sin(t * 0.29) ** 6 +
      0.28 * Math.cos(t * 2.13);
    return { at, down: +down.toFixed(2), up: +up.toFixed(2) };
  }

  // Link, node, reported connectivity and nominal rates for each synthetic MAC.
  const profiles = {
    [mac(20)]: ["wired", "书房主路由", true, 0, 0],
    [mac(32)]: ["5G", "客厅节点", true, 6, 0.9],
    [mac(45)]: ["wired", "书房主路由", true, 2.4, 3.2],
    [mac(58)]: ["2.4G", "书房主路由", null, 0.3, 0.1],
    [mac(72)]: ["5G", "客厅节点", true, 37, 0.4],
    [mac(83)]: ["2.4G", "卧室节点", false, 0.15, 0.05],
    [mac(96)]: ["wifi", "客厅节点", false, 1.7, 0.2],
  };
  const profile = (key) => profiles[key] || ["5G", "卧室节点", true, 1.2, 0.35];
  let loadMac = null;

  function sample(client, key, at) {
    const local = point(at);
    const [, , , down, up] = profile(key);
    const phase = at / interval + parseInt(key.slice(-2), 16);
    const reading = { at, downMbps: null, upMbps: null };
    if (client.online === true) {
      reading.downMbps =
        key === mac(20)
          ? local.down
          : +(down * (1 + 0.21 * Math.sin(phase * 0.39))).toFixed(2);
      reading.upMbps =
        key === mac(20)
          ? local.up
          : key === loadMac
            ? +(85 + 4 * Math.sin(phase)).toFixed(2)
            : +(up * (1 + 0.28 * Math.cos(phase * 0.57))).toFixed(2);
    }
    const samples = client.samples;
    if (samples.at(-1)?.at === at) samples.pop();
    samples.push(reading);
    if (samples.length > 60) samples.shift();
    Object.assign(client, reading);
  }

  function addClient(router, d, at) {
    const [link, node, online] = profile(d.mac);
    const client = { link, node, online, samples: [] };
    for (let i = 59; i >= 0; i--) {
      const when = at - i * interval;
      if (when >= d.first) sample(client, d.mac, when);
    }
    router.clients[d.mac] = client;
    router.count++;
    router.last = at;
  }

  function trial(at, earlier = false, loaded = false) {
    const results = [
      [ip(1), 0, 2],
      ["223.5.5.5", 12, 7],
      ["1.1.1.1", 46, 15],
    ].map(([target, base, spread], index) => {
      const samples = Array.from(
        { length: 10 },
        (_, i) =>
          base + Math.round(spread * Math.sin(at + i * 2.17 + index) ** 2),
      );
      if (earlier && index === 2) samples.splice(4, 2, -1, 92);
      if (loaded && index > 0) {
        samples.forEach((ms, i) => {
          samples[i] = ms + 90 + ((i * 17) % 48);
        });
        if (index === 2) samples[3] = -1;
      }
      const replies = samples.filter((ms) => ms >= 0);
      return {
        target,
        sent: samples.length,
        received: replies.length,
        min: Math.min(...replies),
        avg: replies.reduce((a, b) => a + b, 0) / replies.length,
        max: Math.max(...replies),
        samples,
        error: "",
      };
    });
    return { at, results };
  }

  function initialState() {
    const t = now();
    const day = 86400;
    const devices = [
      device(20, "self", t - 36 * day, t, "本机", "我", "办公", "书房有线连接"),
      device(
        32,
        "reachable",
        t - 29 * day,
        t,
        "工作手机",
        "小林",
        "个人",
        "常用手机",
      ),
      device(
        45,
        "reachable",
        t - 32 * day,
        t,
        "家庭 NAS",
        "全家",
        "办公",
        "照片和文件备份",
      ),
      device(
        58,
        "stale",
        t - 24 * day,
        t - 960,
        "书房打印机",
        "全家",
        "办公",
        "支持无线打印",
      ),
      device(
        72,
        "reachable",
        t - 19 * day,
        t,
        "客厅电视",
        "全家",
        "智能家居",
        "客厅电视柜",
      ),
      device(
        83,
        "stale",
        t - 12 * day,
        t - 2100,
        "扫地机器人",
        "全家",
        "智能家居",
      ),
      device(
        96,
        "record",
        t - 3 * day,
        t - day,
        "访客平板",
        "",
        "访客",
        "上次导入的设备记录",
      ),
      device(125, "reachable", t - 90, t),
    ];
    const router = { last: t, source: "课堂模拟", count: 0, clients: {} };
    for (const d of devices) addClient(router, d, t);
    return {
      devices,
      router,
      network: {
        name: "以太网",
        adapter: "Gigabit Ethernet",
        ip: devices[0].ip,
        gateway: ip(1),
        linkMbps: 1000,
        tunnel: "",
        rxBytes: 4675030250,
        txBytes: 937642000,
        errors: 0,
        discards: 0,
        prefix: 24,
        selfMac: devices[0].mac,
      },
      events: [
        {
          at: t - 90,
          kind: "new",
          text: "在本机缓存中首次发现 " + label(devices[7]) + " · " + ip(125),
        },
        {
          at: t - 300,
          kind: "test",
          text: "已完成网关与两个公网地址的延迟复测",
        },
        {
          at: t - 540,
          kind: "node",
          text: "工作手机 从书房主路由切换到客厅节点",
        },
        { at: t - 900, kind: "edit", text: "已确认 工作手机 的归属" },
        {
          at: t - 2700,
          kind: "change",
          text: "客厅电视 的 IP 从 " + ip(67) + " 变为 " + ip(72),
        },
        {
          at: t - 3600,
          kind: "test",
          text: "已完成网关与两个公网地址的延迟复测",
        },
        {
          at: t - day,
          kind: "import",
          text: "导入 1 条设备记录，新增 1 台待确认设备",
        },
      ],
      tests: [trial(t - 300), trial(t - 3600, true)],
      testing: false,
      checked: t,
      problem: "",
      storage: "",
      points: Array.from({ length: 60 }, (_, i) =>
        point(t - (59 - i) * interval),
      ),
    };
  }

  let state = initialState();

  function event(kind, text) {
    state.events.unshift({ at: now(), kind, text });
    if (state.events.length > 500) state.events.pop();
  }

  function advance(t, refresh) {
    // Advance on reads, with bounded work even after a long background pause.
    if (t - state.checked >= interval || (refresh && t > state.checked)) {
      const count = Math.max(
        1,
        Math.min(60, Math.floor((t - state.checked) / interval)),
      );
      for (let i = count - 1; i >= 0; i--) {
        const p = point(t - i * interval);
        const bytesPerMbps = (p.at - state.checked) * 125000;
        state.network.rxBytes += Math.round(p.down * bytesPerMbps);
        state.network.txBytes += Math.round(p.up * bytesPerMbps);
        state.points.push(p);
        for (const [key, client] of Object.entries(state.router.clients)) {
          sample(client, key, p.at);
        }
        state.router.last = p.at;
        state.checked = p.at;
      }
      state.points.splice(0, count);
      for (const d of state.devices) {
        if (d.status === "self" || d.status === "reachable") d.last = t;
      }
    }
  }

  function snapshot(refresh) {
    advance(now(), refresh);
    // Match the detached data returned by the JSON API.
    return JSON.parse(JSON.stringify(state));
  }

  function findDevice(body) {
    const key = String(body.mac || "")
      .trim()
      .toUpperCase()
      .replace(/[-:.]/g, "");
    const d = state.devices.find((row) => row.mac.replace(/:/g, "") === key);
    if (!d) throw new Error("找不到这台设备，请刷新后再试");
    return d;
  }

  function update(body, remove) {
    const d = findDevice(body);
    if (remove) {
      if (d.status === "self") throw new Error("不能移除本机");
      state.devices.splice(state.devices.indexOf(d), 1);
      delete state.router.clients[d.mac];
      state.router.count--;
      if (loadMac === d.mac) loadMac = null;
      event("edit", "从清单中移除 " + label(d));
      return;
    }
    const fields = {};
    for (const [key, max] of Object.entries({
      name: 80,
      owner: 48,
      group: 48,
      note: 300,
    })) {
      const value = body[key] ?? d[key];
      if (
        typeof value !== "string" ||
        [...value].length > max ||
        /[\x00-\x09\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(value)
      ) {
        throw new Error("请检查名称、归属、分组和备注长度");
      }
      fields[key] = value.trim();
    }
    const previous = d.known;
    Object.assign(d, fields);
    d.known =
      d.status === "self" ||
      (body.known === undefined ? previous : body.known === true);
    if (previous === d.known) event("edit", "更新了 " + label(d) + " 的资料");
    else
      event(
        "edit",
        d.known ? "已确认 " + label(d) + " 的归属" : label(d) + " 已改为待确认",
      );
  }

  function discover() {
    let host = 150;
    while (host < 255 && state.devices.some((d) => d.ip === ip(host))) host++;
    if (host >= 255) throw new Error("演示地址已用完，请重置演示");
    const t = now();
    const d = device(host, "reachable", t, t);
    advance(t, true);
    state.devices.push(d);
    addClient(state.router, d, t);
    event("new", "在本机缓存中首次发现 " + label(d) + " · " + d.ip);
  }

  function toggleDevice(body) {
    const d = findDevice(body);
    if (d.status === "self") throw new Error("不能切换本机状态");
    const t = now();
    advance(t, true);
    const client = state.router.clients[d.mac];
    // An unreported status can explicitly enter the offline exercise.
    client.online = client.online === false;
    if (loadMac === d.mac) loadMac = null;
    sample(client, d.mac, t);
    d.status = client.online ? "reachable" : "stale";
    if (client.online) d.last = t;
    event(
      client.online ? "online" : "offline",
      label(d) + (client.online ? " 已上线" : " 已离线"),
    );
  }

  function recordTest() {
    state.tests.unshift(trial(now(), false, !!loadMac));
    if (state.tests.length > 30) state.tests.pop();
    event("test", "已完成网关与两个公网地址的延迟复测");
  }

  function simulateLoad() {
    if (state.testing) throw new Error("正在检测，请稍候再试");
    const options = state.devices.filter(
      (d) => d.status !== "self" && state.router.clients[d.mac].online === true,
    );
    const d = options.find((row) => row.mac === mac(45)) || options[0];
    if (!d) throw new Error("请先将一台模拟设备切换到在线状态");
    const t = now();
    advance(t, true);
    loadMac = d.mac;
    const client = state.router.clients[loadMac];
    sample(client, loadMac, t);
    recordTest();
    event(
      "alert",
      label(d) +
        " 上传升至 " +
        client.upMbps.toFixed(2) +
        " Mbps，同次复测中两个公网目标的延迟均上升",
    );
  }

  function startTest() {
    if (state.testing) throw new Error("正在检测，请稍候再试");
    const current = state;
    current.testing = true;
    setTimeout(() => {
      if (current !== state) return; // Reset discards any unfinished trial.
      state.testing = false;
      recordTest();
    }, 1000);
  }

  window.demoApi = async (path, body = {}) => {
    switch (path) {
      case "state":
        return snapshot(false);
      case "refresh":
        return snapshot(true);
      case "bulk": {
        if (
          !Array.isArray(body.macs) ||
          body.macs.length < 1 ||
          body.macs.length > 512
        )
          throw Error("请选择 1 至 512 台设备");
        const rows = [...new Set(body.macs)].map((mac) => findDevice({ mac }));
        let changed = 0;
        for (const d of rows) {
          const before = JSON.stringify(d);
          for (const k of ["owner", "group"])
            if (Object.hasOwn(body, k)) d[k] = String(body[k]).trim();
          if (typeof body.known === "boolean")
            d.known = d.status === "self" || body.known;
          if (before !== JSON.stringify(d)) changed++;
        }
        if (changed) event("edit", "批量更新了 " + changed + " 台设备");
        return { changed };
      }
      case "edit":
        update(body, false);
        break;
      case "remove":
        update(body, true);
        break;
      case "discover":
        discover();
        break;
      case "test":
        startTest();
        break;
      case "load":
        simulateLoad();
        break;
      case "disconnect":
        toggleDevice(body);
        break;
      case "reset":
        loadMac = null;
        state = initialState();
        break;
      default:
        throw new Error("演示版不支持此操作");
    }
    return {};
  };
})();
