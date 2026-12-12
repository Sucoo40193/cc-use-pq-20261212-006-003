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
  routeList,
} from "./elements.js";
function timeChoices() {
  return Array.from({ length: 25 }, (_, i) => {
    let hours = String(6 + Math.floor(i / 2)).padStart(2, "0");
    return [360 + i * 30, hours + ":" + (i % 2 ? "30" : "00")];
  });
}
export function search({ page, state, meta, active, query, act, inform }) {
  let serial = 0;
  let steps = bar();
  const output = element("section");
  const submit = button("查找联程", find);
  let busy = false;
  function clear() {
    serial++;
    output.replaceChildren();
    inform("");
    submit.disabled = busy;
  }
  function number(key, label, values) {
    return field(key, label, values, state[key], (event) => {
      state[key] = Number(event.target.value);
      clear();
    });
  }
  function draw() {
    let controls = state.steps.map((kind, i) =>
      field("step" + i, "第 " + (i + 1) + " 道", meta.kinds, kind, (event) => {
        state.steps[i] = event.target.value;
        clear();
      }),
    );
    if (state.steps.length < 4)
      controls.push(
        button(
          "追加工序",
          () => {
            state.steps.push(meta.kinds[0]);
            draw();
            clear();
          },
          true,
        ),
      );
    if (state.steps.length > 2)
      controls.push(
        button(
          "移除末道",
          () => {
            state.steps.pop();
            draw();
            clear();
          },
          true,
        ),
      );
    steps.replaceChildren(...controls);
  }
  function render(result) {
    if (result.blocked) {
      output.replaceChildren(
        title("暂无联程"),
        paragraph("第 " + result.blocked + " 道无法衔接，请调整人数或时间。"),
      );
      return;
    }
    let list = grid();
    for (let route of result.options) {
      let key = crypto.randomUUID();
      const choose = button("保留此联程", async () => {
        if (busy) return;
        busy = true;
        submit.disabled = true;
        choose.disabled = true;
        try {
          const response = await act({
            type: "hold",
            ids: route.ids,
            rules: result.rules,
            key,
          });
          if (active()) {
            if (response.ticket.status === "held") location.hash = "mine";
            else inform("此前的保留已结束，请查看我的预约");
          }
        } catch (e) {
          if (!active()) return;
          if (e.status === 409) {
            clear();
            inform("有人先订了时段，请重新查找联程");
          } else {
            inform(explain(e) + "。若已提交可在我的预约核对，或原样重试。");
            choose.disabled = false;
          }
        } finally {
          busy = false;
          submit.disabled = false;
        }
      });
      list.append(
        element(
          "article",
          {},
          element("h3", {}, "方案 " + (list.childElementCount + 1)),
          routeList(route),
          paragraph(
            "路程 " + route.travel + " 分钟，候场 " + route.wait + " 分钟",
          ),
          choose,
        ),
      );
    }
    output.replaceChildren(title("最早完成的可行组合"), list);
  }
  async function find() {
    const my = ++serial;
    const { day, steps, size, after, before, maxWait } = state;
    submit.disabled = true;
    inform("");
    output.replaceChildren(paragraph("核对工位与通行时间…"));
    try {
      const result = await query({
        type: "search",
        day,
        steps,
        size,
        after,
        before,
        maxWait,
      });
      if (active() && serial === my) render(result);
    } catch (error) {
      if (active() && serial === my)
        output.replaceChildren(paragraph(explain(error)));
    } finally {
      if (serial === my) submit.disabled = false;
    }
  }
  draw();
  page.append(
    title("安排联测"),
    paragraph("每道工序需要全组同时到场。候场上限按每次转场分别计算。"),
    bar(
      number("day", "开放日", days(meta.days)),
      number("size", "同行人数", [1, 2, 3, 4]),
      number("after", "最早开始", timeChoices()),
      number("before", "最晚结束", timeChoices()),
      number("maxWait", "候场上限（分钟）", [0, 15, 30, 60, 90, 120, 180, 240]),
    ),
    steps,
    bar(submit),
    output,
  );
}
