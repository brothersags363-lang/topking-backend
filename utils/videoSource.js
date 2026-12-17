import { getLocalVideo } from './videoCache';
import { getWarmedUri } from './videoWarm';
// Feed ke liye video ka sahi URL chunta hai.
//  - Cloudflare Stream ne multi-quality (HLS) bana di ho (hlsReady === true) -> .m3u8
//    (net / phone ke hisaab se quality khud badalti hai)
//  - Warna R2 mp4 (fallback) -> video hamesha chalti hai, naya ho ya purana.
//  - Purane docs me jo link pub-xxxx.r2.dev ka saved he, use cdn.topkingapp.com se badal do
//    (Cloudflare cache -> tez). r2.dev ko Disable mat karna.

const CDN_BASE = 'https://cdn.topkingapp.com';
const R2_DEV_RE = /^https?:\/\/pub-[a-z0-9]+\.r2\.dev/i;

// pub-....r2.dev wala link -> cdn.topkingapp.com. Baaki har link jaisa hai waisa.
// BINA DP walon ki NAKLI photo: bahar ki websites (liara / ui-avatars / flaticon) India me dheemi /
// atakti -> DP KAALI dikhti thi. Database me pehle se likhe in links ko apne CDN ki photo se badlo.
export const DEFAULT_DP = CDN_BASE + '/static/default-avatar.png';
const FAKE_DP_RE = /^https?:\/\/(avatar\.iran\.liara\.run|ui-avatars\.com|cdn-icons-png\.flaticon\.com\/512\/(3135\/3135715|149\/149071))/i;

export const fixCdn = (u) => {
  if (typeof u !== 'string') return u;
  if (FAKE_DP_RE.test(u)) return DEFAULT_DP;
  return R2_DEV_RE.test(u) ? u.replace(R2_DEV_RE, CDN_BASE) : u;
};

// Har video ka quality-faisla PEHLI baar hi pakka: chalte-chalte source badla to video restart hoti.
// low = true (slow phone / mobile data / atakna) -> 480p, warna 720p.
const _picked = new Map();
// peek = true: sirf dekho kaunsa URL banta hai, faisla pakka (freeze) mat karo (prefetch ke liye)
// FEED (For You) ka MP4: warmAhead bhi BILKUL yahi link garam karta hai -> dono ek hi file = cache hit.
export function feedMp4(item, q, cellular) {
  if (!item) return undefined;
  let u;
  // TIKTOK JAISA: quality SIRF net ki asli speed se (PERF.quality): achha net (WiFi ho ya mobile data) = HD.
  // Pehle mobile data par hamesha 480p tha -> 4G par bhi quality giri hui dikhti thi. Ab nahi.
  //   q 720 = HD | 480 = net kamzor (<1.6 Mbps) | 360 = bahut kamzor (<0.7 Mbps)
  if (q <= 360 && item.videoUrl360) u = item.videoUrl360;
  else if (q <= 480 && item.videoUrl480) u = item.videoUrl480;
  else u = item.videoUrl || item.video || item.videoUrl480;
  return typeof u === 'string' && u ? fixCdn(u) : undefined;
}

// feed = {}: For You. TIKTOK JAISA: HLS (360/540/720/1080, net ke hisaab se khud badalti - quality
// zabardasti kam nahi, net achha to HD, beech me net gire to agla tukda halka -> rukti nahi).
// Android par HLS bhi player-cache me jaata hai -> aage ki videos ka shuru pehle se (videoWarm) = turant.
export const pickVideoUri = (item, low, peek, feed) => {
  if (!item) return undefined;
  const id = item.id || item.videoUrl || item.video;
  const cacheKey = feed ? 'f:' + id : id;
  if (!peek && id && _picked.has(cacheKey)) {
    const c = _picked.get(cacheKey);
    // file phone se hat gayi (cache saaf) to dobara chuno
    if (!(typeof c === 'string' && c.startsWith('file:') && !getLocalVideo(item.id))) return c;
  }
  // q: 360 / 480 / 720 (purane code se true = 480, false/undefined = 720)
  const q = typeof low === 'number' ? low : low ? 480 : 720;
  let uri;
  const local = getLocalVideo(item.id); // phone me poori utri ho to wahi (turant chalegi)
  const warm = getWarmedUri(item.id);    // shuru ke 3 sec player-cache me (videoWarm) -> wahi mp4
  if (local) {
    uri = local;
  } else if (warm) {
    uri = warm;
  } else if (item.hlsReady === true && typeof item.hlsUrl === 'string' && item.hlsUrl) {
    uri = fixCdn(item.hlsUrl); // r2.dev (test link) -> cdn
  } else if (feed && feedMp4(item, q, false)) {
    uri = feedMp4(item, q, false); // HLS nahi bana -> mp4 (net ke hisaab se 360/480/HD)
  } else if (q <= 360 && typeof item.videoUrl360 === 'string' && item.videoUrl360) {
    uri = fixCdn(item.videoUrl360);
  } else if (q <= 480 && typeof item.videoUrl480 === 'string' && item.videoUrl480) {
    uri = fixCdn(item.videoUrl480);
  } else {
    uri = fixCdn(item.videoUrl || item.video);
  }
  if (!peek && id && uri) {
    if (_picked.size > 300) _picked.clear();
    _picked.set(cacheKey, uri);
  }
  return uri;
};

export const isHlsUri = (uri) => typeof uri === 'string' && uri.includes('.m3u8');
