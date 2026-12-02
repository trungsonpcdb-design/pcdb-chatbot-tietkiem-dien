import crypto from "node:crypto";
import type { KpiRow } from "./types";
import { KpiFetchError } from "./types";

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

interface CachedToken {
  accessToken: string;
  expiresAt: number;
}

interface CachedSheet {
  rows: KpiRow[];
  fetchedAt: Date;
  expiresAt: number;
}

const SHEET_TTL_MS = 60_000;
const TOKEN_LEEWAY_MS = 60_000;
const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";
const RANGE = "A1:Z10000";

let tokenCache: CachedToken | null = null;
const sheetCache = new Map<string, CachedSheet>();

function loadKey(): ServiceAccountKey {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_KEY;
  if (!raw) throw new KpiFetchError("Thiếu GOOGLE_SERVICE_ACCOUNT_KEY");
  let jsonStr = raw.trim();
  if (!jsonStr.startsWith("{")) {
    try {
      jsonStr = Buffer.from(jsonStr, "base64").toString("utf8");
    } catch {
      throw new KpiFetchError("GOOGLE_SERVICE_ACCOUNT_KEY không phải JSON hoặc base64 hợp lệ");
    }
  }
  let parsed: ServiceAccountKey;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    throw new KpiFetchError("Không parse được GOOGLE_SERVICE_ACCOUNT_KEY");
  }
  if (!parsed.client_email || !parsed.private_key) {
    throw new KpiFetchError("Service account key thiếu client_email hoặc private_key");
  }
  parsed.private_key = parsed.private_key.replace(/\\n/g, "\n");
  return parsed;
}

function base64url(input: Buffer | string): string {
  const b = typeof input === "string" ? Buffer.from(input) : input;
  return b.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function getAccessToken(): Promise<string> {
  const now = Date.now();
  if (tokenCache && tokenCache.expiresAt > now + TOKEN_LEEWAY_MS) return tokenCache.accessToken;

  const key = loadKey();
  const tokenUri = key.token_uri || "https://oauth2.googleapis.com/token";
  const header = { alg: "RS256", typ: "JWT" };
  const iat = Math.floor(now / 1000);
  const claim = {
    iss: key.client_email,
    scope: SHEETS_SCOPE,
    aud: tokenUri,
    exp: iat + 3600,
    iat,
  };
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claim))}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingInput);
  const signature = base64url(signer.sign(key.private_key));
  const jwt = `${signingInput}.${signature}`;

  const res = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new KpiFetchError(`Lỗi lấy access token Google (${res.status}): ${text.slice(0, 200)}`);
  }
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) throw new KpiFetchError("Google không trả access_token");
  tokenCache = {
    accessToken: data.access_token,
    expiresAt: now + (data.expires_in ?? 3600) * 1000,
  };
  return data.access_token;
}

function parseNumber(s: string | undefined): number | null {
  if (!s) return null;
  const t = s.replace(/[.\s,%]/g, (m) => (m === "," ? "." : "")).trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function parseWeek(s: string): { num: number; year: number } | null {
  const m = s.trim().match(/^(\d{1,2})\s*[/-]\s*(\d{4})$/);
  if (!m) return null;
  return { num: Number(m[1]), year: Number(m[2]) };
}

export function parseSheetValues(values: string[][]): KpiRow[] {
  if (values.length < 2) return [];
  const header = values[0].map((h) => (h ?? "").trim().toLowerCase());
  const col = (names: string[]) => header.findIndex((h) => names.includes(h));
  const idx = {
    week: col(["tuần", "tuan"]),
    unit: col(["đơn vị", "don vi"]),
    group: col(["nhóm", "nhom"]),
    indicator: col(["chỉ tiêu", "chi tieu"]),
    unitMeasure: col(["đvt", "dvt", "đơn vị tính"]),
    kh: col(["kh", "kế hoạch", "ke hoach"]),
    th: col(["th", "thực hiện", "thuc hien"]),
    pct: col(["% ht", "%ht", "% hoàn thành", "pct"]),
    note: col(["ghi chú", "ghi chu"]),
    updatedBy: col(["người cập nhật", "nguoi cap nhat"]),
  };
  if (idx.week < 0 || idx.unit < 0 || idx.indicator < 0 || idx.th < 0) {
    throw new KpiFetchError(
      "Sheet thiếu cột bắt buộc (Tuần / Đơn vị / Chỉ tiêu / TH). Kiểm tra lại header dòng 1."
    );
  }
  const rows: KpiRow[] = [];
  for (let i = 1; i < values.length; i++) {
    const r = values[i] ?? [];
    const weekRaw = (r[idx.week] ?? "").trim();
    if (!weekRaw) continue;
    const w = parseWeek(weekRaw);
    if (!w) continue;
    const indicator = (r[idx.indicator] ?? "").trim();
    if (!indicator) continue;
    const th = parseNumber(r[idx.th]);
    const kh = idx.kh >= 0 ? parseNumber(r[idx.kh]) : null;
    rows.push({
      week: `${String(w.num).padStart(2, "0")}/${w.year}`,
      weekNum: w.num,
      weekYear: w.year,
      unitName: (r[idx.unit] ?? "").trim(),
      group: idx.group >= 0 ? (r[idx.group] ?? "").trim() : "",
      indicator,
      unit: idx.unitMeasure >= 0 ? (r[idx.unitMeasure] ?? "").trim() : "",
      kh,
      th,
      pct: idx.pct >= 0 ? ((r[idx.pct] ?? "").trim() || null) : null,
      note: idx.note >= 0 ? ((r[idx.note] ?? "").trim() || null) : null,
      updatedBy: idx.updatedBy >= 0 ? ((r[idx.updatedBy] ?? "").trim() || null) : null,
      rowIndex: i + 1,
    });
  }
  return rows;
}

export async function fetchKpiSheet(): Promise<{ rows: KpiRow[]; fromCache: boolean; fetchedAt: Date }> {
  const id = process.env.GSHEET_KPI_ID;
  if (!id) throw new KpiFetchError("Thiếu GSHEET_KPI_ID");

  const now = Date.now();
  const cached = sheetCache.get(id);
  if (cached && cached.expiresAt > now) {
    return { rows: cached.rows, fromCache: true, fetchedAt: cached.fetchedAt };
  }

  try {
    const token = await getAccessToken();
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(RANGE)}?majorDimension=ROWS`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    }).finally(() => clearTimeout(timeout));
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new KpiFetchError(`Google Sheets API ${res.status}: ${text.slice(0, 200)}`);
    }
    const data = (await res.json()) as { values?: string[][] };
    const rows = parseSheetValues(data.values ?? []);
    const fetchedAt = new Date();
    sheetCache.set(id, { rows, fetchedAt, expiresAt: now + SHEET_TTL_MS });
    return { rows, fromCache: false, fetchedAt };
  } catch (err) {
    if (cached) {
      console.error("[kpi] fetchKpiSheet error, serving stale cache:", err);
      return { rows: cached.rows, fromCache: true, fetchedAt: cached.fetchedAt };
    }
    throw err instanceof KpiFetchError ? err : new KpiFetchError(String(err));
  }
}

export function clearKpiCache(): void {
  sheetCache.clear();
  tokenCache = null;
}
