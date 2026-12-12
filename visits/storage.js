import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
function digest(state) {
  return createHash("sha256").update(JSON.stringify(state)).digest("hex");
}
export function storage(directory) {
  mkdirSync(directory, { recursive: true });
  const path = join(directory, "visits.json");
  let state;
  try {
    let parsed = JSON.parse(readFileSync(path, "utf8"));
    if (parsed.digest !== digest(parsed.state)) throw Error("预约文件校验不符");
    state = parsed.state;
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  function save(next) {
    writeFileSync(
      path + ".new",
      JSON.stringify({ state: next, digest: digest(next) }),
      { flush: true },
    );
    renameSync(path + ".new", path);
  }
  return { state, save };
}
