import { requireDbUser } from "@/lib/auth";
import { type NavItem } from "@/components/dashboard/sidebar-nav";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireDbUser();
  const isAdmin = user.role === "admin";

  // User thường chỉ thấy 2 mục. Admin thấy toàn bộ.
  const items: NavItem[] = isAdmin
    ? [
        { href: "/dashboard", label: "Tổng quan", icon: "📊", exact: true },
        { href: "/dashboard/sessions", label: "Lịch sử chat", icon: "💬" },
        { href: "/dashboard/leads", label: "Lead khách hàng", icon: "👥" },
        { href: "/dashboard/documents", label: "Tài liệu (KB)", icon: "📚" },
        { href: "/dashboard/unanswered", label: "Câu hỏi chưa trả lời", icon: "❓" },
        { href: "/dashboard/stats", label: "Thống kê chi tiết", icon: "📈" },
        { href: "/dashboard/customers-500kwh", label: "KH tiềm năng ĐMTMN", icon: "☀️" },
        { href: "/dashboard/solieu_sxkd", label: "Số liệu SXKD", icon: "📋" },
        { href: "/dashboard/admin/users", label: "Quản lý nhân viên", icon: "🛡️" },
        { href: "/dashboard/admin/upload-customers", label: "Nạp DS KH ≥500 kWh", icon: "📤" },
        { href: "/dashboard/admin/sxkd-monthly", label: "Báo cáo SXKD tháng", icon: "🗓️" },
      ]
    : [
        { href: "/dashboard", label: "Tổng quan", icon: "📊", exact: true },
        { href: "/dashboard/solieu_sxkd", label: "Số liệu SXKD", icon: "📋" },
      ];

  return (
    <DashboardShell items={items} isAdmin={isAdmin}>
      {children}
    </DashboardShell>
  );
}
