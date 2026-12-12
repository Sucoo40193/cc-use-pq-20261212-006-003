import { element, button, explain, paragraph } from "./elements.js";
import { browse } from "./browse.js";
const routes = {
  browse: async () => browse,
  mine: async () => (await import("./mine.js")).mine,
  search: async () => (await import("./search.js")).search,
};
let current;
let latest = 0;
const page = document.querySelector("#page");
const notice = document.querySelector("#notice");
const state = {
  day: 1,
  kind: "",
  site: "",
  offset: 0,
  steps: ["制样", "光谱"],
  size: 1,
  after: 480,
  before: 1080,
  maxWait: 180,
};
let session = localStorage.getItem("visit-owner");
if (!session) {
  session = crypto.randomUUID();
  localStorage.setItem("visit-owner", session);
}
const channel = new BroadcastChannel("open-week");
async function call(mode, body, signal) {
  const response = await fetch("/" + mode, {
    method: "POST",
    body: JSON.stringify(body),
    signal,
    headers: { "content-type": "application/json", "x-owner": session },
  });
  const data = await response.json();
  if (!response.ok)
    throw Object.assign(Error(data.error), { status: response.status });
  return data;
}
function inform(text) {
  notice.textContent = text;
}
function invalidate(revision) {
  if (revision > latest) {
    latest = revision;
    inform("预约有更新，请刷新核对最新余量");
    let reload = button("刷新当前页", open);
    notice.append(reload);
  }
}
channel.onmessage = ({ data }) => invalidate(data);
async function act(body) {
  let value = await call("act", body);
  latest = Math.max(latest, value.revision);
  channel.postMessage(value.revision);
  return value;
}
async function open() {
  current?.abort();
  current = new AbortController();
  const { signal } = current;
  const key = location.hash.slice(1);
  const name = Object.hasOwn(routes, key) ? key : "browse";
  const active = () => !signal.aborted;
  for (let anchor of document.querySelectorAll("nav a")) {
    if (anchor.hash === "#" + name) anchor.setAttribute("aria-current", "page");
    else anchor.removeAttribute("aria-current");
  }
  page.replaceChildren(paragraph("读取开放周…"));
  inform("");
  performance.mark("enter-" + name);
  async function query(body) {
    let result = await call("query", body, signal);
    if (result.revision < latest) throw Error("余量在查询中发生变化，请刷新");
    latest = result.revision;
    return result;
  }
  try {
    const [view, meta] = await Promise.all([
      routes[name](),
      query({ type: "init" }),
    ]);
    if (!active()) return;
    page.replaceChildren();
    await view({
      page,
      state,
      signal,
      meta,
      active,
      query,
      act,
      inform,
      reload: open,
    });
    if (active()) {
      performance.measure("visible-" + name, "enter-" + name);
      page.dataset.route = name;
    }
  } catch (error) {
    if (active()) {
      page.replaceChildren(
        element("h2", {}, "无法打开此页"),
        paragraph(explain(error)),
        button("重试", open),
      );
    }
  }
}
addEventListener("hashchange", open);
open();
