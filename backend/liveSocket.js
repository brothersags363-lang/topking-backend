// backend/liveSocket.js
// =====================================================================
// LIVE REALTIME (likes + viewer count)  ->  Socket.IO, path "/rt"
//
// PEHLE: har like (batch) room doc me likes:increment likhta tha. Room doc ko HAR viewer sunta hai,
//        isliye 1 write = (room me jitne log) reads. 300 viewers aur 50 log like dabate => har sec hazaron reads.
//        viewerCount bhi isi doc me tha.
// AB:    like / viewer count seedha socket se doosre phones tak jata hai (Firestore chhua hi nahi).
//        Server memory me ginta hai aur har 15 sec me ek hi write karta hai:
//            rooms/{id}.likes += (pending), rooms/{id}.viewerCount = (count)
//        => 1 write / 15 sec / room, chahe 10 log ho ya 10,000.
//
// Gift / stars ka paisa yahan nahi aata (wo /live/gift server transaction me hai).
//
// FX (turant dikhne wale effects): "fx" event -> { kind: gift | join, d, also? }
//   Server sirf baaki phones tak RELAY karta hai (Firestore nahi chhuta), senderId server khud lagata hai.
//   Gift ka paisa / seatStars / pk.score pehle jaise Firestore + /live/gift se hi pakke hote hain;
//   fx sirf dikhane ko TURANT banata hai (Firestore room doc par bheed ho to 5-8 sec lagte the).
//   also = PK opponent room -> PK score dono taraf turant.
//   join { fx: true } = sirf fx sunne ke liye (party rooms): viewer ginti / EK ID = EK LIVE par asar nahi.
// Socket na chale to app purane Firestore raste par wapas chali jati hai (fallback), kuch toota nahi.
//
// server.js me (server = app.listen(...) ke BAAD):
//   try { require("./liveSocket")({ server, admin, db }); } catch (e) { console.error(e.message); }
// Install:  npm i socket.io
// =====================================================================

const ROOM_ID_RE = /^[A-Za-z0-9_-]{1,200}$/;
// BUDGET: har room doc write room ke HAR viewer ko 1 read padta hai (100 viewers = 100 reads).
// Likes/viewers screen par socket se turant aate hain, Firestore me sirf hisaab -> 15s se 60s.
const FLUSH_MS = 60 * 1000;       // Firestore write itne gap par
const VIEWERS_MS = 3 * 1000;      // viewer count broadcast itne gap par (sirf badlav par)
const VIEWER_LIST_MAX = 60;       // itne tak viewers ho to online uid list bhi (bade room me list = bahut data, sirf ginti)
const MAX_ROOMS_PER_SOCKET = 3;   // main room + PK opponent ke liye jagah
const MAX_LIKES_PER_EVENT = 30;
const LIKE_BURST = 80;            // ek socket ke liye bucket
const LIKE_REFILL_PER_SEC = 30;
// EK ID = EK LIVE: socket toota (app kill / net gaya) aur itne time me wapas na aaya
// to audience list se naam hata do. Wapas aane par app khud presence dobara likh deti hai.
const GONE_GRACE_MS = 2 * 60 * 1000;
const FX_KINDS = new Set(["gift", "join"]);
const FX_MAX_JSON = 1500;
const FX_BURST = 20;            // ek socket: itne fx ek saath
const FX_REFILL_PER_SEC = 10;   // phir itne per second

// ---------------------------------------------------------------------
// Room ginti (pure logic: socket.io ke bina test ho sakta hai)
// ---------------------------------------------------------------------
class RoomRegistry {
  constructor() {
    this.rooms = new Map(); // roomId -> { viewers: Map(uid -> sockets), hosts: Map(uid -> sockets), pendingLikes, lastWrittenViewers, viewersSent, dirty }
  }

  _room(roomId) {
    let r = this.rooms.get(roomId);
    if (!r) {
      r = { viewers: new Map(), hosts: new Map(), pendingLikes: 0, lastWrittenViewers: -1, viewersSent: -1, dirty: false };
      this.rooms.set(roomId, r);
    }
    return r;
  }

  // Ek hi user ke kai socket (reconnect, 2 tab) = 1 viewer. Host ginti me nahi.
  join(roomId, uid, isHost, socketId) {
    const r = this._room(roomId);
    const bucket = isHost ? r.hosts : r.viewers;
    let set = bucket.get(uid);
    if (!set) { set = new Set(); bucket.set(uid, set); }
    set.add(socketId);
    r.dirty = true;
    return this.viewerCount(roomId);
  }

  leave(roomId, uid, socketId) {
    const r = this.rooms.get(roomId);
    if (!r) return;
    [r.viewers, r.hosts].forEach((bucket) => {
      const set = bucket.get(uid);
      if (!set) return;
      set.delete(socketId);
      if (set.size === 0) bucket.delete(uid);
    });
    r.dirty = true;
  }

  viewerCount(roomId) {
    const r = this.rooms.get(roomId);
    if (!r) return 0;
    let n = 0;
    r.viewers.forEach((_s, uid) => { if (!r.hosts.has(uid)) n += 1; });
    return n;
  }

  addLikes(roomId, n) {
    const r = this.rooms.get(roomId);
    if (!r) return;
    r.pendingLikes += n;
  }

  // Broadcast ke liye: jin rooms ka count badla, unki list { roomId, n }
  takeViewerUpdates() {
    const out = [];
    this.rooms.forEach((r, roomId) => {
      if (!r.dirty) return;
      r.dirty = false;
      const n = this.viewerCount(roomId);
      // Chhote room (<= VIEWER_LIST_MAX) me online uids bhi: app purane / atke naam (audience docs)
      // chhaant sake -> "3 log par 7 dikh raha" wali galti nahi. Bade room me sirf ginti.
      let u = null;
      if (n <= VIEWER_LIST_MAX) {
        u = [];
        r.viewers.forEach((_s, uid) => { if (!r.hosts.has(uid)) u.push(uid); });
        u.sort();
      }
      const sig = n + "|" + (u ? u.join(",") : "");
      if (sig !== r.viewersSent) {
        r.viewersSent = sig;
        out.push(u ? { roomId, n, u } : { roomId, n });
      }
    });
    return out;
  }

  // Firestore flush ke liye: sirf jahan kuch badla ho
  takeFlush(roomId) {
    const r = this.rooms.get(roomId);
    if (!r) return null;
    const viewers = this.viewerCount(roomId);
    const likes = r.pendingLikes;
    const viewersChanged = viewers !== r.lastWrittenViewers;
    if (likes === 0 && !viewersChanged) return null;
    r.pendingLikes = 0;
    r.lastWrittenViewers = viewers;
    return { likes, viewers, viewersChanged };
  }

  // flush fail hua => likes wapas jod do (viewers agli baar phir likhega)
  giveBack(roomId, likes) {
    const r = this.rooms.get(roomId);
    if (r) { r.pendingLikes += likes; r.lastWrittenViewers = -1; }
  }

  isEmpty(roomId) {
    const r = this.rooms.get(roomId);
    return !r || (r.viewers.size === 0 && r.hosts.size === 0);
  }

  drop(roomId) {
    this.rooms.delete(roomId);
  }

  ids() {
    return [...this.rooms.keys()];
  }

  // EK ID = EK LIVE: ye user (viewer ke roop me) kin-kin rooms me hai -> [{ roomId, sockets:[...] }]
  viewerRoomsOf(uid) {
    const out = [];
    this.rooms.forEach((r, roomId) => {
      const set = r.viewers.get(uid);
      if (set && set.size) out.push({ roomId, sockets: [...set] });
    });
    return out;
  }

  hasViewer(roomId, uid) {
    const r = this.rooms.get(roomId);
    const set = r && r.viewers.get(uid);
    return !!(set && set.size);
  }
}

// ---------------------------------------------------------------------
// Per-socket like bucket (spam / modified app se bachav)
// ---------------------------------------------------------------------
function takeLikes(bucket, want, now) {
  const elapsed = Math.max(0, now - bucket.at) / 1000;
  bucket.tokens = Math.min(LIKE_BURST, bucket.tokens + elapsed * LIKE_REFILL_PER_SEC);
  bucket.at = now;
  const give = Math.min(want, Math.floor(bucket.tokens));
  bucket.tokens -= give;
  return give;
}

// fx bucket: true = bhejne do
function takeFx(bucket, now) {
  const elapsed = Math.max(0, now - bucket.at) / 1000;
  bucket.tokens = Math.min(FX_BURST, bucket.tokens + elapsed * FX_REFILL_PER_SEC);
  bucket.at = now;
  if (bucket.tokens < 1) return false;
  bucket.tokens -= 1;
  return true;
}

// fx message check + bahar jane wala packet (null = galat)
function buildFx(msg, uid, inRoom) {
  if (!msg || typeof msg !== "object") return null;
  const roomId = msg.roomId;
  if (typeof roomId !== "string" || !ROOM_ID_RE.test(roomId) || !inRoom(roomId)) return null;
  if (!FX_KINDS.has(msg.kind)) return null;
  const d = msg.d;
  if (!d || typeof d !== "object" || Array.isArray(d)) return null;
  let s = "";
  try { s = JSON.stringify(d); } catch (_) { return null; }
  if (!s || s.length > FX_MAX_JSON) return null;
  const also = msg.kind === "gift" && typeof msg.also === "string" && ROOM_ID_RE.test(msg.also) && msg.also !== roomId
    ? msg.also
    : null;
  return { out: { kind: msg.kind, d, from: uid, roomId }, roomId, also };
}

function register({ server, admin, db }) {
  let Server;
  try {
    ({ Server } = require("socket.io"));
  } catch (e) {
    console.warn("LIVE SOCKET: socket.io install nahi hai (npm i socket.io) - realtime band, app Firestore par chalegi");
    return null;
  }

  const FieldValue = admin.firestore.FieldValue;
  const reg = new RoomRegistry();

  const io = new Server(server, {
    path: "/rt",
    transports: ["websocket"],
    cors: { origin: "*" },
    maxHttpBufferSize: 2 * 1024,
    pingInterval: 25000,
    pingTimeout: 20000,
  });

  // Login: Firebase ID token (har connect / reconnect par naya)
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth && socket.handshake.auth.token;
      if (typeof token !== "string" || token.length < 20 || token.length > 10000) {
        return next(new Error("auth"));
      }
      const decoded = await admin.auth().verifyIdToken(token);
      if (!decoded || !decoded.uid) return next(new Error("auth"));
      socket.data.uid = decoded.uid;
      socket.data.rooms = new Set();
      socket.data.bucket = { tokens: LIKE_BURST, at: Date.now() };
      socket.data.fxBucket = { tokens: FX_BURST, at: Date.now() };
      return next();
    } catch (_) {
      return next(new Error("auth"));
    }
  });

  // ---- EK ID = EK LIVE helpers ----
  // Firestore se us room ki meri presence (audience doc) + video guest seat hatao.
  // Host ka room kabhi nahi chhuta. Room doc na ho to kuch nahi.
  async function removeFromRoomDocs(roomId, uid) {
    try {
      await db.collection("rooms").doc(roomId).collection("audience").doc(uid).delete();
    } catch (_) {}
    try {
      const ref = db.collection("rooms").doc(roomId);
      const snap = await ref.get();
      if (!snap.exists) return;
      const d = snap.data() || {};
      if (d.hostId === uid || roomId === uid) return;
      if (d.guests && d.guests[uid]) {
        await ref.update({ ["guests." + uid]: FieldValue.delete() });
      }
    } catch (_) {}
  }

  const goneTimers = new Map(); // "uid|roomId" -> timeout
  const cancelGone = (uid, roomId) => {
    const k = uid + "|" + roomId;
    const t = goneTimers.get(k);
    if (t) { clearTimeout(t); goneTimers.delete(k); }
  };
  const scheduleGone = (uid, roomId) => {
    cancelGone(uid, roomId);
    const k = uid + "|" + roomId;
    const t = setTimeout(() => {
      goneTimers.delete(k);
      if (reg.hasViewer(roomId, uid)) return; // wapas aa gaya
      removeFromRoomDocs(roomId, uid);
    }, GONE_GRACE_MS);
    if (t.unref) t.unref();
    goneTimers.set(k, t);
  };

  // Viewer naye room me aaya -> baaki sab rooms (doosre phone / purani screen) se hatao
  function moveViewer(uid, toRoomId) {
    reg.viewerRoomsOf(uid).forEach(({ roomId, sockets }) => {
      if (roomId === toRoomId) return;
      sockets.forEach((sid) => {
        const s = io.sockets.sockets.get(sid);
        if (s) {
          try { s.leave("r:" + roomId); } catch (_) {}
          try { s.data.rooms.delete(roomId); s.data.hostRooms && s.data.hostRooms.delete(roomId); } catch (_) {}
          try { s.emit("moved", { from: roomId, to: toRoomId }); } catch (_) {}
        }
        reg.leave(roomId, uid, sid);
      });
      cancelGone(uid, roomId);
      removeFromRoomDocs(roomId, uid);
    });
  }

  // PARTY ROOM (fx-only) ki ONLINE ginti: roomId -> Map(uid -> Set(socketId)). Host nahi gina jaata.
  // YouTube jaisa: 1000 log = 1000 (pehle Firestore audience docs (max 200, nikle hue bhi) gine jaate the)
  const fxRooms = new Map();
  const fxHostOf = new Map(); // roomId -> host uid (host ne fx join me host:true bheja)
  const fxDirty = new Set();
  const fxSent = new Map();
  const fxAdd = (roomId, u, sid, isHost) => {
    if (isHost) { fxHostOf.set(roomId, u); fxDirty.add(roomId); return; }
    let m = fxRooms.get(roomId);
    if (!m) { m = new Map(); fxRooms.set(roomId, m); }
    let set = m.get(u);
    if (!set) { set = new Set(); m.set(u, set); }
    set.add(sid);
    fxDirty.add(roomId);
  };
  const fxRemove = (roomId, u, sid) => {
    const m = fxRooms.get(roomId);
    if (!m) return;
    const set = m.get(u);
    if (!set) return;
    set.delete(sid);
    if (!set.size) m.delete(u);
    if (!m.size) fxRooms.delete(roomId);
    fxDirty.add(roomId);
  };
  const fxCount = (roomId) => {
    const m = fxRooms.get(roomId);
    if (!m) return 0;
    const h = fxHostOf.get(roomId);
    return m.size - (h && m.has(h) ? 1 : 0);
  };

  io.on("connection", (socket) => {
    const uid = socket.data.uid;
    socket.data.hostRooms = new Set();
    socket.data.fxRooms = new Set();

    socket.on("join", (msg, ack) => {
      try {
        const roomId = msg && msg.roomId;
        if (typeof roomId !== "string" || !ROOM_ID_RE.test(roomId)) return ack && ack({ ok: false });
        if (!socket.data.rooms.has(roomId) && socket.data.rooms.size >= MAX_ROOMS_PER_SOCKET) {
          return ack && ack({ ok: false, error: "too-many-rooms" });
        }
        // FX-ONLY (party rooms): sirf gift / join fx sunna -> viewer ginti, EK ID = EK LIVE, Firestore kuch nahi
        if (msg && msg.fx) {
          socket.join("r:" + roomId);
          socket.data.rooms.add(roomId);
          socket.data.fxRooms.add(roomId);
          fxAdd(roomId, uid, socket.id, !!msg.host);
          return ack && ack({ ok: true, fx: true, viewers: fxCount(roomId) });
        }
        const isHost = !!(msg && msg.host);
        if (!isHost) moveViewer(uid, roomId); // EK ID = EK LIVE
        cancelGone(uid, roomId);
        socket.join("r:" + roomId);
        socket.data.rooms.add(roomId);
        if (isHost) socket.data.hostRooms.add(roomId);
        const n = reg.join(roomId, uid, isHost, socket.id);
        if (ack) ack({ ok: true, viewers: n });
      } catch (_) {
        if (ack) ack({ ok: false });
      }
    });

    socket.on("leave", (msg) => {
      try {
        const roomId = msg && msg.roomId;
        if (typeof roomId !== "string" || !socket.data.rooms.has(roomId)) return;
        socket.leave("r:" + roomId);
        socket.data.rooms.delete(roomId);
        socket.data.hostRooms.delete(roomId);
        if (socket.data.fxRooms.delete(roomId)) { fxRemove(roomId, uid, socket.id); return; }
        reg.leave(roomId, uid, socket.id);
      } catch (_) {}
    });

    // like: {roomId, n}. Baaki sabko turant; sender ko wapas nahi (wo apne phone par pehle hi dikha chuka).
    socket.on("like", (msg) => {
      try {
        const roomId = msg && msg.roomId;
        if (typeof roomId !== "string" || !socket.data.rooms.has(roomId)) return;
        const want = Math.floor(Number(msg.n));
        if (!Number.isFinite(want) || want < 1) return;
        const n = takeLikes(socket.data.bucket, Math.min(want, MAX_LIKES_PER_EVENT), Date.now());
        if (n < 1) return;
        socket.to("r:" + roomId).volatile.emit("like", { n });
        reg.addLikes(roomId, n);
      } catch (_) {}
    });

    // fx: gift / join turant baaki phones ko (sender ko wapas nahi, wo pehle hi dikha chuka)
    socket.on("fx", (msg) => {
      try {
        const f = buildFx(msg, uid, (r) => socket.data.rooms.has(r));
        if (!f) return;
        if (!takeFx(socket.data.fxBucket, Date.now())) return;
        socket.to("r:" + f.roomId).emit("fx", f.out);
        if (f.also) socket.to("r:" + f.also).emit("fx", f.out); // PK: opponent room ko bhi score turant
      } catch (_) {}
    });

    socket.on("disconnect", () => {
      try {
        socket.data.fxRooms.forEach((roomId) => fxRemove(roomId, uid, socket.id));
        socket.data.rooms.forEach((roomId) => {
          if (socket.data.fxRooms.has(roomId)) return; // party room: upar ho gaya
          reg.leave(roomId, uid, socket.id);
          // viewer ka socket bina "leave" ke toota (app kill / net) -> thodi der baad naam hatao
          if (!socket.data.hostRooms.has(roomId) && !reg.hasViewer(roomId, uid)) scheduleGone(uid, roomId);
        });
        socket.data.rooms.clear();
        socket.data.hostRooms.clear();
        socket.data.fxRooms.clear();
      } catch (_) {}
    });
  });

  // viewer count: sirf badla ho tab, har 3 sec
  setInterval(() => {
    try {
      reg.takeViewerUpdates().forEach(({ roomId, n, u }) => {
        io.to("r:" + roomId).emit("viewers", u ? { n, u } : { n });
      });
      // party rooms: sirf ginti (badli ho tab)
      fxDirty.forEach((roomId) => {
        const n = fxCount(roomId);
        if (fxSent.get(roomId) !== n) {
          fxSent.set(roomId, n);
          io.to("r:" + roomId).emit("viewers", { n });
        }
        if (!fxRooms.has(roomId)) { fxSent.delete(roomId); fxHostOf.delete(roomId); }
      });
      fxDirty.clear();
    } catch (e) {
      console.error("LIVE SOCKET viewers error:", e && e.message);
    }
  }, VIEWERS_MS).unref();

  // Firestore: har 15 sec me ek write / room. Room doc na ho (live khatam) to chupchap chhod do.
  async function flushRoom(roomId) {
    const f = reg.takeFlush(roomId);
    if (!f) return;
    const patch = {};
    if (f.likes > 0) patch.likes = FieldValue.increment(f.likes);
    if (f.viewersChanged) patch.viewerCount = f.viewers;
    try {
      await db.collection("rooms").doc(roomId).update(patch); // update: ended room dobara nahi banta
    } catch (e) {
      if (e && (e.code === 5 || /NOT_FOUND/i.test(String(e.message)))) {
        reg.drop(roomId); // room doc gaya => ginti bhi saaf
      } else {
        reg.giveBack(roomId, f.likes);
        console.error("LIVE SOCKET flush error:", roomId, e && (e.code || e.message));
      }
    }
  }

  setInterval(async () => {
    const ids = reg.ids();
    for (const roomId of ids) {
      await flushRoom(roomId);
      if (reg.isEmpty(roomId)) reg.drop(roomId);
    }
  }, FLUSH_MS).unref();

  console.log("LIVE SOCKET ready on /rt");
  return io;
}

module.exports = register;
module.exports.RoomRegistry = RoomRegistry;
module.exports.takeLikes = takeLikes;
module.exports.takeFx = takeFx;
module.exports.buildFx = buildFx;
