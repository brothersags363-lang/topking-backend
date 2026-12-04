// EK BAAR CHALAO (deploy ke baad): is mahine (1 tarikh se ab tak) ke stars bhar do,
// taaki naya system mahine ke beech se shuru hone par bhi sahi ranking dikhaye.
//   cd backend
//   node seedMonthStars.js --dry   <- sirf dikhao, kuch nahi likhta
//   node seedMonthStars.js         <- likh do
// Hisaab (har user): is mahine ki "Gift Income" history (live + wallet gift) ka jod.
// Agar purane tareeke (receivedStars - mahine ka baseline) se zyada aaye to woh (video stars bhi aa jaate hain).
// Agency = uske members ka jod. Dobara chalane par bhi wahi result (set karta hai, jodta nahi).
const admin = require("firebase-admin");
admin.initializeApp({ credential: admin.credential.cert(require("./serviceAccountKey.json")) });
const db = admin.firestore();
const { monthKey, monthStartMs, IST_OFFSET } = require("./monthStars");
const DRY = process.argv.includes("--dry");

(async () => {
  const key = monthKey();
  const start = admin.firestore.Timestamp.fromMillis(monthStartMs());
  const d = new Date(Date.now() + IST_OFFSET);
  const oldKey = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; // app ka purana baseline id
  console.log("Month:", key, "from", start.toDate().toISOString(), DRY ? "(DRY RUN)" : "");

  const baseSnap = await db.collection("star_baseline").doc(oldKey).get();
  const base = baseSnap.exists ? baseSnap.data().base || {} : {};
  const baseVals = Object.values(base).map(Number);
  const floor = baseVals.length >= 50 ? Math.min(...baseVals) : 0;

  const seed = new Map(); // uid -> stars
  let last = null, wallets = 0;
  for (;;) {
    let q = db.collection("wallets").select("receivedStars", "earnings").orderBy(admin.firestore.FieldPath.documentId()).limit(300);
    if (last) q = q.startAfter(last);
    const s = await q.get();
    if (s.empty) break;
    await Promise.all(s.docs.map(async (w) => {
      wallets++;
      if (!(Number(w.get("earnings")) > 0) && !(Number(w.get("receivedStars")) > 0)) return;
      let hist = 0;
      try {
        const h = await w.ref.collection("giftHistory").where("createdAt", ">=", start).get();
        h.forEach((x) => { if (x.get("type") === "received") hist += Number(x.get("stars")) || 0; });
      } catch (e) { console.warn("history read fail", w.id, e.message); }
      const viaBase = base[w.id] !== undefined ? Math.max(0, (Number(w.get("receivedStars")) || 0) - Number(base[w.id])) : 0;
      const v = Math.max(hist, viaBase);
      if (v > 0) seed.set(w.id, Math.floor(v));
    }));
    last = s.docs[s.docs.length - 1];
  }
  console.log("Wallets checked:", wallets, "| users with stars this month:", seed.size, "| baseline floor:", floor);

  // agency = members ka jod
  const agSum = new Map();
  const mem = await db.collection("users").where("agencyId", ">", "").select("agencyId").get();
  mem.forEach((u) => {
    const ag = u.get("agencyId");
    const v = seed.get(u.id) || 0;
    if (ag && v) agSum.set(ag, (agSum.get(ag) || 0) + v);
  });

  const top = [...seed.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  console.log("Top users:", top);
  console.log("Top agencies:", [...agSum.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10));
  if (DRY) process.exit(0);

  let batch = db.batch(), n = 0;
  const flush = async () => { if (n % 400 === 0 && n) { await batch.commit(); batch = db.batch(); } };
  for (const [uid, v] of seed) {
    batch.update(db.collection("wallets").doc(uid), { [`monthEarn.${key}`]: v });
    n++; await flush();
  }
  const ags = await db.collection("agencies").get();
  for (const sn of ags.docs) {
    const v = agSum.get(sn.id) || 0;
    batch.update(sn.ref, { monthlyStars: v, totalStars: v, starsMonth: key, starsUpdatedAt: admin.firestore.FieldValue.serverTimestamp() });
    n++; await flush();
  }
  await batch.commit();
  await db.collection("meta").doc("starMonthSweep").set({ key, at: admin.firestore.FieldValue.serverTimestamp(), seeded: true });
  console.log("DONE. wallets:", seed.size, "agencies:", ags.size);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
