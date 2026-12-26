const { chromium } = require("playwright");
const { pathToFileURL } = require("node:url");
const assert = require("node:assert/strict");
const { mkdir } = require("node:fs/promises");

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 940 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(5000);
    const warnings = [];
    page.on("pageerror", (e) => warnings.push(e.message));
    page.on("request", (r) => {
      if (!r.url().startsWith("file:")) warnings.push("外部请求 " + r.url());
    });
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    const navigate = async (tab) => {
      if (page.viewportSize().width <= 500)
        await page.locator("#hamburger").click();
      await page.locator("#rail [data-tab=" + tab + "]").click();
      await page.locator("#" + tab).waitFor();
    };
    const shot = async (name) => {
      if (process.env.LANDESK_SCREENSHOTS !== "1") return;
      await page.locator("#toast").waitFor({ state: "hidden", timeout: 7000 });
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: "docs/" + name + ".png",
        fullPage: true,
        animations: "disabled",
      });
    };
    const rows = page.locator("#devices .inventory tbody tr");
    const countRows = async (count) =>
      page.waitForFunction(
        (n) =>
          document.querySelectorAll("#devices .inventory tbody tr").length ===
          n,
        count,
      );
    const closeModal = () =>
      page.locator("#modal").waitFor({ state: "hidden" });
    const home = async () => {
      await page.locator("#home .trafficHero").waitFor();
      assert.equal(await page.locator("#pageTitle").innerText(), "网络概览");
    };

    await page.goto(pathToFileURL("web/index.html").href);
    await home();
    await mkdir("docs", { recursive: true });
    await shot("workspace");

    // Keyboard navigation must expose actual device results in the foreground.
    await page.keyboard.press("Control+k");
    await page.locator("#spotQ").fill("家庭 NAS");
    await page
      .locator("#modal")
      .getByText(/家庭 NAS/)
      .first()
      .waitFor();
    await page.keyboard.press("Escape");
    await closeModal();
    const theme = () => page.locator("html").getAttribute("data-theme");
    const before = await theme();
    await page.locator("#theme").click();
    assert.equal(await theme(), before === "dark" ? "light" : "dark");
    await shot("dark");
    await page.locator("#theme").click();
    assert.equal(await theme(), before);

    await navigate("devices");
    await countRows(8);
    await shot("devices");

    await navigate("topology");
    const branches = page.locator("#topology .branch");
    assert.ok((await branches.count()) >= 3);
    await shot("topology");
    const map = page.locator(".board svg.map");
    const scale = async () => parseFloat(await map.getAttribute("width"));
    const initial = await scale();
    await click("放大");
    assert.ok((await scale()) > initial);
    await click("适应画布");
    assert.equal(await scale(), initial);
    const endpoint = map.locator("[data-endpoint]").last();
    const mac = await endpoint.getAttribute("data-endpoint");
    await endpoint.click();
    assert.equal(
      await map.locator("[data-endpoint].chosen").getAttribute("data-endpoint"),
      mac,
    );
    assert.equal(
      await page
        .locator("#topology .endpoint [data-action=look]")
        .getAttribute("data-key"),
      mac,
    );
    await branches.first().click();
    assert.equal(await map.locator("[data-node]").count(), 1);
    await page.locator("#topology [data-action=allNodes]").click();
    assert.ok((await map.locator("[data-node]").count()) >= 3);
    await click("模拟高负载");
    await click("上传排序");
    assert.match(
      await page.locator(".rateRow:not(.head)").first().innerText(),
      /NAS/,
    );
    await navigate("advisor");
    await click("谁在占用上传带宽？");
    assert.match(await page.locator("#answer").innerText(), /NAS/);
    await shot("advisor");
    await navigate("topology");
    await page.getByRole("button", { name: "模拟离线" }).first().click();
    await navigate("events");
    await page.locator("[data-event=offline]").click();
    await page.locator("#logs .event").first().waitFor();

    await page.reload();
    await home();
    await navigate("devices");
    await countRows(8);
    for (const name of ["工作手机", "家庭 NAS"]) {
      await rows.filter({ hasText: name }).locator(".pick").click();
    }
    assert.equal(await rows.locator(".pick:checked").count(), 2);
    const received = page.waitForEvent("download");
    await click("导出所选");
    const file = await received;
    const csv = await require("node:fs/promises").readFile(
      await file.path(),
      "utf8",
    );
    const csvRows = csv.trim().split(/\r?\n/);
    assert.equal(csvRows.length, 3);
    assert.ok(csvRows.every((row) => row.split(",").length === 6));
    assert.match(csv, /工作手机/);
    assert.match(csv, /家庭 NAS/);
    await click("批量编辑");
    await page.locator("#multi [name=ownerOn]").check();
    await page.locator("#multi [name=owner]").fill("小组甲");
    await click("应用更改");
    await closeModal();
    await page.locator("#search").fill("小组甲");
    await countRows(2);
    assert.equal(await rows.filter({ hasText: "工作手机" }).count(), 1);
    assert.equal(await rows.filter({ hasText: "家庭 NAS" }).count(), 1);
    await page.locator("#search").clear();

    await click("模拟新设备");
    await page.locator("[data-filter=pending]").click();
    await countRows(3);
    await rows.first().getByRole("button", { name: /^管理/ }).first().click();
    await page.locator("#modal [name=name]").fill("会议室投影");
    await page.locator("#modal [name=owner]").fill("行政");
    await page.locator("#modal [name=known]").check();
    await click("保存修改");
    await closeModal();
    await page.locator("[data-filter=known]").click();
    await page.locator("#search").fill("投影");
    await countRows(1);
    await navigate("events");
    const log = page.locator("#logQuery");
    await log.fill("会议室投影");
    await page
      .locator("#logs .event")
      .filter({ hasText: "会议室投影" })
      .first()
      .waitFor();
    await log.fill("无此事件-404");
    await page.waitForFunction(
      () => document.querySelectorAll("#logs .event").length === 0,
    );
    await log.clear();
    await page.locator("#logs .event").first().waitFor();

    await navigate("quality");
    const baseline = page.locator("#baseline");
    await baseline.waitFor();
    await click("开始检测");
    await page.waitForFunction(
      () =>
        document.querySelectorAll("#quality .history tbody tr").length === 3,
    );
    await baseline.selectOption("2");
    assert.equal(await baseline.inputValue(), "2");
    assert.match(
      await page.locator("#quality .history tbody tr").last().innerText(),
      /对比基准/,
    );
    await shot("quality");

    await page.locator("#exit").click();
    await page.locator("#modal [data-action=reset]").click();
    await closeModal();
    await navigate("devices");
    await countRows(8);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await home();
    await shot("mobile");
    await navigate("topology");
    const mobileMap = await map.boundingBox();
    await click("放大");
    assert.ok((await map.boundingBox()).width > mobileMap.width);
    await click("适应画布");
    assert.equal((await map.boundingBox()).width, mobileMap.width);
    for (const tab of [
      "devices",
      "topology",
      "quality",
      "advisor",
      "events",
      "home",
    ]) {
      await navigate(tab);
      assert.ok(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            document.body.scrollWidth <= innerWidth,
        ),
        tab + " 超出手机宽度",
      );
    }
    assert.deepEqual(warnings, []);
    console.log(
      "演示无外部请求，主题、搜索、批量编辑、拓扑、事件、历史对比、重置和移动端均通过",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
