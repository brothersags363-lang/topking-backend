// backend/livekitToken.js
// =====================================================================
// APNA LIVE SERVER (LiveKit, DigitalOcean Bangalore)  ->  POST /live/lk-token
//
// Agora ka bill kam karne ke liye Audio Room dheere-dheere apne server par.
// Abhi TEST: sirf un rooms me jinka HOST official hai (users.isOfficial === true).
// Baaki sab rooms pehle jaise Agora par. Ek room ke SAB log ek hi server par
// (decision room ke host se hota hai, user se nahi).
//
// Render env:
//   LIVEKIT_URL         wss://live.topkingapp.com
//   LIVEKIT_API_KEY     APItk...
//   LIVEKIT_API_SECRET  ...
//   LIVEKIT_ENABLED     "0" = turant sab wapas Agora par (kill switch). Khaali / "1" = chalu
//   LIVEKIT_ROOMS       (optional) comma se room id jo zabardasti LiveKit par chalein
//   LIVEKIT_ALL         "1" = saare Audio Room apne server par (naya app 2.5.10 zyada logon tak
//                       pahunch jaaye tab lagao). Khaali / "0" = sirf LIVEKIT_ROOMS / official test
//
// Koi naya npm package nahi: token (JWT HS256) node ke crypto se banta hai.
// =====================================================================
const crypto = require("crypto");

const b64url = (buf) =>
  Buffer.from(buf).toString("base64").replace(/=+$/g, "").replace(/\+/g, "-").replace(/\//g, "_");

// LiveKit access token (JWT HS256)
function lkToken({ key, secret, identity, name, room, canPublish, ttlSec }) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "HS256", typ: "JWT" };
  const payload = {
    iss: key,
    sub: identity,
    nbf: now - 10,
    exp: now + ttlSec,
    name: name || identity,
    video: {
      room,
      roomJoin: true,
      canPublish: !!canPublish,
      canSubscribe: true,
      canPublishData: true,
    },
  };
  const data = b64url(JSON.stringify(header)) + "." + b64url(JSON.stringify(payload));
  const sig = b64url(crypto.createHmac("sha256", secret).update(data).digest());
  return data + "." + sig;
}

// Agora wala hi numeric uid (server.js /token aur app ka uidToNum ke saath 100% same)
function numUid(uid) {
  const h = crypto.createHash("sha256").update(String(uid)).digest();
  return Math.max(1, h.readUInt32BE(0) & 0x7fffffff);
}

module.exports = function registerLivekitToken(app, { db, verifyUser, generalLimiter }) {
  // "live.topkingapp.com" likha ho to bhi "wss://live.topkingapp.com" bana do (warna phone: "Invalid URL")
  const URL = (() => {
    let u = String(process.env.LIVEKIT_URL || "").trim().replace(/^["']|["']$/g, "").replace(/\/+$/, "");
    if (u && !/^wss?:\/\//i.test(u)) u = "wss://" + u.replace(/^https?:\/\//i, "");
    return u;
  })();
  const KEY = String(process.env.LIVEKIT_API_KEY || "").trim();
  const SECRET = String(process.env.LIVEKIT_API_SECRET || "").trim();
  const ready = () => !!(URL && KEY && SECRET) && String(process.env.LIVEKIT_ENABLED || "1") !== "0";
  const forced = new Set(
    String(process.env.LIVEKIT_ROOMS || "").split(",").map((s) => s.trim()).filter(Boolean)
  );
  const all = String(process.env.LIVEKIT_ALL || "") === "1";

  // room -> { use, at }. 5 min cache: ek room ka faisla beech me nahi badalta (sab ek server par)
  const decide = new Map();
  const officialCache = new Map(); // hostId -> { v, at }

  async function isOfficial(hostId) {
    const c = officialCache.get(hostId);
    if (c && Date.now() - c.at < 10 * 60 * 1000) return c.v;
    let v = false;
    try {
      const s = await db.collection("users").doc(hostId).get();
      v = s.exists && (s.data() || {}).isOfficial === true;
    } catch (_) {}
    officialCache.set(hostId, { v, at: Date.now() });
    if (officialCache.size > 5000) officialCache.clear();
    return v;
  }

  async function roomUsesLivekit(roomId) {
    if (!ready()) return false;
    if (all || forced.has(roomId)) return true;
    const c = decide.get(roomId);
    if (c && Date.now() - c.at < 5 * 60 * 1000) return c.use;
    let use = false;
    let hostId = "";
    try {
      const r = await db.collection("rooms").doc(roomId).get();
      const d = r.exists ? r.data() || {} : {};
      hostId = String(d.hostId || d.ownerId || d.userId || (d.seatsData && d.seatsData.seat_1 && d.seatsData.seat_1.userId) || roomId);
      // LIVEKIT_ROOMS me HOST ka user id bhi chalega (room id alag ho tab bhi)
      if (forced.has(hostId)) {
        console.log(`LK DECIDE room=${roomId} host=${hostId} use=true (LIVEKIT_ROOMS)`);
        decide.set(roomId, { use: true, at: Date.now() });
        return true;
      }
      // official host wala auto-test sirf LIVEKIT_OFFICIAL=1 par (official ka live public hai -> asli users aa jaate the)
      use = String(process.env.LIVEKIT_OFFICIAL || "") === "1" ? await isOfficial(hostId) : false;
    } catch (_) {
      use = false;
    }
    if (forced.size) console.log(`LK DECIDE room=${roomId} host=${hostId || "-"} use=${use}`);
    decide.set(roomId, { use, at: Date.now() });
    if (decide.size > 5000) decide.clear();
    return use;
  }

  // body: { roomId } -> { success, use:false } (Agora chalao) | { success, use:true, url, token, uid }
  app.post("/live/lk-token", generalLimiter, verifyUser, async (req, res) => {
    try {
      const uid = req.user && req.user.uid;
      const roomId = String((req.body && req.body.roomId) || "");
      if (!uid || !/^[A-Za-z0-9_-]{3,128}$/.test(roomId)) {
        return res.status(400).json({ success: false, error: "Bad room" });
      }
      const use = await roomUsesLivekit(roomId);
      if (!use) return res.json({ success: true, use: false });
      const n = numUid(uid);
      const token = lkToken({
        key: KEY,
        secret: SECRET,
        identity: String(n),
        name: uid,
        room: roomId,
        canPublish: true, // seat milne par mic; Agora token bhi PUBLISHER hi deta tha
        ttlSec: 6 * 60 * 60, // 6 ghante (LiveKit judne ke baad khud naya kar deta hai)
      });
      console.log(`LK JOIN room=${roomId} user=${uid}`);
      return res.json({ success: true, use: true, url: URL, token, uid: n });
    } catch (e) {
      console.error("LK TOKEN ERROR:", e && e.message);
      // sab rooms apne server par hon to galti par "use:false" (Agora) nahi -> phone dobara poochhega
      // (warna ek room ke kuch log Agora, kuch LiveKit par -> ek doosre ko sun nahi paate)
      if (ready() && all) return res.status(503).json({ success: false, error: "retry" });
      return res.json({ success: true, use: false });
    }
  });

  // ---------------- MUSIC (apne server par) ----------------
  // App -> yahan (host / seat wala hi) -> DigitalOcean music bot (MUSIC_KEY ke saath).
  // body: { roomId, action: play|pause|resume|seek|volume|stop|state, url?, pos?, volume? }
  const MUSIC_API = String(process.env.MUSIC_API || "").trim().replace(/\/+$/, "");
  const MUSIC_KEY = String(process.env.MUSIC_KEY || "").trim();
  const ACTIONS = new Set(["play", "pause", "resume", "seek", "volume", "stop", "state"]);
  const seatCache = new Map(); // roomId -> { ids:Set, at }
  async function canControl(roomId, uid) {
    const c = seatCache.get(roomId);
    let ids = c && Date.now() - c.at < 5000 ? c.ids : null;
    if (!ids) {
      ids = new Set();
      try {
        const r = await db.collection("rooms").doc(roomId).get();
        const d = r.exists ? r.data() || {} : {};
        if (d.hostId) ids.add(String(d.hostId));
        Object.values(d.seatsData || {}).forEach((st) => { if (st && st.userId) ids.add(String(st.userId)); });
      } catch (_) {}
      seatCache.set(roomId, { ids, at: Date.now() });
      if (seatCache.size > 3000) seatCache.clear();
    }
    return ids.has(String(uid)) || String(roomId) === String(uid);
  }

  app.post("/live/music", generalLimiter, verifyUser, async (req, res) => {
    try {
      const uid = req.user && req.user.uid;
      const b = req.body || {};
      const roomId = String(b.roomId || "");
      const action = String(b.action || "");
      if (!MUSIC_API || !MUSIC_KEY) return res.status(503).json({ success: false, error: "Music off" });
      if (!/^[A-Za-z0-9_-]{3,128}$/.test(roomId) || !ACTIONS.has(action)) {
        return res.status(400).json({ success: false, error: "Bad request" });
      }
      if (action !== "state" && !(await canControl(roomId, uid))) {
        return res.status(403).json({ success: false, error: "Only host / seat can play music" });
      }
      const payload = { room: roomId };
      if (action === "play") {
        const url = String(b.url || "");
        const base = String(process.env.R2_PUBLIC_URL || "").replace(/\/+$/, "");
        // sirf apne R2 ke music/ wale gaane (koi bahar ka link nahi)
        const okUrl = url.startsWith("https://") && ((base && url.startsWith(base + "/music/")) || /\/music\/[A-Za-z0-9-]+\.(mp3|m4a|aac|wav|ogg)$/.test(url));
        if (!okUrl) return res.status(400).json({ success: false, error: "Bad song" });
        payload.url = url;
        payload.pos = Number(b.pos) || 0;
        if (b.volume != null) payload.volume = Number(b.volume);
      }
      if (action === "seek") payload.pos = Number(b.pos) || 0;
      if (action === "volume") payload.volume = Number(b.volume);
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 15000);
      const r = await fetch(MUSIC_API + "/" + action, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-music-key": MUSIC_KEY },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      }).finally(() => clearTimeout(t));
      const j = await r.json().catch(() => ({}));
      return res.status(r.ok ? 200 : 502).json({ success: r.ok, ...j });
    } catch (e) {
      console.error("MUSIC ERROR:", e && e.message);
      return res.status(502).json({ success: false, error: "Music server error" });
    }
  });

  // phone par LiveKit fail hua -> wajah Render logs me
  app.post("/live/lk-error", generalLimiter, verifyUser, (req, res) => {
    try {
      const msg = String((req.body && req.body.msg) || "").slice(0, 300);
      const roomId = String((req.body && req.body.roomId) || "").slice(0, 64);
      console.log(`LK FAIL room=${roomId} user=${req.user && req.user.uid} msg=${msg}`);
    } catch (_) {}
    return res.json({ success: true });
  });

  console.log(`LIVEKIT: ${ready() ? "ready" : "off"} url=${URL || "-"} all=${all} forced=${forced.size}`);
};

module.exports.lkToken = lkToken;
module.exports.numUid = numUid;
