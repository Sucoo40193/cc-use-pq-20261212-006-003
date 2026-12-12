import { check, clock, identifier } from "../calendar/windows.js";
export function entryPass(calendar, ticket) {
  check(ticket.status === "confirmed", "只能为已确认预约生成到场单", 409);
  const slots = ticket.route.ids.map((id) => calendar.lookup(id));
  const lines = [];
  for (let [i, current] of slots.entries()) {
    const next = slots[i + 1];
    let transfer = null;
    if (next) {
      let minutes = calendar.transfer(current.site, next.site);
      const leaveBy = next.start - minutes;
      transfer = {
        destination: next.site,
        minutes,
        leaveBy: clock(leaveBy),
        slack: leaveBy - current.end,
      };
    }
    lines.push({
      order: i + 1,
      site: current.site,
      bench: current.bench,
      operation: current.kind,
      arrive: clock(current.start),
      finish: clock(current.end),
      transfer,
    });
  }
  return {
    id: identifier(ticket.id),
    day: ticket.rules.day,
    size: ticket.rules.size,
    lines,
    confirmed: ticket.changed,
  };
}
