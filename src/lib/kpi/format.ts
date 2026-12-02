import type { KpiRow } from "./types";

function fmtNum(n: number | null): string {
  if (n === null) return "";
  return n.toLocaleString("vi-VN");
}

export function formatMarkdownTable(rows: KpiRow[]): string {
  if (rows.length === 0) return "(Không có dữ liệu)";

  const lines: string[] = [];
  lines.push("| Tuần | Đơn vị | Nhóm | Chỉ tiêu | ĐVT | KH | TH | % HT | Ghi chú |");
  lines.push("|------|--------|------|----------|-----|----|----|------|---------|");
  for (const r of rows) {
    lines.push(
      `| ${r.week} | ${r.unitName} | ${r.group} | ${r.indicator} | ${r.unit} | ${fmtNum(r.kh)} | ${fmtNum(r.th)} | ${r.pct ?? ""} | ${r.note ?? ""} |`
    );
  }
  return lines.join("\n");
}
