import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { campusWeek } from "./calendar/windows.js";
import { Book } from "./visits/book.js";
import { listen, serverFor, stop } from "./http.js";
import { Audit } from "./performance/metrics.js";
import { review } from "./performance/compare.js";
const samples = [];
const require = createRequire(import.meta.url);
const api =
  process.env.PLAYWRIGHT_HOME ||
  "/opt/ccusr/browser-runtime/node_modules/playwright";
const { chromium } = require(api);
assert.equal(require(api + "/package.json").version, "1.56.1");
const calendar = campusWeek();
let now = Date.now();
const book = new Book(calendar, { clock: () => now });
const server = serverFor(book);
const url = await listen(server);
let browser;
function button(page, name) {
  return page.getByRole("button", { name, exact: true }).first();
}
function heading(page, name) {
  return page.getByRole("heading", { name }).first().waitFor();
}
async function select(page, name, value) {
  await page.locator("select[name=" + name + "]").selectOption(String(value));
}
async function run(round) {
  let primary = await browser.newPage({ viewport: { width: 1200, height: 820 } });
  let second = await browser.newPage({ viewport: { width: 390, height: 820 } });
  let errors = [];
  for (let page of [primary, second]) {
    page.setDefaultTimeout(4500);
    page.on("pageerror", (error) => errors.push(error.message));
  }
  const audit = new Audit(primary);
  await audit.start();
  await primary.coverage.startJSCoverage();
  await Promise.all([primary.goto(url), second.goto(url)]);
  await primary.locator("article").first().waitFor();
  assert.equal(await primary.locator("article").count(), 24);
  await audit.measure("开放日历", ["app.js", "elements.js", "browse.js"], 12288);
  await button(primary, "下一页").click();
  await primary.getByText(/第 2 页/).waitFor();
  await select(primary, "site", "大学园");
  await primary.getByText(/共 120 场/).waitFor();
  for (let page of [primary, second]) {
    await page.getByText("安排联测", { exact: true }).click();
    await select(page, "size", 4);
    await button(page, "查找联程").click();
    await heading(page, "暂无联程");
    await select(page, "size", 3);
    await button(page, "查找联程").click();
    await heading(page, "方案 1");
  }
  const planned = await primary
    .locator("article")
    .first()
    .locator("li")
    .allTextContents();
  assert.deepEqual(
    planned,
    await second.locator("article").first().locator("li").allTextContents(),
  );
  await audit.measure("满额对照后选程", ["search.js"], 7168);
  await button(primary, "保留此联程").click();
  await heading(primary, "保留中");
  await audit.measure("整程保留", ["mine.js"], 5120);
  await button(second, "保留此联程").click();
  await second.getByText(/有人先订/).waitFor();
  await button(primary, "确认预约").click();
  await heading(primary, "已确认");
  assert.deepEqual(
    await primary.locator("article").first().locator("li").allTextContents(),
    planned,
  );
  await button(second, "查找联程").click();
  await heading(second, "方案 1");
  const fallback = await second
    .locator("article")
    .first()
    .locator("li")
    .allTextContents();
  assert.notDeepEqual(planned, fallback);
  await button(second, "保留此联程").click();
  await heading(second, "保留中");
  now += 120001;
  await button(second, "刷新").click();
  await heading(second, "已过期");
  await primary.getByRole("link", { name: "开放日历" }).click();
  await primary.locator("article").first().waitFor();
  await primary.getByRole("link", { name: "我的预约" }).click();
  await heading(primary, "已确认");
  await button(primary, "到场单").click();
  await heading(primary, "到场单");
  await primary.getByText(/最晚 .*出发/).waitFor();
  await audit.measure("到场指引", ["pass.js"], 4096);
  await button(primary, "取消预约").click();
  await heading(primary, "已取消");
  await audit.measure("回访及退订", [], 0);
  assert.equal(book.usage().size, 0);
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      round,
      browser: browser.version(),
      windows: calendar.days.length * calendar.windows(1).length,
      planned,
      fallback,
      first: "已确认后取消",
      second: "竞争失败后改选到期",
      performance: audit.history,
      coverage: await audit.coverage(),
    }),
  );
  samples.push(audit.history);
  await primary.context().close();
  await second.context().close();
}
try {
  browser = await chromium.launch({ headless: true });
  for (let i = 1; i <= 3; i++) await run(i);
  console.log(JSON.stringify(review(samples)));
} finally {
  await browser?.close();
  await stop(server);
}
