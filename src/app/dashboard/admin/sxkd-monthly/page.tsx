import { requireAdmin } from "@/lib/auth";
import { SxkdMonthlyManager } from "@/components/dashboard/sxkd-monthly-manager";

export const dynamic = "force-dynamic";

export default async function SxkdMonthlyAdminPage() {
  await requireAdmin();

  return (
    <div>
      <div className="mb-4">
        <h1 className="text-2xl font-semibold text-slate-900">
          Báo cáo SXKD hàng tháng
        </h1>
        <p className="text-sm text-slate-500">
          Upload file .docx &quot;Bảng tổng hợp kết quả SXKD và dịch vụ khách hàng&quot; hàng tháng.
          Chatbot <strong>Số liệu SXKD</strong> sẽ tự dùng kỳ mới nhất khi người dùng hỏi về
          tháng, lũy kế, cả năm... và luôn mở đầu bằng &quot;Số liệu đến ngày...&quot;.
        </p>
      </div>
      <SxkdMonthlyManager />
    </div>
  );
}
