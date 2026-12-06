import { NextRequest } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { getOpenAI, CHAT_MODEL, MAX_OUTPUT_TOKENS } from "@/lib/openai";
import { checkRateLimit, hashIp } from "@/lib/rate-limit";
import { fetchKpiSheet } from "@/lib/kpi/sheets-client";
import { parseFilter, applyFilter, buildUnitAliases, type UnitAlias } from "@/lib/kpi/filter";
import { formatMarkdownTable } from "@/lib/kpi/format";
import { buildKpiSystemPrompt } from "@/lib/kpi/prompt";
import { KpiFetchError } from "@/lib/kpi/types";
import { looksLikeMonthlyQuestion } from "@/lib/sxkd-monthly/detector";
import { buildMonthlyPromptSection } from "@/lib/sxkd-monthly/prompt";

export const runtime = "nodejs";
export const maxDuration = 30;

let unitAliasCache: { aliases: UnitAlias[]; unitNames: string[] } | null = null;

async function getUnitAliases(): Promise<{ aliases: UnitAlias[]; unitNames: string[] }> {
  if (unitAliasCache) return unitAliasCache;
  const units = await prisma.unit.findMany({ select: { name: true, code: true } });
  // Sheet chỉ có 1 row "Toàn Công ty" cho cấp công ty. Gộp mọi cách người dùng gọi
  // (toàn công ty, công ty, PC Điện Biên, CT, TCT, điện lực Điện Biên) về CÙNG unit
  // để tránh tạo unit "Công ty" rỗng rồi lọc không ra dữ liệu.
  const extra = [{ name: "Toàn Công ty", code: "TCT" }];
  const all = [...extra, ...units];
  const built = buildUnitAliases(all);
  const tct = built.find((u) => u.name === "Toàn Công ty");
  if (tct) {
    // Không thêm "Điện Biên" / "Điện lực Điện Biên" vì sẽ khớp nhầm
    // "Điện lực Điện Biên Phủ" (unit cấp huyện khác).
    for (const a of ["Công ty", "CT", "ĐL Công ty", "Điện lực Công ty", "PC Điện Biên", "PCDB"]) {
      if (!tct.aliases.includes(a)) tct.aliases.push(a);
    }
  }
  unitAliasCache = {
    aliases: built,
    unitNames: all.map((u) => u.name),
  };
  return unitAliasCache;
}

interface ChatBody {
  sessionId?: string;
  message: string;
}

export async function POST(req: NextRequest) {
  let body: ChatBody;
  try {
    body = await req.json();
  } catch {
    return jsonError(400, "Invalid JSON body");
  }
  if (!body.message || typeof body.message !== "string") return jsonError(400, "message is required");
  if (body.message.length > 2000) return jsonError(400, "Câu hỏi quá dài");

  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) return jsonError(401, "Vui lòng đăng nhập");

  const dbUser = await prisma.user.findUnique({ where: { clerkId: clerkUserId } });
  if (!dbUser || dbUser.status !== "active") return jsonError(403, "Tài khoản chưa được kích hoạt");

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "0.0.0.0";
  const rateKey = `user:${clerkUserId}`;
  const rl = checkRateLimit(rateKey, true);
  if (!rl.allowed) {
    return jsonError(429, `Bạn hỏi quá nhanh. Vui lòng thử lại sau ${Math.ceil(rl.resetInSec / 60)} phút.`);
  }

  let session = body.sessionId
    ? await prisma.chatSession.findUnique({ where: { id: body.sessionId } })
    : null;
  if (!session) {
    session = await prisma.chatSession.create({
      data: {
        clerkUserId,
        ipHash: hashIp(ip),
        userAgent: req.headers.get("user-agent") ?? undefined,
      },
    });
  }
  const sessionId = session.id;

  await prisma.message.create({
    data: { sessionId, role: "user", content: body.message },
  });

  const history = await prisma.message.findMany({
    where: { sessionId },
    orderBy: { createdAt: "asc" },
    take: 20,
  });
  const historyForLLM = history.map((h) => ({
    role: h.role as "user" | "assistant",
    content: h.content,
  }));

  // Chỉ dùng Sheet (tuần) khi user NÓI RÕ "tuần". Mọi câu hỏi khác (gồm
  // cả câu mơ hồ "kết quả SXKD thế nào") ưu tiên báo cáo tháng mới nhất
  // từ DB nếu có — vì đó là bức tranh tổng thể, mới hơn, có cả lũy kế.
  const hasWeeklyIntent = /\btu[aầ]n\b/i.test(body.message);
  const hasMonthlyIntent = looksLikeMonthlyQuestion(body.message);

  if (!hasWeeklyIntent) {
    const latest = await prisma.sxkdMonthlyReport.findFirst({
      orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
    });
    if (latest) {
      const monthlyPrompt = buildMonthlyPromptSection({
        periodLabel: latest.periodLabel,
        dataUpdatedTo: latest.dataUpdatedTo,
        markdown: latest.markdown,
      });
      return streamFromPrompt(monthlyPrompt, historyForLLM, sessionId);
    }
    if (hasMonthlyIntent) {
      return streamOneShot(
        "Chưa có báo cáo SXKD tháng nào trong hệ thống. Admin vui lòng upload tại Dashboard → Báo cáo SXKD tháng.",
        sessionId
      );
    }
    // Không có monthly intent, không có report → fall về Sheet (tuần).
  }

  let sheetRows;
  try {
    const result = await fetchKpiSheet();
    sheetRows = result.rows;
  } catch (err) {
    const msg = err instanceof KpiFetchError ? err.message : "Chưa kết nối được bảng số liệu SXKD";
    console.error("[chat-sxkd] fetchKpiSheet error:", err);
    return streamOneShot(`⚠️ ${msg}. Vui lòng thử lại sau.`, sessionId);
  }

  if (sheetRows.length === 0) {
    return streamOneShot("Chưa có dữ liệu SXKD trong hệ thống. Vui lòng kiểm tra file Google Sheets.", sessionId);
  }

  const { aliases } = await getUnitAliases();
  const filter = parseFilter(body.message, aliases);
  let filtered = applyFilter(sheetRows, filter, aliases);

  // Fallback: nếu user hỏi đúng 1 tuần (mặc định "tuần này" hoặc nói rõ tuần cụ thể)
  // mà sheet chưa có, tự chuyển sang tuần gần nhất đã có dữ liệu cho cùng đơn vị.
  // Không áp dụng cho delta/nhiều tuần — ở đó giữ nguyên để không lệch ý câu hỏi.
  let fallbackFromWeek: string | null = null;
  if (filtered.length === 0 && !filter.wantsDelta && filter.weeks.length === 1) {
    const unitNameSet = new Set<string>();
    for (const key of filter.unitKeys) {
      unitNameSet.add(key.toLowerCase());
      const ua = aliases.find((u) => u.name === key);
      if (ua) ua.aliases.forEach((a) => unitNameSet.add(a.toLowerCase()));
    }
    let latestNum = -Infinity;
    let latestYear = -Infinity;
    let latestWeek: string | null = null;
    for (const r of sheetRows) {
      if (unitNameSet.size > 0 && !unitNameSet.has(r.unitName.toLowerCase())) continue;
      if (r.weekYear > latestYear || (r.weekYear === latestYear && r.weekNum > latestNum)) {
        latestYear = r.weekYear;
        latestNum = r.weekNum;
        latestWeek = r.week;
      }
    }
    if (latestWeek && latestWeek !== filter.weeks[0]) {
      fallbackFromWeek = filter.weeks[0];
      filter.weeks = [latestWeek];
      filtered = applyFilter(sheetRows, filter, aliases);
    }
  }

  if (filtered.length === 0) {
    const weekStr = filter.weeks.join(", ");
    const unitStr = filter.unitKeys.join(", ");
    return streamOneShot(
      `Hiện chưa có dữ liệu cho tuần ${weekStr} — ${unitStr} trong hệ thống. Vui lòng kiểm tra lại với phòng nhập liệu.`,
      sessionId
    );
  }

  const table = formatMarkdownTable(filtered);
  let systemPrompt = buildKpiSystemPrompt(table, filter);
  if (fallbackFromWeek) {
    systemPrompt =
      `LƯU Ý: Bảng dưới là số liệu MỚI NHẤT trong hệ thống (tuần ${filter.weeks[0]}). Hãy mở đầu câu trả lời bằng ĐÚNG câu: "Số liệu mới nhất là tuần ${filter.weeks[0]}:" rồi mới nêu số. KHÔNG nhắc đến tuần người dùng hỏi, KHÔNG dùng cụm "chưa có dữ liệu".\n\n` +
      systemPrompt;
  }

  return streamFromPrompt(systemPrompt, historyForLLM, sessionId);
}

function streamFromPrompt(
  systemPrompt: string,
  historyForLLM: { role: "user" | "assistant"; content: string }[],
  sessionId: string
): Response {
  const openai = getOpenAI();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      controller.enqueue(encoder.encode(`event: session\ndata: ${JSON.stringify({ sessionId })}\n\n`));

      let fullText = "";
      const started = Date.now();

      try {
        const openaiStream = await openai.chat.completions.create({
          model: CHAT_MODEL,
          max_tokens: MAX_OUTPUT_TOKENS,
          temperature: 0.2,
          stream: true,
          messages: [{ role: "system", content: systemPrompt }, ...historyForLLM],
        });

        for await (const chunk of openaiStream) {
          const delta = chunk.choices[0]?.delta?.content ?? "";
          if (delta) {
            fullText += delta;
            controller.enqueue(encoder.encode(`event: delta\ndata: ${JSON.stringify({ text: delta })}\n\n`));
          }
        }

        const latencyMs = Date.now() - started;
        const saved = await prisma.message.create({
          data: {
            sessionId,
            role: "assistant",
            content: fullText,
            topicTag: "SXKD",
            latencyMs,
          },
        });

        await prisma.chatSession.update({
          where: { id: sessionId },
          data: { lastMessageAt: new Date(), messageCount: { increment: 2 } },
        });

        controller.enqueue(
          encoder.encode(`event: message_saved\ndata: ${JSON.stringify({ id: saved.id })}\n\n`)
        );
        controller.enqueue(encoder.encode(`event: done\ndata: {}\n\n`));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        controller.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify({ message: msg })}\n\n`));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

function streamOneShot(text: string, sessionId: string): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(`event: session\ndata: ${JSON.stringify({ sessionId })}\n\n`));
      controller.enqueue(encoder.encode(`event: delta\ndata: ${JSON.stringify({ text })}\n\n`));
      controller.enqueue(encoder.encode(`event: done\ndata: {}\n\n`));
      controller.close();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
    },
  });
}

function jsonError(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
