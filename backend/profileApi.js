// =====================================================
// PROFILE + LIVE ROOM - server se TEZ (Instagram / TikTok jaisa)
//
// PROBLEM: phone ki Firestore queries (all_videos where userId, follows count, users doc,
// rooms doc) kuch phones par bahut slow / atak jaati thin -> profile 10-20 sec, kabhi data hi
// nahi, sirf 5-18 videos, live me "Entering Live Room..." par atakna.
// (Search ke saath bhi yahi tha - server par le gaye to turant chalne laga.)
//
// AB: server (Admin SDK, Google ke paas) ek hi jawab me sab bhej deta hai. App pehle server
// se maangta hai, aur 2.5 sec me jawab na aaye to purana phone wala tareeka bhi saath chalta hai.
//
// server.js me:
//   require("./profileApi")({ app, db, admin, verifyUser, generalLimiter });
//
// POST /profile/videos { uid, cursor?, size? } -> { videos, pins?, cursor, done }
// POST /profile/totals { uid }                 -> { count, likes, views }
// POST /profile/bundle { uid }                 -> { user, wallet, rank, followers, following,
//                                                   likedCount, isFollowing, isFollowBack, blocked }
// POST /live/room { roomId }                   -> { exists, room }
// POST /live/rooms { ids }                     -> { rooms }  (all-live ke dikhte cards)
// =====================================================
module.exports = function profileApi({ app, db, admin, verifyUser, generalLimiter }) {
  const AF = admin && admin.firestore && admin.firestore.AggregateField;
  const okId = (v) => typeof v === "string" && v.length > 0 && v.length <= 128 && !v.includes("/");

  // Firestore Timestamp -> { __ts: millis } (JSON me bhej sakein; app wapas Timestamp jaisa bana leta hai).
  const plain = (v, depth = 0) => {
    if (v == null || depth > 6) return v;
    if (typeof v !== "object") return v;
    if (typeof v.toMillis === "function") return { __ts: v.toMillis() };
    if (typeof v.latitude === "number" && typeof v.longitude === "number" && Object.keys(v).length <= 2) {
      return { latitude: v.latitude, longitude: v.longitude };
    }
    if (typeof v.path === "string" && typeof v.id === "string" && v.firestore) return v.path; // DocumentReference
    if (Array.isArray(v)) return v.map((x) => plain(x, depth + 1));
    const out = {};
    for (const k of Object.keys(v)) out[k] = plain(v[k], depth + 1);
    return out;
  };
  const msOf = (x) => (x && typeof x === "object" && x.__ts != null ? Number(x.__ts) : Number(x) || 0);
  // views me wo bhi jodo jo server ki memory me hain (abhi Firestore me nahi likhe) -> views turant
  const withPending = (v) => {
    try {
      const n = typeof global.__pendingViews === "function" ? global.__pendingViews(v.id) : 0;
      if (n > 0) v.views = (Number(v.views) || 0) + n;
    } catch (e) {}
    return v;
  };
  const vid = (d) => withPending({ id: d.id, ...plain(d.data() || {}) });

  // Doosre user ka private data kabhi nahi bhejte
  const PRIVATE = new Set([
    "email", "phone", "phoneNumber", "birthday", "dob", "fcmToken", "fcmTokens", "pushToken",
    "expoPushToken", "deviceId", "deviceIds", "deviceHash", "ip", "lastIp", "password",
    "payout", "upi", "upiId", "bank", "bankAccount", "ifsc", "aadhaar", "pan", "kyc",
  ]);
  const publicUser = (data, own) => {
    const x = plain(data || {});
    if (own) return x;
    for (const k of Object.keys(x)) if (PRIVATE.has(k)) delete x[k];
    return x;
  };

  // chhota memory cache (same profile baar-baar = 0 reads)
  const mk = () => new Map();
  const totalsCache = mk();
  const countCache = mk();
  const roomCache = mk();
  const firstPageCache = mk(); // BAJAT: ek creator ki pehli videos 30 sec tak sab viewers ke liye ek hi baar padhi
  const userCache = mk();      // BAJAT: users + wallets doc 20 sec (feed me ek creator ko bahut log dekhte hain)
  const get = (m, k, ttl) => {
    const h = m.get(k);
    return h && Date.now() - h.at < ttl ? h.v : undefined;
  };
  const put = (m, k, v) => {
    m.set(k, { at: Date.now(), v });
    if (m.size > 2000) m.delete(m.keys().next().value);
  };

  const count = (q) => q.count().get().then((s) => Number(s.data().count || 0)).catch(() => null);

  // ---------------- videos ----------------
  // Do hisse: (o) createdAt wale newest pehle, phir (r) purani videos jinme createdAt nahi
  // (wo orderBy query me aati hi nahi -> pehle "sirf 9 / 18 video" dikhte the).
  const col = () => db.collection("all_videos");

  async function pinsOf(uid) {
    const out = new Map();
    await Promise.all([
      (async () => {
        try {
          const u = await db.collection("users").doc(uid).get();
          const ids = (u.exists && Array.isArray(u.data().pinnedVideoIds) ? u.data().pinnedVideoIds : [])
            .slice(0, 10).map(String).filter(okId);
          if (!ids.length) return;
          const snaps = await db.getAll(...ids.map((id) => col().doc(id)));
          snaps.forEach((d) => {
            if (d.exists) {
              const v = vid(d);
              if (v.pinned && v.userId === uid) out.set(v.id, v);
            }
          });
        } catch (e) {}
      })(),
      (async () => {
        try {
          const s = await col().where("userId", "==", uid).where("pinned", "==", true).limit(10).get();
          s.docs.forEach((d) => { if (!out.has(d.id)) out.set(d.id, vid(d)); });
        } catch (e) {}
      })(),
    ]);
    return Array.from(out.values())
      .filter((v) => v.status !== "blocked" && v.hidden !== true)
      .sort((a, b) => msOf(b.pinnedAt) - msOf(a.pinnedAt))
      .slice(0, 3);
  }

  async function videoPage(uid, cursor, size) {
    let phase = cursor && cursor.p === "r" ? "r" : "o";
    let after = cursor && okId(cursor.a) ? cursor.a : null;
    let noOrder = !!(cursor && cursor.n);
    const out = [];

    if (phase === "o") {
      let q = noOrder ? col().where("userId", "==", uid) : col().where("userId", "==", uid).orderBy("createdAt", "desc");
      if (after) {
        const a = await col().doc(after).get();
        if (a.exists) q = q.startAfter(a);
        else after = null;
      }
      let snap;
      try {
        snap = await q.limit(size).get();
      } catch (e) {
        const msg = String((e && e.message) || "");
        if (!(e && e.code === 9) && msg.indexOf("FAILED_PRECONDITION") < 0) throw e;
        noOrder = true; // index nahi -> doc id ke order me (app sort kar leta hai)
        snap = await col().where("userId", "==", uid).limit(size).get();
      }
      snap.docs.forEach((d) => out.push(vid(d)));
      const last = snap.docs.length ? snap.docs[snap.docs.length - 1].id : null;
      if (snap.docs.length >= size) return { videos: out, cursor: { p: "o", a: last, n: noOrder ? 1 : 0 }, done: false };
      if (noOrder) return { videos: out, cursor: null, done: true };
      // ordered khatam -> kya createdAt ke bina wali videos bhi hain?
      const [total, withTs] = await Promise.all([
        count(col().where("userId", "==", uid)),
        count(col().where("userId", "==", uid).orderBy("createdAt", "desc")),
      ]);
      if (total == null || withTs == null || total <= withTs) return { videos: out, cursor: null, done: true };
      phase = "r";
      after = null;
    }

    // r: bina orderBy (doc id ke order me) - saari; app pehle se aayi wali hata deta hai (id se)
    let q = col().where("userId", "==", uid);
    if (after) q = q.orderBy("__name__").startAfter(after);
    const snap = await q.limit(60).get();
    snap.docs.forEach((d) => {
      const v = vid(d);
      if (v.createdAt == null) out.push(v); // createdAt wali pehle hi aa chuki
    });
    const last = snap.docs.length ? snap.docs[snap.docs.length - 1].id : null;
    if (snap.docs.length >= 60) return { videos: out, cursor: { p: "r", a: last }, done: false };
    return { videos: out, cursor: null, done: true };
  }

  app.post("/profile/videos", generalLimiter, verifyUser, async (req, res) => {
    try {
      const uid = String((req.body && req.body.uid) || "");
      if (!okId(uid)) return res.status(400).json({ success: false, error: "Bad uid" });
      const size = Math.max(6, Math.min(60, Number(req.body.size) || 30));
      const cursor = req.body.cursor && typeof req.body.cursor === "object" ? req.body.cursor : null;
      const own = req.user && req.user.uid === uid; // apni profile hamesha taaza (naya upload turant dikhe)
      const ck = uid + ":" + size;
      if (!cursor && !own) {
        const hit = get(firstPageCache, ck, 30 * 1000);
        if (hit) return res.json(hit);
      }
      const [page, pins] = await Promise.all([
        videoPage(uid, cursor, size),
        cursor ? Promise.resolve(null) : pinsOf(uid),
      ]);
      const out = { success: true, ...page, pins: pins || undefined };
      if (!cursor && !own) put(firstPageCache, ck, out);
      return res.json(out);
    } catch (e) {
      console.error("PROFILE VIDEOS ERROR:", e && e.message);
      return res.status(500).json({ success: false, error: "Videos failed" });
    }
  });

  async function totalsOf(uid) {
    const hit = get(totalsCache, uid, 30 * 1000);
    if (hit) return hit;
    const q = col().where("userId", "==", uid);
    const [c, sums] = await Promise.all([
      count(q),
      AF
        ? q.aggregate({ likes: AF.sum("likes"), views: AF.sum("views") }).get().then((s) => s.data()).catch(() => null)
        : Promise.resolve(null),
    ]);
    const v = {
      count: c,
      likes: sums ? Number(sums.likes || 0) : null,
      views: sums ? Number(sums.views || 0) : null,
    };
    if (c != null) put(totalsCache, uid, v);
    return v;
  }

  app.post("/profile/totals", generalLimiter, verifyUser, async (req, res) => {
    try {
      const uid = String((req.body && req.body.uid) || "");
      if (!okId(uid)) return res.status(400).json({ success: false, error: "Bad uid" });
      if (req.body.force) totalsCache.delete(uid);
      return res.json({ success: true, ...(await totalsOf(uid)) });
    } catch (e) {
      console.error("PROFILE TOTALS ERROR:", e && e.message);
      return res.status(500).json({ success: false, error: "Totals failed" });
    }
  });

  // ---------------- header (naam, DP, level, followers, follow button) ----------------
  app.post("/profile/bundle", generalLimiter, verifyUser, async (req, res) => {
    try {
      const uid = String((req.body && req.body.uid) || "");
      const me = req.user && req.user.uid;
      if (!okId(uid)) return res.status(400).json({ success: false, error: "Bad uid" });
      const own = me === uid;
      const users = db.collection("users");
      const follows = db.collection("follows");

      const cnt = async (key, q) => {
        const hit = get(countCache, key, 20 * 1000);
        if (hit !== undefined) return hit;
        const v = await count(q);
        if (v != null) put(countCache, key, v);
        return v;
      };

      // doc snapshot jaisa chhota object, 20 sec cache
      const cachedDoc = async (key, fn) => {
        const hit = get(userCache, key, 20 * 1000);
        if (hit) return hit;
        const d = await fn();
        const v = { exists: !!d.exists, data: () => (d.exists ? d.data() : undefined) };
        put(userCache, key, v);
        return v;
      };

      const [uSnap, wSnap, f1, f2, bl1, bl2, followers, following, likedCount] = await Promise.all([
        own ? users.doc(uid).get() : cachedDoc("u:" + uid, () => users.doc(uid).get()),
        own
          ? db.collection("wallets").doc(uid).get().catch(() => null)
          : cachedDoc("w:" + uid, () => db.collection("wallets").doc(uid).get()).catch(() => null),
        me && !own ? follows.doc(`${me}_${uid}`).get().catch(() => null) : null,
        me && !own ? follows.doc(`${uid}_${me}`).get().catch(() => null) : null,
        me && !own ? db.collection("blockedUsers").doc(`${me}_${uid}`).get().catch(() => null) : null,
        me && !own ? db.collection("blockedUsers").doc(`${uid}_${me}`).get().catch(() => null) : null,
        cnt("fr:" + uid, follows.where("followingId", "==", uid)),
        cnt("fg:" + uid, follows.where("followerId", "==", uid)),
        cnt("lk:" + uid, db.collection("userLikes").doc(uid).collection("likedVideos")),
      ]);

      if (!uSnap.exists) return res.json({ success: true, exists: false });

      const w = wSnap && wSnap.exists ? wSnap.data() || {} : null;
      const received = w ? Number(w.receivedStars || 0) : 0;
      const rank = await cnt("rk:" + received, db.collection("wallets").where("receivedStars", ">", received));

      return res.json({
        success: true,
        exists: true,
        user: publicUser(uSnap.data(), own),
        wallet: w ? { totalSpent: Number(w.totalSpent || 0), level: Number(w.level || 0), receivedStars: received } : null,
        rank: rank == null ? null : rank + 1,
        followers,
        following,
        likedCount,
        isFollowing: !!(f1 && f1.exists),
        isFollowBack: !!(f2 && f2.exists),
        blocked: !!((bl1 && bl1.exists) || (bl2 && bl2.exists)),
      });
    } catch (e) {
      console.error("PROFILE BUNDLE ERROR:", e && e.message);
      return res.status(500).json({ success: false, error: "Profile failed" });
    }
  });

  // ---------------- live list: screen par dikh rahe rooms pehle se (tap = turant) ----------------
  // POST /live/rooms { ids: [..max 12] } -> { rooms: { id: room|null } }   (1 request, getAll)
  app.post("/live/rooms", generalLimiter, verifyUser, async (req, res) => {
    try {
      const ids = Array.from(new Set((Array.isArray(req.body && req.body.ids) ? req.body.ids : [])
        .map(String).filter(okId))).slice(0, 12);
      const rooms = {};
      const need = [];
      ids.forEach((id) => {
        const hit = get(roomCache, id, 1500);
        if (hit) rooms[id] = hit.room;
        else need.push(id);
      });
      if (need.length) {
        const snaps = await db.getAll(...need.map((id) => db.collection("rooms").doc(id)));
        snaps.forEach((s) => {
          const v = s.exists ? { exists: true, room: plain(s.data()) } : { exists: false, room: null };
          put(roomCache, s.id, v);
          rooms[s.id] = v.room;
        });
      }
      return res.json({ success: true, rooms });
    } catch (e) {
      console.error("LIVE ROOMS READ ERROR:", e && e.message);
      return res.status(500).json({ success: false, error: "Rooms failed" });
    }
  });

  // ---------------- APP CONFIG: zabardasti update (Firebase 0) ----------------
  // Render env: MIN_VERSION_CODE (isse purana -> app band, sirf Update), LATEST_VERSION_CODE (chhota popup)
  app.get("/app/config", (req, res) => {
    res.set("Cache-Control", "public, max-age=300");
    return res.json({
      success: true,
      minVersionCode: Number(process.env.MIN_VERSION_CODE || 0) || 0,
      latestVersionCode: Number(process.env.LATEST_VERSION_CODE || 0) || 0,
    });
  });

  // ---------------- READMETER (bajat jaanch): ~20% phones apne Firestore reads ginkar bhejte hain ----------------
  // POST /debug/reads { counts: { "route | kind collection": n } }  -> har 15 min Logs me top list. Firebase 0.
  const meter = new Map();
  const meterUsers = new Set();
  const meterByVer = new Map(); // versionCode -> reads ("old" = version na bhejne wale purane app)
  let meterSince = Date.now();
  app.post("/debug/reads", generalLimiter, verifyUser, (req, res) => {
    try {
      const c = req.body && req.body.counts;
      if (c && typeof c === "object") {
        let i = 0;
        for (const k of Object.keys(c)) {
          if (++i > 200) break;
          const n = Number(c[k]);
          if (!Number.isFinite(n) || n <= 0 || n > 1e6) continue;
          const key = String(k).slice(0, 90);
          meter.set(key, (meter.get(key) || 0) + n);
          const ver = Number(req.body.v) > 0 ? String(Number(req.body.v)) : "old";
          meterByVer.set(ver, (meterByVer.get(ver) || 0) + n);
        }
        if (req.user && req.user.uid) meterUsers.add(req.user.uid);
        if (meter.size > 3000) meter.clear();
      }
    } catch (e) {}
    return res.json({ success: true });
  });
  setInterval(() => {
    try {
      if (!meter.size) return;
      const mins = Math.max(1, Math.round((Date.now() - meterSince) / 60000));
      const rows = Array.from(meter.entries()).sort((a, b) => b[1] - a[1]);
      let tot = 0;
      rows.forEach((r) => { tot += r[1]; });
      console.log(`READMETER last ${mins} min: ${meterUsers.size} phones (~20% users), reads=${tot} (sab users ~${tot * 5})`);
      // collection ke hisaab se kul
      const byColl = new Map();
      rows.forEach(([k, n]) => { const c = k.split(" | ")[1] || k; byColl.set(c, (byColl.get(c) || 0) + n); });
      console.log("READMETER by collection: " + Array.from(byColl.entries()).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, n]) => `${k}=${n}`).join(", "));
      rows.slice(0, 25).forEach(([k, n]) => console.log(`READMETER ${n}  ${k}`));
      console.log("READMETER by version: " + Array.from(meterByVer.entries()).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}=${n}`).join(", "));
    } catch (e) {}
    meter.clear();
    meterUsers.clear();
    meterByVer.clear();
    meterSince = Date.now();
  }, 15 * 60 * 1000).unref();

  // ---------------- LIVE START: purana chat / audience server saaf kare (phone par 10-30 sec lagta tha) ----------------
  // POST /live/prepare { roomId } -> sirf room ka host. 4 sec me jawab, safai peeche chalti rehti hai.
  const preparing = new Map();
  app.post("/live/prepare", generalLimiter, verifyUser, async (req, res) => {
    const uid = req.user && req.user.uid;
    const roomId = String((req.body && req.body.roomId) || "");
    if (!okId(roomId) || !uid) return res.status(400).json({ success: false, error: "Bad room" });
    try {
      if (roomId !== uid) {
        const r = await db.collection("rooms").doc(roomId).get();
        if (r.exists && (r.data() || {}).hostId !== uid) return res.status(403).json({ success: false, error: "Not host" });
      }
      let job = preparing.get(roomId);
      if (!job) {
        const ref = db.collection("rooms").doc(roomId);
        job = Promise.all([
          db.recursiveDelete(ref.collection("chats")),
          db.recursiveDelete(ref.collection("audience")),
        ]).catch((e) => console.error("LIVE PREPARE ERROR:", e && e.message))
          .finally(() => preparing.delete(roomId));
        preparing.set(roomId, job);
      }
      const done = await Promise.race([job.then(() => true), new Promise((r) => setTimeout(() => r(false), 4000))]);
      return res.json({ success: true, done });
    } catch (e) {
      console.error("LIVE PREPARE ERROR:", e && e.message);
      return res.status(500).json({ success: false, error: "Prepare failed" });
    }
  });

  // ---------------- live room (entry turant) ----------------
  // ---------------- FOR YOU: pehla page (app khulte hi) ----------------
  // Phone pehle Firestore (America) se page + har video wale user ki jaanch ek ke baad ek karta tha ->
  // slow net par 10-25 sec kaali screen. Ab server ek jawab me: newest 30 (allowed) + kaun author verified.
  // Sab users ke liye same -> 30 sec cache (1000 log app kholein to bhi ~31 reads / 30 sec).
  const feedCache = mk();
  const faceOk = (u) => !!u && (u.faceVerified === true || u.faceStatus === "submitted" || u.faceStatus === "approved");
  async function feedFirst() {
    const hit = get(feedCache, "first", 30000);
    if (hit) return hit;
    const snap = await db.collection("all_videos").orderBy("createdAt", "desc").orderBy("__name__", "desc").limit(30).get();
    const now = Date.now();
    const videos = [];
    snap.docs.forEach((d) => {
      const v = d.data() || {};
      if (v.status === "blocked" || v.hidden === true || v.forYouRemoved === true) return;
      if (Number(v.feedAfter) > now) return;
      videos.push({ id: d.id, ...plain(v) });
    });
    const uids = Array.from(new Set(videos.map((v) => v.userId).filter(okId)));
    const authors = {};
    if (uids.length) {
      const us = await db.getAll(...uids.map((u) => db.collection("users").doc(u)));
      // FREEZE (bahut warning): fyFreezeUntil tak is user ki koi video For You me nahi
      us.forEach((u) => { const d = u.exists ? u.data() : null; authors[u.id] = !!d && (faceOk(d) || d.verified === true) && !(Number(d.fyFreezeUntil) > now) && !d.deletePending; });
    }
    const v = { videos, authors, full: snap.docs.length >= 30 };
    put(feedCache, "first", v);
    return v;
  }
  app.post("/feed/first", generalLimiter, async (req, res) => {
    try {
      return res.json({ success: true, ...(await feedFirst()) });
    } catch (e) {
      console.error("FEED FIRST ERROR:", e && e.message);
      return res.status(500).json({ success: false, error: "Feed failed" });
    }
  });
  // CLOUDFLARE EDGE: api.topkingapp.com/pub/* ko Cloudflare India / Saudi ke paas 30 sec yaad rakhta hai
  // (Cache Rule "topking public"). Sab users ke liye same -> login nahi chahiye.
  app.get("/pub/feed-first", async (req, res) => {
    try {
      const v = await feedFirst();
      // Cloudflare ne 4-30 sec ki jagah bahut der tak purani copy di (live list me pakda gaya) ->
      // abhi Cloudflare me cache NAHI. Raasta Cloudflare (paas wala) hi; server khud 30 sec yaad rakhta hai.
      res.set("Cache-Control", "no-store");
      res.set("Cloudflare-CDN-Cache-Control", "no-store");
      return res.json({ success: true, ...v });
    } catch (e) {
      console.error("PUB FEED ERROR:", e && e.message);
      res.set("Cache-Control", "no-store");
      return res.status(500).json({ success: false, error: "Feed failed" });
    }
  });

  // ---------------- TICKS / VERIFY (bina login bhi): GET /pub/ticks?ids=a,b,c (max 30) ----------------
  // Guest (logout) ke paas users/{uid} padhne ki ijazat nahi -> pehle publicProfiles copy se dekhta tha,
  // jo khaali ho to sabki video dikh jaati thi aur tick galat. Ab server seedha asli users record se:
  //   { u: { ok, v, c, f } }  ok = For You me dikh sakta (face/admin tick + freeze nahi)
  //                           v = admin tick, c = white | yellow (Grey V) | blue, f = face verified
  // 10 min yaad (har uid ka 10 min me max 1 read). Login wale bhi tick ke liye use karte hain.
  const tickCache = new Map(); // uid -> { at, v }
  const TICK_TTL = 10 * 60 * 1000;
  async function ticksFor(ids) {
    const now = Date.now();
    const out = {};
    const need = [];
    ids.forEach((u) => {
      const c = tickCache.get(u);
      if (c && now - c.at < TICK_TTL) out[u] = c.v;
      else need.push(u);
    });
    if (need.length) {
      const us = await db.getAll(...need.map((u) => db.collection("users").doc(u)));
      us.forEach((snap) => {
        const d = snap.exists ? snap.data() || {} : null;
        const color = d && d.verifiedColor === "yellow" ? "yellow" : d && d.verifiedColor === "blue" ? "blue" : "white";
        const v = d
          ? {
              ok: (faceOk(d) || d.verified === true) && !(Number(d.fyFreezeUntil) > now) && !d.deletePending, // delete maangi = video nahi
              v: d.verified === true,
              c: color,
              f: faceOk(d),
              // taaza DP: purani DP ki file mit gayi ho (copy wale link toote) to app yahan se le
              p: typeof d.profileImg === "string" ? d.profileImg : "",
            }
          : { ok: false, v: false, c: "white", f: false, p: "" };
        tickCache.set(snap.id, { at: now, v });
        out[snap.id] = v;
      });
      if (tickCache.size > 20000) tickCache.clear();
    }
    return out;
  }
  app.get("/pub/ticks", async (req, res) => {
    res.set("Cache-Control", "no-store");
    res.set("Cloudflare-CDN-Cache-Control", "no-store");
    try {
      const ids = Array.from(new Set(String(req.query.ids || "").split(",").map((x) => x.trim()).filter(okId))).slice(0, 30);
      if (!ids.length) return res.json({ success: true, u: {} });
      return res.json({ success: true, u: await ticksFor(ids) });
    } catch (e) {
      console.error("PUB TICKS ERROR:", e && e.message);
      return res.status(500).json({ success: false });
    }
  });

  // ---------------- LIVE JOIN (ek call me sab): room + apni profile + wallet + "pehle aaya tha?" + upar ke viewers
  // Pehle phone 4 alag Firestore reads ek ke baad ek karta tha (America, slow net par 5-20 sec) ->
  // entry, viewers ki photos, naam sab late. Ab server (paas, tez) ek jawab me deta hai.
  // Reads phone wale jitne hi (room 1.5s cache, viewers 6s cache per room).
  const audCache = mk();
  app.post("/live/join-info", generalLimiter, verifyUser, async (req, res) => {
    try {
      const uid = req.user.uid;
      const roomId = String((req.body && req.body.roomId) || "");
      if (!okId(roomId)) return res.status(400).json({ success: false, error: "Bad room" });
      const roomRef = db.collection("rooms").doc(roomId);
      const roomP = (async () => {
        const hit = get(roomCache, roomId, 1500);
        if (hit) return hit;
        const s = await roomRef.get();
        const v = s.exists ? { exists: true, room: plain(s.data()) } : { exists: false, room: null };
        put(roomCache, roomId, v);
        return v;
      })();
      const audP = (async () => {
        const hit = get(audCache, roomId, 6000);
        if (hit) return hit;
        const q = await roomRef.collection("audience").orderBy("joinedAt", "desc").limit(12).get();
        const list = q.docs.map((d) => ({ uid: d.id, ...plain(d.data()) }));
        put(audCache, roomId, list);
        return list;
      })().catch(() => []);
      // lite: sirf room + upar ke viewers (Video Live / Chat Room ko apni profile ki zaroorat nahi)
      if (req.body && req.body.lite) {
        const [r0, aud0] = await Promise.all([roomP, audP]);
        return res.json({ success: true, exists: r0.exists, room: r0.room, aud: aud0 });
      }
      const [r, uS, wS, meAud, aud] = await Promise.all([
        roomP,
        db.collection("users").doc(uid).get(),
        db.collection("wallets").doc(uid).get().catch(() => null),
        roomRef.collection("audience").doc(uid).get().catch(() => null),
        audP,
      ]);
      return res.json({
        success: true,
        exists: r.exists,
        room: r.room,
        user: uS.exists ? plain(uS.data()) : {},   // sirf APNA doc (khud ka data)
        wallet: wS && wS.exists ? plain(wS.data()) : {},
        audExists: !!(meAud && meAud.exists),
        aud,
      });
    } catch (e) {
      console.error("LIVE JOIN INFO ERROR:", e && e.message);
      return res.status(500).json({ success: false, error: "Join info failed" });
    }
  });

  app.post("/live/room", generalLimiter, verifyUser, async (req, res) => {
    try {
      const roomId = String((req.body && req.body.roomId) || "");
      if (!okId(roomId)) return res.status(400).json({ success: false, error: "Bad room" });
      const hit = get(roomCache, roomId, 1500); // ek saath bahut log ghusein to 1 read
      if (hit) return res.json({ success: true, ...hit });
      const s = await db.collection("rooms").doc(roomId).get();
      const v = s.exists ? { exists: true, room: plain(s.data()) } : { exists: false, room: null };
      put(roomCache, roomId, v);
      return res.json({ success: true, ...v });
    } catch (e) {
      console.error("LIVE ROOM READ ERROR:", e && e.message);
      return res.status(500).json({ success: false, error: "Room failed" });
    }
  });
};
