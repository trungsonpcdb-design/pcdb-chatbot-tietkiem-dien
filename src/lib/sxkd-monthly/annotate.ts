// Đánh dấu per-row ngày cập nhật vào markdown. Mỗi dòng bảng có số
// được suffix bằng `*đến DD/MM/YYYY*`. Khi re-upload: dòng khớp
// baseline giữ ngày cũ, dòng khác dùng ngày mới. Baseline lấy từ bản
// upload cùng (tháng, năm) gần nhất; nếu không có thì lấy kỳ gần nhất
// trước đó (upload tháng 12 lần đầu sẽ so với tháng 11).
const ANNOTATION_RE = /\s*\*đến\s+(\d{2}\/\d{2}\/\d{4})\*\s*$/;
const SEPARATOR_RE = /^\|\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/;

function fmtDate(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

function stripAnnotation(line: string): string {
  return line.replace(ANNOTATION_RE, "").trimEnd();
}

function parseAnnotationDate(line: string): string | null {
  const m = ANNOTATION_RE.exec(line);
  return m ? m[1] : null;
}

function isDataRow(line: string): boolean {
  if (!line.startsWith("|")) return false;
  if (SEPARATOR_RE.test(line)) return false;
  // Header không có số; dữ liệu luôn có số → phân biệt dễ dàng, không
  // cần follow separator để biết header/data.
  return /\d/.test(line);
}

function rowKey(line: string): string {
  return stripAnnotation(line).replace(/\s+/g, " ").trim();
}

export function annotateMarkdown(opts: {
  newMarkdown: string;
  newDate: Date;
  baselineMarkdown: string | null;
}): string {
  const newDateStr = fmtDate(opts.newDate);
  const baselineMap = new Map<string, string>();
  if (opts.baselineMarkdown) {
    for (const line of opts.baselineMarkdown.split("\n")) {
      if (!isDataRow(line)) continue;
      const d = parseAnnotationDate(line);
      if (d) baselineMap.set(rowKey(line), d);
    }
  }
  const out: string[] = [];
  for (const line of opts.newMarkdown.split("\n")) {
    if (!isDataRow(line)) {
      out.push(line);
      continue;
    }
    const stripped = stripAnnotation(line);
    const date = baselineMap.get(rowKey(line)) ?? newDateStr;
    out.push(`${stripped}  *đến ${date}*`);
  }
  return out.join("\n");
}

// Lazy self-check: chạy một lần ở dev để confirm diff đúng. Giữ
// inline để khỏi phải cài test runner cho 1 module nhỏ.
if (process.env.ANNOTATE_SELF_CHECK === "1") {
  const base = [
    "| Chỉ tiêu | TH |",
    "| --- | --- |",
    "| Thương phẩm | 100  *đến 30/11/2026*",
    "| Doanh thu | 200  *đến 30/11/2026*",
  ].join("\n");
  const next = [
    "| Chỉ tiêu | TH |",
    "| --- | --- |",
    "| Thương phẩm | 100 |",
    "| Doanh thu | 250 |",
  ].join("\n");
  const got = annotateMarkdown({
    newMarkdown: next,
    newDate: new Date(Date.UTC(2026, 11, 6)),
    baselineMarkdown: base,
  });
  if (!got.includes("Thương phẩm | 100 |  *đến 30/11/2026*")) throw new Error("annotate: unchanged row lost baseline date");
  if (!got.includes("Doanh thu | 250 |  *đến 06/12/2026*")) throw new Error("annotate: changed row not re-dated");
  console.log("[annotate self-check] OK");
}
