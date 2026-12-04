'use strict';
// =====================================================================
// CREATOR TICK ENGINE (Tiki jaisa, MONTHLY) — ek hi rule, 2 jagah se chalta hai:
//   functions/creatorTicks.js  (Cloud Function: views cross / video delete par turant)
//   backend/creatorTicks.js    (Render server: app se /creator/tick-check + 6 ghante ka sweep)
// Dono jagah ye file BILKUL SAME hai (functions/tickEngine.js == backend/tickEngine.js).
// Badlaav karo to dono copy me karo.
//
// RULES
//  1) CALENDAR MAHINA (India time): har mahine 1 tarikh ko progress 0 se.
//     Sirf isi mahine post hui videos ginti me (4 Dec ki video -> 31 Dec tak; 1 Jan ko bahar).
//     Mahine me 40 video dali -> unme se koi bhi 5. (Mila hua tick lock videos ke saath rehta hai.)
//  2) White tick : active videos me se 5, har ek par 300+ views.
//  3) Grey V     : White ke BAAD, active videos me se 5 ALAG videos, har ek par 3000+ views.
//                  (White wali 5 videos Grey me kabhi nahi gini jaati.)
//  4) Jin 5 videos se tick mila wo user par LOCK ho jaati hain:
//        users/{uid}.creatorTick.white.videoIds / .grey.videoIds
//     Creator Verification page par wahi hamesha dikhti hain.
//  5) Locked video delete (ya admin block) hui -> wo tick hat jata hai.
//     Phir naye mahine/naye videos se dobara kamana padega.
//  6) Admin ka diya tick (verifiedBy "admin") / Blue tick kabhi auto nahi hatta.
//     Admin ne auto tick hataya -> autoTickOff: true (auto dobara nahi lagega jab tak admin tick na de).
// =====================================================================

const WHITE_VIEWS = 300;
const GREY_VIEWS = 3000;
const NEEDED = 5;
// Grey V ke liye face + asli photo/bio + quiz bhi chahiye? (purana rule). true karoge to wapas lag jayega.
const GREY_NEEDS_PROFILE = false;
const IST_OFFSET_MS = 330 * 60 * 1000; // UTC+5:30
const DEFAULT_AVATAR_MARK = '3135715';

// ---------- time helpers ----------
const toMs = (v) => {
  if (!v) return 0;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v._seconds === 'number') return v._seconds * 1000;
  if (typeof v.seconds === 'number') return v.seconds * 1000;
  if (v instanceof Date) return v.getTime();
  const n = Date.parse(v);
  return Number.isFinite(n) ? n : 0;
};

// CALENDAR MAHINA (India time): har mahine 1 tarikh ko sab 0 se.
// Sirf ISI mahine post hui videos ginti me. 4 Dec ki video -> 31 Dec raat 12 baje tak; 1 Jan ko bahar.
// (Pehle: har video ka apna 1 mahina post date se — ab nahi.)
// windowEnd = video jis mahine post hui uske khatam hone ka time (naam purana, kaam naya)
function windowEnd(postedMs) {
  const ist = new Date(postedMs + IST_OFFSET_MS);
  return Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + 1, 1) - IST_OFFSET_MS;
}
// video isi (abhi wale) mahine ki hai?
const inWindow = (createdAt, now = Date.now()) => {
  const t = toMs(createdAt);
  if (!(t > 0) || t > now + 60 * 1000) return false;
  const mi = monthInfo(now);
  return t >= mi.start && t < mi.end;
};
// query ke liye: mahine ki shuruaat se (thoda margin)
const WINDOW_QUERY_MS = 32 * 24 * 60 * 60 * 1000;

// Log ke liye "2026-12" jaisa key (sirf record, rule me use nahi)
function monthInfo(now = Date.now()) {
  const ist = new Date(now + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = ist.getUTCMonth();
  const start = Date.UTC(y, m, 1) - IST_OFFSET_MS;
  const end = Date.UTC(y, m + 1, 1) - IST_OFFSET_MS;
  return { key: `${y}-${String(m + 1).padStart(2, '0')}`, start, end };
}

const faceDone = (d) => !!d && (d.faceVerified === true || d.faceStatus === 'submitted' || d.faceStatus === 'approved');
const profileDone = (d) =>
  !!d && !!d.profileImg && !String(d.profileImg).includes(DEFAULT_AVATAR_MARK) && !!String(d.bioText || '').trim();
const greyExtraOk = (u) => !GREY_NEEDS_PROFILE || (faceDone(u) && profileDone(u) && u.quizPassed === true);

const isLive = (v) => !!v && v.status !== 'blocked' && v.hidden !== true;
const lockIds = (t) => (t && Array.isArray(t.videoIds) ? t.videoIds.filter((x) => typeof x === 'string') : []);

// ---------------------------------------------------------------------
// PURE decision (koi DB nahi) -> test karna aasaan.
//   user      : users/{uid} data
//   monthVids : [{id, views, createdAt(ms), status, hidden}] is mahine ki videos
//   lockedOk  : Set(videoId) — locked videos me se jo abhi bhi maujood + live hain
// Return: { patch | null, events: [...] }
// ---------------------------------------------------------------------
function decide(user, monthVids, lockedOk, now = Date.now()) {
  const u = user || {};
  const mi = monthInfo(now);
  const events = [];
  const ct = u.creatorTick || {};
  let white = ct.white && lockIds(ct.white).length ? ct.white : null;
  let grey = ct.grey && lockIds(ct.grey).length ? ct.grey : null;

  // 1) Locked video gayab / blocked -> wo tick khatam
  if (white && !lockIds(white).every((id) => lockedOk.has(id))) {
    events.push({ type: 'lost', tier: 'white', videoIds: lockIds(white) });
    white = null;
  }
  if (grey && !lockIds(grey).every((id) => lockedOk.has(id))) {
    events.push({ type: 'lost', tier: 'grey', videoIds: lockIds(grey) });
    grey = null;
  }

  const blocked = u.banned === true || u.autoTickOff === true;
  // admin / purana tick (ya admin white jo auto Grey me upgrade hua) -> White pehle se hai, naya White lock nahi chahiye
  const legacyWhite = (u.verified === true && u.verifiedBy !== 'auto') || u.verifiedFallback === 'white';

  if (!blocked) {
    const used = new Set([...lockIds(white), ...lockIds(grey)]);
    const pool = monthVids
      .filter((v) => isLive(v) && !used.has(v.id) && inWindow(v.createdAt, now))
      .map((v) => ({ id: v.id, views: Number(v.views || 0) }));

    // 2) White: sabse KAM views wali qualifying videos lock karo -> 3000+ wali Grey ke liye bachi rahen
    if (!white && !legacyWhite) {
      const ok = pool.filter((v) => v.views >= WHITE_VIEWS).sort((a, b) => a.views - b.views);
      if (ok.length >= NEEDED) {
        const pick = ok.slice(0, NEEDED).map((v) => v.id);
        white = { videoIds: pick, month: mi.key, at: now };
        pick.forEach((id) => used.add(id));
        events.push({ type: 'earned', tier: 'white', videoIds: pick });
      }
    }

    // 3) Grey: White (auto ya admin/purana) ke baad, ALAG 5 videos 3000+
    if (!grey && (white || legacyWhite) && greyExtraOk(u)) {
      const ok = pool
        .filter((v) => !used.has(v.id) && v.views >= GREY_VIEWS)
        .sort((a, b) => b.views - a.views);
      if (ok.length >= NEEDED) {
        const pick = ok.slice(0, NEEDED).map((v) => v.id);
        grey = { videoIds: pick, month: mi.key, at: now };
        events.push({ type: 'earned', tier: 'grey', videoIds: pick });
      }
    }
  }

  // 4) Dikhne wala tick
  const curOn = u.verified === true;
  const curColor = curOn ? (u.verifiedColor === 'yellow' ? 'yellow' : u.verifiedColor === 'blue' ? 'blue' : 'white') : null;
  const autoManaged = !curOn || u.verifiedBy === 'auto';
  const want = grey ? 'yellow' : white ? 'white' : null;

  const patch = {};
  const sameLock = (a, b) => JSON.stringify(lockIds(a)) === JSON.stringify(lockIds(b));
  if (!sameLock(white, ct.white) || !sameLock(grey, ct.grey)) {
    patch.creatorTick = { white: white || null, grey: grey || null };
  }

  if (curColor !== 'blue') {
    if (autoManaged) {
      if (want) {
        if (!curOn || curColor !== want) {
          patch.verified = true;
          patch.verifiedColor = want;
          patch.verifiedBy = 'auto';
        }
      } else if (curOn) {
        // auto tick gaya -> admin wala purana white tha to wapas wahi, warna tick off
        if (u.verifiedFallback === 'white') {
          patch.verified = true;
          patch.verifiedColor = 'white';
          patch.verifiedBy = 'admin';
          patch.verifiedFallback = null;
        } else {
          patch.verified = false;
          patch.verifiedColor = null;
          patch.verifiedBy = null;
        }
      }
    } else if (want === 'yellow' && curColor === 'white') {
      // admin/purana white -> Grey V upgrade. Grey gaya to wapas admin white.
      patch.verified = true;
      patch.verifiedColor = 'yellow';
      patch.verifiedBy = 'auto';
      patch.verifiedFallback = 'white';
    }
  }

  return { patch: Object.keys(patch).length ? patch : null, events, white, grey };
}

// ---------------------------------------------------------------------
// DB wala hissa. db = firebase-admin Firestore, FV = FieldValue, TS = Timestamp
// ---------------------------------------------------------------------
function createTickEngine({ db, FV, TS, log = console }) {
  const users = db.collection('users');
  const videos = db.collection('all_videos');

  async function monthVideos(uid, now) {
    const from = monthInfo(now).start; // sirf is calendar mahine ki videos
    try {
      // index: userId ASC + createdAt DESC (firestore.indexes.json me pehle se)
      const snap = await videos
        .where('userId', '==', uid)
        .where('createdAt', '>=', TS.fromMillis(from))
        .orderBy('createdAt', 'desc')
        .select('views', 'createdAt', 'status', 'hidden')
        .get();
      return snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: toMs(d.get('createdAt')) }));
    } catch (e) {
      // index na mile -> sab videos (sirf zaroori fields) aur filter yahin
      const snap = await videos.where('userId', '==', uid).select('views', 'createdAt', 'status', 'hidden').get();
      return snap.docs
        .map((d) => ({ id: d.id, ...d.data(), createdAt: toMs(d.get('createdAt')) }))
        .filter((v) => v.createdAt >= from);
    }
  }

  async function liveLocked(uid, ids) {
    const ok = new Set();
    if (!ids.length) return ok;
    const snaps = await db.getAll(...ids.map((id) => videos.doc(id)));
    snaps.forEach((s) => {
      if (s.exists && s.get('userId') === uid && isLive(s.data())) ok.add(s.id);
    });
    return ok;
  }

  // uid ka tick dobara jaancho aur zarurat ho to likho. Kitni baar bhi chalao, same result.
  async function evaluate(uid, { reason = '' } = {}) {
    if (!uid || typeof uid !== 'string') return null;
    const ref = users.doc(uid);
    const now = Date.now();
    const mi = monthInfo(now);

    const first = await ref.get();
    if (!first.exists) return null;
    const u0 = first.data() || {};
    const ids0 = [...lockIds(u0.creatorTick && u0.creatorTick.white), ...lockIds(u0.creatorTick && u0.creatorTick.grey)];
    const [vids, okSet] = await Promise.all([monthVideos(uid, now), liveLocked(uid, ids0)]);

    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return null;
      const u = snap.data() || {};
      // beech me lock badal gaya (dusra evaluate) -> naye lock ids bhi jaancho
      const ids = [...lockIds(u.creatorTick && u.creatorTick.white), ...lockIds(u.creatorTick && u.creatorTick.grey)];
      let ok = okSet;
      if (ids.some((id) => !ids0.includes(id))) ok = await liveLocked(uid, ids);

      const res = decide(u, vids, ok, now);
      if (res.patch) {
        const p = { ...res.patch };
        for (const k of ['verifiedColor', 'verifiedBy', 'verifiedFallback']) if (p[k] === null) p[k] = FV.delete();
        p.creatorTickCheckedAt = FV.serverTimestamp();
        tx.update(ref, p);
        res.events.forEach((ev) => {
          tx.set(db.collection('verifiedGrants').doc(), {
            userId: uid,
            username: u.username || '',
            verified: ev.type === 'earned',
            color: ev.tier === 'grey' ? 'yellow' : 'white',
            adminId: 'auto',
            auto: true,
            event: ev.type,
            videoIds: ev.videoIds,
            month: mi.key,
            reason:
              ev.type === 'earned'
                ? `${NEEDED} videos x ${ev.tier === 'grey' ? GREY_VIEWS : WHITE_VIEWS}+ views (${mi.key})`
                : `locked video deleted/blocked${reason ? ' - ' + reason : ''}`,
            createdAt: FV.serverTimestamp(),
          });
        });
      }
      return { changed: !!res.patch, events: res.events, white: res.white, grey: res.grey, month: mi.key };
    });
  }

  return { evaluate };
}

module.exports = { WHITE_VIEWS, GREY_VIEWS, NEEDED, monthInfo, windowEnd, inWindow, toMs, decide, createTickEngine };
