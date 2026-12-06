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

/**
 * Mammoth bỏ merged cells → header row 0 có ít cell hơn data (ví dụ
 * bảng tổng SXKD: r0=5, r1=6, data=9). Giải constraint backward để tìm
 * số merged cell mỗi tier rồi dựng lại header "top — sub" đúng cột.
 * Hỗ trợ 1-3 tier header (bảng công tơ có 3 tier).
 */
function solveMerges(headerTiers: string[][], dataCols: number): number[] | null {
  const n = headerTiers.length;
  if (n === 0) return [];
  if (n === 1) return [0];
  const effectiveWidth = new Array(n).fill(0);
  effectiveWidth[n - 1] = headerTiers[n - 1].length;
  const mergedAt = new Array(n).fill(0);
  const tryTier = (t: number): boolean => {
    if (t < 0) return effectiveWidth[0] === dataCols;
    const maxM = Math.min(headerTiers[t].length, effectiveWidth[t + 1]);
    const minM = t < n - 1 ? 1 : 0;
    for (let m = minM; m <= maxM; m++) {
      if (m > 0 && effectiveWidth[t + 1] % m !== 0) continue;
      mergedAt[t] = m;
      effectiveWidth[t] = (headerTiers[t].length - m) + effectiveWidth[t + 1];
      if (t === 0) {
        if (effectiveWidth[0] === dataCols) return true;
        continue;
      }
      if (tryTier(t - 1)) return true;
    }
    return false;
  };
  return tryTier(n - 2) ? mergedAt : null;
}

function expandWithMerges(headerTiers: string[][], mergedAt: number[]): string[] {
  const n = headerTiers.length;
  let expanded = [...headerTiers[n - 1]];
  for (let t = n - 2; t >= 0; t--) {
    const top = headerTiers[t];
    const M = mergedAt[t];
    const U = top.length - M;
    const subPerTop = M > 0 ? Math.floor(expanded.length / M) : 0;
    const out: string[] = [];
    for (let i = 0; i < U; i++) out.push(top[i]);
    for (let g = 0; g < M; g++) {
      const topLabel = top[U + g];
      for (let s = 0; s < subPerTop; s++) {
        const subLabel = expanded[g * subPerTop + s];
        out.push(subLabel && subLabel.trim() ? `${topLabel} — ${subLabel}` : topLabel);
      }
    }
    expanded = out;
  }
  return expanded;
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
  const dataCols = Math.max(...rows.map((r) => r.length));

  // Header tiers = dòng liên tiếp từ đầu có cell count < dataCols.
  let bodyStart = 0;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].length === dataCols) { bodyStart = i; break; }
    bodyStart = i + 1;
  }
  if (bodyStart === 0) bodyStart = 1; // All rows full; row 0 là header.
  const headerTiers = rows.slice(0, bodyStart);

  let header: string[];
  if (headerTiers.length <= 1) {
    header = [...(headerTiers[0] ?? [])];
    while (header.length < dataCols) header.push(" ");
  } else {
    const merges = solveMerges(headerTiers, dataCols);
    if (merges) {
      header = expandWithMerges(headerTiers, merges);
    } else {
      // Fallback: nối tất cả header rows bằng " — ", pad.
      header = headerTiers[0].slice();
      for (let t = 1; t < headerTiers.length; t++) {
        for (let i = 0; i < headerTiers[t].length; i++) {
          const pos = Math.min(i, header.length - 1);
          header[pos] = header[pos] && header[pos].trim()
            ? `${header[pos]} — ${headerTiers[t][i]}`
            : headerTiers[t][i];
        }
      }
      while (header.length < dataCols) header.push(" ");
    }
  }

  const pad = (r: string[]) => {
    const copy = [...r];
    while (copy.length < dataCols) copy.push(" ");
    return copy;
  };
  const body = rows.slice(bodyStart).map(pad);
  const sep = new Array(dataCols).fill("---");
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
