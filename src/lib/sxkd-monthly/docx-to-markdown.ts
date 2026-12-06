import mammoth from "mammoth";

export interface DocxConvertResult {
  markdown: string;
  detectedPeriod: { month: number; year: number } | null;
  detectedDataUpdatedTo: Date | null;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function stripTags(s: string): string {
  return decodeEntities(s.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
}

function tableHtmlToMarkdown(tableHtml: string): string {
  const rowMatches = [...tableHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  if (rowMatches.length === 0) return "";
  const rows: string[][] = [];
  for (const rm of rowMatches) {
    const cellMatches = [...rm[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)];
    if (cellMatches.length === 0) continue;
    rows.push(cellMatches.map((c) => stripTags(c[1]).replace(/\|/g, "\\|") || " "));
  }
  if (rows.length === 0) return "";
  const colCount = Math.max(...rows.map((r) => r.length));
  const pad = (r: string[]) => {
    while (r.length < colCount) r.push(" ");
    return r;
  };
  const header = pad([...rows[0]]);
  const body = rows.slice(1).map(pad);
  const sep = Array(colCount).fill("---");
  const render = (r: string[]) => `| ${r.join(" | ")} |`;
  return [render(header), render(sep), ...body.map(render)].join("\n");
}

/** Mammoth cho ra HTML phẳng (p/table/tr/td) — convert sang markdown. */
function htmlToMarkdown(html: string): string {
  const parts: string[] = [];
  let i = 0;
  while (i < html.length) {
    const tableStart = html.indexOf("<table", i);
    if (tableStart < 0) {
      parts.push(html.slice(i));
      break;
    }
    if (tableStart > i) parts.push(html.slice(i, tableStart));
    const tableEnd = html.indexOf("</table>", tableStart);
    if (tableEnd < 0) {
      parts.push(html.slice(tableStart));
      break;
    }
    const tableHtml = html.slice(tableStart, tableEnd + "</table>".length);
    parts.push("\n\n" + tableHtmlToMarkdown(tableHtml) + "\n\n");
    i = tableEnd + "</table>".length;
  }

  let out = parts.join("");
  out = out.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, lvl, text) => {
    const hashes = "#".repeat(Number(lvl));
    return `\n\n${hashes} ${stripTags(text)}\n\n`;
  });
  out = out.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (_m, text) => `\n${stripTags(text)}\n`);
  out = out.replace(/<br\s*\/?>/gi, "\n");
  out = out.replace(/<[^>]+>/g, "");
  out = decodeEntities(out);
  out = out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return out;
}

const MONTH_RE = /th[áa]ng\s*(1[0-2]|[1-9])\s*(?:\/|n[aă]m)?\s*(20\d{2})/i;
const DATE_UPDATED_RE = /t[íi]nh\s*đ[ếe]n\s*(?:ng[àa]y\s*)?(\d{1,2})\s*[\/\.\-]\s*(\d{1,2})\s*[\/\.\-]\s*(20\d{2})/i;

function detectPeriod(text: string): { month: number; year: number } | null {
  const m = MONTH_RE.exec(text);
  if (!m) return null;
  return { month: Number(m[1]), year: Number(m[2]) };
}

function detectDataUpdatedTo(text: string): Date | null {
  const m = DATE_UPDATED_RE.exec(text);
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return new Date(Date.UTC(y, mo - 1, d));
}

export async function convertDocxToMarkdown(buffer: Buffer): Promise<DocxConvertResult> {
  const { value: html } = await mammoth.convertToHtml({ buffer });
  const markdown = htmlToMarkdown(html);
  return {
    markdown,
    detectedPeriod: detectPeriod(markdown),
    detectedDataUpdatedTo: detectDataUpdatedTo(markdown),
  };
}
