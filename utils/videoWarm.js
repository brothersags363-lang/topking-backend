// =====================================================================
// videoWarm.js — YOUTUBE / INSTAGRAM JAISA: aage ki videos ke SIRF SHURU KE ~3 SECOND pehle se
//
// Kaise: chhota chhupa player (screen par nahi) video ka shuru buffer karta hai -> player ki apni
// disk cache (useCaching) me chala jata hai -> player band. Baad me asli player usi link se
// chalta hai to shuru cache se TURANT (net ka wait nahi), baaki hissa net se chalta rehta hai.
//   - Poori video NAHI utarti (net + data bachta, chalti video se ladai nahi)
//   - Ek baar me sirf EK chhupa player (phone garam nahi)
//   - Samne wali video shuru na hui ho to ruko (poora net usko) - videoCache.isFeedBusy
//   - Kuch bhi fail ho to chup-chap aage (feed par asar nahi)
// =====================================================================
import { createVideoPlayer } from 'expo-video';
import { isFeedBusy } from './videoCache';
import AsyncStorage from '@react-native-async-storage/async-storage';

const SECS = 3;          // kitne second pehle se
const MAX_WAIT_MS = 6000; // ek video par zyada se zyada
const warmedById = new Map(); // videoId -> mp4 uri (jiska shuru cache me hai)
let queue = [];
let running = false;
let cur = null; // { id, uri, player, stop }

export const getWarmedUri = (id) => (id ? warmedById.get(id) : undefined);

// APP DOBARA KHULNE PAR BHI YAAD: player ki cache phone me rehti hai (app band hone par bhi),
// lekin ye list memory me thi -> app kholte hi pehli video HLS (net) se, 3-9 sec atakti thi.
// Ab list phone me save -> pehli video bhi cache wale mp4 se TURANT.
const STORE_KEY = 'video_warm_v2'; // v2: HLS link (v1 me purane mp4 the -> chhod do)
let saveTimer = null;
function saveSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      const rows = Array.from(warmedById.entries()).slice(-120);
      AsyncStorage.setItem(STORE_KEY, JSON.stringify(rows)).catch(() => {});
    } catch (e) {}
  }, 1500);
}
export const warmRestored = (async () => {
  try {
    const raw = await AsyncStorage.getItem(STORE_KEY);
    const rows = raw ? JSON.parse(raw) : [];
    if (Array.isArray(rows)) {
      for (const r of rows) {
        if (Array.isArray(r) && r[0] && r[1] && !warmedById.has(r[0])) warmedById.set(r[0], r[1]);
      }
    }
  } catch (e) {}
})();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function releaseCur() {
  const c = cur;
  cur = null;
  if (!c) return;
  c.stop = true;
  try { c.player.pause(); } catch (e) {}
  try { c.player.release(); } catch (e) {}
}

async function warmOne(job) {
  let p = null;
  try {
    p = createVideoPlayer({ uri: job.uri, useCaching: true });
  } catch (e) {
    return false;
  }
  const me = { id: job.id, uri: job.uri, player: p, stop: false };
  cur = me;
  try {
    p.muted = true;
    p.loop = false;
    p.bufferOptions = {
      preferredForwardBufferDuration: SECS,
      maxBufferBytes: 5 * 1024 * 1024, // HD ka 3 sec bhi aa sake (2 MB me bhaari video ka 3 sec kabhi poora nahi hota tha)
      minBufferForPlayback: 0.5,
      prioritizeTimeOverSizeThreshold: true,
      waitsToMinimizeStalling: false,
    };
  } catch (e) {}
  const until = Date.now() + MAX_WAIT_MS;
  let ok = false;
  while (!me.stop && Date.now() < until) {
    await sleep(200);
    let st = '';
    let buf = 0;
    try { st = p.status; } catch (e) {}
    try { buf = Number(p.bufferedPosition) || 0; } catch (e) {}
    if (st === 'error') break;
    if (buf >= SECS - 0.3) { ok = true; break; }
    // user ne swipe kiya, nayi saamne wali video load ho rahi -> uska net mat chheeno
    if (isFeedBusy()) { queue.unshift(job); break; }
  }
  if (cur === me) releaseCur();
  else if (!me.stop) { try { p.release(); } catch (e) {} } // stop wale ko releaseCur pehle hi band kar chuka
  if (ok) {
    warmedById.set(job.id, job.uri);
    if (warmedById.size > 200) warmedById.delete(warmedById.keys().next().value);
    saveSoon();
  }
  return ok;
}

async function pump() {
  if (running) return;
  running = true;
  try {
    while (queue.length) {
      // samne wali video abhi shuru nahi hui -> ruko (PEHLE sirf 4 sec, phir net me ladai = saamne
      // wali aur atakti thi). Ab jab tak wo chal na pade (max 20 sec, phir bhi na chale to warm chhodo)
      const until = Date.now() + 20000;
      while (isFeedBusy() && Date.now() < until) await sleep(250);
      if (isFeedBusy()) { queue = []; break; }
      const job = queue.shift();
      if (!job || warmedById.has(job.id)) continue;
      await warmOne(job);
    }
  } finally {
    running = false;
  }
}

// jobs = [{ id, uri(mp4) }] aage ki videos (paas wali pehle). Purani list badal jaati hai.
// Chal raha kaam agar nayi list me nahi (user aage nikal gaya) to turant band.
export function warmFirstSeconds(jobs) {
  try {
    const list = (jobs || []).filter((j) => j && j.id && j.uri && !warmedById.has(j.id));
    if (cur && !list.some((j) => j.id === cur.id)) releaseCur();
    queue = list.filter((j) => !cur || j.id !== cur.id);
    if (queue.length) pump();
  } catch (e) {}
}

// Ye videos ab saamne / paas hain (unka asli player load karega) -> unka chhupa player turant band
export function dropWarm(ids) {
  try {
    const set = new Set(ids || []);
    if (!set.size) return;
    if (cur && set.has(cur.id)) releaseCur();
    queue = queue.filter((j) => !set.has(j.id));
  } catch (e) {}
}

// For You se bahar gaye -> sab band
export function stopWarm() {
  queue = [];
  releaseCur();
}
