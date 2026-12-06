import { NextRequest } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { getOpenAI, CHAT_MODEL, MAX_OUTPUT_TOKENS } from "@/lib/openai";
import { checkRateLimit, hashIp } from "@/lib/rate-limit";
import { buildMonthlyPromptSection } from "@/lib/sxkd-monthly/prompt";

export const runtime = "nodejs";
export const maxDuration = 30;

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

  const latest = await prisma.sxkdMonthlyReport.findFirst({
    orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
  });
  if (!latest) {
    return streamOneShot(
      "Chưa có báo cáo SXKD nào trong hệ thống. Admin vui lòng upload tại Dashboard → Báo cáo SXKD tháng.",
      sessionId
    );
  }

  const systemPrompt = buildMonthlyPromptSection({
    periodLabel: latest.periodLabel,
    dataUpdatedTo: latest.dataUpdatedTo,
    markdown: latest.markdown,
  });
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
