import { whole, check, clock } from "../calendar/windows.js";
export function request(calendar, input) {
  check(input && typeof input === "object", "缺少行程");
  let { day, steps, size, after = 0, before = 1440, maxWait = 180 } = input;
  calendar.windows(day);
  whole(after, 0, 1439, "最早开始");
  whole(before, after + 1, 1440, "最晚结束");
  whole(size, 1, 100, "同行人数");
  whole(maxWait, 0, 1440, "候场");
  check(
    Array.isArray(steps) && steps.length >= 2 && steps.length <= 4,
    "请选择二至四道工序",
  );
  const allowed = calendar.kinds;
  check(
    steps.every((k) => allowed.includes(k)),
    "未开放的工序",
  );
  return { day, steps: steps.slice(), size, after, before, maxWait };
}
function permitted(step, slot, rules, usage) {
  return (
    slot.kind === rules.steps[step] &&
    slot.day === rules.day &&
    slot.start >= rules.after &&
    slot.end <= rules.before &&
    slot.seats - (usage.get(slot.id) || 0) >= rules.size
  );
}
function connect(calendar, prev, next, maxWait) {
  const travel = calendar.transfer(prev.site, next.site);
  const wait = next.start - prev.end - travel;
  if (wait < 0 || wait > maxWait) return null;
  return { travel, wait };
}
function pack(slots, travel, wait) {
  return {
    ids: slots.map((x) => x.id),
    labels: slots.map((s) =>
      [clock(s.start) + "–" + clock(s.end), s.site, s.kind, s.bench].join(" "),
    ),
    travel,
    wait,
    finish: slots.at(-1).end,
  };
}
export function recheck(calendar, input, ids, usage) {
  const rules = request(calendar, input);
  check(
    Array.isArray(ids) && ids.length === rules.steps.length,
    "时段数量与工序不符",
  );
  const slots = ids.map((id) => calendar.lookup(id));
  let travel = 0,
    wait = 0;
  for (let [index, s] of slots.entries()) {
    check(permitted(index, s, rules, usage), "时段不符或余量不足", 409);
    if (index) {
      const edge = connect(calendar, slots[index - 1], s, rules.maxWait);
      check(edge, "相邻工序无法衔接", 409);
      travel += edge.travel;
      wait += edge.wait;
    }
  }
  return { rules, route: pack(slots, travel, wait) };
}
function rank(a, b) {
  return (
    a.finish - b.finish ||
    a.travel - b.travel ||
    a.wait - b.wait ||
    a.ids.join("/").localeCompare(b.ids.join("/"))
  );
}
// 同一末窗的未来可达范围相同，只保留足以进入全局前列的前缀。
export function suggest(calendar, input, usage, limit = 6) {
  whole(limit, 1, 12, "推荐数量");
  const rules = request(calendar, input);
  const slots = calendar.windows(rules.day);
  let frontier = new Map(),
    reachable = [];
  for (let i = 0; i < rules.steps.length; i++) {
    let next = new Map();
    for (let candidate of slots) {
      if (!permitted(i, candidate, rules, usage)) continue;
      if (!i) {
        next.set(candidate, [pack([candidate], 0, 0)]);
        continue;
      }
      let paths = [];
      for (let [last, options] of frontier) {
        let edge = connect(calendar, last, candidate, rules.maxWait);
        if (!edge) continue;
        for (let prior of options) {
          paths.push({
            ids: prior.ids.concat(candidate.id),
            labels: prior.labels.concat(pack([candidate], 0, 0).labels),
            finish: candidate.end,
            travel: prior.travel + edge.travel,
            wait: prior.wait + edge.wait,
          });
        }
      }
      if (paths.length) next.set(candidate, paths.sort(rank).slice(0, limit));
    }
    frontier = next;
    reachable.push(frontier.size);
    if (!frontier.size) return { rules, reachable, blocked: i + 1, options: [] };
  }
  return {
    rules,
    reachable,
    blocked: null,
    options: [...frontier.values()].flat().sort(rank).slice(0, limit),
  };
}
