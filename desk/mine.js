import {
  element,
  bar,
  grid,
  button,
  title,
  paragraph,
  routeList,
  explain,
} from "./elements.js";
const labels = {
  held: "保留中",
  confirmed: "已确认",
  cancelled: "已取消",
  expired: "已过期",
};
export async function mine({ page, active, signal, query, act, inform, reload }) {
  let { tickets, now } = await query({ type: "mine" });
  if (!active()) return;
  const received = performance.now();
  let counters = [];
  let list = grid();
  page.replaceChildren(
    bar(title("我的预约"), button("刷新", reload, true)),
    list,
  );
  if (!tickets.length) page.append(paragraph("暂无记录。请先安排联测。"));
  function item(ticket) {
    let controls = bar();
    let node = element(
      "article",
      {},
      element(
        "h3",
        {},
        labels[ticket.status] + " · 第 " + ticket.rules.day + " 天",
      ),
      paragraph(ticket.rules.size + " 人同行"),
      element("small", {}, ticket.id),
      routeList(ticket.route),
      controls,
    );
    function operation(type, text) {
      let key = crypto.randomUUID();
      return button(
        text,
        async () => {
          let buttons = controls.querySelectorAll("button");
          buttons.forEach((b) => (b.disabled = true));
          try {
            await act({ type, id: ticket.id, key });
            if (active()) reload();
          } catch (error) {
            if (active()) {
              inform(explain(error) + "，请刷新确认状态");
              buttons.forEach((b) => (b.disabled = false));
            }
          }
        },
        type === "cancel",
      );
    }
    if (ticket.status === "held") {
      let counter = element("time");
      let confirm = operation("confirm", "确认预约");
      controls.append(counter, confirm);
      counters.push({ expires: ticket.expires, counter, confirm });
    }
    if (["held", "confirmed"].includes(ticket.status))
      controls.append(operation("cancel", "取消预约"));
    if (ticket.status === "confirmed") {
      const container = element("section");
      node.append(container);
      controls.append(
        button("到场单", async () => {
          try {
            const { showPass } = await import("./pass.js");
            if (active())
              await showPass({ active, query, reload }, ticket.id, container);
          } catch (e) {
            if (active()) inform(explain(e));
          }
        }),
      );
    }
    return node;
  }
  list.append(...tickets.map(item));
  if (!counters.length) return;
  function tick() {
    const at = now + performance.now() - received;
    for (let { expires, counter, confirm } of counters) {
      const seconds = Math.ceil((expires - at) / 1000);
      counter.textContent =
        seconds > 0 ? "剩 " + seconds + " 秒" : "到期，请刷新";
      if (seconds <= 0) confirm.disabled = true;
    }
  }
  tick();
  const timer = setInterval(tick, 500);
  signal.addEventListener("abort", () => clearInterval(timer), { once: true });
}
