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
  if (!monthlyActive()) {
    // 1 Jan se pehle (purana tareeka): gift milte hi agency ke totalStars / monthlyStars TURANT badhao.
    // Pehle ye sirf tab badalta tha jab owner apna agency page kholta -> Top Agency / BD / Admin me
    // kai din purana number dikhta tha. Koi extra read nahi (agency doc upar hi padh liya hai).
    // Withdraw / convert ka ghatna roz raat repairLegacyAgencyStars sahi kar deta hai.
    adds.forEach((amount, id) => {
      const sn = agencySnaps.get(id);
      if (!sn || !sn.exists || !(amount > 0)) return;
      tx.update(sn.ref, { totalStars: FieldValue.increment(amount), monthlyStars: FieldValue.increment(amount) });
    });
    return;
  }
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


// =====================================================
// ONE-TIME REPAIR (4 Dec 2026): pehle wale version ne galti se December me hi agencies ke
// totalStars / monthlyStars 0 kar diye the (aur gift par chhota number) -> agency ranking upar-neeche.
// Ye unhe PURANE tareeke se wapas bharta hai: agency ke saare members ke wallet receivedStars ka jod
// (bilkul wahi jo app pehle karta tha). Galat fields (starsMonth / lastMonthStars ...) hata deta hai.
// 8 Dec 2026: ab ROZ ek baar (India ki tarikh, meta/agencyStarsRepairDaily) - gift par number turant
// badhta hai, ye bas withdraw / TK convert ka ghatna sahi karta hai. 1 Jan 2027 se band (naya mStars).
// =====================================================
function istDay(ts = Date.now()) {
  return new Date(ts + IST_OFFSET).toISOString().slice(0, 10);
}
async function repairLegacyAgencyStars(db, admin) {
  const FV = admin.firestore.FieldValue;
  const metaRef = db.collection("meta").doc("agencyStarsRepairDaily");
  try {
    if (monthlyActive()) return; // January aa gaya -> zarurat nahi
    const day = istDay();
    const meta = await metaRef.get();
    if (meta.exists && meta.data().day === day) return; // aaj ho chuka
    const [agSnap, memSnap] = await Promise.all([
      db.collection("agencies").get(),
      db.collection("users").where("agencyId", ">", "").select("agencyId").get(),
    ]);
    const memberOf = new Map();
    memSnap.docs.forEach((d) => { const a = d.get("agencyId"); if (a) memberOf.set(d.id, a); });
    const uids = [...memberOf.keys()];
    const sum = new Map();
    for (let i = 0; i < uids.length; i += 300) {
      const snaps = await db.getAll(...uids.slice(i, i + 300).map((u) => db.collection("wallets").doc(u)), { fieldMask: ["receivedStars"] });
      snaps.forEach((sn) => {
        if (!sn.exists) return;
        const a = memberOf.get(sn.id);
        sum.set(a, (sum.get(a) || 0) + (Number(sn.get("receivedStars")) || 0));
      });
    }
    let batch = db.batch();
    let n = 0;
    for (const sn of agSnap.docs) {
      const total = sum.get(sn.id) || 0;
      batch.update(sn.ref, {
        totalStars: total,
        monthlyStars: total,
        starsMonth: FV.delete(),
        lastMonthStars: FV.delete(),
        lastStarsMonth: FV.delete(),
        starsUpdatedAt: FV.delete(),
      });
      if (++n % 400 === 0) { await batch.commit(); batch = db.batch(); }
    }
    if (n % 400) await batch.commit();
    await db.collection("meta").doc("starMonthSweep").delete().catch(() => {});
    await metaRef.set({ at: FV.serverTimestamp(), agencies: n, day });
    console.log("AGENCY STARS REPAIRED (old way):", n);
  } catch (e) {
    console.error("AGENCY STARS REPAIR ERROR:", e.message || e);
  }
}

module.exports = { repairLegacyAgencyStars, MONTHLY_START_MS, monthlyActive, monthKey, monthStartMs, walletMonthPart, readAgencies, writeAgencies, startMonthSweep, IST_OFFSET };
