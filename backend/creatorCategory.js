// =====================================================
// CREATOR CATEGORY VERIFICATION (Tiki jaisa)
//
// 1) User (sirf WHITE tick ya usse upar) category chunta hai -> /creator/category-apply
//      users/{uid}: creatorCategory, categoryStatus = "pending", categoryVerified = false
//      categoryRequests/{uid}: admin panel ke liye request
// 2) Admin (adminCategory screen) user ke videos dekh kar:
//      Approve -> categoryVerified = true (+ chahe to Blue tick)  -> profile par "🛡 Comedy"
//      Reject  -> categoryStatus = "rejected" (+ wajah)
// Sab likhna sirf server se (client categoryVerified / tick khud set nahi kar sakta).
//
// server.js me hook:  require("./creatorCategory")({ app, db, admin, verifyUser, generalLimiter, requireAdminDoc, isValidUid });
// =====================================================
const CATEGORY_KEYS = [
  "fashion", "lifestyle", "lipsync", "magic", "editing", "handwork", "dance", "music", "comedy",
  "shortfilm", "knowledge", "inspiration", "food", "culture", "sports", "beauty", "gaming", "pets", "travel",
];
const CHANGE_GAP_MS = 24 * 60 * 60 * 1000; // category 24 ghante me ek hi baar badal sakte ho

module.exports = function creatorCategory({ app, db, admin, verifyUser, generalLimiter, requireAdminDoc, isValidUid }) {
  const FV = admin.firestore.FieldValue;
  const tsMs = (t) => (t && t.toMillis ? t.toMillis() : Number(t) || 0);

  // USER: category chuno + Save
  app.post("/creator/category-apply", generalLimiter, verifyUser, async (req, res) => {
    try {
      const uid = req.user.uid;
      const category = String((req.body && req.body.category) || "");
      if (!CATEGORY_KEYS.includes(category)) {
        return res.status(400).json({ success: false, error: "Category chuno" });
      }
      const userRef = db.collection("users").doc(uid);
      const snap = await userRef.get();
      if (!snap.exists) return res.status(404).json({ success: false, error: "User not found" });
      const u = snap.data() || {};
      if (u.banned === true) return res.status(403).json({ success: false, error: "Account blocked" });

      // WHITE tick (ya grey / blue) ke bina nahi
      if (u.verified !== true) {
        return res.status(403).json({
          success: false,
          code: "TICK_REQUIRED",
          error: "Pehle White tick lo, phir category verification kar sakte ho",
        });
      }
      if (u.creatorCategory === category && (u.categoryStatus === "pending" || u.categoryVerified === true)) {
        return res.json({ success: true, unchanged: true, status: u.categoryStatus || "pending" });
      }
      const last = Number(u.categoryAppliedAt || 0);
      if (last && Date.now() - last < CHANGE_GAP_MS) {
        return res.status(429).json({ success: false, error: "Category 24 ghante me ek hi baar badal sakte ho" });
      }

      const vSnap = await db.collection("all_videos").where("userId", "==", uid).select("views").limit(500).get();
      let views = 0;
      vSnap.forEach((d) => { views += Number(d.get("views") || 0); });

      const now = Date.now();
      const batch = db.batch();
      batch.set(
        userRef,
        {
          creatorCategory: category,
          categoryStatus: "pending",
          categoryVerified: false, // nayi category -> phir se review
          categoryAppliedAt: now,
          categoryNote: FV.delete(),
        },
        { merge: true }
      );
      batch.set(db.collection("categoryRequests").doc(uid), {
        uid,
        username: u.username || "",
        name: u.name || "",
        profileImg: u.profileImg || "",
        verifiedColor: u.verifiedColor || "white",
        category,
        prevCategory: u.creatorCategory || "",
        videoCount: vSnap.size,
        totalViews: views,
        status: "pending",
        createdAt: FV.serverTimestamp(),
        appliedAt: now,
      });
      await batch.commit();
      return res.json({ success: true, status: "pending" });
    } catch (e) {
      console.error("CATEGORY APPLY ERROR:", e);
      return res.status(500).json({ success: false, error: "Server error" });
    }
  });

  // ADMIN: pending (ya kisi status ki) requests + har user ke latest videos
  // body: { status?: "pending"|"approved"|"rejected" }
  app.post("/admin/category-requests", generalLimiter, verifyUser, requireAdminDoc, async (req, res) => {
    try {
      const status = ["pending", "approved", "rejected"].includes(req.body && req.body.status) ? req.body.status : "pending";
      const snap = await db.collection("categoryRequests").where("status", "==", status).limit(100).get();
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => Number(b.appliedAt || 0) - Number(a.appliedAt || 0));

      // har user ke 9 naye videos (thumbnail + views) - admin content dekh sake
      await Promise.all(
        list.map(async (r) => {
          try {
            const vs = await db
              .collection("all_videos")
              .where("userId", "==", r.uid)
              .select("thumbnail", "thumbnailUrl", "views", "createdAt", "caption", "videoUrl", "video")
              .limit(60)
              .get();
            const vids = vs.docs
              .map((v) => {
                const x = v.data() || {};
                return {
                  id: v.id,
                  thumbnail: x.thumbnail || x.thumbnailUrl || "",
                  videoUrl: x.videoUrl || x.video || "",
                  views: Number(x.views || 0),
                  caption: String(x.caption || "").slice(0, 80),
                  at: tsMs(x.createdAt),
                };
              })
              .sort((a, b) => b.at - a.at);
            r.videos = vids.slice(0, 9);
          } catch (e) {
            r.videos = [];
          }
          r.createdAt = tsMs(r.createdAt) || Number(r.appliedAt || 0);
          r.decidedAt = tsMs(r.decidedAt);
        })
      );
      return res.json({ success: true, requests: list });
    } catch (e) {
      console.error("ADMIN CATEGORY LIST ERROR:", e);
      return res.status(500).json({ success: false, error: "Server error" });
    }
  });

  // ADMIN: approve / reject
  // body: { uid, approve: true|false, giveBlue?: true|false (default true), note? }
  app.post("/admin/category-decide", generalLimiter, verifyUser, requireAdminDoc, async (req, res) => {
    try {
      const uid = String((req.body && req.body.uid) || "");
      const approve = !!(req.body && req.body.approve === true);
      const giveBlue = !(req.body && req.body.giveBlue === false);
      const note = String((req.body && req.body.note) || "").slice(0, 200);
      if (!isValidUid(uid)) return res.status(400).json({ success: false, error: "Invalid user" });

      const userRef = db.collection("users").doc(uid);
      const reqRef = db.collection("categoryRequests").doc(uid);
      const [uSnap, rSnap] = await Promise.all([userRef.get(), reqRef.get()]);
      if (!uSnap.exists) return res.status(404).json({ success: false, error: "User not found" });
      if (!rSnap.exists) return res.status(404).json({ success: false, error: "Request nahi mili" });
      const r = rSnap.data() || {};
      const u = uSnap.data() || {};
      if (u.creatorCategory !== r.category) {
        return res.status(409).json({ success: false, error: "User ne beech me category badal di, list refresh karo" });
      }

      const batch = db.batch();
      if (approve) {
        const upd = {
          categoryVerified: true,
          categoryStatus: "approved",
          categoryVerifiedAt: Date.now(),
          categoryVerifiedBy: req.user.uid,
          categoryNote: FV.delete(),
        };
        if (giveBlue) {
          upd.verified = true;
          upd.verifiedColor = "blue"; // Creator (Blue) tick
        }
        batch.set(userRef, upd, { merge: true });
      } else {
        batch.set(
          userRef,
          { categoryVerified: false, categoryStatus: "rejected", categoryNote: note || "Content category se match nahi karta" },
          { merge: true }
        );
      }
      batch.set(
        reqRef,
        { status: approve ? "approved" : "rejected", note, giveBlue: approve && giveBlue, decidedBy: req.user.uid, decidedAt: FV.serverTimestamp() },
        { merge: true }
      );
      await batch.commit();
      console.log(`CATEGORY ${approve ? "APPROVE" : "REJECT"}: admin=${req.user.uid} user=${uid} cat=${r.category} blue=${approve && giveBlue}`);
      return res.json({ success: true });
    } catch (e) {
      console.error("ADMIN CATEGORY DECIDE ERROR:", e);
      return res.status(500).json({ success: false, error: "Server error" });
    }
  });
};
