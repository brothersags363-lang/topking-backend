// =====================================================================
// backfillTopReceivers.js — "Rising Star" (maine kisko star diye) ka PURANA hisaab
//
// Server pehle sirf lene wale ke profile me likhta tha kisne diya (topGifters).
// Ye script saare users ke topGifters ko ulta karke har dene wale ke profile me
// topReceivers bhar deti hai. Total wahi hota hai jo topGifters me hai, isliye
// 2 baar chalane par bhi galat (double) nahi hota.
//
// PEHLE naya server (liveGift.js + payments.js) Render par deploy karo, PHIR ye chalao:
//   cd backend
//   node backfillTopReceivers.js --dry   <- sirf ginti
//   node backfillTopReceivers.js         <- asli
// =====================================================================
const admin = require("firebase-admin");

const DRY = process.argv.includes("--dry");

(async () => {
  admin.initializeApp({ credential: admin.credential.cert(require("./serviceAccountKey.json")) });
  const db = admin.firestore();

  // giver -> { receiverUid: {uid, username, name, profileImg, stars} }
  const byGiver = new Map();
  let users = 0;
  let pairs = 0;
  let last = null;

  for (;;) {
    let q = db.collection("users").orderBy(admin.firestore.FieldPath.documentId()).limit(300);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    if (snap.empty) break;
    snap.forEach((d) => {
      users++;
      const u = d.data() || {};
      const tg = u.topGifters;
      if (!tg || typeof tg !== "object") return;
      Object.entries(tg).forEach(([gUid, g]) => {
        const giver = (g && g.uid) || gUid;
        const stars = Number(g && g.stars) || 0;
        if (!giver || giver === d.id || stars <= 0) return;
        if (!byGiver.has(giver)) byGiver.set(giver, {});
        byGiver.get(giver)[d.id] = {
          uid: d.id,
          username: u.username || "",
          name: u.name || u.username || "User",
          profileImg: u.profileImg || u.photoURL || u.photo || "",
          stars,
        };
        pairs++;
      });
    });
    last = snap.docs[snap.docs.length - 1];
    console.log(`users padhe: ${users}`);
  }

  console.log(`\ndene wale: ${byGiver.size}, jode (dene->lene): ${pairs}`);
  if (DRY) { console.log("--dry: kuch nahi likha"); process.exit(0); }

  let written = 0;
  let skipped = 0;
  const givers = [...byGiver.entries()];
  for (let i = 0; i < givers.length; i += 50) {
    const part = givers.slice(i, i + 50);
    await Promise.all(
      part.map(async ([giver, map]) => {
        const upd = {};
        Object.entries(map).forEach(([rid, v]) => { upd[`topReceivers.${rid}`] = v; });
        try {
          await db.collection("users").doc(giver).update(upd);
          written++;
        } catch (e) {
          skipped++; // dene wale ka users doc hi nahi (account delete)
        }
      })
    );
    console.log(`likhe: ${written}/${givers.length}`);
  }
  console.log(`\n===== KHATAM ===== likhe: ${written}, skip (account nahi): ${skipped}`);
  process.exit(0);
})().catch((e) => {
  console.error("Script fail:", e);
  process.exit(1);
});
