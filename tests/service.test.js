import test from "node:test";
import assert from "node:assert/strict";
import { serverFor, listen, stop } from "../http.js";
import { campusWeek } from "../calendar/windows.js";
import { Book } from "../visits/book.js";
import { mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { publishAssets } from "../release.js";
import { review } from "../performance/compare.js";
const dist = mkdtempSync(join(tmpdir(), "visit-build-"));
const report = publishAssets(dist);
async function service(t) {
  let time = 1000;
  const server = serverFor(new Book(campusWeek(), { clock: () => time }), dist);
  const origin = await listen(server);
  t.after(() => stop(server));
  async function post(path, body, owner = "alice") {
    const response = await fetch(origin + "/" + path, {
      method: "POST",
      headers: { "content-type": "application/json", "x-owner": owner },
      body: JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  }
  return { origin, post, advance: () => (time += 120000) };
}
test("整组预约竞争后刷新日历，恰好到期再查可恢复原联程", async (t) => {
  let { post, advance } = await service(t);
  const criteria = { day: 1, size: 3, type: "search", steps: ["制样", "光谱"] };
  const { data } = await post("query", criteria);
  const ids = data.options[0].ids;
  const hold = { type: "hold", rules: data.rules, ids, key: "hold" };
  const responses = await Promise.all(
    ["a", "b"].map((name) => post("act", hold, name)),
  );
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  let mine = await post(
    "query",
    { type: "mine" },
    responses[0].status === 200 ? "a" : "b",
  );
  assert.equal(mine.data.tickets[0].status, "held");
  let views = [];
  for (let offset = 0; offset < 480; offset += 80) {
    let response = await post("query", {
      type: "browse",
      day: 1,
      limit: 80,
      offset,
    });
    views.push(...response.data.items.filter((r) => ids.includes(r.id)));
  }
  assert.deepEqual(
    views.map((x) => x.free),
    [0, 0],
  );
  const busy = await post("query", criteria);
  assert.notDeepEqual(busy.data.options[0].ids, ids);
  advance();
  let next = await post("query", criteria);
  assert.deepEqual(next.data.options[0].ids, ids);
  assert.equal(next.data.revision, 2);
});
test("请求错误不占位，返回可识别的状态", async (t) => {
  let { origin, post } = await service(t);
  assert.equal((await fetch(origin + "/act")).status, 405);
  assert.equal((await fetch(origin + "/visits/book.js")).status, 404);
  assert.equal(
    (await fetch(origin + "/query", { method: "POST", body: "bad" })).status,
    415,
  );
  assert.equal((await post("act", null)).status, 400);
  assert.equal(
    (await post("act", { type: "confirm", key: "retry", id: "none" })).status,
    404,
  );
  assert.equal((await post("query", { type: "x".repeat(20000) })).status, 413);
  assert.equal((await post("query", { type: "init" })).data.revision, 0);
});
test("缓存与构建清单一致，首屏不依赖办理页面", async (t) => {
  let { origin } = await service(t);
  const main = await fetch(origin);
  assert.equal(main.headers.get("cache-control"), "no-store");
  assert.ok((await main.text()).includes(report.manifest["app.js"].url));
  for (let name of ["mine.js", "pass.js", "search.js"])
    assert.equal(report.manifest[name].initial, false);
  let sums = 0;
  for (let [name, entry] of Object.entries(report.manifest)) {
    if (!name.endsWith(".js")) continue;
    let res = await fetch(origin + "/" + entry.url);
    assert.match(res.headers.get("cache-control"), /immutable/);
    assert.equal(res.headers.get("content-encoding"), "gzip");
    assert.equal(Number(res.headers.get("content-length")), entry.gzip);
    assert.equal(await res.text(), readFileSync(join(dist, entry.url), "utf8"));
    if (entry.initial) sums += entry.bytes;
  }
  assert.equal(report.initialBytes, sums);
});
test("测量按访问阶段取差值，不把前一页 CPU 计入后一页", () => {
  const row = {
    label: "日历",
    elapsed: 40,
    decoded: 15,
    wire: 99,
    names: ["calendar"],
    blocks: [],
    phases: { ScriptDuration: 0.4, LayoutDuration: 0.25, TaskDuration: 1 },
  };
  const end = {
    ...row,
    label: "办理",
    blocks: [{ duration: 70 }],
    phases: { ScriptDuration: 0.8, LayoutDuration: 0.5, TaskDuration: 2 },
  };
  const results = review([
    [row, end],
    [row, end],
    [{ ...row, elapsed: 90 }, end],
  ]);
  assert.equal(results[0].elapsedMedian, 40);
  assert.equal(results[1].cpu[0].layoutMs, 250);
  assert.equal(results[1].cpu[0].taskMs, 1000);
  assert.equal(results[1].maxBlock, 70);
  assert.throws(() => review([[row], [end]]), /不可比/);
  assert.throws(() => review([[row], [{ ...row, names: ["x"] }]]), /代码不同/);
});
import { countUsed } from "../performance/metrics.js";
test("脚本覆盖率按内层分支覆盖外层，不重复计算嵌套区间", () => {
  const source = "abcdefghijklmnop";
  const entry = {
    source,
    functions: [
      {
        ranges: [
          { startOffset: 0, endOffset: 16, count: 1 },
          { startOffset: 5, endOffset: 11, count: 0 },
        ],
      },
      { ranges: [{ startOffset: 5, endOffset: 8, count: 3 }] },
    ],
  };
  assert.equal(countUsed(entry), 13);
  assert.equal(countUsed({ ...entry, functions: [] }), 0);
  assert.throws(() => countUsed({ ...entry, source: "short" }), /覆盖区间/);
});
test("确认经过公开入口后不可重复出票，重试读取已发生的结果", async (t) => {
  const { post, advance } = await service(t);
  const query = { day: 2, type: "search", steps: ["耐温", "成像"], size: 2 };
  const chosen = await post("query", query);
  const request = {
    type: "hold",
    key: "t1",
    rules: chosen.data.rules,
    ids: chosen.data.options[0].ids,
  };
  const {
    data: { ticket },
  } = await post("act", request);
  const confirm = { type: "confirm", key: "t2", id: ticket.id };
  let done = await post("act", confirm);
  assert.equal(done.data.ticket.status, "confirmed");
  advance();
  let again = await post("act", confirm);
  assert.equal(again.data.replay, true);
  assert.equal(again.data.revision, done.data.revision);
  let pass = await post("query", { type: "pass", id: ticket.id });
  assert.equal(pass.data.lines[1].operation, "成像");
  assert.equal(pass.data.day, 2);
  assert.equal(pass.data.size, 2);
  let repeat = await post("act", { ...confirm, key: "t3" });
  assert.equal(repeat.status, 409);
  assert.equal((await post("query", { type: "mine" })).data.tickets.length, 1);
});
