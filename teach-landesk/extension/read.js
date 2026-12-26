// Pure parsing helpers shared by the content script and synthetic tests.
(() => {
  if (globalThis.lanDeskRead) return;
  const labels = {
    name: /^(?:设备|设备名|设备名称|名称|终端|终端名|终端名称|设备信息|终端信息|连接设备|名称与地址|device|devicename|name)$/i,
    mac: /^(?:mac|mac地址|物理地址|macaddress)$/i,
    ip: /^(?:ip|ip地址|ipv4|ipv4地址|ipaddress)$/i,
    link: /^(?:连接类型|接入类型|连接方式|接入方式|频段|连接频段|连接协议|连接|link|connection)$/i,
    online: /^(?:在线状态|连接状态|设备状态|状态|status)$/i,
    downMbps: /^(?:下行|下载|下载速度|下载速率|下行速度|下行速率|download)$/i,
    upMbps: /^(?:上行|上传|上传速度|上传速率|上行速度|上行速率|upload)$/i,
    node: /^(?:接入节点|连接节点|所属节点|节点名称|mesh节点|节点|ap名称|node)$/i,
    speed: /^(?:网速|实时网速|上下行速度|上下行速率|实时速率|当前网速)$/,
  };
  function heading(text) {
    const key = text.replace(/\s+/g, "");
    return Object.keys(labels).find((k) => labels[k].test(key));
  }
  function mbps(text) {
    const m = text
      .trim()
      .match(/^(\d+(?:\.\d+)?)\s*([kKmMgG]?)(i?)([bB])(?:ps|\/s|\/秒)$/);
    if (!m) return null;
    const power = ["", "K", "M", "G"].indexOf(m[2].toUpperCase());
    if (!power && m[3]) return null;
    const speed =
      (Number(m[1]) * (m[3] ? 1024 : 1000) ** power * (m[4] === "B" ? 8 : 1)) /
      1e6;
    return Number.isFinite(speed) && speed <= 10000
      ? Number(speed.toFixed(6))
      : null;
  }
  function safe(s) {
    const v = s?.trim() || "";
    return v.length > 80 ||
      /^[=+@-]/.test(v) ||
      /[\u0000-\u001f\u007f<>]|https?:\/\/|密码|口令|登录|password|token/i.test(
        v,
      )
      ? ""
      : v;
  }
  function parse(field) {
    const info = (field.name || "")
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const macText = field.mac || field.name || "";
    if (/(?:[0-9a-f]{2}[:-]){6}[0-9a-f]{2}/i.test(macText)) return null;
    const macs =
      macText.match(
        /\b(?:[0-9a-f]{2}(?::[0-9a-f]{2}){5}|[0-9a-f]{2}(?:-[0-9a-f]{2}){5})\b/gi,
      ) || [];
    if (macs.length !== 1) return null;
    const mac = macs[0].toUpperCase().replaceAll("-", ":");
    if (parseInt(mac.slice(0, 2), 16) % 2 || mac === "00:00:00:00:00:00")
      return null;
    const ips =
      (field.ip || field.name || "").match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) ||
      [];
    const ip = ips.length === 1 ? ips[0] : "";
    if (
      ips.length > 1 ||
      (ip &&
        (!/^192\.168\.31\.[1-9]\d{0,2}$/.test(ip) ||
          +ip.split(".")[3] < 2 ||
          +ip.split(".")[3] > 254))
    )
      return null;
    const candidates = info.filter(
      (s) =>
        !/\b(?:\d{1,3}\.){3}\d{1,3}\b|(?:[\da-f]{2}[:-]){5}|^(?:mac|ip)(?:地址)?[:：]/i.test(
          s,
        ),
    );
    const name =
      candidates.length === 1
        ? safe(candidates[0].replace(/^(?:设备名(?:称)?|名称)[:：]\s*/, ""))
        : "";
    const status = field.online?.trim();
    const online = /^(在线|已连接|online|connected)$/i.test(status)
      ? true
      : /^(离线|已断开|offline|disconnected)$/i.test(status)
        ? false
        : null;
    const kind = field.link?.trim() || "";
    const band = kind.match(
      /(?:^|[^\d.])(2\.4|5|6)\s*G(?:Hz)?(?![A-Za-z\d])/gi,
    );
    let link = "";
    if (/^(有线|网线|有线连接|LAN(?:\s*\d+)?|ethernet|wired)$/i.test(kind))
      link = "wired";
    else if (band?.length === 1) link = band[0].match(/2\.4|5|6/)[0] + "G";
    else if (/无线|wi-?fi|wlan/i.test(kind)) link = "wifi";
    const speed = field.speed?.split(/\n+/) || [];
    const dir = (value, pattern) => {
      if (value) return mbps(value);
      const lines = speed.filter((s) => pattern.test(s));
      return lines.length === 1 ? mbps(lines[0].replace(pattern, "")) : null;
    };
    return {
      mac,
      ip,
      name,
      link,
      online,
      downMbps: dir(field.downMbps, /^(?:↓|下载|下行)\s*[:：]?/),
      upMbps: dir(field.upMbps, /^(?:↑|上传|上行)\s*[:：]?/),
      node: safe(field.node),
    };
  }
  function visible(el) {
    if (
      !el.getClientRects().length ||
      el.closest('[hidden],[aria-hidden="true"],[inert]')
    )
      return false;
    if (
      el.checkVisibility &&
      !el.checkVisibility({
        checkOpacity: true,
        checkVisibilityCSS: true,
        contentVisibilityAuto: true,
      })
    )
      return false;
    const style = getComputedStyle(el);
    return style.visibility === "visible" && style.opacity !== "0";
  }
  // Read only rendered cells under known terminal headings. Never read input
  // values, entire rows, page HTML, hidden attributes or the address path.
  function cell(el) {
    if (
      !visible(el) ||
      el.querySelector("input,textarea,select,[contenteditable],iframe")
    )
      return "";
    // innerText also includes opacity:0 and aria-hidden descendants.
    // Skip those branches before reading any text and keep visible line breaks.
    function rendered(parent) {
      if (!parent.children?.length) return parent.innerText || "";
      let result = "";
      for (const child of parent.childNodes) {
        if (child.nodeType === 3) result += child.nodeValue;
        if (child.nodeType !== 1 || !visible(child)) continue;
        if (child.tagName === "BR") {
          result += "\n";
          continue;
        }
        const block = /^(block|flex|grid|list-item)$/.test(
          getComputedStyle(child).display,
        );
        const text = rendered(child);
        result += block ? "\n" + text + "\n" : text;
      }
      return result;
    }
    const text = rendered(el).trim();
    return text.length <= 220 ? text : "";
  }
  function read(doc) {
    if (doc.visibilityState !== "visible")
      throw new Error("路由器标签页不在前台");
    if ([...doc.querySelectorAll('input[type="password"]')].some(visible))
      throw new Error("请先自行登录，然后打开终端管理列表");
    const devices = new Map();
    let skipped = 0;
    for (const table of doc.querySelectorAll(
      'table,[role="table"],[role="grid"]',
    )) {
      if (!visible(table)) continue;
      const lines = [...table.querySelectorAll('tr,[role="row"]')].filter(
        (row) =>
          row.closest('table,[role="table"],[role="grid"]') === table &&
          visible(row),
      );
      if (lines.length < 2) continue;
      const columns = (row) =>
        [...row.children].filter((c) =>
          c.matches(
            'td,th,[role="cell"],[role="gridcell"],[role="columnheader"]',
          ),
        );
      const keys = columns(lines[0]).map((c) => heading(cell(c)));
      // A generic address table is not enough. Require terminal-specific fields.
      if (
        !keys.includes("name") ||
        !keys.some((k) =>
          ["mac", "link", "online", "upMbps", "downMbps", "speed"].includes(k),
        )
      )
        continue;
      if (new Set(keys.filter(Boolean)).size !== keys.filter(Boolean).length)
        continue;
      for (const row of lines.slice(1)) {
        const cells = columns(row);
        if (cells.length !== keys.length) {
          skipped++;
          continue;
        }
        const fields = {};
        keys.forEach((k, i) => {
          if (k) fields[k] = cell(cells[i]);
        });
        const d = parse(fields);
        if (!d) {
          skipped++;
          continue;
        }
        if (devices.has(d.mac))
          throw new Error("多个可见行使用相同 MAC，请保留一份终端列表再试");
        devices.set(d.mac, d);
        if (devices.size > 512)
          throw new Error("当前页面超过 512 行，请分页同步");
      }
    }
    if (!devices.size)
      throw new Error("没有识别到可靠的终端表格，请检查 MAC 列或改用手动导入");
    return { rows: [...devices.values()], skipped };
  }
  globalThis.lanDeskRead = { read, parse, mbps };
})();
