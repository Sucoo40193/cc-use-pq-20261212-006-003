import { element, paragraph, title, bar, button, explain } from "./elements.js";
export async function showPass(ctx, id, container) {
  const { active, query } = ctx;
  container.replaceChildren(paragraph("正在核对到场资格…"));
  try {
    let pass = await query({ type: "pass", id });
    if (!active()) return;
    let summary = element(
      "div",
      { className: "sheet" },
      title("到场单"),
      paragraph("第 " + pass.day + " 天 · " + pass.size + " 人"),
      element("small", {}, pass.id),
    );
    let list = element("ol");
    for (let leg of pass.lines) {
      const row = element(
        "li",
        {},
        element("strong", {}, leg.site + " / " + leg.bench),
        paragraph(leg.operation + "　" + leg.arrive + " 至 " + leg.finish),
      );
      if (leg.transfer) {
        let { minutes, leaveBy, destination, slack } = leg.transfer;
        row.append(
          paragraph("前往" + destination + "约需 " + minutes + " 分钟"),
          paragraph("最晚 " + leaveBy + " 出发，可停留 " + slack + " 分钟"),
        );
      } else row.append(paragraph("本次联测结束"));
      list.append(row);
    }
    summary.append(
      list,
      paragraph("生成后如有退订，本单作废。到场前请再核对预约。"),
    );
    const close = () => container.replaceChildren();
    summary.append(
      bar(
        button("收起到场单", close, true),
        button("再次核对", () => showPass(ctx, id, container)),
      ),
    );
    container.replaceChildren(summary);
  } catch (error) {
    if (active())
      container.replaceChildren(
        paragraph(explain(error)),
        button("重查预约", ctx.reload),
      );
  }
}
