import type { KpiFilter, KpiRow } from "./types";

const MAX_ROWS = 500;

const DELTA_RE = /\b(tăng|giảm|so\s+với|chênh\s+lệch|delta|tuần\s+trước|cùng\s+kỳ)\b/i;

function stripDiacritics(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
}

function isoWeekOfToday(): { num: number; year: number } {
  const d = new Date();
  const target = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNr = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - dayNr + 3);
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((target.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return { num: week, year: target.getUTCFullYear() };
}

function formatWeek(num: number, year: number): string {
  return `${String(num).padStart(2, "0")}/${year}`;
}

function prevWeek(num: number, year: number): { num: number; year: number } {
  if (num > 1) return { num: num - 1, year };
  return { num: 52, year: year - 1 };
}

export interface UnitAlias {
  name: string;
  aliases: string[];
}

export function buildUnitAliases(units: { name: string; code: string }[]): UnitAlias[] {
  return units.map((u) => {
    const base = u.name.replace(/^ĐL\s+/i, "").replace(/^Điện lực\s+/i, "").trim();
    const aliases = new Set<string>([u.name, base, u.code]);
    aliases.add(`ĐL ${base}`);
    aliases.add(`Điện lực ${base}`);
    const words = base.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      aliases.add(words.map((w) => w[0]).join("").toUpperCase());
    }
    return { name: u.name, aliases: [...aliases].filter(Boolean) };
  });
}

export function parseFilter(message: string, units: UnitAlias[]): KpiFilter {
  const lower = message.toLowerCase();
  const noDia = stripDiacritics(message);

  const current = isoWeekOfToday();
  const currentWeek = formatWeek(current.num, current.year);

  const weeks = new Set<string>();
  let defaultWeekUsed = false;

  const explicitMatches = [...lower.matchAll(/tuần\s+(\d{1,2})\s*[/-]?\s*(\d{4})?/g)];
  if (explicitMatches.length > 0) {
    for (const m of explicitMatches) {
      const num = Number(m[1]);
      const year = m[2] ? Number(m[2]) : current.year;
      if (num >= 1 && num <= 53) weeks.add(formatWeek(num, year));
    }
  }

  const nGanNhat = lower.match(/(\d{1,2})\s*tuần\s*gần\s*nhất/);
  if (nGanNhat) {
    const n = Math.min(Number(nGanNhat[1]), 12);
    let w = current;
    for (let i = 0; i < n; i++) {
      weeks.add(formatWeek(w.num, w.year));
      w = prevWeek(w.num, w.year);
    }
  }
  if (/tháng\s*này/.test(lower) || /trong\s*tháng/.test(lower)) {
    let w = current;
    for (let i = 0; i < 4; i++) {
      weeks.add(formatWeek(w.num, w.year));
      w = prevWeek(w.num, w.year);
    }
  }
  if (/tuần\s*này|hiện\s*tại|tuần\s*hiện\s*tại/.test(lower)) {
    weeks.add(currentWeek);
  }
  if (/tuần\s*trước|tuần\s*vừa\s*rồi/.test(lower)) {
    const p = prevWeek(current.num, current.year);
    weeks.add(formatWeek(p.num, p.year));
  }

  if (weeks.size === 0) {
    weeks.add(currentWeek);
    defaultWeekUsed = true;
  }

  const wantsDelta = DELTA_RE.test(message);
  if (wantsDelta) {
    const expanded = new Set<string>(weeks);
    for (const w of weeks) {
      const m = w.match(/^(\d{1,2})\/(\d{4})$/);
      if (!m) continue;
      const p = prevWeek(Number(m[1]), Number(m[2]));
      expanded.add(formatWeek(p.num, p.year));
    }
    for (const w of expanded) weeks.add(w);
  }

  const unitKeys: string[] = [];
  const unitKeysLower = new Set<string>();
  for (const u of units) {
    for (const alias of u.aliases) {
      if (!alias) continue;
      const aliasNoDia = stripDiacritics(alias);
      if (aliasNoDia.length < 2) continue;
      const pattern = new RegExp(`\\b${aliasNoDia.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
      if (pattern.test(noDia)) {
        if (!unitKeysLower.has(u.name.toLowerCase())) {
          unitKeys.push(u.name);
          unitKeysLower.add(u.name.toLowerCase());
        }
        break;
      }
    }
  }
  let defaultUnitUsed = false;
  if (unitKeys.length === 0) {
    const toanCT = units.find((u) => stripDiacritics(u.name).includes("toan cong ty"));
    if (toanCT) unitKeys.push(toanCT.name);
    else if (units[0]) unitKeys.push(units[0].name);
    defaultUnitUsed = true;
  }

  const stopwords = new Set([
    "tuan","nay","truoc","thang","tang","giam","so","voi","cua","la","bao","nhieu","the","nao",
    "cho","toi","hoi","xem","tinh","hinh","hien","tai","ganh","ganhnhat","dl","dien","luc",
    "cong","ty","toan","hay","va","hoac","vui","long","cho","biet","moi","hom","nay","nam",
    "gan","nhat","gannhat","tuangiao","muongnhe","muonglay","muongang","muongcha",
    "nason","nasonnew","tuchi","dienbienphu","xnct","pxpd","giao","lay","ang","cha",
    // Cụm chung — khi user hỏi "số liệu / kết quả / chỉ tiêu / sản xuất kinh doanh / sxkd",
    // không khoanh vào chỉ tiêu nào cụ thể → bỏ hết để trả về toàn bộ chỉ tiêu.
    "lieu","san","xuat","kinh","doanh","ket","qua","chi","tieu","sxkd","cao","sao",
    // Địa danh hay xuất hiện trong "Công ty Điện lực Điện Biên (Phủ)" — không phải tên chỉ tiêu.
    "bien","phu","dienbien",
  ]);
  const indicatorKeywords = Array.from(
    new Set(
      noDia
        .replace(/\d+/g, " ")
        .replace(/[?!.,;:""''()\[\]{}]/g, "")
        .split(/\s+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 3 && !stopwords.has(w))
    )
  );

  return {
    weeks: [...weeks],
    unitKeys,
    indicatorKeywords,
    wantsDelta,
    defaultWeekUsed,
    defaultUnitUsed,
    defaultIndicatorUsed: indicatorKeywords.length === 0,
    currentWeek,
    truncated: false,
  };
}

export function applyFilter(rows: KpiRow[], filter: KpiFilter, units?: UnitAlias[]): KpiRow[] {
  const weekSet = new Set(filter.weeks);

  const unitNameSet = new Set<string>();
  for (const key of filter.unitKeys) {
    unitNameSet.add(key.toLowerCase());
    if (units) {
      const ua = units.find((u) => u.name === key);
      if (ua) ua.aliases.forEach((a) => unitNameSet.add(a.toLowerCase()));
    }
  }

  const filtered = rows.filter((r) => {
    if (!weekSet.has(r.week)) return false;
    if (unitNameSet.size > 0 && !unitNameSet.has(r.unitName.toLowerCase())) return false;
    if (!filter.defaultIndicatorUsed && filter.indicatorKeywords.length > 0) {
      const ind = stripDiacritics(r.indicator);
      const matches = filter.indicatorKeywords.some((kw) => ind.includes(kw));
      if (!matches) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (a.weekYear !== b.weekYear) return a.weekYear - b.weekYear;
    if (a.weekNum !== b.weekNum) return a.weekNum - b.weekNum;
    if (a.unitName !== b.unitName) return a.unitName.localeCompare(b.unitName, "vi");
    return a.indicator.localeCompare(b.indicator, "vi");
  });

  if (filtered.length > MAX_ROWS) {
    filter.truncated = true;
    return filtered.slice(-MAX_ROWS);
  }
  return filtered;
}
