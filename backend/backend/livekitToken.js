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
//   LIVEKIT_ALL         (baad me) "1" = saare Audio Room LiveKit par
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
    try {
      const r = await db.collection("rooms").doc(roomId).get();
      const hostId = r.exists ? String((r.data() || {}).hostId || roomId) : String(roomId);
      // official host wala auto-test sirf LIVEKIT_OFFICIAL=1 par (official ka live public hai -> asli users aa jaate the)
      use = String(process.env.LIVEKIT_OFFICIAL || "") === "1" ? await isOfficial(hostId) : false;
    } catch (_) {
      use = false;
    }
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
      // galti ho to Agora par chalo (live kabhi na ruke)
      return res.json({ success: true, use: false });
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
