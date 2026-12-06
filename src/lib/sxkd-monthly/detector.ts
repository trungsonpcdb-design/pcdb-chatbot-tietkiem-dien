const MONTHLY_RE =
  /(th[áa]ng\s*(1[0-2]|[1-9])(?:\s*[\/\-]\s*20\d{2})?|l[uũ]y\s*k[eế]|c[aả]\s*n[aă]m|t[ừu]\s*đ[aầ]u\s*n[aă]m|đ[eế]n\s*nay|đ[eế]n\s*hi[eệ]n\s*t[aạ]i|đ[eế]n\s*gi[oờ]|n[aă]m\s*(nay|20\d{2}))/i;

/** Có khả năng người dùng đang hỏi về tháng / lũy kế / cả năm. */
export function looksLikeMonthlyQuestion(message: string): boolean {
  return MONTHLY_RE.test(message);
}
