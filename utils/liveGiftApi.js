// utils/liveGiftApi.js
// Live gift ka PAISA server (POST /live/gift) kaatta hai - phone wallet nahi chhoota.
// requestId har batch ka ek hi rehta hai, isliye network fail par retry karne se double charge nahi hota.
import { callApi } from './api';

const makeRequestId = () => 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// throws: err.code === 'NO_STARS' (stars kam), ya koi aur error
export async function chargeLiveGift({ roomId, giftId, taps = 1, receiverIds }) {
  const body = {
    roomId,
    giftId: String(giftId),
    taps: Math.max(1, Math.floor(Number(taps) || 1)),
    receiverIds,
    requestId: makeRequestId(),
  };
  let lastErr = null;
  for (let i = 0; i < 3; i++) {
    try {
      return await callApi('/live/gift', body);
    } catch (e) {
      lastErr = e;
      // server ne saaf mana kiya (400/404...) => retry nahi. Network / 5xx (Render so raha tha) => retry.
      if (e && e.status && e.status < 500) throw e;
      await sleep(1500);
    }
  }
  // jawab pakka nahi (net / timeout / 5xx): ho sakta hai server par gift HO CHUKA ho.
  // body saath bhejo -> confirmGiftLater usi requestId se dobara pakka karega (double charge nahi hota)
  if (lastErr) lastErr.giftBody = body;
  throw lastErr;
}

// Server ne SAAF mana kiya (stars kam / galat gift / ban) -> tabhi stars wapas ghatao.
// Timeout / net / 5xx = pata nahi -> ghatao MAT (pehle yahi hota tha: gift ho jaata tha par
// seat ke stars 50/100/500 dikh kar baad me ghat jaate the ya gayab ho jaate the).
export const isGiftRefused = (e) => !!(e && e.status && e.status < 500);

// Pakka nahi hua gift peeche se usi requestId ke saath dobara (5s, 20s, 60s). Server ne baad me
// saaf mana kiya to hi onRefused() (stars wapas). Ho gaya / phir bhi pata nahi -> kuch nahi.
export function confirmGiftLater(err, onRefused) {
  const body = err && err.giftBody;
  if (!body) return;
  const delays = [5000, 20000, 60000];
  let n = 0;
  const step = () => {
    setTimeout(async () => {
      try {
        await callApi('/live/gift', body);
      } catch (e) {
        if (isGiftRefused(e)) { try { onRefused && onRefused(e); } catch (_) {} return; }
        n += 1;
        if (n < delays.length) step();
      }
    }, delays[n]);
  };
  step();
}
