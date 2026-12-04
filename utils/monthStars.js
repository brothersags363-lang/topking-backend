// MONTHLY STARS (app side) — backend/monthStars.js jaisa hi key.
// TopKing Star:  wallets/{uid}.monthEarn.mYYYYMM  (gift milte hi badhta, withdraw / convert se NAHI ghat-ta)
// Agency:        agencies/{id}.monthlyStars / totalStars + starsMonth ("mYYYYMM")
// Naya mahina (IST) = naya key -> sab 0 se.
const IST_OFFSET = 5.5 * 60 * 60 * 1000;

export const monthEarnKey = (ts = Date.now()) => {
  const d = new Date(ts + IST_OFFSET);
  return `m${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
export const monthEarnField = () => `monthEarn.${monthEarnKey()}`;

export const walletMonthStars = (w) => {
  const v = w && w.monthEarn ? Number(w.monthEarn[monthEarnKey()]) : 0;
  return Number.isFinite(v) && v > 0 ? v : 0;
};

// Pichhle mahine ka bacha hua number kabhi na dikhe
export const agencyMonthStars = (a) => {
  if (!a || a.starsMonth !== monthEarnKey()) return 0;
  const v = Number(a.monthlyStars ?? a.totalStars);
  return Number.isFinite(v) && v > 0 ? v : 0;
};
