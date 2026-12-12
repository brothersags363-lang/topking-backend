// =====================================================================
// videoCache.js — agle videos POORE phone me utaro (Instagram jaisa), player nahi banta
//
// Kyun: jab agla video phone ki file se chalta hai to scroll karte hi TURANT chalta hai,
// net ruk jaye tab bhi nahi atakta. Download me decoder nahi chalta -> phone garam nahi hota.
//
// Rules (safe):
//   - Ek baar me sirf EK download, pehle .part file, poora hone par hi .mp4 naam
//   - 15 MB se badi video skip (data / storage bachao)
//   - Sirf 12 files rakhta hai (purani apne aap delete)
//   - Kuch fail ho to ignore -> video net se chalti rahegi
// =====================================================================
import * as FileSystem from 'expo-file-system/legacy';
import NET from './netQuality';

const DIR = (FileSystem.cacheDirectory || '') + 'feedvid/';
const MAX_BYTES = 25 * 1024 * 1024; // WiFi: HD (1080p) videos bhi pehle se phone me
const MAX_BYTES_CELL = 12 * 1024 * 1024; // mobile data: HD (1080p) reel bhi pehle se phone me (smooth)
const MAX_FILES = 30; // INSTAGRAM JAISA: aage ki 4-6 + pichli dekhi hui kuch videos phone me

const done = new Map(); // id -> file:// uri (poori download)
let pending = [];       // [{ id, uri }]
// Chalti download ko swipe par roka ja sake (active video ka net na khaye) -> cancellable
let activeDl = null;    // DownloadResumable
let activeCancel = null; // () => void   (race ko turant khatam karta hai)
let activeRatio = 0;    // 0..1 kitni utar chuki
let activeId = null;    // abhi kis video ki download chal rahi hai
let running = false;
let dirReady = false;
let sinceClean = 0;

const safe = (id) => String(id).replace(/[^a-zA-Z0-9_-]/g, '_');

export const getLocalVideo = (id) => (id ? done.get(id) : undefined);

// APP KHULTE HI: pichli baar jo videos poori download ho chuki thin unhe yaad karo.
// (Pehle ye list sirf memory me thi -> app band karte hi bhool jaata tha aur wahi
// video dobara net se aati thi.) Ab phone me padi file se turant chalti hai.
let restored = false;
async function restoreIndex() {
  if (restored || !DIR) return;
  restored = true;
  try {
    const info = await FileSystem.getInfoAsync(DIR);
    if (!info.exists) return;
    dirReady = true;
    const names = await FileSystem.readDirectoryAsync(DIR);
    for (const n of names) {
      if (!n.endsWith('.mp4')) continue;
      const id = n.slice(0, -4);
      // safe() ne id me sirf [a-zA-Z0-9_-] rakhe the; Firestore ids bhi yahi hote hain
      if (id && !done.has(id)) done.set(id, DIR + n);
    }
  } catch (e) {}
}
restoreIndex();

async function ensureDir() {
  if (dirReady || !DIR) return;
  try {
    const info = await FileSystem.getInfoAsync(DIR);
    if (!info.exists) await FileSystem.makeDirectoryAsync(DIR, { intermediates: true });
    dirReady = true;
  } catch (e) {}
}

async function clean() {
  try {
    const names = await FileSystem.readDirectoryAsync(DIR);
    const rows = [];
    for (const n of names) {
      const f = DIR + n;
      if (n.endsWith('.part')) { await FileSystem.deleteAsync(f, { idempotent: true }); continue; }
      const info = await FileSystem.getInfoAsync(f);
      rows.push({ f, id: n.replace(/\.mp4$/, ''), t: info.modificationTime || 0 });
    }
    rows.sort((a, b) => b.t - a.t);
    for (const r of rows.slice(MAX_FILES)) {
      await FileSystem.deleteAsync(r.f, { idempotent: true });
      for (const [k, v] of done) if (v === r.f) done.delete(k);
    }
  } catch (e) {}
}

async function sizeOf(uri) {
  try {
    const res = await fetch(uri, { method: 'HEAD' });
    const n = Number(res.headers.get('content-length'));
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch (e) {
    return 0;
  }
}

async function downloadOne({ id, uri }) {
  const base = DIR + safe(id);
  const final = base + '.mp4';
  const info = await FileSystem.getInfoAsync(final);
  if (info.exists && info.size > 1024) { done.set(id, final); return; }

  const size = await sizeOf(uri);
  if (size > (NET.isCellular() ? MAX_BYTES_CELL : MAX_BYTES)) return;

  const part = base + '.part';
  activeRatio = 0;
  let firstAt = 0; // pehla data kab aaya (latency speed me na jude)
  let firstBytes = 0;
  const dl = FileSystem.createDownloadResumable(uri, part, {}, (p) => {
    if (p && !firstAt && p.totalBytesWritten > 0) { firstAt = Date.now(); firstBytes = p.totalBytesWritten; }
    if (p && p.totalBytesExpectedToWrite > 0) {
      activeRatio = p.totalBytesWritten / p.totalBytesExpectedToWrite;
    }
  });
  const cancelP = new Promise((resolve) => {
    activeCancel = () => resolve(null);
  });
  activeDl = dl;
  activeId = id;
  const t0 = Date.now();
  let r = null;
  try {
    // race: cancel hote hi pump() aage badh jaye (promise atak kar pump ko na roke)
    r = await Promise.race([dl.downloadAsync().catch(() => null), cancelP]);
  } finally {
    if (activeDl === dl) { activeDl = null; activeCancel = null; activeId = null; }
  }
  if (!r || r.status !== 200) {
    await FileSystem.deleteAsync(part, { idempotent: true });
    return;
  }
  // NET METER: poori file kitni der me aayi -> asli speed
  try {
    const got = size || (await FileSystem.getInfoAsync(part)).size || 0;
    if (firstAt) NET.addSample(Math.max(0, got - firstBytes), Date.now() - firstAt);
    else NET.addSample(got, Date.now() - t0);
  } catch (e) {}
  await FileSystem.moveAsync({ from: part, to: final });
  done.set(id, final);
}

// CHALTI VIDEO PEHLE: jab tak samne wali video shuru nahi hui, nayi download shuru mat karo
// (dono net ke liye ladte the -> nayi video atakti thi). Max 4 sec wait, phir chalu.
let feedBusy = false;
export const setFeedBusy = (v) => { feedBusy = !!v; };
export const isFeedBusy = () => feedBusy;
const waitNotBusy = async () => {
  const until = Date.now() + 4000;
  while (feedBusy && Date.now() < until) await new Promise((r) => setTimeout(r, 250));
};

async function pump() {
  if (running) return;
  running = true;
  try {
    await ensureDir();
    if (!dirReady) return;
    while (pending.length) {
      await waitNotBusy();
      const job = pending.shift();
      if (!job) break;
      if (done.has(job.id)) continue;
      try {
        await downloadOne(job);
      } catch (e) {}
      if (++sinceClean >= 6) { sinceClean = 0; await clean(); }
    }
  } finally {
    running = false;
  }
}

// jobs = [{ id, uri }] — purani pending list badal jaati hai
export function downloadAhead(jobs) {
  try {
    pending = (jobs || []).filter((j) => j && j.id && j.uri && !done.has(j.id));
    if (pending.length) pump();
  } catch (e) {}
}

// INSTAGRAM JAISA QUEUE: swipe par sab cancel NAHI. Nayi list (aage ki videos) aati hai:
//   - jo download chal rahi hai wo agar abhi bhi aage ki list me hai -> chalti rahe
//   - list se bahar ho gayi (user aage nikal gaya) aur 70% se kam utri -> roko
// Pehle har swipe par sab cancel -> 1-2 sec me scroll karne wale ke liye kuch bhi pehle se nahi utarta tha.
export function setAheadQueue(jobs) {
  try {
    const list = (jobs || []).filter((j) => j && j.id && j.uri && !done.has(j.id));
    const ids = new Set(list.map((j) => j.id));
    if (activeDl && activeId && !ids.has(activeId) && activeRatio < 0.7) {
      const dl = activeDl;
      const cancel = activeCancel;
      activeDl = null;
      activeCancel = null;
      activeId = null;
      try { dl.pauseAsync().catch(() => {}); } catch (e) {}
      if (cancel) cancel();
    }
    pending = list.filter((j) => j.id !== activeId);
    if (pending.length) pump();
  } catch (e) {}
}

// Screen change (For You se bahar) par: pending list saaf + chalti download ROKO (agar 70% se kam utri ho).
// 70%+ utar chuki ho to poori hone do (thodi si bachi hai, wo bekar na jaye).
export const stopDownloadAhead = () => {
  pending = [];
  try {
    if (activeDl && activeRatio < 0.7) {
      const dl = activeDl;
      const cancel = activeCancel;
      activeDl = null;
      activeCancel = null;
      try { dl.pauseAsync().catch(() => {}); } catch (e) {}
      if (cancel) cancel();
    }
  } catch (e) {}
};
