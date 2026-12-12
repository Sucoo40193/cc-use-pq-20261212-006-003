import { readFileSync } from "node:fs";
export function resources() {
  return performance
    .getEntriesByType("resource")
    .filter((entry) => entry.name.endsWith(".js"))
    .map((entry) => ({
      url: new URL(entry.name).pathname.slice(1),
      transfer: entry.transferSize,
      encoded: entry.encodedBodySize,
      decoded: entry.decodedBodySize,
      start: entry.startTime,
      end: entry.responseEnd,
    }));
}
export function observe() {
  performance.setResourceTimingBufferSize(2000);
  window.blocks = [];
  const observer = new PerformanceObserver((list) => {
    for (let entry of list.getEntries())
      window.blocks.push({ start: entry.startTime, duration: entry.duration });
  });
  observer.observe({ type: "longtask", buffered: true });
}
export class Audit {
  constructor(page, root = "dist") {
    this.page = page;
    this.seen = new Set();
    this.files = new Map();
    const { manifest } = JSON.parse(readFileSync(root + "/manifest.json"));
    for (let [name, row] of Object.entries(manifest)) {
      this.files.set(row.url, { name, ...row });
    }
    this.offset = 0;
    this.since = 0;
    this.history = [];
  }
  async start() {
    await this.page.addInitScript(observe);
    let session = await this.page.context().newCDPSession(this.page);
    await session.send("Performance.enable");
    await session.send("Emulation.setCPUThrottlingRate", { rate: 2 });
    this.session = session;
  }
  async measure(label, expected, budget) {
    await this.page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
    );
    let all = await this.page.evaluate(resources);
    let slice = all.slice(this.offset);
    const result = await this.page.evaluate(() => ({
      time: performance.now(),
      blocks: window.blocks,
      marks: performance
        .getEntriesByType("measure")
        .map(({ name, duration }) => ({ name, duration })),
    }));
    const { metrics } = await this.session.send("Performance.getMetrics");
    let phases = Object.fromEntries(
      metrics
        .filter((entry) =>
          [
            "TaskDuration",
            "ScriptDuration",
            "LayoutDuration",
            "Nodes",
            "JSHeapUsedSize",
          ].includes(entry.name),
        )
        .map((entry) => [entry.name, entry.value]),
    );
    let decoded = 0,
      encoded = 0,
      wire = 0,
      names = [];
    for (let row of slice) {
      const file = this.files.get(row.url);
      if (!file || row.decoded !== file.bytes)
        throw Error("脚本与构建清单不符 " + row.url);
      if (this.seen.has(file.name)) throw Error("同一文档重复取用 " + file.name);
      this.seen.add(file.name);
      names.push(file.name);
      decoded += row.decoded;
      encoded += row.encoded;
      wire += row.transfer;
    }
    const elapsed = result.time - this.since;
    const blocks = result.blocks.filter((e) => e.start >= this.since);
    const sample = {
      label,
      names,
      decoded,
      encoded,
      wire,
      elapsed,
      blocks,
      phases,
      marks: result.marks,
    };
    this.history.push(sample);
    this.since = result.time;
    this.offset = all.length;
    if ([...names].sort().join() !== [...expected].sort().join())
      throw Error("阶段脚本集合异常 " + JSON.stringify(sample));
    if (decoded > budget) throw Error("脚本预算超限 " + JSON.stringify(sample));
    return sample;
  }
  async coverage() {
    const scripts = await this.page.coverage.stopJSCoverage();
    return scripts
      .filter((entry) => entry.url.startsWith("http"))
      .map((entry) => {
        let path = new URL(entry.url).pathname.slice(1);
        return {
          file: this.files.get(path)?.name,
          characters: entry.source.length,
          used: countUsed(entry),
        };
      });
  }
}
export function countUsed(entry) {
  const used = new Uint8Array(entry.source.length);
  const ranges = entry.functions.flatMap((fn) => fn.ranges);
  ranges.sort(
    (a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset,
  );
  for (let { startOffset, endOffset, count } of ranges) {
    if (startOffset < 0 || startOffset > endOffset || endOffset > used.length)
      throw Error("覆盖区间超过源码");
    used.fill(count > 0 ? 1 : 0, startOffset, endOffset);
  }
  return used.reduce((n, value) => n + value, 0);
}
