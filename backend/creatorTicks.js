// =====================================================
// CREATOR TICKS (Render server) — rule tickEngine.js me (Cloud Function wala hi; har video ka apna 1 mahina):
//   5 active videos x 300+ views     -> White tick
//   phir ALAG 5 videos x 3000+ views     -> Grey V
//   tick wali video delete / block       -> wo tick hat jata hai
//
// Routes:
//   POST /creator/tick-check   -> app (Creator Verification page / video delete ke baad) bulata hai
//   POST /creator/claim-white  -> purane app versions ke liye (same kaam)
//   POST /creator/claim-grey   -> purane app versions ke liye (same kaam)
// Sweep: har 6 ghante (Cloud Function miss ho jaye to bhi tick sahi rahe). Band: AUTO_TICK_SWEEP=0
//
// server.js me hook pehle jaisa:  require("./creatorTicks")({ app, db, admin, verifyUser, generalLimiter });
// =====================================================
const { WHITE_VIEWS, NEEDED, inWindow, createTickEngine } = require("./tickEngine");

module.exports = function creatorTicks({ app, db, admin, verifyUser, generalLimiter }) {
  const engine = createTickEngine({
    db,
    FV: admin.firestore.FieldValue,
    TS: admin.firestore.Timestamp,
  });

  // same user baar-baar dabaye -> 5 sec me ek hi asli check
  const recent = new Map();
  const COOLDOWN_MS = 5 * 1000;

  const handler = async (req, res) => {
    try {
      const uid = req.user.uid;
      const last = recent.get(uid);
      if (last && Date.now() - last < COOLDOWN_MS) return res.json({ success: true, skipped: true });
      recent.set(uid, Date.now());
      if (recent.size > 50000) recent.clear();

      const r = await engine.evaluate(uid, { reason: "app" });
      if (!r) return res.status(404).json({ success: false, error: "User not found" });
      return res.json({
        success: true,
        changed: r.changed,
        month: r.month,
        white: r.white ? r.white.videoIds : null,
        grey: r.grey ? r.grey.videoIds : null,
        events: r.events.map((e) => ({ type: e.type, tier: e.tier })),
      });
    } catch (e) {
      console.error("TICK CHECK ERROR:", e);
      return res.status(500).json({ success: false, error: "Server error" });
    }
  };

  app.post("/creator/tick-check", generalLimiter, verifyUser, handler);
  app.post("/creator/claim-white", generalLimiter, verifyUser, handler);
  app.post("/creator/claim-grey", generalLimiter, verifyUser, handler);

  // ---------------------------------------------------------------
  // SWEEP (6 ghante me ek baar, Firestore me last-run mark -> server restart par dobara nahi)
  //  a) apne 1 mahine ke andar wali 300+ views videos -> jinke 5+ hain unko evaluate
  //  b) jinke paas auto tick hai -> evaluate (locked video delete hui ho to tick hat jaye)
  // ---------------------------------------------------------------
  let sweeping = false;
  async function sweep() {
    if (sweeping) return;
    sweeping = true;
    try {
      const markRef = db.collection("appCache").doc("tickSweep");
      const mark = await markRef.get().catch(() => null);
      const lastAt = mark && mark.exists ? Number(mark.get("at") || 0) : 0;
      if (Date.now() - lastAt < 6 * 60 * 60 * 1000 - 60 * 1000) return;
      await markRef.set({ at: Date.now() }).catch(() => {});

      const per = new Map();
      const snap = await db
        .collection("all_videos")
        .where("views", ">=", WHITE_VIEWS)
        .select("userId", "createdAt")
        .get();
      snap.forEach((d) => {
        const uid = d.get("userId");
        if (!uid || !inWindow(d.get("createdAt"))) return;
        per.set(uid, (per.get(uid) || 0) + 1);
      });
      const todo = new Set();
      for (const [uid, n] of per) if (n >= NEEDED) todo.add(uid);

      const autoUsers = await db.collection("users").where("verifiedBy", "==", "auto").select().get();
      autoUsers.forEach((d) => todo.add(d.id));

      let changed = 0;
      for (const uid of todo) {
        try {
          const r = await engine.evaluate(uid, { reason: "sweep" });
          if (r && r.changed) changed += 1;
        } catch (e) {
          console.error("AUTO TICK USER ERROR:", uid, e && e.message);
        }
      }
      if (changed) console.log(`AUTO TICK SWEEP: ${changed}/${todo.size} users changed`);
    } catch (e) {
      console.error("AUTO TICK SWEEP ERROR:", e && e.message);
    } finally {
      sweeping = false;
    }
  }

  if (process.env.AUTO_TICK_SWEEP !== "0") {
    setTimeout(sweep, 90 * 1000);
    setInterval(sweep, 6 * 60 * 60 * 1000);
  }

  return { evaluate: engine.evaluate };
};
