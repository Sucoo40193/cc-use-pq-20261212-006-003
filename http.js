import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join, extname } from "node:path";
import { Fault, check } from "./calendar/windows.js";
function assets(root) {
  const { manifest } = JSON.parse(readFileSync(join(root, "manifest.json")));
  const registry = new Map();
  for (let { url, bytes } of Object.values(manifest)) {
    const source = readFileSync(join(root, url));
    check(source.length === bytes, "构建资源不完整");
    const type = {
      ".js": "text/javascript",
      ".css": "text/css",
      ".html": "text/html",
    }[extname(url)];
    registry.set("/" + url, { source, zipped: gzipSync(source), type });
  }
  return registry;
}
async function payload(req) {
  check(
    req.headers["content-type"]?.split(";")[0] === "application/json",
    "需要 JSON 请求",
    415,
  );
  let size = 0;
  let parts = [];
  for await (let data of req) {
    size += data.length;
    check(size <= 16384, "请求过大", 413);
    parts.push(data);
  }
  let value;
  try {
    value = JSON.parse(Buffer.concat(parts).toString());
  } catch {
    throw new Fault("请求不是合法 JSON");
  }
  check(
    value !== null && typeof value === "object" && !Array.isArray(value),
    "缺少业务参数",
  );
  return value;
}
export function serverFor(book, root = "dist") {
  let files = assets(root);
  return createServer(async (req, res) => {
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader(
      "content-security-policy",
      "default-src 'self'; object-src 'none'; base-uri 'none'",
    );
    res.setHeader("cache-control", "no-store");
    function json(status, object) {
      res.writeHead(status, {
        "content-type": "application/json; charset=utf-8",
      });
      res.end(JSON.stringify(object));
    }
    try {
      const { pathname } = new URL(req.url, "http://localhost");
      if (pathname === "/query" || pathname === "/act") {
        check(req.method === "POST", "仅支持 POST", 405);
        let owner = req.headers["x-owner"];
        let body = await payload(req);
        const result =
          pathname === "/query" ? book.read(owner, body) : book.act(owner, body);
        json(200, result);
        return;
      }
      check(["GET", "HEAD"].includes(req.method), "仅支持读取", 405);
      const item = files.get(pathname === "/" ? "/index.html" : pathname);
      check(item, "未找到页面", 404);
      const accepts = req.headers["accept-encoding"] || "";
      let zip = /(^|,\s*)gzip(,|$)/.test(accepts);
      const content = zip ? item.zipped : item.source;
      if (zip) res.setHeader("content-encoding", "gzip");
      if (item.type !== "text/html")
        res.setHeader("cache-control", "public,max-age=31536000,immutable");
      res.writeHead(200, {
        "content-type": item.type + "; charset=utf-8",
        "content-length": content.length,
        vary: "Accept-Encoding",
      });
      res.end(req.method === "HEAD" ? undefined : content);
    } catch (error) {
      if (error instanceof Fault) json(error.status, { error: error.message });
      else {
        console.error(error);
        json(500, { error: "预约服务暂时不可用，请核对记录" });
      }
    }
  });
}
export async function listen(server, port = 0) {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return "http://127.0.0.1:" + server.address().port;
}
export async function stop(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
    server.closeAllConnections();
  });
}
