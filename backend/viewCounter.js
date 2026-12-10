// backend/viewCounter.js
// =====================================================================
// VIDEO VIEWS  ->  POST /videos/views   { ids: ["videoId", ...] }
//
// PEHLE: har phone har view par seedha all_videos/{id} update karta tha
//        => 1 view = 1 Firestore write (+ autoCreatorTick Cloud Function ka 1 run).
// AB:    phone views jama karke ~45 sec me ek baar bhejta hai, server sab users ke
//        views memory me jodta hai aur har FLUSH_MS me har video par SIRF EK write karta hai.
//        Popular video ke 500 views = 1 write (pehle 500).
//
// server.js me:  const views = require("./viewCounter")({ app, db, admin, verifyUser, generalLimiter });
//                shutdown me:  await views.flush();
// =====================================================================

const FLUSH_MS = 3 * 60 * 1000;           // har 3 min me Firestore me likho (BAJAT: har write par creatorTick function bhi chalta hai). Views phir bhi turant dikhte hain: profileApi memory wale views jodta hai
const DEDUPE_MS = 30 * 60 * 1000;         // same user + same video: 30 min me ek hi view
const MAX_IDS_PER_REQ = 60;
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

module.exports = function registerViewCounter({ app, db, admin, verifyUser, generalLimiter }) {
  const FieldValue = admin.firestore.FieldValue;
  let pending = new Map();                // videoId -> views
  const seen = new Map();                 // "uid|videoId" -> time
  let flushing = null;

  // purani dedupe entries saaf (memory na bhare)
  setInterval(() => {
    const now = Date.now();
    for (const [k, t] of seen) if (now - t > DEDUPE_MS) seen.delete(k);
  }, 10 * 60 * 1000).unref();

  async function flush() {
    if (flushing) return flushing;
    if (!pending.size) return;
    const batch = pending;
    pending = new Map();
    flushing = (async () => {
      const writer = db.bulkWriter();
      writer.onWriteError((err) => {
        // video delete ho gaya => chhod do; baaki errors 2 baar retry
        if (err.code === 5) return false;
        return err.failedAttempts < 2;
      });
      batch.forEach((n, id) => {
        writer
          .update(db.collection("all_videos").doc(id), {
            views: FieldValue.increment(n),
            engagementScore: FieldValue.increment(2 * n),
          })
          .catch(() => {});
      });
      try {
        await writer.close();
      } catch (e) {
        console.error("VIEWS FLUSH ERROR:", e && e.message);
      }
    })().finally(() => {
      flushing = null;
    });
    return flushing;
  }

  setInterval(() => { flush().catch(() => {}); }, FLUSH_MS).unref();

  // TURANT VIEWS: jo views abhi memory me hain (Firestore me likhe nahi gaye) wo bhi profile ki
  // videos list me jod kar dikhao (backend/profileApi.js) -> creator ko view turant dikhe, extra write nahi.
  global.__pendingViews = (id) => (pending.get(id) || 0);

  app.post("/videos/views", generalLimiter, verifyUser, (req, res) => {
    const uid = req.user.uid;
    const raw = req.body && req.body.ids;
    const ids = Array.isArray(raw) ? raw.slice(0, MAX_IDS_PER_REQ) : [];
    const now = Date.now();
    let accepted = 0;
    ids.forEach((id) => {
      if (typeof id !== "string" || !ID_RE.test(id)) return;
      const k = uid + "|" + id;
      const t = seen.get(k);
      if (t && now - t < DEDUPE_MS) return;
      seen.set(k, now);
      pending.set(id, (pending.get(id) || 0) + 1);
      accepted += 1;
    });
    if (seen.size > 200000) seen.clear();
    return res.json({ success: true, accepted });
  });

  return { flush };
};
