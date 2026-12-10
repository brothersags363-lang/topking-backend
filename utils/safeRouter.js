// utils/safeRouter.js
// DOUBLE-TAP GUARD: screen dheere khule aur user dobara tap kare to wahi screen
// 3-4 baar push ho jati thi -> phir back 4-6 baar dabana padta tha.
// Ye hook expo-router ke useRouter jaisa hi hai, bas ek hi jagah (same target) par
// LOCK_MS ke andar dobara push/replace/navigate ko ignore kar deta hai.
// Baaki sab (back, canGoBack, setParams, dismiss...) bina badlav ke chalte hain.
import { useMemo } from 'react';
import { useRouter as useExpoRouter } from 'expo-router';

const LOCK_MS = 1200;
let lastKey = null;
let lastAt = 0;

function keyOf(target) {
  try {
    return typeof target === 'string' ? target : JSON.stringify(target);
  } catch (e) {
    return String(target);
  }
}

function allowed(target) {
  const now = Date.now();
  const key = keyOf(target);
  if (key === lastKey && now - lastAt < LOCK_MS) return false;
  lastKey = key;
  lastAt = now;
  return true;
}

// TURANT KHULNA (TikTok jaisa): jis screen par ja rahe hain uska data navigation ke SAATH hi
// mangwana shuru (screen banne / animation ke time me data aa jaata hai).
function warmFor(target) {
  try {
    if (!target || typeof target !== 'object') return;
    const path = String(target.pathname || '');
    const params = target.params || {};
    if (/userProfile$/.test(path) && params.userId) {
      const { prefetchProfile } = require('./profilePrefetch');
      prefetchProfile(String(params.userId), 'both');
    } else if (/(LiveRoom|LivePrivate|MultiGuestRoom|videolive)$/.test(path) && params.id) {
      const { prefetchLiveRoom } = require('./serverFirst');
      prefetchLiveRoom(String(params.id)).catch(() => {});
      // aawaz turant: Agora token bhi abhi se (room khulte hi join, token ka wait nahi)
      try { require('./agoraToken').prefetchAgoraToken(String(params.id)); } catch (e) {}
    }
  } catch (e) {}
}

export function useRouter() {
  const router = useExpoRouter();
  return useMemo(() => {
    const safe = Object.create(router); // baaki methods prototype se mil jate hain
    ['push', 'replace', 'navigate'].forEach((m) => {
      const orig = router[m];
      if (typeof orig !== 'function') return;
      safe[m] = (...args) => {
        if (!allowed(args[0])) return undefined;
        warmFor(args[0]);
        return orig.apply(router, args);
      };
    });
    return safe;
  }, [router]);
}

export default useRouter;
