// Read-only local rules. No external service, persistent state or device controls.
(() => {
  "use strict";

  const clean = (v) =>
    String(v ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/</g, "＜")
      .replace(/>/g, "＞");
  const norm = (v) => clean(v).toLowerCase().replace(/\s+/g, "");
  const label = (d) => clean(d.name) || "设备 " + d.mac.slice(-5);
  const valid = (n) => Number.isFinite(n) && n >= 0;
  const rate = (n) => n.toFixed(2) + " Mbps";
  const list = (v) => (Array.isArray(v) ? v : []);
  const brief = (rows) =>
    rows
      .slice(0, 3)
      .map((r) => label(r.d))
      .join("、") + (rows.length > 3 ? "等" : "");
  const result = (
    title,
    answer,
    evidence = [],
    suggestions = [],
    rows = [],
  ) => ({
    title,
    answer,
    evidence,
    suggestions,
    macs: rows.map((r) => r.d.mac),
  });
  const routerTip = "请从有权限的路由器更新终端状态和每台设备的实时速率。";
  const retest = "在网络空闲和上传文件时各复测一次，比较同一组目标。";

  // A recently refreshed router can still contain stale clients. Never use
  // Windows neighbor-cache entries as an online/offline or traffic reading.
  function context(data, q) {
    const now = Math.floor(Date.now() / 1000);
    const fresh = (t) =>
      Number.isFinite(t) && t > 0 && t <= now + 2 && now - t <= 90;
    const router = data.router || {};
    const issue = data.access?.readOnly
      ? "观察模式仅保留历史快照。"
      : data.problem
        ? "当前采集已暂停，路由器快照仅作历史参考。"
        : !router.last || !router.clients
          ? "尚无已授权的路由器终端数据。"
          : !fresh(router.last)
            ? "路由器数据已过期或时钟不一致，超出 90 秒有效期。"
            : "";
    const rows = list(data.devices)
      .filter((d) => d?.mac)
      .map((d) => {
        const client = router.clients?.[d.mac.toUpperCase()];
        return { d, c: !issue && fresh(client?.at) ? client : null };
      });
    return { data, q, rows, issue, fresh, now };
  }

  function scope(rows, q) {
    const address = q.match(
      /(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}|\b[0-9a-f]{12}\b|(?:\d{1,3}\.){3}\d{1,3}/,
    )?.[0];
    if (address)
      return rows.filter(
        ({ d }) =>
          d.ip === address ||
          norm(d.mac).replaceAll(":", "") === address.replace(/[:-]/g, ""),
      );
    const contains = (v) => {
      const term = norm(v);
      return term.length > 1 && q.includes(term);
    };
    const byName = rows.filter(({ d }) => contains(label(d)));
    if (byName.length) return byName;
    let matches = rows;
    const owner =
      rows.find(({ d }) => contains(d.owner))?.d.owner ||
      (/^我(?:的|有哪些|有几台)(?:设备|终端)/.test(q) ? "我" : "");
    const group = rows.find(({ d }) => contains(d.group))?.d.group;
    const node = rows.find(({ c }) => contains(c?.node))?.c.node;
    if (owner) matches = matches.filter(({ d }) => d.owner === owner);
    if (group) matches = matches.filter(({ d }) => d.group === group);
    if (node) matches = matches.filter(({ c }) => c?.node === node);
    if (/未分组/.test(q)) matches = matches.filter(({ d }) => !d.group);
    const type = q.match(
      /手机|平板|电视|打印机|nas|机器人|摄像头|笔记本|电脑|门铃|音箱|ipad|iphone/,
    )?.[0];
    if (type) matches = matches.filter(({ d }) => norm(d.name).includes(type));
    if (/有线|无线|wi-?fi|2\.4g|5g|6g/.test(q)) {
      const band = q.match(/2\.4g|5g|6g/)?.[0];
      matches = matches.filter(({ c }) =>
        band
          ? norm(c?.link) === band
          : /有线/.test(q)
            ? c?.link === "wired"
            : ["wifi", "2.4G", "5G", "6G"].includes(c?.link),
      );
    }
    // An unrecognised named lookup must not silently return all devices.
    if (matches === rows) {
      const short = q
        .replace(/^(请问|帮我|请|查一下|查找|看看|查询)+/, "")
        .replace(/[?？!！。]/g, "");
      const term = short.match(
        /^(.+?)(?:的设备|的终端|有哪些设备|有哪些终端|属于谁|是谁的|的归属|在哪里|在哪个节点|在线吗|离线吗)$/,
      )?.[1];
      if (
        term &&
        !/哪些|所有|全部|当前|现在|什么|设备|终端|未知|确认|陌生|在线|离线|状态|连接|谁|^我$|^都$|已知|路由器|^家里$|^局域网/.test(
          term,
        )
      )
        return rows.filter(({ d }) =>
          [d.name, d.group, d.owner].some((v) => norm(v).includes(term)),
        );
    }
    return matches;
  }

  function inventory(ctx, rows) {
    const { q, issue } = ctx;
    const unspecified =
      /状态未知|状态不明|未上报状态|未知状态|在线情况不明/.test(q);
    const pending =
      !unspecified &&
      /陌生|未知|未确认|待确认|没确认|不认识|未登记|来历不明|不明设备|蹭网|没认领/.test(
        q,
      );
    if (pending) rows = rows.filter(({ d }) => !d.known);
    else if (/已确认|已登记|已知设备/.test(q))
      rows = rows.filter(({ d }) => d.known);
    const offline = /离线|不在线|掉线|下线|断开/.test(q);
    const online = /在线|上线|连着|已连接|在网/.test(q);
    const unknown = rows.filter(({ c }) => typeof c?.online !== "boolean");
    const both = online && offline && !q.includes("不在线");
    const state = (x) =>
      x === true ? "在线" : x === false ? "离线" : "状态未知";
    const title = unspecified
      ? "状态未知的设备"
      : both
        ? "设备连接状态"
        : offline
          ? "离线设备"
          : online
            ? "在线设备"
            : pending
              ? "待确认设备"
              : "设备归属与分组";
    if (unspecified) rows = unknown;
    else if (offline || online) {
      if (issue || (rows.length && unknown.length === rows.length))
        return result(
          title,
          (issue || "没有近期明确上报连接状态的设备。") +
            "无法判断当前在线或离线。",
          ["本机缓存和导入记录不能确认设备此刻的连接状态。"],
          [routerTip],
        );
      if (
        rows.length === 1 &&
        ctx.rows !== rows &&
        /吗|是否|有没有|在不在/.test(q)
      ) {
        const { d, c } = rows[0];
        return result(
          "设备连接状态",
          label(d) + " 最近一次上报为" + state(c.online) + "。",
          [d.ip, clean(c.node)].filter(Boolean),
          [],
          rows,
        );
      }
      if (!both) rows = rows.filter(({ c }) => c?.online === !offline);
    }
    const details = rows
      .slice(0, 6)
      .map(({ d, c }) =>
        [
          label(d),
          d.ip,
          d.owner || "未指定归属",
          !d.known && "待确认",
          d.group || "未分组",
          state(c?.online),
          c?.node,
          c?.link === "wired" ? "有线" : c?.link,
        ]
          .filter(Boolean)
          .map(clean)
          .join(" · "),
      );
    const tips = [];
    if (pending)
      tips.push(
        "先核对设备上的 Wi-Fi 地址和归属，手机的私有地址也可能产生新记录。",
      );
    if (online || offline || unspecified) {
      if (unknown.length)
        details.push(
          unknown.length + " 台未上报明确状态或数据已过期，不能据此判断离线。",
        );
      if (issue) tips.push(routerTip);
    }
    if (!rows.length && !pending && !online && !offline)
      tips.push("可输入完整的设备名、归属人、分组、IP 或 MAC 地址。");
    if (rows.length === 1 && !unspecified && !pending && !online && !offline) {
      const { d } = rows[0];
      const info = d.owner
        ? "登记的归属为 " + clean(d.owner) + (d.known ? "" : "，尚待确认")
        : "没有登记归属人";
      return result(title, label(d) + " " + info + "。", details, tips, rows);
    }
    return result(
      title,
      rows.length
        ? "匹配 " + rows.length + " 台设备，包括 " + brief(rows) + "。"
        : "当前清单中没有符合条件的设备记录。",
      details,
      tips,
      rows,
    );
  }

  function ranking(rows, direction) {
    const ranked = [];
    for (const { d, c } of rows) {
      if (!c || c.online === false) continue;
      const read = (p) =>
        direction === "上传"
          ? p.upMbps
          : direction === "下载"
            ? p.downMbps
            : valid(p.downMbps) && valid(p.upMbps)
              ? p.downMbps + p.upMbps
              : null;
      const value = read(c);
      if (valid(value)) ranked.push({ d, c, value, read });
    }
    return ranked.sort((a, b) => b.value - a.value);
  }

  function bandwidth(ctx, rows) {
    const { q, issue, fresh } = ctx;
    const up = /上传|上行|发得|发包/.test(q);
    const down = /下载|下行|收得/.test(q);
    const direction = up === down ? "上下行合计" : up ? "上传" : "下载";
    const title = "当前" + direction + "速率";
    if (/昨天|今天|本周|上周|本月|上月|累计|总流量|一整天|过去.*小时/.test(q))
      return result(
        "历史流量",
        "近期速率样本不足以推算整段时间的累计流量。",
        ["Mbps 是传输速率，不能当作已用流量。"],
        ["请核对路由器同一时段的分设备流量统计。"],
      );
    if (up && down && !/合计|总和/.test(q)) {
      const leaders = ["上传", "下载"].map((dir) => ranking(rows, dir)[0]);
      const selected = leaders.filter(
        (r, i) => r && (i === 0 || r.d !== leaders[0]?.d),
      );
      if (selected.length)
        return result(
          "上传和下载速率",
          leaders
            .map(
              (r, i) =>
                (i ? "下载" : "上传") +
                (r
                  ? "最高为 " + label(r.d) + "（" + rate(r.value) + "）"
                  : "暂无可比较数据"),
            )
            .join("，") + "。",
          ["仅比较最近 90 秒内有对应读数且未明确离线的设备。"],
          [],
          selected,
        );
    }
    const ranked = ranking(rows, direction);
    if (!ranked.length)
      return result(
        title,
        (issue || "没有匹配设备近期上报的完整" + direction + "速率。") +
          "暂时无法比较带宽占用。",
        ["仅凭本机网卡流量无法分摊其他设备的用量。"],
        [routerTip],
      );
    const top = ranked[0];
    const ties = ranked.filter((x) => x.value === top.value);
    const answer =
      ranked.length === 1
        ? label(top.d) + " 的" + direction + "速率为 " + rate(top.value) + "。"
        : "有完整数据的 " +
          ranked.length +
          " 台设备中，" +
          brief(ties) +
          (ties.length > 1 ? "并列" : "") +
          direction +
          "最高，为 " +
          rate(top.value) +
          "。";
    const evidence = ranked
      .slice(0, 4)
      .map(
        ({ d, c, value }) =>
          label(d) +
          " · " +
          rate(value) +
          (c.node ? " · " + clean(c.node) : ""),
      );
    if (ranked.length < rows.length)
      evidence.push(
        rows.length - ranked.length + " 台离线或缺少有效速率，未参与排名。",
      );
    const history = list(top.c.samples)
      .filter((p) => fresh(p.at) && p.at < top.c.at && valid(top.read(p)))
      .sort((a, b) => a.at - b.at);
    if (top.c.online == null)
      evidence.push("最高速率记录未标明在线状态，仅按已上报的速率比较。");
    if (history.length)
      evidence.push(
        label(top.d) +
          " 在 " +
          (ctx.now - history[0].at) +
          " 秒前为 " +
          rate(top.read(history[0])) +
          "。",
      );
    else evidence.push("缺少可比较的近期样本，无法判断速率变化。");
    return result(
      title,
      answer,
      evidence,
      ["瞬时速率不能证明带宽已满。可在暂停大文件传输前后比较延迟。"],
      ranked,
    );
  }

  function changes({ data, q, now }) {
    const kind = /告警|警报/.test(q)
      ? "alert"
      : /新增|新设备|新接入/.test(q)
        ? "new"
        : /节点|漫游/.test(q)
          ? "node"
          : /下线|掉线|离线/.test(q)
            ? "offline"
            : /上线/.test(q)
              ? "online"
              : "";
    const events = list(data.events)
      .filter((e) => e?.text && (!kind || e.kind === kind))
      .sort((a, b) => b.at - a.at);
    const evidence = events.slice(0, 5).map((e) => {
      const age = Math.max(0, now - e.at);
      const ago =
        age < 60
          ? "刚刚"
          : age < 3600
            ? Math.floor(age / 60) + " 分钟前"
            : age < 86400
              ? Math.floor(age / 3600) + " 小时前"
              : Math.floor(age / 86400) + " 天前";
      return ago + " · " + clean(e.text);
    });
    return result(
      "最近变化",
      events.length
        ? "已有 " +
            events.length +
            " 条相关记录，按新到旧展示最近 " +
            evidence.length +
            " 条。"
        : "目前没有匹配的历史记录，无法判断此前的变化。",
      evidence,
      ["事件反映记录时的情况，当前状态以最新上报为准。"],
    );
  }

  function diagnose(ctx, optimize) {
    const { data, q, fresh, rows } = ctx;
    const n = data.network || {};
    const tunnel =
      n.tunnel ||
      [n.name, n.adapter].find((v) =>
        /虚拟|tunnel|vpn|wintun|virtual|vethernet|wireguard|hyper-v|^tun\d*/i.test(
          v,
        ),
      );
    const proxy = /代理|隧道|vpn|虚拟网卡|tun/.test(q);
    const title = proxy
      ? "代理与网络路径"
      : optimize
        ? "网络优化建议"
        : "网络延迟与丢包";
    const [latest, previous] = list(data.tests)
      .filter((t) => t?.results?.length)
      .sort((a, b) => b.at - a.at);
    const evidence = [],
      tips = [];
    if (data.access?.readOnly) evidence.push("观察模式仅保留历史快照。");
    else if (data.problem) evidence.push(clean(data.problem));
    if (data.testing) evidence.push("正在检测，最新一轮结果尚未生成。");
    if (tunnel) {
      evidence.push(
        "检测到虚拟网卡 " +
          clean(tunnel) +
          "，无法仅据此判断公网流量是否经过代理。",
      );
      tips.push(
        "若网络策略允许，在同一网络分别测试代理开启和关闭时的应用延迟。",
      );
    } else if (proxy) evidence.push("没有报告虚拟网卡，仍可能使用应用层代理。");
    if (n.errors > 0 || n.discards > 0)
      evidence.push(
        "本机网卡累计错误 " +
          (n.errors || 0) +
          " 次、丢弃 " +
          (n.discards || 0) +
          " 次，累计值无法说明本次丢包。",
      );
    const current = list(latest?.results);
    const validTest = (r) =>
      r?.sent > 0 && valid(r.received) && r.received <= r.sent;
    const hasMean = (r) => validTest(r) && r.received > 0 && valid(r.avg);
    const prior = (r) => previous?.results.find((p) => p.target === r.target);
    // Keep small changes out of the comparison. This is a display heuristic,
    // not a network health threshold or a causal test.
    const higher = (r) => {
      const last = prior(r);
      return (
        hasMean(last) &&
        hasMean(r) &&
        r.avg - last.avg >= Math.max(15, last.avg * 0.4)
      );
    };
    const gateway = current.find(
      (r) => r.target === (n.gateway || "192.168.31.1"),
    );
    const external = current.filter((r) => r !== gateway && validTest(r));
    const losses = current.filter((r) => validTest(r) && r.received < r.sent);
    if (latest && !fresh(latest.at))
      evidence.push("最近一次检测已超过 90 秒或时钟不一致，仅作历史参考。");
    for (const r of current.slice(0, 3)) {
      const name = r === gateway ? "本地网关" : clean(r.target);
      const last = prior(r);
      const before =
        hasMean(last) && hasMean(r)
          ? "（前次 " + last.avg.toFixed(1) + " ms）"
          : "";
      evidence.push(
        name +
          " · " +
          (validTest(r)
            ? "回应 " +
              r.received +
              "/" +
              r.sent +
              " 次" +
              (hasMean(r)
                ? "，平均 " + r.avg.toFixed(1) + " ms" + before
                : "，无有效延迟")
            : "无有效样本") +
          (r.error ? " · " + clean(r.error) : ""),
      );
    }
    let answer;
    if (!current.some(validTest))
      answer = "缺少有效检测样本，暂时无法判断延迟和丢包。";
    else if (!validTest(gateway))
      answer = "缺少网关检测结果，无法区分本地连接和外网路径的问题。";
    else if (losses.includes(gateway) || higher(gateway)) {
      answer = losses.includes(gateway)
        ? "上次网关检测有未响应样本，先核对本机到路由器的连接。"
        : "上次网关平均延迟比前一次升高，先排查本地连接。";
      tips.push("用同一台设备靠近接入点或换用网线复测网关，比较结果。");
    } else if (external.length >= 2 && external.every(higher)) {
      answer =
        "上次检测中，两个公网目标的平均延迟都比前一次升高，" +
        (hasMean(gateway) && hasMean(prior(gateway))
          ? "网关未出现同样变化。"
          : "缺少可对比的网关样本。");
      tips.push("核实上传任务、宽带占用和外网路径，分别对照复测。");
    } else if (losses.length)
      answer =
        losses.length === 1
          ? "上次只有一个公网目标未完全回应，暂时无法断定整条线路丢包。"
          : "上次多个公网目标未完全回应，网关全部回应。请对照实际应用表现。";
    else if (external.length < 2)
      answer = "上次公网样本不完整，暂时无法比较两个公网目标。";
    else
      answer =
        "上次检测的三个目标均有完整回应，仅凭这次检测无法排除间歇性卡顿。";
    if (losses.length)
      evidence.push("ICMP 可能被限速或过滤，未响应不等于应用丢包。");
    if (latest && !previous) evidence.push("只有一次检测，无法比较历史趋势。");
    const top = ranking(rows, "上传")[0];
    if (top)
      evidence.push(
        "近期上报中" +
          label(top.d) +
          " 上传最高，为 " +
          rate(top.value) +
          "，不能据此确定卡顿原因。",
      );
    else if (ctx.issue && !data.problem && !data.access?.readOnly)
      evidence.push(ctx.issue);
    if (optimize) {
      if (n.linkMbps > 0)
        evidence.push(
          "本机链路协商速率为 " + n.linkMbps + " Mbps，宽带可用速率还需另测。",
        );
      if (top)
        tips.push(
          "可先核对" +
            label(top.d) +
            "的同步任务，把大文件上传安排在非高峰时段。",
        );
      if (!top) tips.push(routerTip);
      if (!data.problem)
        tips.push("在常用位置和路由器附近对照测试，区分无线覆盖和外网拥塞。");
    }
    if (proxy) answer = "当前数据无法确认代理是否影响网络。" + answer;
    if (data.access?.readOnly)
      tips.unshift("请切换到连接本机的工作区进行实时复测。");
    else if (data.problem)
      tips.unshift("先恢复目标网络的正常采集，再运行检测。");
    else tips.push(retest);
    return result(title, answer, evidence, tips, top ? [top] : []);
  }

  function ask(data, text) {
    const q = norm(text).slice(0, 500);
    const ctx = context(data || {}, q);
    const rows = scope(ctx.rows, q);
    if (
      /变化|变动|发生|事件|告警|警报|新增|新设备|新接入|漫游|最近.*(上线|下线|掉线)/.test(
        q,
      ) &&
      !/速率|上传|下载|延迟/.test(q)
    )
      return changes(ctx);
    if (/优化|改善|提速|建议/.test(q)) return diagnose(ctx, true);
    if (
      /卡顿|卡了|网.*卡|网.*慢|很卡|延迟|丢包|代理|隧道|vpn|虚拟网卡|诊断|排障|断网|ping|波动|拥塞|不稳定/.test(
        q,
      )
    )
      return diagnose(ctx, false);
    if (/带宽|宽带|网速|占网|上行|下行|上传|下载|流量|速率|占用|跑满/.test(q))
      return bandwidth(ctx, rows);
    if (
      rows !== ctx.rows ||
      /设备|终端|归属|分组|谁的|待确认|未确认|未知|陌生|蹭网|在线|上线|下线|离线|连接|掉线|断开|连着|在网|不认识/.test(
        q,
      )
    )
      return inventory(ctx, rows);
    return result(
      "本地查询",
      "可以查询设备、实时速率、网络检测结果和近期事件。",
      [],
      [
        "谁的上传速率最高？",
        "哪些设备待确认？",
        "哪些设备在线？",
        "网络卡顿怎么排查？",
      ],
    );
  }

  if (typeof window !== "undefined") window.LanAdvisor = { ask };
  if (typeof module !== "undefined" && module.exports) module.exports = { ask };
})();
