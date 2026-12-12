// =====================================================================
// warmAhead.js — agle 5-10 videos ka SHURU (3-5 sec) peeche chupke se garam karo
//
// Kya karta hai (halka, phone garam nahi hota):
//   - Player / decoder BILKUL nahi banata (wo hi garmi + memory crash ki wajah hote hain)
//   - Sirf chhota HTTP Range request (pehle ~0.5-1 MB) bhejta hai -> CDN (Cloudflare) ke
//     paas wale server me video ka shuru ready ho jata hai + connection (DNS/TLS) khul jata hai
//   - Agle 10 videos ke thumbnail (poster) phone me pehle se rakh leta hai
//   - Ek baar me sirf EK request, user scroll kare to purani request turant band
//   - Active video ko pehle bandwidth milta hai (scroll settle ke 1.5 sec baad shuru)
//   - Net ki ASLI speed (netQuality.js) dekh ke: kamzor net / mobile data par poori
//     downloads band, sirf chhota warm -> saara net chalti video ko
//   - Weak phone (tier 'min') ya offline par band
// Kuch bhi fail ho to chup-chap ignore -> feed par koi asar nahi.
// =====================================================================
import { Image as ExpoImage } from 'expo-image';
import PERF from './devicePerf';
import { pickVideoUri, isHlsUri, fixCdn, feedMp4 } from './videoSource';
import { stopDownloadAhead, getLocalVideo } from './videoCache';
import { warmFirstSeconds, stopWarm, dropWarm } from './videoWarm';
import NET from './netQuality';

// Active + agle (mounted) video ko pehle net milna chahiye -> background kaam 2.5 sec baad shuru.
// (Pehle 1.5 sec tha: bada download active video ke buffer se ladta tha = atakna.)
// INSTAGRAM JAISA: 0.8 sec (active video ka pehla data aa chuka hota hai) -> pehle 2.5 sec tha,
// aur har swipe par cancel -> jaldi scroll karne wale ke liye kuch bhi pehle se nahi utarta tha.
const START_DELAY_MS = 800;
const THUMBS_AHEAD = 10;
const MAX_REMEMBER = 200;

const warmed = new Set();
const thumbDone = new Set();
let timer = null;
let ctrl = null;
let runId = 0;

const remember = (set, v) => {
  if (set.size > MAX_REMEMBER) set.clear();
  set.add(v);
};

function cancelAll() {
  runId++;
  if (timer) { clearTimeout(timer); timer = null; }
  if (ctrl) { try { ctrl.abort(); } catch (e) {} ctrl = null; }
  // SWIPE par downloads NAHI rukti (queue khud tay karti hai kaunsi rakhni hai - setAheadQueue).
}

// HLS video ka bhi MP4 roop (poori file phone me utarne ke liye; HLS disk par cache nahi hota).
// Mobile data par 480p (jaldi utarti hai, data bachta hai), WiFi par chuni hui quality.
function mp4For(item, q, cellular) {
  return feedMp4(item, q, cellular); // feed player bhi yahi link chunta hai (ek hi cache)
}

async function warmOne(uri, bytes, signal) {
  const res = await fetch(uri, { headers: { Range: `bytes=0-${bytes - 1}` }, signal });
  // SPEED FIX: time server ka JAWAB aane ke BAAD se ginte hain. Pehle DNS/TLS/server tak
  // pahunchne ki der (latency) bhi speed me judti thi -> achha net bhi "kamzor" maana jata tha
  // -> agli videos kam preload -> video atakta tha.
  const t0 = Date.now();
  // Body padho taaki connection poora data le (aur chhoda ja sake)
  const buf = await res.arrayBuffer();
  // NET METER: is chhoti request ki speed -> net kitna tez hai
  try { NET.addSample(buf ? buf.byteLength : 0, Date.now() - t0); } catch (e) {}
}

// videos = feed ki poori list, index = abhi dikh rahi video ka number
export default function warmAhead(videos, index) {
  try {
    // Sirf SAAMNE wali video ka chhupa player turant hatao (poora net usko). Aage wali videos ka kaam
    // chalta rahe -> swipe par adhoora kaam bekaar nahi jaata (pehle har swipe par agli ka kaam kat jaata tha).
    // saamne + paas wali (jinka asli player ab bana / banega) -> unka chhupa player turant hatao.
    // Asli player wahi MP4 khud cache me bharega; dono ek saath ek file par nahi.
    const cfg_ = PERF.cfg();
    const lead_ = Math.max(cfg_.ahead, cfg_.next ? 1 : 0);
    const ids = [];
    for (let k = index; k <= index + lead_; k++) if (videos && videos[k] && videos[k].id) ids.push(videos[k].id);
    dropWarm(ids);
  } catch (e) {}
  try {
    cancelAll();
    if (!Array.isArray(videos) || typeof index !== 'number' || PERF.tier() === 'min') return;
    if (NET.isOffline()) return; // net hi nahi -> kuch mat mangao

    // 1) Thumbnails (sasta, turant) -> scroll par poster foran dikhe
    const thumbs = [];
    for (let i = index + 1; i <= index + THUMBS_AHEAD && i < videos.length; i++) {
      const t = videos[i] && fixCdn(videos[i].thumbnail);
      if (t && !thumbDone.has(t)) { thumbs.push(t); remember(thumbDone, t); }
      // DP bhi pehle se (pehle sirf thumbnail -> creator ki photo video ke aakhir me aati thi)
      const dp = videos[i] && fixCdn(videos[i].profile);
      if (dp && typeof dp === 'string' && !thumbDone.has(dp)) { thumbs.push(dp); remember(thumbDone, dp); }
    }
    if (thumbs.length) { try { ExpoImage.prefetch(thumbs, 'memory-disk'); } catch (e) {} }

    // 2) Video ka shuru: scroll settle hone ke baad, ek-ek karke
    const my = runId;
    timer = setTimeout(async () => {
      const cellular = PERF.cellular();
      const net = NET.level();
      const low = PERF.quality();
      const bytes = low <= 360 ? 300 * 1024 : low <= 480 ? 450 * 1024 : 1024 * 1024;

      const cfg = PERF.cfg();
      const lead = Math.max(cfg.ahead, cfg.next ? 1 : 0);

      // (a) Agli swipe ke baad mount hone wali video (lead+1) ka sirf SHURU CDN par garam.
      // Isi chhoti request se net ki speed bhi naapi jaati hai.
      // Bahut kamzor net (bad) par ye bhi chhota (sirf speed naapne layak).
      const list = [];
      const warmBytes = net === 'bad' ? 96 * 1024 : bytes;
      const wi = index + lead + 1;
      // net theek/achha ho to poori downloads hi speed naap leti hain -> ye chhota test chhodo
      // (pehle ye pehle chalta tha aur scroll hote hi queue tak pahunchte hi nahi the)
      if (wi < videos.length && (net === 'poor' || net === 'bad')) {
        const uri = pickVideoUri(videos[wi], low, true, { cellular: PERF.cellular() });
        if (uri && !isHlsUri(uri) && !uri.startsWith('file:') && !warmed.has(uri)) list.push(uri);
      }

      for (const uri of list) {
        if (my !== runId) return; // user ne scroll kar diya
        ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        try {
          await warmOne(uri, warmBytes, ctrl ? ctrl.signal : undefined);
          remember(warmed, uri);
        } catch (e) {
          break; // abort / net error: baaki chhod do
        }
      }
      if (my !== runId) return;

      // Speed naapne ke BAAD faisla (net abhi kaisa hai)
      const net2 = NET.level();
      // YOUTUBE JAISA: aage ki videos ka SIRF SHURU (~3 sec) player-cache me (poori video nahi).
      //   achha net: WiFi 6, data 5 | theek: 4 | kamzor: 2 | bahut kamzor: 1
      // HLS videos ka MP4 roop (HLS cache nahi hota); chalte waqt bhi wahi mp4 chalega (pickVideoUri).
      const fullCount =
        net2 === 'good' ? 6 : net2 === 'ok' ? 4 : net2 === 'poor' ? 2 : 1;
      // HEAT: kamzor phone par 3 se zyada nahi
      const fullCountSafe = PERF.tier() === 'low' ? Math.min(fullCount, 3) : fullCount;
      const jobs = [];
      // AAPKA TAREEKA: chalti video ke baad ki AGLI 6 videos ka pehla ~3 sec (agli se hi shuru).
      // Aage badhte hi list bhi aage khisakti hai (4-5 par pahunche to phir agli 6).
      // (paas wali 1-2 ka player khud hi MP4 ka shuru cache me bharta hai, baaki ka chhupa player)
      const from = index + 1;
      for (let i = from; i < from + fullCountSafe && i < videos.length; i++) {
        const v = videos[i];
        if (!v || !v.id || getLocalVideo(v.id)) continue;
        // BILKUL wahi link jo feed player chunega (HLS ho to HLS) -> cache hit
        const uri = pickVideoUri(v, low, true, { cellular });
        if (!uri || uri.startsWith('file:')) continue;
        // paas wali (player bana hua) videos ka player khud yahi MP4 cache me bhar raha hai -> chhupa player nahi
        if (i <= index + lead) continue;
        jobs.push({ id: v.id, uri });
      }

      // Queue: chal raha kaam aage ki list me ho to rukta nahi
      warmFirstSeconds(jobs);
    }, START_DELAY_MS);
  } catch (e) {}
}

export const stopWarmAhead = () => { cancelAll(); stopDownloadAhead(); stopWarm(); };
