export function buildMonthlyPromptSection(opts: {
  periodLabel: string;
  dataUpdatedTo: Date;
  markdown: string;
}): string {
  const dateStr = opts.dataUpdatedTo.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  return `BÁO CÁO SXKD ${opts.periodLabel.toUpperCase()} (upload gần nhất ${dateStr}):

${opts.markdown}

HƯỚNG DẪN KHI TRẢ LỜI:
- CHỈ dùng bảng trên, tuyệt đối không bịa.
- Mỗi dòng dữ liệu kết thúc bằng "*đến DD/MM/YYYY*" — đó là NGÀY CẬP NHẬT của số trong dòng đó.
- Khi trả lời số nào, mở đầu bằng "Số liệu đến ngày DD/MM/YYYY:" và dùng ĐÚNG ngày từ suffix của dòng chứa số đó. KHÔNG dùng ngày upload ở đầu bảng.
- Nếu trả lời nhiều số có CÙNG ngày → gộp 1 câu dẫn.
- Nếu các số CÓ NGÀY KHÁC NHAU → tách nhóm theo ngày, mỗi nhóm mở đầu bằng ngày riêng. Khi 1 số là "mới cập nhật" so với các số khác cũ hơn, nói rõ "số liệu này cập nhật đến ngày DD/MM/YYYY" để người đọc thấy sự khác biệt.
- Nếu người dùng hỏi về tháng khác với ${opts.periodLabel}: trả lời "Hiện chỉ có số liệu ${opts.periodLabel} trong hệ thống."
- Dùng dấu phẩy ngăn cách hàng nghìn (180.250 → 180,250), ghi kèm đơn vị đo.
- Trả lời ngắn gọn, đi thẳng số liệu.`;
}
