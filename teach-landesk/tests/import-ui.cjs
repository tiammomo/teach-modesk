const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const url = process.argv[2];
assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 820 },
    });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    const navigate = async (tab) => {
      await page.locator("#rail [data-tab=" + tab + "]").click();
      await page.locator("#" + tab).waitFor();
    };
    const inventory = page.locator("#devices .inventory tbody tr");
    const table = async () => {
      await page.locator("#home .trafficHero").waitFor();
      await navigate("devices");
    };
    await page.goto(url);
    await table();
    await page.locator("#devices .empty").waitFor();
    await click("导入设备");
    await page.locator("#raw").fill("缺少有效地址");
    await click("预览清单");
    await page.locator("#formError:not(:empty)").waitFor();
    await page
      .locator("#raw")
      .fill(
        "名称,MAC,IP,归属人,分组,备注\n书房电视,02:00:11:44:22:33,192.168.31.34,陈,家电,测试\n学习平板,02:00:11:44:22:44,192.168.31.35,林,个人,",
      );
    await click("预览清单");
    await click("确认导入 2 台");
    await inventory.nth(1).waitFor();
    await inventory.nth(0).locator(".pick").click();
    await inventory.nth(1).locator(".pick").click();
    await click("批量编辑");
    const batch = page.locator("#multi");
    await batch.locator("[name=ownerOn]").check();
    await batch.locator("[name=owner]").fill("合成测试组");
    await click("应用更改");
    await batch.waitFor({ state: "hidden" });
    await inventory.filter({ hasText: "合成测试组" }).nth(1).waitFor();
    await click("管理 书房电视");
    await page.locator("[name=note]").fill("只在合成测试中使用\n第二行");
    await page.locator("[name=known]").check();
    await click("保存修改");
    await page.locator("dialog").waitFor({ state: "hidden" });
    await page.reload();
    await table();
    await inventory.filter({ hasText: "合成测试组" }).nth(1).waitFor();
    await click("管理 书房电视");
    assert.equal(await page.locator("#edit [name=group]").inputValue(), "家电");
    assert.equal(
      await page.locator("[name=note]").inputValue(),
      "只在合成测试中使用\n第二行",
    );
    assert.ok(await page.locator("[name=known]").isChecked());
    await click("取消");
    await click("管理 学习平板");
    await click("移除记录");
    await click("确认移除");
    await page.waitForFunction(
      () => document.querySelectorAll(".inventory tbody tr").length === 1,
    );

    await click("接入路由器");
    await page
      .locator("#telemetry")
      .fill(
        "名称\tMAC\tIP\t节点\t连接\t在线\t下载Mbps\t上传Mbps\n书房电视\t02:00:11:44:22:33\t192.168.31.34\t书房节点\t5G\t在线\t24.5\t0.2",
      );
    await click("预览快照");
    await click("确认同步 1 台");
    await navigate("topology");
    const television = page
      .locator("#topology .rateRow:not(.head)")
      .filter({ hasText: "书房电视" });
    await television
      .getByText(/24\.50/)
      .first()
      .waitFor();
    assert.match(await television.innerText(), /书房节点/);
    await television.getByRole("button", { name: "详情", exact: true }).click();
    await page.locator(".record summary").click();
    assert.match(await page.locator(".record").innerText(), /24.50/);
    await click("取消");
    await click("接入路由器");
    await click("开启接收 30 分钟");
    await page.evaluate(() =>
      window.postMessage(
        {
          type: "landesk:router:v1",
          rows: [
            {
              name: "书房电视",
              ip: "192.168.31.34",
              mac: "02:00:11:44:22:33",
              online: false,
              node: "书房节点",
              link: "5G",
              downMbps: null,
              upMbps: null,
            },
          ],
        },
        location.origin,
      ),
    );
    await click("确认同步 1 台");
    await television.locator(".status.offline").waitFor();
    await navigate("events");
    await page.locator("[data-event=offline]").click();
    await page.locator("#logQuery").fill("书房电视");
    await page
      .locator("#logs .event")
      .filter({ hasText: "书房电视" })
      .first()
      .waitFor();
    await navigate("advisor");
    await click("哪些设备已经离线？");
    assert.match(await page.locator("#answer").innerText(), /书房电视/);
    assert.deepEqual(errors, []);
    console.log(
      "合成清单校验、导入、批量修改、刷新、移除、快照、检索和诊断均通过",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
