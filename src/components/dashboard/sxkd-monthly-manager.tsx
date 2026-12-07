"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

interface Report {
  id: string;
  periodMonth: number;
  periodYear: number;
  periodLabel: string;
  dataUpdatedTo: string;
  fileName: string;
  fileSize: number;
  updatedAt: string;
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("vi-VN");
}

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function SxkdMonthlyManager() {
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const monthRef = useRef<HTMLInputElement>(null);
  const yearRef = useRef<HTMLInputElement>(null);
  const dateRef = useRef<HTMLInputElement>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/sxkd-monthly");
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Load thất bại");
      setReports(json.reports);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleUpload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) {
      toast.error("Vui lòng chọn file .docx");
      return;
    }
    if (!file.name.toLowerCase().endsWith(".docx")) {
      toast.error("Chỉ chấp nhận .docx");
      return;
    }

    setBusy(true);
    setPreview(null);
    const fd = new FormData();
    fd.append("file", file);
    const m = monthRef.current?.value.trim();
    const y = yearRef.current?.value.trim();
    const d = dateRef.current?.value.trim();
    if (m) fd.append("periodMonth", m);
    if (y) fd.append("periodYear", y);
    if (d) fd.append("dataUpdatedTo", d);

    try {
      const res = await fetch("/api/admin/sxkd-monthly", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Upload thất bại");
      toast.success(`Đã lưu ${json.report.periodLabel}`);
      setPreview(json.markdownPreview);
      if (fileRef.current) fileRef.current.value = "";
      if (monthRef.current) monthRef.current.value = "";
      if (yearRef.current) yearRef.current.value = "";
      if (dateRef.current) dateRef.current.value = "";
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(r: Report) {
    if (!confirm(`Xoá báo cáo ${r.periodLabel}?`)) return;
    try {
      const res = await fetch("/api/admin/sxkd-monthly", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: r.id }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Xoá thất bại");
      toast.success("Đã xoá");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <form onSubmit={handleUpload} className="rounded-lg border-2 border-dashed border-slate-300 p-6 bg-white space-y-4">
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-2">
            File báo cáo tháng (.docx)
          </label>
          <input
            ref={fileRef}
            type="file"
            accept=".docx"
            disabled={busy}
            className="block w-full text-sm text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-md file:border-0 file:bg-[color:var(--color-evn-blue)] file:text-white file:font-medium file:cursor-pointer hover:file:bg-blue-700 cursor-pointer"
          />
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Tháng (1-12)</label>
            <input
              ref={monthRef}
              type="number"
              min={1}
              max={12}
              placeholder="auto"
              className="w-full border border-slate-300 rounded px-2 py-1 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Năm</label>
            <input
              ref={yearRef}
              type="number"
              min={2020}
              max={2100}
              placeholder="auto"
              className="w-full border border-slate-300 rounded px-2 py-1 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Dữ liệu đến ngày</label>
            <input
              ref={dateRef}
              type="date"
              className="w-full border border-slate-300 rounded px-2 py-1 text-sm"
            />
          </div>
        </div>
        <p className="text-xs text-slate-500">
          Để trống các ô trên nếu muốn hệ thống tự phát hiện từ nội dung file.
          Trùng (tháng, năm) sẽ ghi đè bản cũ.
        </p>

        <button
          type="submit"
          disabled={busy}
          className="bg-[color:var(--color-evn-blue)] text-white px-5 py-2 rounded-md text-sm font-medium disabled:opacity-50 hover:bg-blue-700 transition-colors"
        >
          {busy ? "⏳ Đang xử lý..." : "📤 Upload"}
        </button>

        {preview && (
          <details className="mt-3 border rounded p-3 bg-slate-50 text-xs">
            <summary className="cursor-pointer text-slate-700 font-medium">
              Xem markdown đã parse (đầy đủ) — kiểm tra chỉ tiêu mới có vào không
            </summary>
            <pre className="mt-2 whitespace-pre-wrap text-slate-700 max-h-96 overflow-auto">{preview}</pre>
          </details>
        )}
      </form>

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <div className="px-4 py-3 border-b bg-slate-50 text-sm font-semibold text-slate-700">
          Các kỳ báo cáo đã upload
        </div>
        {loading ? (
          <div className="p-4 text-sm text-slate-500">Đang tải...</div>
        ) : reports.length === 0 ? (
          <div className="p-4 text-sm text-slate-500">Chưa có báo cáo nào.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
              <tr>
                <th className="text-left px-4 py-2">Kỳ</th>
                <th className="text-left px-4 py-2">Dữ liệu đến</th>
                <th className="text-left px-4 py-2">File</th>
                <th className="text-left px-4 py-2">Cập nhật</th>
                <th className="text-right px-4 py-2">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {reports.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="px-4 py-2 font-medium">{r.periodLabel}</td>
                  <td className="px-4 py-2">{fmtDate(r.dataUpdatedTo)}</td>
                  <td className="px-4 py-2 text-slate-600">
                    {r.fileName} <span className="text-xs text-slate-400">({fmtSize(r.fileSize)})</span>
                  </td>
                  <td className="px-4 py-2 text-xs text-slate-500">{fmtDate(r.updatedAt)}</td>
                  <td className="px-4 py-2 text-right">
                    <button
                      onClick={() => handleDelete(r)}
                      className="text-red-600 hover:text-red-800 text-xs"
                    >
                      Xoá
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
