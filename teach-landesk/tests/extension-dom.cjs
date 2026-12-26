"use strict";

const { chromium } = require("playwright");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const assert = require("node:assert/strict");

// Synthetic DOM only. No extension installation, browser profile or page navigation.
const parser = readFileSync(join(__dirname, "../extension/read.js"), "utf8");
const table = `
  <table>
    <thead><tr>
      <th>设备名称</th><th>MAC 地址</th><th hidden>接入节点</th>
      <th>IP 地址</th><th>上行速率</th><th>连接方式</th>
      <th>在线状态</th><th>Mesh 节点</th><th>下载速度</th>
    </tr></thead>
    <tbody>
      <tr>
        <td>会议平板</td><td>02-10-20-30-40-a1</td><td hidden>不应读取</td>
        <td>192.168.31.20</td><td>2.5 MB/s</td><td>Wi-Fi 5 GHz</td>
        <td>已连接</td><td>东区<span style="display:none">隐藏</span></td><td>8 KiB/s</td>
      </tr>
      <tr>
        <td>打印机</td><td>02:10:20:30:40:A2</td><td hidden>不应读取</td>
        <td style="visibility:hidden">192.168.31.21</td><td>0 B/s</td><td>有线</td>
        <td>离线</td><td style="opacity:0">不可见</td><td>--</td>
      </tr>
      <tr>
        <td>临时设备</td><td>02:10:20:30:40:A3</td><td hidden></td>
        <td>192.168.31.22</td><td>未知</td><td>无线</td>
        <td>允许联网</td><td>客厅</td><td>900 kbps</td>
      </tr>
      <tr><td>无法匹配</td><td>--</td><td hidden></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
    </tbody>
  </table>
`;
const grid = `
  <section role="grid">
    <div role="row">
      <b role="columnheader">终端信息</b><b role="columnheader">频段</b>
      <b role="columnheader">网速</b><b role="columnheader">所属节点</b>
    </div>
    <div role="row">
      <span role="gridcell">书房灯<br>MAC：02:10:20:30:40:A4<br>IP：192.168.31.23</span>
      <span role="gridcell">2.4G</span><span role="gridcell">↓ 320 KB/s<br>↑ 1.2 Mbps</span>
      <span role="gridcell">书房<span style="opacity:0">不可见</span><span aria-hidden="true">图标</span></span>
    </div>
  </section>
`;

(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ["--disable-background-networking", "--disable-extensions"],
  });
  try {
    const context = await browser.newContext({
      offline: true,
      serviceWorkers: "block",
    });
    let attempts = 0;
    await context.route("**/*", (route) => {
      attempts++;
      return route.abort();
    });
    const page = await context.newPage();
    await page.setContent("<!doctype html><meta charset=utf-8>" + table + grid);
    await page.addScriptTag({ content: parser });
    // A hidden replica of a real row would cause the duplicate-MAC guard
    // to reject the whole batch if any of the visibility checks failed.
    await page.evaluate(() => {
      const source = document.querySelector("tbody tr");
      for (const style of [
        "display:none",
        "opacity:0",
        "visibility:hidden",
        "aria-hidden",
        "hidden",
      ]) {
        const clone = source.cloneNode(true);
        if (style.includes(":")) clone.style.cssText = style;
        else clone.setAttribute(style, "true");
        source.after(clone);
      }
    });
    const read = () =>
      page.evaluate(() => globalThis.lanDeskRead.read(document));
    const result = await read();
    assert.deepEqual(
      await page.evaluate(() =>
        ["10 Gbps", "10.01 Gbps"].map(globalThis.lanDeskRead.mbps),
      ),
      [10000, null],
    );
    assert.deepEqual(result, {
      rows: [
        {
          name: "会议平板",
          mac: "02:10:20:30:40:A1",
          ip: "192.168.31.20",
          link: "5G",
          online: true,
          node: "东区",
          upMbps: 20,
          downMbps: 0.065536,
        },
        {
          name: "打印机",
          mac: "02:10:20:30:40:A2",
          ip: "",
          link: "wired",
          online: false,
          node: "",
          upMbps: 0,
          downMbps: null,
        },
        {
          name: "临时设备",
          mac: "02:10:20:30:40:A3",
          ip: "192.168.31.22",
          link: "wifi",
          online: null,
          node: "客厅",
          upMbps: null,
          downMbps: 0.9,
        },
        {
          name: "书房灯",
          mac: "02:10:20:30:40:A4",
          ip: "192.168.31.23",
          link: "2.4G",
          online: null,
          node: "书房",
          upMbps: 1.2,
          downMbps: 2.56,
        },
      ],
      skipped: 1,
    });
    await page.evaluate(() => {
      const source = document.querySelector("tbody tr");
      source.after(source.cloneNode(true));
    });
    await assert.rejects(read, /相同 MAC/);
    assert.equal(page.url(), "about:blank");
    assert.equal(attempts, 0);
    console.log(
      "终端解析通过，合成 HTML 和 ARIA 表格的隐藏项、连接方式、上下行单位、节点、状态和重复行均已验证。未发起网络请求。",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
