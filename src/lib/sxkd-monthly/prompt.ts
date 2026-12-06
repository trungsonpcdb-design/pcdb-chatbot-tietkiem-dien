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
  return `BÁO CÁO SXKD ${opts.periodLabel.toUpperCase()} (số liệu đến ngày ${dateStr}):

${opts.markdown}

HƯỚNG DẪN KHI TRẢ LỜI CÂU HỎI VỀ THÁNG/LŨY KẾ/CẢ NĂM:
- CHỈ dùng bảng trên, tuyệt đối không bịa.
- Mở đầu câu trả lời bằng cụm: "Số liệu đến ngày ${dateStr}:" rồi mới nêu số.
- Nếu người dùng hỏi về tháng khác, hoặc lũy kế năm khác với dữ liệu trên: trả lời "Hiện chỉ có số liệu ${opts.periodLabel} trong hệ thống."
- Dùng dấu phẩy ngăn cách hàng nghìn (180.250 → 180,250), ghi kèm đơn vị đo.
- Trả lời ngắn gọn, đi thẳng số liệu.`;
}
