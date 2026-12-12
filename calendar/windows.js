export class Fault extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
export function check(condition, message, status) {
  if (!condition) throw new Fault(message, status);
}
export function whole(value, low, high, label) {
  check(
    Number.isSafeInteger(value) && value >= low && value <= high,
    label + " 超出范围",
  );
  return value;
}
export function identifier(value) {
  check(
    typeof value === "string" && /^[a-zA-Z0-9-]{1,70}$/.test(value),
    "编号格式不正确",
  );
  return value;
}
export function clock(minute) {
  return [Math.floor(minute / 60), minute % 60]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
}
export class Calendar {
  #byId = new Map();
  #index = new Map();
  #travel = new Map();
  constructor({ slots, minutes }) {
    check(Array.isArray(slots) && slots.length > 0, "缺少开放时段");
    for (let row of slots) {
      let { id, site, bench, kind, day, start, end, seats } = row;
      identifier(id);
      identifier(bench);
      check(!this.#byId.has(id), "时段重复");
      check(
        [site, kind].every(
          (s) => typeof s === "string" && s.trim() === s && s.length > 0,
        ),
        "园区或工序为空",
      );
      whole(day, 1, 365, "开放日");
      whole(start, 0, 1439, "开场");
      whole(end, start + 1, 1440, "结束");
      whole(seats, 1, 100, "工位");
      let slot = Object.freeze({ id, site, bench, kind, day, start, end, seats });
      this.#byId.set(id, slot);
      if (!this.#index.has(day)) this.#index.set(day, []);
      this.#index.get(day).push(slot);
    }
    const homes = new Map();
    for (let group of this.#index.values()) {
      group.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
      const until = new Map();
      for (let slot of group) {
        check(
          !homes.has(slot.bench) || homes.get(slot.bench) === slot.site,
          "设备园区不一致",
        );
        homes.set(slot.bench, slot.site);
        check((until.get(slot.bench) ?? 0) <= slot.start, "设备开窗重叠");
        until.set(slot.bench, slot.end);
      }
    }
    for (let [from, to, cost] of minutes) {
      check(
        from !== to && [from, to].every((site) => this.sites.includes(site)),
        "路程端点不正确",
      );
      if (!this.#travel.has(from)) this.#travel.set(from, new Map());
      let edges = this.#travel.get(from);
      check(!edges.has(to), "路程重复");
      edges.set(to, whole(cost, 1, 1440, "通行分钟"));
    }
  }
  get sites() {
    return [...new Set(Array.from(this.#byId.values(), (s) => s.site))];
  }
  get days() {
    return [...this.#index.keys()].sort((a, b) => a - b);
  }
  get kinds() {
    return [...new Set(Array.from(this.#byId.values(), (s) => s.kind))];
  }
  lookup(id) {
    let slot = this.#byId.get(identifier(id));
    check(slot, "未知时段", 404);
    return slot;
  }
  transfer(a, b) {
    return a === b ? 0 : (this.#travel.get(a)?.get(b) ?? Infinity);
  }
  windows(day) {
    const slots = this.#index.get(whole(day, 1, 365, "开放日"));
    check(slots, "当日未开放", 404);
    return slots.slice();
  }
  view(day, used, { site, kind, offset = 0, limit = 24 } = {}) {
    whole(offset, 0, 1e6, "偏移");
    whole(limit, 1, 80, "页长");
    const options = this.windows(day).filter(
      (s) => (!site || s.site === site) && (!kind || s.kind === kind),
    );
    let items = options.slice(offset, offset + limit).map((slot) => ({
      ...slot,
      free: slot.seats - (used.get(slot.id) || 0),
      period: clock(slot.start) + "–" + clock(slot.end),
    }));
    return {
      total: options.length,
      offset,
      items,
      more: offset + items.length < options.length,
    };
  }
}
export function campusWeek() {
  const sites = ["大学园", "新城", "高新园", "科技城"];
  const kinds = ["制样", "光谱", "耐温", "成像"];
  const slots = [];
  const minutes = [];
  for (let [i, site] of sites.entries()) {
    for (let [j, target] of sites.entries())
      if (i !== j)
        minutes.push([site, target, 12 + Math.abs(j - i) * 10 + (i > j ? 6 : 0)]);
    for (let day = 1; day <= 7; day++) {
      for (let b = 0; b < 12; b++) {
        const bench = "L" + i + "-" + b;
        const kind = kinds[(i + b) % 4];
        for (let t = 0; t < 10; t++) {
          const start = 480 + t * 55 + ((i * 7 + b * 3) % 20);
          slots.push({
            id: [bench, day, t].join("-"),
            day,
            site,
            bench,
            kind,
            start,
            end: start + 25 + (b % 3) * 5,
            seats: 1 + (b % 3),
          });
        }
      }
    }
  }
  return new Calendar({ slots, minutes });
}
