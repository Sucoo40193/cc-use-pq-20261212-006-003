import test from "node:test";
import assert from "node:assert/strict";
import { Calendar, campusWeek, clock, identifier } from "./windows.js";
import { recheck, suggest } from "../visits/itinerary.js";
function slot(id, kind, start, site = "东") {
  return { day: 1, site, kind, start, end: start + 20, bench: id, id, seats: 2 };
}
const slots = [
  slot("a", "清洗", 500),
  slot("b", "测量", 520),
  slot("c", "测量", 540, "西"),
  slot("d", "包装", 580, "西"),
  slot("e", "包装", 580),
];
const minutes = [["东", "西", 20]];
const cal = new Calendar({ slots, minutes });
const rules = { steps: ["清洗", "测量"], size: 2, day: 1 };
test("校验日历，交界可连续，同仪器跨园不能重名", () => {
  const overlap = { ...slots[1], bench: "a", start: 519 };
  assert.throws(
    () => new Calendar({ slots: [slots[0], overlap], minutes: [] }),
    /重叠/,
  );
  let continuous = { ...overlap, start: 520 };
  assert.equal(
    new Calendar({ slots: [slots[0], continuous], minutes: [] }).windows(1)
      .length,
    2,
  );
  assert.throws(
    () =>
      new Calendar({
        slots: [...slots, { ...continuous, site: "西", id: "x" }],
        minutes,
      }),
    /园区不一致/,
  );
  assert.throws(
    () => new Calendar({ slots: [...slots, slots[0]], minutes }),
    /重复/,
  );
});
test("拒绝额定容量和日界错误", () => {
  for (let invalid of [
    { seats: 0 },
    { seats: 1.5 },
    { end: 500 },
    { start: -1 },
    { day: 366 },
    { day: "1" },
    { kind: "" },
  ]) {
    assert.throws(
      () => new Calendar({ slots: [{ ...slots[0], ...invalid }], minutes: [] }),
    );
  }
  assert.throws(() => identifier("abc/1"));
  assert.equal(clock(0), "00:00");
  assert.equal(clock(1440), "24:00");
});
test("单向路程不作对称推断", () => {
  assert.equal(cal.transfer("西", "东"), Infinity);
  assert.equal(cal.transfer("东", "西"), 20);
  assert.throws(
    () => new Calendar({ slots, minutes: [...minutes, ...minutes] }),
    /重复/,
  );
  assert.throws(
    () => new Calendar({ slots, minutes: [["东", "南", 12]] }),
    /端点/,
  );
  assert.throws(
    () => new Calendar({ slots, minutes: [["东", "西", 0]] }),
    /通行/,
  );
});
test("显示按余量过滤之外仍保留满场的日历", () => {
  const view = cal.view(1, new Map([["a", 2]]), { site: "东", limit: 2 });
  assert.equal(view.total, 3);
  assert.equal(view.items[0].free, 0);
  assert.equal(view.more, true);
  assert.equal(view.items[0].period, "08:20–08:40");
  const last = cal.view(1, new Map(), { site: "东", offset: 2, limit: 2 });
  assert.equal(last.items[0].id, "e");
  assert.equal(last.more, false);
  assert.throws(() => cal.view(1, new Map(), { limit: 0 }));
  assert.throws(() => cal.windows(2));
});
test("不可通过返回对象改变底账", () => {
  let windows = cal.windows(1);
  windows.shift();
  assert.equal(cal.windows(1).length, 5);
  assert.throws(() => (cal.lookup("a").seats = 200), TypeError);
  assert.throws(() => cal.lookup("missing"), /未知/);
});
test("同园零候场与恰好足够转运都能办理", () => {
  const result = suggest(cal, { ...rules, maxWait: 0 }, new Map());
  assert.deepEqual(result.reachable, [1, 2]);
  assert.deepEqual(
    result.options.map((r) => r.ids),
    [
      ["a", "b"],
      ["a", "c"],
    ],
  );
  assert.equal(result.options[1].travel, 20);
  assert.equal(result.options[1].wait, 0);
  assert.equal(result.options[0].finish, 540);
  assert.equal(result.blocked, null);
});
test("末站缺席能定位真正阻塞步骤", () => {
  const request = { ...rules, steps: [...rules.steps, "包装"] };
  const plan = suggest(
    cal,
    request,
    new Map([
      ["d", 1],
      ["b", 2],
    ]),
  );
  assert.equal(plan.blocked, 3);
  assert.deepEqual(plan.reachable, [1, 1, 0]);
  assert.deepEqual(plan.options, []);
  assert.throws(() => recheck(cal, request, ["a", "c", "e"], new Map()), /衔接/);
  assert.throws(
    () => recheck(cal, request, ["a", "c", "d"], new Map([["d", 1]])),
    /余量/,
  );
});
test("时窗包含端点，通行耗时不占用候场额度", () => {
  let query = {
    ...rules,
    steps: ["清洗", "测量", "包装"],
    after: 500,
    before: 600,
    maxWait: 20,
  };
  const result = recheck(cal, query, ["a", "b", "d"], new Map());
  assert.equal(result.route.wait, 20);
  assert.equal(result.route.travel, 20);
  assert.equal(suggest(cal, { ...query, maxWait: 19 }, new Map()).blocked, 3);
  assert.equal(suggest(cal, { ...query, before: 599 }, new Map()).blocked, 3);
  assert.equal(suggest(cal, { ...query, after: 501 }, new Map()).blocked, 1);
});
test("独立穷举三工序的全部路径与截断排名对照", () => {
  let data = [];
  for (let i = 0; i < 22; i++)
    data.push(
      slot(
        "z" + i,
        ["清洗", "测量", "包装"][i % 3],
        500 + i * 15,
        i % 2 ? "东" : "西",
      ),
    );
  let network = new Calendar({
    slots: data,
    minutes: [...minutes, ["西", "东", 10]],
  });
  let feasible = [];
  for (let a of data.filter((s) => s.kind === "清洗")) {
    for (let b of data.filter((s) => s.kind === "测量")) {
      for (let c of data.filter((s) => s.kind === "包装")) {
        let left = network.transfer(a.site, b.site),
          right = network.transfer(b.site, c.site);
        if (a.end + left > b.start || b.end + right > c.start) continue;
        feasible.push({
          key: [a.id, b.id, c.id].join("/"),
          end: c.end,
          move: left + right,
          wait: c.end - a.start - 60 - left - right,
        });
      }
    }
  }
  feasible.sort(
    (a, b) =>
      a.end - b.end ||
      a.move - b.move ||
      a.wait - b.wait ||
      a.key.localeCompare(b.key),
  );
  assert.ok(feasible.length > 6);
  for (let limit of [1, 3, 6, 12]) {
    const result = suggest(
      network,
      { ...rules, maxWait: 1440, steps: [...rules.steps, "包装"] },
      new Map(),
      limit,
    );
    assert.deepEqual(
      result.options.map((r) => r.ids.join("/")),
      feasible.slice(0, limit).map((f) => f.key),
    );
  }
});
test("整周开放，拒绝跨日、顺序篡改和非法人数", () => {
  const week = campusWeek();
  assert.equal(week.days.length, 7);
  for (let d of week.days) assert.equal(week.windows(d).length, 480);
  assert.throws(() => recheck(cal, rules, ["b", "a"], new Map()), /不符/);
  assert.throws(() => recheck(cal, rules, ["a"], new Map()), /数量/);
  for (let invalid of [
    { steps: ["清洗"] },
    { steps: ["清洗", "未知"] },
    { size: -1 },
    { before: 0 },
    { maxWait: null },
  ]) {
    assert.throws(() => suggest(cal, { ...rules, ...invalid }, new Map()));
  }
  const other = week.windows(2)[0];
  assert.throws(() =>
    recheck(
      week,
      { ...rules, steps: ["制样", "光谱"] },
      [other.id, other.id],
      new Map(),
    ),
  );
});
