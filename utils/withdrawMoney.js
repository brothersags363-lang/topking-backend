// =====================================================
// WITHDRAW: TK aur Rupaye (ek hi jagah, har screen yahi use kare)
//   600 Gift Stars = 1 TK = ₹37 · Minimum 25 TK
// Purane withdrawals me "amount" galti se TK hi likha tha (₹1 = 1 TK),
// isliye rupaye hamesha TK se nikaalte hain: tk * 37.
// =====================================================
export const GIFT_STARS_PER_TK = 600;
export const RUPEES_PER_TK = 37;
export const MIN_WITHDRAW_TK = 25;

const n = (v) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

// withdrawal doc -> TK
export const wdTk = (w) => {
  if (!w) return 0;
  const tk = n(w.tk);
  if (tk > 0) return tk;
  const gs = n(w.giftStars || w.stars);
  return gs > 0 ? gs / GIFT_STARS_PER_TK : 0;
};

export const tkToRupees = (tk) => Math.round(n(tk) * RUPEES_PER_TK);
export const wdRupees = (w) => tkToRupees(wdTk(w));

// "25 TK" / "25.5 TK"
export const fmtTk = (tk) => {
  const v = n(tk);
  return `${Number.isInteger(v) ? v.toLocaleString('en-IN') : v.toFixed(2)} TK`;
};
// "₹925"
export const fmtRs = (rs) => `₹${Math.round(n(rs)).toLocaleString('en-IN')}`;
// "25 TK (₹925)"
export const fmtTkRs = (tk) => `${fmtTk(tk)} (${fmtRs(tkToRupees(tk))})`;
