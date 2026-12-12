export function review(samples) {
  if (!samples.length) throw Error("缺少测量记录");
  const labels = samples[0].map((row) => row.label);
  const summaries = [];
  for (const history of samples) {
    if (
      history.length !== labels.length ||
      history.some((row, i) => row.label !== labels[i])
    )
      throw Error("访问顺序不可比");
  }
  for (let [index, label] of labels.entries()) {
    let rows = samples.map((history) => history[index]);
    let series = rows.map((row) => row.elapsed).sort((a, b) => a - b);
    let scripts = new Set(rows.map((row) => [...row.names].sort().join(",")));
    if (scripts.size !== 1) throw Error("同一路径加载的代码不同 " + label);
    const totalBlocks = rows.flatMap((row) => row.blocks);
    const cpu = samples.map((history) => {
      let now = history[index].phases;
      let previous = history[index - 1]?.phases;
      return {
        scriptMs: 1000 * (now.ScriptDuration - (previous?.ScriptDuration ?? 0)),
        layoutMs: 1000 * (now.LayoutDuration - (previous?.LayoutDuration ?? 0)),
        taskMs: 1000 * (now.TaskDuration - (previous?.TaskDuration ?? 0)),
      };
    });
    summaries.push({
      label,
      scripts: [...scripts][0],
      maxBytes: Math.max(...rows.map((row) => row.decoded)),
      maxWire: Math.max(...rows.map((row) => row.wire)),
      elapsedMedian: series[Math.floor(series.length / 2)],
      maxBlock: Math.max(0, ...totalBlocks.map((row) => row.duration)),
      longTasks: totalBlocks.length,
      cpu,
    });
  }
  return summaries;
}
