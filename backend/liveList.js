// backend/liveList.js
// =====================================================================
// LIVE LIST CACHE  ->  GET /live/list
//
// PEHLE: har phone Firestore `rooms` collection ko seedha sunta tha. Ek room ka
//        har write (heartbeat, viewerCount, gift star) har phone ke liye 1 read tha.
//        300-400 users x kai rooms x har minute ke writes = karodon reads.
// AB:    SERVER ek hi baar rooms sunta hai (sirf badlav par read lagta hai) aur list
//        memory me rakhta hai. Phone har ~15 sec me yahi list le leta hai.
//        Firestore reads ab users ki ginti par nahi, sirf room ke badlav par lagte hain.
//
// Server.js me bas 2 line:
//   const registerLiveList = require("./liveList");
//   registerLiveList(app, { admin, db });
// =====================================================================

const ONE_DAY = 24 * 60 * 60 * 1000;
const HB_TIMEOUT = 10 * 60 * 1000;      // host heartbeat 10 min se purana => live khatam
const REBUILD_MS = 3000;                 // payload max 3 sec purana
const RESUBSCRIBE_MS = 60 * 60 * 1000;   // `since` cutoff ko taaza rakhne ke liye har ghante
const PER_USER_PER_MIN = 60;             // ek user ek minute me max 30 baar

const ms = (v) => {
  if (!v) return 0;
  if (typeof v === "number") return v;
  if (typeof v.toMillis === "function") return v.toMillis();
  if (typeof v._seconds === "number") return v._seconds * 1000;
  if (typeof v.seconds === "number") return v.seconds * 1000;
  return 0;
};

// Sirf wahi fields jo list/cards ko chahiye (poora room doc nahi => payload chhota)
function trim(id, d) {
  const hostId = d.hostId || (d.seatsData && d.seatsData.seat_1 && d.seatsData.seat_1.userId) || null;
  const out = {
    id,
    hostId,
    status: d.status || null,
    roomType: d.roomType || "public",
    isFamily: !!(d.isFamily || d.familyId),
    type: d.type || "audio",
    roomLayout: d.roomLayout || "chat",
    title: d.title || null,
    roomName: d.roomName || null,
    hostName: d.hostName || d.host || null,
    hostImg: d.hostImg || null,
    profileImg: d.profileImg || null,
    roomCover: d.roomCover || null,
    cover: d.cover || null,
    banner: d.banner || null,
    roomImg: d.roomImg || null,
    viewerCount: Number(d.viewerCount) || 0,
    createdAt: ms(d.createdAt),
    hostHeartbeat: ms(d.hostHeartbeat),
    lastHeartbeat: ms(d.lastHeartbeat),
    // PK random match / PK sheet ab isi list se (phone se Firestore read nahi)
    pkBusy: !!(d.pk || d.pkInvite),
  };
  // sirf host ke stars (sort ke liye)
  if (hostId && d.seatStars && d.seatStars[hostId] != null) {
    out.seatStars = { [hostId]: Number(d.seatStars[hostId]) || 0 };
  }
  // sirf 9 seat, aur har seat ke 3 field
  const seats = {};
  const sd = d.seatsData || {};
  Object.keys(sd)
    .sort((a, b) => Number(a.split("_")[1]) - Number(b.split("_")[1]))
    .slice(0, 9)
    .forEach((k) => {
      const s = sd[k] || {};
      seats[k] = { userId: s.userId || null, userImg: s.userImg || null, isMuted: !!s.isMuted };
    });
  out.seatsData = seats;
  // VIDEO LIVE ke guest (host ke saath baithe log): sirf uid => true.
  // Isse For You / profile par guest ki DP par bhi LIVE dikhta hai aur tap se live khulta hai.
  const gs = d.guests || {};
  const gk = Object.keys(gs).filter((k) => gs[k]).slice(0, 12);
  if (gk.length) {
    out.guests = {};
    gk.forEach((k) => { out.guests[k] = true; });
  }
  return out;
}

function isAlive(r, now) {
  const st = r.status ? String(r.status).toLowerCase().trim() : "";
  if (st === "ended" || st === "inactive" || st === "closed") return false;
  const rt = String(r.roomType || "public").toLowerCase();
  if (rt !== "public" && rt !== "family" && !r.isFamily) return false;
  const hb = r.hostHeartbeat || r.lastHeartbeat;
  if (hb && now - hb > HB_TIMEOUT) return false;
  if (r.createdAt && now - r.createdAt > ONE_DAY) return false;
  return true;
}

module.exports = function registerLiveList(app, { admin, db }) {
  const Timestamp = admin.firestore.Timestamp;
  const maps = { num: new Map(), ts: new Map() };
  let unsubs = [];
  let ready = false;
  let payload = null;
  let payloadTest = null; // testers ke liye (chhupe test room bhi)
  let etagTest = "";
  const testers = () => new Set(
    (String(process.env.LIVEKIT_TESTERS || "") + "," + String(process.env.LIVEKIT_ROOMS || ""))
      .split(",").map((x) => x.trim()).filter(Boolean)
  );
  let etag = "";
  let builtAt = 0;
  let dirty = true;

  // ---------------------------------------------------------------
  // ROOMSTAT (BAJAT METER): har room doc ka badlav room ke HAR viewer ko poora doc bhejta hai
  // (1 read + poore doc ka download). Server pehle se rooms sun raha hai, isliye yahan bina kisi
  // extra read ke naap lete hain: kaunsa room kitni baar badla, doc kitna bada, kaunsa field
  // sabse zyada badla. Har 15 min Render Logs me "ROOMSTAT" likhta hai.
  // ---------------------------------------------------------------
  const stat = { since: Date.now(), rooms: new Map(), fields: new Map(), prev: new Map() };
  const noteChange = (id, d) => {
    let size = 0;
    try { size = JSON.stringify(d).length; } catch (_) {}
    const viewers = Math.max(1, Number(d.viewerCount) || 0);
    const r = stat.rooms.get(id) || { n: 0, size: 0, viewers: 0, estReads: 0, estBytes: 0, host: d.hostName || d.host || "" };
    r.n += 1;
    r.size = size;
    r.viewers = viewers;
    r.estReads += viewers;
    r.estBytes += viewers * size;
    stat.rooms.set(id, r);
    const old = stat.prev.get(id);
    if (old) {
      const keys = new Set([...Object.keys(old), ...Object.keys(d)]);
      keys.forEach((k) => {
        let a = "", b = "";
        try { a = JSON.stringify(old[k]); b = JSON.stringify(d[k]); } catch (_) {}
        if (a !== b) {
          const f = stat.fields.get(k) || { n: 0, estReads: 0 };
          f.n += 1;
          f.estReads += viewers;
          stat.fields.set(k, f);
        }
      });
    }
    stat.prev.set(id, d);
  };
  setInterval(() => {
    try {
      const mins = Math.max(1, Math.round((Date.now() - stat.since) / 60000));
      const rooms = Array.from(stat.rooms.entries()).sort((a, b) => b[1].estBytes - a[1].estBytes).slice(0, 8);
      const fields = Array.from(stat.fields.entries()).sort((a, b) => b[1].estReads - a[1].estReads).slice(0, 12);
      let totR = 0, totB = 0;
      stat.rooms.forEach((r) => { totR += r.estReads; totB += r.estBytes; });
      console.log(`ROOMSTAT last ${mins} min: room-doc reads ~${totR}, download ~${(totB / 1048576).toFixed(1)} MB`);
      rooms.forEach(([id, r]) => console.log(
        `ROOMSTAT room ${id.slice(0, 8)} (${String(r.host).slice(0, 14)}): updates=${r.n} docSize=${(r.size / 1024).toFixed(1)}KB viewers=${r.viewers} reads~${r.estReads} MB~${(r.estBytes / 1048576).toFixed(1)}`));
      console.log("ROOMSTAT fields (kaunsa badlav kitne reads): " + fields.map(([k, f]) => `${k}=${f.estReads}`).join(", "));
    } catch (_) {}
    stat.since = Date.now();
    stat.rooms.clear();
    stat.fields.clear();
    // prev rakho (agla diff sahi ho), sirf band rooms hatao
    if (stat.prev.size > 500) stat.prev.clear();
  }, 15 * 60 * 1000).unref();

  const apply = (key) => (snap) => {
    const m = maps[key];
    snap.docChanges().forEach((c) => {
      if (c.type === "removed") { m.delete(c.doc.id); stat.prev.delete(c.doc.id); }
      else {
        const d = c.doc.data();
        m.set(c.doc.id, trim(c.doc.id, d));
        if (key === "num" || !maps.num.has(c.doc.id)) { try { noteChange(c.doc.id, d); } catch (_) {} }
      }
    });
    ready = true;
    dirty = true;
  };

  function subscribe() {
    unsubs.forEach((u) => { try { u(); } catch (_) {} });
    unsubs = [];
    maps.num.clear();
    maps.ts.clear();
    const since = Date.now() - ONE_DAY;
    const fail = (key) => (err) => {
      console.error("liveList listener error (" + key + "):", err && err.code);
      setTimeout(subscribe, 10000); // 10 sec baad dobara
    };
    unsubs.push(
      db.collection("rooms").where("createdAt", ">", since).onSnapshot(apply("num"), fail("num")),
      db.collection("rooms").where("createdAt", ">", Timestamp.fromMillis(since)).onSnapshot(apply("ts"), fail("ts"))
    );
  }
  subscribe();
  setInterval(subscribe, RESUBSCRIBE_MS).unref();

  function build() {
    const now = Date.now();
    const all = new Map();
    maps.ts.forEach((v, k) => all.set(k, v));
    maps.num.forEach((v, k) => all.set(k, v));
    const rooms = [];
    const testRooms = [];
    // APNA SERVER TEST: LIVEKIT_ROOMS wale room sabse CHHUPE (purane app wale galti se na aayein).
    // Sirf TESTERS (LIVEKIT_TESTERS + khud test host) ki list me dikhte hain -> profile / All Live se ja sakte.
    const hidden = new Set(String(process.env.LIVEKIT_ROOMS || "").split(",").map((x) => x.trim()).filter(Boolean));
    all.forEach((r, k) => {
      if (!isAlive(r, now)) return;
      const host = String((r && (r.hostId || r.ownerId || r.userId)) || "");
      const isTest = hidden.has(String(k)) || (host && hidden.has(host));
      if (!isTest) rooms.push(r);
      testRooms.push(r);
    });
    const crypto_ = require("crypto");
    const roomsJson = JSON.stringify(rooms);
    // BANDWIDTH: list ka "fingerprint". Phone pichhla etag bheje aur list wahi ho -> poori list
    // (10-50 KB) ki jagah ~60 byte ka jawab. (Bill me sabse bada kharcha yahi list thi.)
    etag = crypto_.createHash("sha1").update(roomsJson).digest("base64").slice(0, 16);
    payload = '{"success":true,"t":' + now + ',"etag":"' + etag + '","rooms":' + roomsJson + "}";
    const testJson = JSON.stringify(testRooms);
    etagTest = "T" + crypto_.createHash("sha1").update(testJson).digest("base64").slice(0, 15);
    payloadTest = '{"success":true,"t":' + now + ',"etag":"' + etagTest + '","rooms":' + testJson + "}";
    builtAt = now;
    dirty = false;
  }

  // hafka verify: sirf token signature (network/Firestore call nahi). List private data nahi hai,
  // bas bahari scrapers ko rokne ke liye login-token maanga jata hai.
  const hits = new Map();
  setInterval(() => hits.clear(), 60 * 1000).unref();

  // CLOUDFLARE EDGE raasta (paas wala, tez TLS). List Cloudflare me cache NAHI hoti - hamesha taaza.
  app.get("/pub/live-list", (req, res) => {
    // ABHI BAND: naye APK me ye raasta purani list pakad leta tha (sab live gayab / band live dikhte).
    // 410 -> app apne aap purana (login wala) /live/list raasta leta hai, jo sahi chalta hai.
    // (Cloudflare wala raasta theek karke agle build me wapas chalu karenge.)
    res.set("Cache-Control", "no-store");
    res.set("Cloudflare-CDN-Cache-Control", "no-store");
    return res.status(410).json({ success: false, error: "Use /live/list" });
    // eslint-disable-next-line no-unreachable
    if (!ready) { res.set("Cache-Control", "no-store"); return res.status(503).json({ success: false, error: "Warming up" }); }
    if (dirty || !payload || Date.now() - builtAt > REBUILD_MS) {
      if (Date.now() - builtAt > REBUILD_MS || !payload) build();
    }
    // LIVE LIST HAMESHA TAAZA: Cloudflare ise yaad NAHI rakhta (band hua live turant hatna chahiye).
    // Raasta phir bhi Cloudflare (paas wala) - bas har baar server se taaza list.
    res.set("Cache-Control", "no-store");
    res.set("Cloudflare-CDN-Cache-Control", "no-store");
    return res.type("application/json").send(payload);
  });

  app.get("/live/list", async (req, res) => {
    try {
      const h = req.headers.authorization;
      if (!h || typeof h !== "string" || !h.startsWith("Bearer ")) {
        return res.status(401).json({ success: false, error: "Authentication required" });
      }
      const decoded = await admin.auth().verifyIdToken(h.slice(7).trim());
      const n = (hits.get(decoded.uid) || 0) + 1;
      hits.set(decoded.uid, n);
      if (n > PER_USER_PER_MIN) {
        return res.status(429).json({ success: false, error: "Too many requests" });
      }
      if (!ready) return res.status(503).json({ success: false, error: "Warming up" });
      if (dirty || !payload || Date.now() - builtAt > REBUILD_MS) {
        if (Date.now() - builtAt > REBUILD_MS || !payload) build();
      }
      res.set("Cache-Control", "private, max-age=5");
      const isTester = testers().has(decoded.uid);
      const myEtag = isTester ? etagTest : etag;
      // list badli nahi -> chhota jawab (phone apni purani list rakhta hai)
      const have = req.headers["x-list-etag"];
      if (have && typeof have === "string" && have === myEtag) {
        return res.type("application/json").send('{"success":true,"same":true,"etag":"' + myEtag + '"}');
      }
      res.type("application/json").send(isTester ? payloadTest : payload);
    } catch (err) {
      return res.status(401).json({ success: false, error: "Authentication failed" });
    }
  });
};
