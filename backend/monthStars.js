// =====================================================
// MONTHLY STARS (TopKing Star + Agency) — har mahine 0 se
// -----------------------------------------------------
// Pehle ranking = receivedStars (wallet ka balance) - mahine ki shuruaat ka baseline.
// Withdraw / convert par receivedStars ghat-ta tha -> user / agency rank se NEECHE chala jaata tha.
// Ab gift milte hi alag counter badhta hai jo KABHI nahi ghat-ta (withdraw / convert se koi lena nahi):
//   wallets/{uid}.monthEarn.mYYYYMM   (IST mahina)  -> TopKing Star
//   agencies/{id}.mStars + starsMonth ("mYYYYMM") -> Agency ranking (alag field: purana app jo
//   totalStars / monthlyStars likhta hai usse takraav nahi)
// SHURUAAT: 1 January 2027 (IST). Usse pehle sab purane tareeke se (agency fields ko chhuna bhi nahi).
// Naya mahina = naya key -> apne aap 0 se. Agency ke liye pehle gift par / month sweep par reset.
// =====================================================
const IST_OFFSET = 5.5 * 60 * 60 * 1000;

// Naya system kab se (India time 1 Jan 2027 00:00)
const MONTHLY_START_MS = Date.UTC(2027, 0, 1) - IST_OFFSET;
const monthlyActive = (now = Date.now()) => now >= MONTHLY_START_MS;

function monthKey(ts = Date.now()) {
  const d = new Date(ts + IST_OFFSET);
  return `m${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
function monthStartMs(ts = Date.now()) {
  const d = new Date(ts + IST_OFFSET);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - IST_OFFSET;
}

// wallet write me MERGE karne wala hissa (tx.set(..., {merge:true}) ke saath)
function walletMonthPart(FieldValue, amount, key = monthKey()) {
  return { monthEarn: { [key]: FieldValue.increment(Math.max(0, Math.floor(Number(amount) || 0))) } };
}

// Agency: reads pehle (transaction rule). agencyIds -> snapshots
async function readAgencies(tx, db, agencyIds) {
  const ids = [...new Set((agencyIds || []).filter((x) => typeof x === "string" && x))];
  const snaps = await Promise.all(ids.map((id) => tx.get(db.collection("agencies").doc(id))));
  const map = new Map();
  ids.forEach((id, i) => map.set(id, snaps[i]));
  return map;
}

// Agency writes (reads ke BAAD). adds = Map(agencyId -> stars)
function writeAgencies(tx, FieldValue, agencySnaps, adds, key = monthKey()) {
  if (!monthlyActive()) return; // 1 Jan se pehle: agency par kuch nahi (purana tareeka chalta rahe)
  adds.forEach((amount, id) => {
    const sn = agencySnaps.get(id);
    if (!sn || !sn.exists || !(amount > 0)) return; // mit chuki agency par kuch nahi
    const d = sn.data() || {};
    if (d.starsMonth === key) {
      tx.update(sn.ref, { mStars: FieldValue.increment(amount), starsUpdatedAt: FieldValue.serverTimestamp() });
    } else {
      // naya mahina: pichhle mahine ka hata ke isi gift se shuru
      tx.update(sn.ref, {
        mStars: amount,
        starsMonth: key,
        lastMStars: d.starsMonth ? Number(d.mStars) || 0 : 0,
        lastStarsMonth: d.starsMonth || null,
        starsUpdatedAt: FieldValue.serverTimestamp(),
      });
    }
  });
}

// Mahina badalte hi saari agencies 0 (jinhe is mahine abhi tak gift nahi mila).
// Har ghante check, meta doc se sirf ek baar chalta hai.
function startMonthSweep(db, admin) {
  const FV = admin.firestore.FieldValue;
  const run = async () => {
    if (!monthlyActive()) return; // 1 Jan 2027 se pehle kuch nahi
    const key = monthKey();
    const metaRef = db.collection("meta").doc("starMonthSweep");
    try {
      const meta = await metaRef.get();
      if (meta.exists && meta.data().key === key) return;
      const snap = await db.collection("agencies").get();
      let batch = db.batch();
      let n = 0;
      for (const sn of snap.docs) {
        const d = sn.data() || {};
        if (d.starsMonth === key) continue;
        batch.update(sn.ref, {
          mStars: 0,
          starsMonth: key,
          lastMStars: d.starsMonth ? Number(d.mStars) || 0 : 0,
          lastStarsMonth: d.starsMonth || null,
          starsUpdatedAt: FV.serverTimestamp(),
        });
        if (++n % 400 === 0) { await batch.commit(); batch = db.batch(); }
      }
      if (n % 400) await batch.commit();
      await metaRef.set({ key, at: FV.serverTimestamp(), reset: n });
      console.log("STAR MONTH SWEEP", key, "agencies reset:", n);
    } catch (e) {
      console.error("STAR MONTH SWEEP ERROR:", e.message || e);
    }
  };
  setTimeout(run, 20 * 1000);
  setInterval(run, 60 * 60 * 1000);
}

module.exports = { MONTHLY_START_MS, monthlyActive, monthKey, monthStartMs, walletMonthPart, readAgencies, writeAgencies, startMonthSweep, IST_OFFSET };
