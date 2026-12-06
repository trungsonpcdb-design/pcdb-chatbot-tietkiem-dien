import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { putPrivate } from "@/lib/blob";
import { convertDocxToMarkdown } from "@/lib/sxkd-monthly/docx-to-markdown";
import { annotateMarkdown } from "@/lib/sxkd-monthly/annotate";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const MAX_SIZE = 20 * 1024 * 1024;

function lastDayOfMonth(year: number, month: number): Date {
  return new Date(Date.UTC(year, month, 0));
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export async function GET() {
  await requireAdmin();
  const reports = await prisma.sxkdMonthlyReport.findMany({
    orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
    select: {
      id: true,
      periodMonth: true,
      periodYear: true,
      periodLabel: true,
      dataUpdatedTo: true,
      fileName: true,
      fileSize: true,
      uploadedBy: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  return NextResponse.json({ ok: true, reports });
}

export async function POST(req: NextRequest) {
  const user = await requireAdmin();
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ ok: false, error: "Thiếu file" }, { status: 400 });
  }
  if (!file.name.toLowerCase().endsWith(".docx")) {
    return NextResponse.json({ ok: false, error: "Chỉ chấp nhận file .docx" }, { status: 400 });
  }
  if (file.size > MAX_SIZE) {
    return NextResponse.json({ ok: false, error: "File quá lớn (tối đa 20 MB)" }, { status: 413 });
  }

  const buf = Buffer.from(await file.arrayBuffer());

  let converted;
  try {
    converted = await convertDocxToMarkdown(buf);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: `Không đọc được file docx: ${err instanceof Error ? err.message : String(err)}` },
      { status: 400 }
    );
  }
  if (!converted.markdown.trim()) {
    return NextResponse.json({ ok: false, error: "File docx rỗng" }, { status: 400 });
  }

  const overrideMonth = Number(form.get("periodMonth"));
  const overrideYear = Number(form.get("periodYear"));
  const overrideDateStr = String(form.get("dataUpdatedTo") ?? "").trim();

  const month =
    Number.isFinite(overrideMonth) && overrideMonth >= 1 && overrideMonth <= 12
      ? overrideMonth
      : converted.detectedPeriod?.month;
  const year =
    Number.isFinite(overrideYear) && overrideYear >= 2020 && overrideYear <= 2100
      ? overrideYear
      : converted.detectedPeriod?.year;

  if (!month || !year) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Không xác định được tháng/năm của báo cáo. Vui lòng nhập periodMonth và periodYear kèm form.",
      },
      { status: 400 }
    );
  }

  let dataUpdatedTo: Date;
  if (overrideDateStr) {
    const d = new Date(overrideDateStr);
    if (Number.isNaN(d.getTime())) {
      return NextResponse.json({ ok: false, error: "dataUpdatedTo không hợp lệ" }, { status: 400 });
    }
    dataUpdatedTo = d;
  } else if (converted.detectedDataUpdatedTo) {
    dataUpdatedTo = converted.detectedDataUpdatedTo;
  } else {
    dataUpdatedTo = lastDayOfMonth(year, month);
  }

  const periodLabel = `Tháng ${pad2(month)}/${year}`;

  // Baseline cho diff per-row: ưu tiên bản upload cùng (tháng, năm) nếu
  // đang re-override; nếu kỳ mới hoàn toàn thì fallback kỳ gần nhất trước.
  const existingSamePeriod = await prisma.sxkdMonthlyReport.findUnique({
    where: { periodMonth_periodYear: { periodMonth: month, periodYear: year } },
    select: { markdown: true },
  });
  let baselineMarkdown: string | null = existingSamePeriod?.markdown ?? null;
  if (!baselineMarkdown) {
    const prev = await prisma.sxkdMonthlyReport.findFirst({
      where: {
        OR: [
          { periodYear: { lt: year } },
          { periodYear: year, periodMonth: { lt: month } },
        ],
      },
      orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
      select: { markdown: true },
    });
    baselineMarkdown = prev?.markdown ?? null;
  }
  const annotatedMarkdown = annotateMarkdown({
    newMarkdown: converted.markdown,
    newDate: dataUpdatedTo,
    baselineMarkdown,
  });

  const blob = await putPrivate("sxkd-monthly", file.name, buf, file.type || "application/vnd.openxmlformats-officedocument.wordprocessingml.document");

  const saved = await prisma.sxkdMonthlyReport.upsert({
    where: { periodMonth_periodYear: { periodMonth: month, periodYear: year } },
    update: {
      periodLabel,
      dataUpdatedTo,
      markdown: annotatedMarkdown,
      blobUrl: blob.url,
      fileName: file.name,
      fileSize: file.size,
      uploadedBy: user.id,
    },
    create: {
      periodMonth: month,
      periodYear: year,
      periodLabel,
      dataUpdatedTo,
      markdown: annotatedMarkdown,
      blobUrl: blob.url,
      fileName: file.name,
      fileSize: file.size,
      uploadedBy: user.id,
    },
    select: {
      id: true,
      periodMonth: true,
      periodYear: true,
      periodLabel: true,
      dataUpdatedTo: true,
      fileName: true,
      fileSize: true,
      updatedAt: true,
    },
  });

  return NextResponse.json({
    ok: true,
    report: saved,
    detected: {
      period: converted.detectedPeriod,
      dataUpdatedTo: converted.detectedDataUpdatedTo,
    },
    markdownPreview: annotatedMarkdown.slice(0, 2000),
  });
}

export async function DELETE(req: NextRequest) {
  await requireAdmin();
  const { id } = await req.json().catch(() => ({ id: null }));
  if (!id || typeof id !== "string") {
    return NextResponse.json({ ok: false, error: "Thiếu id" }, { status: 400 });
  }
  const r = await prisma.sxkdMonthlyReport.delete({ where: { id } }).catch(() => null);
  if (!r) return NextResponse.json({ ok: false, error: "Không tìm thấy" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
