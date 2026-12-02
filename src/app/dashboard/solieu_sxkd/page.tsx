import { requireDbUser } from "@/lib/auth";
import { ChatContainer } from "@/components/chat/chat-container";

const WELCOME = `Chào anh/chị, em có thể trả lời các câu hỏi về chỉ tiêu SXKD hàng tuần. Ví dụ:
• *Tuần này toàn công ty thế nào?*
• *Tổn thất ĐL Tuần Giáo 4 tuần gần nhất?*
• *Số khách hàng tăng bao nhiêu so với tuần trước?*`;

export default async function SoLieuSxkdPage() {
  await requireDbUser();

  return (
    <div className="flex flex-col h-[calc(100vh-theme(spacing.6)*2-260px)] min-h-[400px] bg-white rounded-lg shadow overflow-hidden">
      <div className="border-b px-4 py-3 bg-slate-50">
        <h1 className="text-lg font-semibold text-slate-800">📊 Số liệu SXKD</h1>
        <p className="text-xs text-slate-500">Hỏi đáp số liệu sản xuất kinh doanh điện hàng tuần</p>
      </div>
      <ChatContainer endpoint="/api/chat-sxkd" welcomeMessage={WELCOME} />
    </div>
  );
}
