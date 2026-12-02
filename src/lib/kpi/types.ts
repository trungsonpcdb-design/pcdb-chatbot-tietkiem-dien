export interface KpiRow {
  week: string;
  weekNum: number;
  weekYear: number;
  unitName: string;
  group: string;
  indicator: string;
  unit: string;
  kh: number | null;
  th: number | null;
  pct: string | null;
  note: string | null;
  updatedBy: string | null;
  rowIndex: number;
}

export interface KpiFilter {
  weeks: string[];
  unitKeys: string[];
  indicatorKeywords: string[];
  wantsDelta: boolean;
  defaultWeekUsed: boolean;
  defaultUnitUsed: boolean;
  defaultIndicatorUsed: boolean;
  currentWeek: string;
  truncated: boolean;
}

export interface KpiFetchResult {
  rows: KpiRow[];
  fetchedAt: Date;
  fromCache: boolean;
  warning?: string;
}

export class KpiFetchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KpiFetchError";
  }
}
