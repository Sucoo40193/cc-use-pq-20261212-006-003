import { entryPass } from "./pass.js";
import { randomUUID } from "node:crypto";
import { check, identifier } from "../calendar/windows.js";
import { recheck, suggest } from "./itinerary.js";
export class Book {
  #tickets = new Map();
  #responses = new Map();
  #revision = 0;
  #lastTime = 0;
  constructor(calendar, { clock = Date.now, save = () => {}, state } = {}) {
    this.calendar = calendar;
    this.now = clock;
    this.save = save;
    if (state) {
      check(
        state.format === 1 &&
          Number.isSafeInteger(state.revision) &&
          state.revision >= 0,
        "记录版本无效",
      );
      this.#revision = state.revision;
      this.#lastTime = state.at;
      this.#responses = new Map(state.responses);
      for (const ticket of state.tickets) {
        identifier(ticket.owner);
        identifier(ticket.id);
        check(
          !this.#tickets.has(ticket.id) &&
            ["held", "confirmed", "cancelled", "expired"].includes(ticket.status),
          "预约记录损坏",
        );
        check(
          Number.isSafeInteger(ticket.expires) &&
            ticket.expires === ticket.created + 120000,
          "保留时间无效",
        );
        this.#tickets.set(ticket.id, structuredClone(ticket));
      }
      for (let ticket of this.#tickets.values()) {
        const { route } = recheck(
          calendar,
          ticket.rules,
          ticket.route.ids,
          new Map(),
        );
        check(
          JSON.stringify(route) === JSON.stringify(ticket.route),
          "目录已变化，无法恢复",
        );
      }
      for (let [id, count] of this.usage())
        check(count <= calendar.lookup(id).seats, "工位超额");
    }
  }
  #commit(tickets, responses, now) {
    const revision = this.#revision + 1;
    this.save(
      structuredClone({
        format: 1,
        revision,
        at: now,
        tickets: [...tickets.values()],
        responses: [...responses],
      }),
    );
    this.#revision = revision;
    this.#tickets = tickets;
    this.#responses = responses;
    this.#lastTime = now;
  }
  #refresh() {
    const at = Math.max(this.#lastTime, this.now());
    check(Number.isSafeInteger(at), "系统时钟异常");
    let next;
    for (let ticket of this.#tickets.values()) {
      if (ticket.status === "held" && ticket.expires <= at) {
        next ??= new Map(this.#tickets);
        next.set(ticket.id, { ...ticket, status: "expired", changed: at });
      }
    }
    if (next) this.#commit(next, this.#responses, at);
    this.#lastTime = at;
    return at;
  }
  usage() {
    let map = new Map();
    for (let t of this.#tickets.values()) {
      if (t.status !== "held" && t.status !== "confirmed") continue;
      for (let id of t.route.ids) map.set(id, (map.get(id) || 0) + t.rules.size);
    }
    return map;
  }
  read(owner, query) {
    identifier(owner);
    let now = this.#refresh();
    let common = { now, revision: this.#revision };
    switch (query.type) {
      case "init":
        return {
          ...common,
          kinds: this.calendar.kinds,
          sites: this.calendar.sites,
          days: this.calendar.days,
        };
      case "browse":
        return {
          ...common,
          ...this.calendar.view(query.day, this.usage(), query),
        };
      case "search":
        return { ...common, ...suggest(this.calendar, query, this.usage()) };
      case "pass": {
        const ticket = this.#tickets.get(identifier(query.id));
        check(ticket?.owner === owner, "没有此预约", 404);
        return { ...common, ...entryPass(this.calendar, ticket) };
      }
      case "mine":
        return {
          ...common,
          tickets: structuredClone(
            [...this.#tickets.values()]
              .filter((t) => t.owner === owner)
              .reverse(),
          ),
        };
      default:
        check(false, "未知查询", 404);
    }
  }
  act(owner, body) {
    identifier(owner);
    const now = this.#refresh();
    let { key, type, id, ids, rules } = body;
    const ref = owner + ":" + identifier(key);
    let identity = JSON.stringify({ type, id, ids, rules });
    let prior = this.#responses.get(ref);
    if (prior) {
      check(prior.identity === identity, "请求编号重复用于其他操作", 409);
      return {
        ticket: structuredClone(this.#tickets.get(prior.id)),
        revision: this.#revision,
        now,
        replay: true,
      };
    }
    let ticket;
    if (type === "hold") {
      const approved = recheck(this.calendar, rules, ids, this.usage());
      ticket = {
        ...approved,
        id: randomUUID(),
        owner,
        created: now,
        changed: now,
        status: "held",
        expires: now + 120000,
      };
    } else {
      check(["cancel", "confirm"].includes(type), "未知操作");
      const before = this.#tickets.get(identifier(id));
      check(before?.owner === owner, "没有此预约", 404);
      check(
        before.status === "held" ||
          (type === "cancel" && before.status === "confirmed"),
        "预约状态已变化",
        409,
      );
      ticket = {
        ...before,
        status: type === "cancel" ? "cancelled" : "confirmed",
        changed: now,
      };
    }
    this.#commit(
      new Map(this.#tickets).set(ticket.id, ticket),
      new Map(this.#responses).set(ref, { identity, id: ticket.id }),
      now,
    );
    return {
      ticket: structuredClone(ticket),
      revision: this.#revision,
      now,
      replay: false,
    };
  }
}
