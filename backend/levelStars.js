// backend/levelStars.js
// LEVEL RULE (sirf 2 source):
//   1) Recharge ke stars   2) Admin ke diye stars
// Inhe kharch karne par hi totalSpent (aur level) badhta hai.
// Convert (TK se aaye), reward, game ke stars kharch karne par level NAHI badhta.
// wallets/{uid}.levelStars = abhi bache hue "level wale" stars.
// Mixed balance me pehle level wale stars kharch hote hain.

// Transaction ke andar, SAARE reads ke time call karo (writes se pehle).
// wallet me levelStars field ho to wahi; na ho (purana user) to purchaseHistory se ek baar nikalta hai.
async function readLevelStars(tx, walletRef, wData) {
  const d = wData || {};
  if (d.levelStars !== undefined && d.levelStars !== null) {
    // balance se zyada nahi (game me haare / nikale gaye stars level wale nahi rehte)
    return Math.max(0, Math.min(Number(d.levelStars) || 0, Number(d.stars) || 0));
  }
  const hs = await tx.get(walletRef.collection("purchaseHistory"));
  let total = 0;
  hs.forEach((h) => {
    const x = h.data() || {};
    const pid = String(x.paymentId || "");
    if (x.status !== "Completed" && x.status !== "Approved") return;
    if (pid.startsWith("REWARD_")) return;
    total += Number(x.stars) || 0;
  });
  const spent = Number(d.totalSpent) || 0;
  const stars = Number(d.stars) || 0;
  return Math.max(0, Math.min(total - spent, stars));
}

// WALLET TABLE (app/wallet.tsx getLevel / functions LEVEL_STEPS) - LEVEL_STEPS[i] = Level (i+1)
const LEVEL_STEPS = [10, 60, 100, 160, 200, 280, 360, 540, 670, 870, 1000, 1150, 1300, 1600, 1900, 2400, 2800, 3500, 4000, 8050, 12100, 19000, 25200, 29000, 31150, 42300, 54000, 67000, 79000, 83000, 92000, 100000, 123000, 131000, 157000, 188000, 199000, 220000, 239100, 250000, 285000, 325000, 349000, 380000, 410000, 470000, 499000, 575000, 640000, 799000];
function levelFromSpent(spent) {
  const n = Number(spent) || 0;
  let lv = 0;
  for (let i = 0; i < LEVEL_STEPS.length; i++) {
    if (n >= LEVEL_STEPS[i]) lv = i + 1; else break;
  }
  return lv;
}

// amount kharch hua -> wallet update fields
// wData (wallet ka purana data) diya ho to LEVEL bhi ISI write me badhta hai (TURANT level up,
// Cloud Function ke 2-10 sec wait ki zarurat nahi). Level kabhi ghatta nahi.
function spendFields(FieldValue, levelStars, amount, wData) {
  const use = Math.max(0, Math.min(amount, levelStars));
  const out = {
    stars: FieldValue.increment(-amount),
    totalSpent: FieldValue.increment(use),
    levelStars: Math.max(0, levelStars - use),
  };
  if (wData && use > 0) {
    const cur = Number(wData.level) || 0;
    const manual = Math.min(50, Math.max(0, Math.floor(Number(wData.manualLevel) || 0)));
    const next = Math.max(cur, manual, levelFromSpent((Number(wData.totalSpent) || 0) + use));
    if (next > cur) out.level = next;
  }
  return out;
}

module.exports = { readLevelStars, spendFields, levelFromSpent, LEVEL_STEPS };
