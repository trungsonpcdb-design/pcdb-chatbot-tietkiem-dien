import { requireDbUser } from "@/lib/auth";
import { ChatContainer } from "@/components/chat/chat-container";

const WELCOME = `Chào anh/chị, em có thể trả lời các câu hỏi về chỉ tiêu SXKD theo báo cáo tháng mới nhất. Ví dụ:
• *Thương phẩm tháng này bao nhiêu?*
• *Lũy kế doanh thu năm nay?*
• *ĐMTMN cả năm đạt bao nhiêu kWp?*
• *Tổn thất toàn công ty?*
• *Số khách hàng App EVN CSKH?*`;

export default async function SoLieuSxkdPage() {
  await requireDbUser();

  return (
    <div className="flex flex-col h-[calc(100vh-theme(spacing.6)*2-260px)] min-h-[400px] bg-white rounded-lg shadow overflow-hidden">
      <div className="border-b px-4 py-3 bg-slate-50">
        <h1 className="text-lg font-semibold text-slate-800">📊 Số liệu SXKD</h1>
        <p className="text-xs text-slate-500">Hỏi đáp số liệu sản xuất kinh doanh điện theo báo cáo tháng</p>
      </div>
      <ChatContainer endpoint="/api/chat-sxkd" welcomeMessage={WELCOME} />
    </div>
  );
}
