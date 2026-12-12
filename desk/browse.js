import {
  element,
  paragraph,
  title,
  bar,
  grid,
  field,
  button,
  days,
  explain,
} from "./elements.js";
export async function browse({ page, state, meta, query, active, inform }) {
  let list = grid();
  let paging = bar();
  let summary = paragraph("");
  let serial = 0;
  const choose = (key, label, entries) =>
    field(key, label, entries, state[key], (event) => {
      state[key] =
        key === "day" ? Number(event.target.value) : event.target.value;
      state.offset = 0;
      refresh();
    });
  page.append(
    title("开放日历"),
    bar(
      choose("day", "开放日", days(meta.days)),
      choose("site", "园区", [["", "全部园区"], ...meta.sites]),
      choose("kind", "工序", [["", "全部工序"], ...meta.kinds]),
    ),
    summary,
    paging,
    list,
  );
  function card(slot) {
    const node = element(
      "article",
      {},
      element("h3", {}, slot.kind + " · " + slot.site),
      paragraph(slot.period + "　" + slot.bench),
      element("strong", {}, slot.free ? "剩余 " + slot.free + " 席" : "已约满"),
    );
    return node;
  }
  function move(delta) {
    state.offset += delta;
    refresh();
  }
  async function refresh() {
    let my = ++serial;
    const { day, site, kind, offset } = state;
    list.replaceChildren();
    paging.replaceChildren();
    summary.textContent = "正在更新";
    try {
      let result = await query({
        type: "browse",
        day,
        site,
        kind,
        offset,
        limit: 24,
      });
      if (!active() || my !== serial) return;
      summary.textContent = result.total
        ? "共 " +
          result.total +
          " 场 · 第 " +
          (1 + Math.floor(offset / 24)) +
          " 页"
        : "没有匹配时段";
      list.replaceChildren(...result.items.map(card));
      let previous = button("上一页", () => move(-24), true);
      let next = button("下一页", () => move(24));
      previous.disabled = !offset;
      next.disabled = !result.more;
      paging.replaceChildren(previous, next, button("重新查询", refresh, true));
    } catch (error) {
      if (active() && my === serial) {
        summary.textContent = explain(error);
        paging.replaceChildren(button("重试查询", refresh));
      }
    }
  }
  await refresh();
}
