export function element(tag, props = {}, ...children) {
  let node = document.createElement(tag);
  for (let [key, value] of Object.entries(props)) {
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "className") node.className = value;
    else if (value !== undefined) node[key] = value;
  }
  node.append(...children);
  return node;
}
export function field(name, caption, choices, initial, change) {
  const select = element(
    "select",
    { name },
    ...choices.map((entry) => {
      const [value, text] = Array.isArray(entry) ? entry : [entry, entry];
      return element(
        "option",
        { value, selected: String(value) === String(initial) },
        String(text),
      );
    }),
  );
  if (change) select.addEventListener("change", change);
  return element("label", {}, caption, select);
}
export function button(caption, action, secondary = false) {
  return element(
    "button",
    { type: "button", onclick: action, className: secondary ? "secondary" : "" },
    caption,
  );
}
export function routeList(route) {
  return element("ol", {}, ...route.labels.map((s) => element("li", {}, s)));
}
export function title(text) {
  return element("h2", {}, text);
}
export function paragraph(text) {
  return element("p", {}, text);
}
export function bar(...fields) {
  return element("div", { className: "bar" }, ...fields);
}
export function grid() {
  return element("div", { className: "grid" });
}
export function days(all) {
  return all.map((day) => [day, "第 " + day + " 天"]);
}
export function explain(error) {
  return error?.name === "AbortError"
    ? ""
    : error instanceof TypeError
      ? "网络暂不可用，请重新连接后再试"
      : error.message;
}
