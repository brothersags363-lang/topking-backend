// MONTHLY STARS (app side) — backend/monthStars.js jaisa hi.
// SHURUAAT: 1 January 2027 (India time). Usse PEHLE sab bilkul purane tareeke se chalta hai.
// 1 Jan se:
//   TopKing Star:  wallets/{uid}.monthEarn.mYYYYMM  (gift milte hi badhta, withdraw / convert se NAHI ghat-ta)
//   Agency:        agencies/{id}.mStars + starsMonth ("mYYYYMM")  (server likhta hai)
//   Naya mahina (IST) = naya key -> sab 0 se.
const IST_OFFSET = 5.5 * 60 * 60 * 1000;
export const MONTHLY_START_MS = Date.UTC(2027, 0, 1) - IST_OFFSET;
export const monthlyActive = (now = Date.now()) => now >= MONTHLY_START_MS;

export const monthEarnKey = (ts = Date.now()) => {
  const d = new Date(ts + IST_OFFSET);
  return `m${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
export const monthEarnField = () => `monthEarn.${monthEarnKey()}`;

export const walletMonthStars = (w) => {
  const v = w && w.monthEarn ? Number(w.monthEarn[monthEarnKey()]) : 0;
  return Number.isFinite(v) && v > 0 ? v : 0;
};

// Agency ke is mahine ke stars. 1 Jan se pehle: purana number (totalStars / monthlyStars).
// 1 Jan se: server wala mStars (pichhle mahine ka bacha number kabhi nahi)
export const agencyMonthStars = (a, legacyField = 'totalStars') => {
  if (!a) return 0;
  if (!monthlyActive()) {
    const v = Number(a[legacyField] ?? a.totalStars);
    return Number.isFinite(v) && v > 0 ? v : 0;
  }
  if (a.starsMonth !== monthEarnKey()) return 0;
  const v = Number(a.mStars);
  return Number.isFinite(v) && v > 0 ? v : 0;
};
