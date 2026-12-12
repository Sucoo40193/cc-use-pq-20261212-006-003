import test from "node:test";
import assert from "node:assert/strict";
import { Book } from "./book.js";
import { storage } from "./storage.js";
import { campusWeek } from "../calendar/windows.js";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const calendar = campusWeek();
function setup(options = {}) {
  let now = 2000;
  let book = new Book(calendar, { clock: () => now, ...options });
  let query = {
    type: "search",
    day: 1,
    size: 3,
    steps: ["制样", "光谱", "耐温"],
  };
  let { rules, options: plans } = book.read("user", query);
  let hold = { key: "k", type: "hold", rules, ids: plans[0].ids };
  return { book, hold, query, advance: (ms) => (now += ms) };
}
test("竞争时只允许一人占到整个组合，被拒方可以重选", () => {
  let { book, hold, query } = setup();
  let original = book.read("b", query);
  const first = book.act("a", hold);
  assert.equal(first.revision, 1);
  assert.equal(first.ticket.status, "held");
  assert.throws(() => book.act("b", hold), /余量/);
  assert.equal(book.read("b", { type: "mine" }).tickets.length, 0);
  let fresh = book.read("b", query);
  assert.equal(fresh.revision, 1);
  assert.notDeepEqual(fresh.options[0], original.options[0]);
  const second = book.act("b", { ...hold, ids: fresh.options[0].ids });
  assert.equal(second.revision, 2);
  assert.equal(book.usage().size, 6);
  for (let id of hold.ids) assert.equal(book.usage().get(id), 3);
});
test("保留到点释放整组，旧请求不会重占", () => {
  let { book, hold, advance } = setup();
  const { ticket } = book.act("a", hold);
  advance(119999);
  assert.equal(book.act("a", hold).ticket.status, "held");
  advance(1);
  assert.throws(
    () => book.act("a", { type: "confirm", key: "c", id: ticket.id }),
    /状态/,
  );
  const result = book.act("a", hold);
  assert.equal(result.replay, true);
  assert.equal(result.ticket.status, "expired");
  assert.equal(result.revision, 2);
  assert.equal(book.usage().size, 0);
  assert.equal(book.act("b", hold).ticket.status, "held");
});
test("到场单只在本人确认后开放，退订后不可再查", () => {
  const { book, hold, advance } = setup();
  const {
    ticket: { id },
  } = book.act("a", hold);
  const query = { type: "pass", id };
  assert.throws(() => book.read("a", query), /确认/);
  advance(119999);
  const confirm = { type: "confirm", key: "c", id };
  book.act("a", confirm);
  advance(900000);
  assert.equal(book.act("a", confirm).ticket.status, "confirmed");
  let pass = book.read("a", query);
  assert.equal(pass.size, 3);
  assert.equal(pass.lines.length, 3);
  assert.equal(pass.lines[2].transfer, null);
  assert.equal(pass.lines[0].transfer.destination, pass.lines[1].site);
  assert.equal(pass.lines[0].bench, calendar.lookup(hold.ids[0]).bench);
  assert.throws(() => book.read("b", query), /没有此预约/);
  assert.throws(
    () => book.act("b", { type: "cancel", id, key: "q" }),
    /没有此预约/,
  );
  assert.equal(book.usage().size, 3);
  book.act("a", { type: "cancel", id, key: "q" });
  assert.throws(() => book.read("a", query), /确认/);
  assert.equal(book.usage().size, 0);
  assert.equal(book.act("a", confirm).ticket.status, "cancelled");
});
test("持久化失败不能改变公开结果，允许原样重试", () => {
  let fail = true;
  let { book, hold } = setup({
    save: () => {
      if (fail) throw Error("磁盘不可写");
    },
  });
  assert.throws(() => book.act("a", hold), /磁盘/);
  assert.equal(book.usage().size, 0);
  assert.equal(book.read("a", { type: "mine" }).revision, 0);
  fail = false;
  const result = book.act("a", hold);
  assert.equal(result.replay, false);
  fail = true;
  assert.throws(
    () => book.act("a", { type: "cancel", key: "x", id: result.ticket.id }),
    /磁盘/,
  );
  assert.equal(book.usage().size, 3);
});
test("请求隔离及回执防止外部修改", () => {
  let { book, hold } = setup();
  const response = book.act("a", hold);
  response.ticket.route.ids.length = 0;
  response.ticket.rules.size = 1;
  assert.equal(book.usage().size, 3);
  assert.throws(() => book.act("a", { ...hold, ids: [] }), /请求编号/);
  const reread = book.read("a", { type: "mine" });
  reread.tickets[0].status = "expired";
  assert.equal(book.act("a", hold).ticket.status, "held");
  assert.equal(book.act("a", hold).ticket.rules.size, 3);
});
test("写盘后重启保留原编号，残留临时文件不改变已提交内容", () => {
  const root = mkdtempSync(join(tmpdir(), "visits-"));
  const { book, hold } = setup(storage(root));
  const first = book.act("a", hold);
  writeFileSync(join(root, "visits.json.new"), "incomplete");
  const restored = new Book(calendar, { ...storage(root), clock: () => 1 });
  const replay = restored.act("a", hold);
  assert.equal(replay.now, 2000);
  assert.equal(replay.replay, true);
  assert.equal(replay.ticket.id, first.ticket.id);
  const file = join(root, "visits.json");
  let parsed = JSON.parse(readFileSync(file));
  parsed.state.tickets[0].status = "cancelled";
  writeFileSync(file, JSON.stringify(parsed));
  assert.throws(() => storage(root), /校验/);
});
test("恢复重新核对席位和目录", () => {
  let snapshot;
  let { book, hold } = setup({ save: (data) => (snapshot = data) });
  book.act("a", hold);
  let wrong = structuredClone(snapshot);
  wrong.tickets[0].route.finish += 1;
  assert.throws(() => new Book(calendar, { state: wrong }), /目录/);
  snapshot.tickets.push({ ...snapshot.tickets[0], id: "another" });
  assert.throws(() => new Book(calendar, { state: snapshot }), /超额/);
});
