import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
export function publishAssets(target = "dist", source = "desk") {
  const manifest = {};
  const pending = new Set();
  const staticEdges = new Map();
  mkdirSync(target, { recursive: true });
  function emit(file) {
    if (Object.hasOwn(manifest, file)) return manifest[file].url;
    if (pending.has(file)) throw Error("页面资源存在循环依赖 " + file);
    pending.add(file);
    const required = [];
    let text = readFileSync(join(source, file), "utf8");
    let content = text.replace(
      /(from\s+|import\s*\(\s*|(?:src|href)=)(["'])\.\/([\w-]+\.(?:js|css))\2/g,
      (_, prefix, q, child) => {
        let name = emit(child);
        if (!prefix.startsWith("import")) required.push(child);
        return prefix + q + "./" + name + q;
      },
    );
    staticEdges.set(file, required);
    const hash = createHash("sha256").update(content).digest("hex").slice(0, 16);
    let url = file === "index.html" ? file : file.replace(".", "." + hash + ".");
    writeFileSync(join(target, url), content);
    pending.delete(file);
    manifest[file] = {
      url,
      bytes: Buffer.byteLength(content),
      gzip: gzipSync(content).length,
    };
    return url;
  }
  emit("index.html");
  let initial = new Set();
  function walk(file) {
    if (initial.has(file)) return;
    initial.add(file);
    for (let name of staticEdges.get(file)) walk(name);
  }
  walk("index.html");
  let initialBytes = 0;
  for (let [file, item] of Object.entries(manifest)) {
    item.initial = initial.has(file);
    if (item.initial && file.endsWith(".js")) initialBytes += item.bytes;
  }
  for (let name of ["mine.js", "search.js"]) {
    if (!manifest[name] || manifest[name].initial)
      throw Error("页面未独立生成 " + name);
  }
  const report = { initialBytes, manifest };
  writeFileSync(join(target, "manifest.json"), JSON.stringify(report, null, 2));
  return report;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(publishAssets(), null, 2));
}
