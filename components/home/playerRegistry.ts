import { stopWarmAhead } from '../../utils/warmAhead';
import React from 'react';
import { AppState } from 'react-native';


// ======================================================
// AUDIO FIX: sab feed players ek registry me.
// Swipe par pichhle video ki awaaz React re-render ka intezaar nahi
// karti -> turant (synchronously) band/mute hoti hai.
// ======================================================
export const feedPlayers = new Map<string, any>();

// activeId ke alawa sab players turant pause + mute
export const silenceOthers = (activeId: string | null | undefined) => {
  feedPlayers.forEach((p, id) => {
    if (id === activeId) return;
    try { p.muted = true; } catch (e) {}
    try { p.pause(); } catch (e) {}
  });
};

// FOCUS GUARD: feed screen jab focus me NAHI hai to koi bhi code video play
// na kar sake. Blur hote hi sab players turant pause + mute.
export let feedFocused = true;
export const setFeedFocused = (v: boolean) => {
  feedFocused = v;
  if (!v) silenceOthers(null); // null = koi exception nahi -> sab band
  if (!v) stopWarmAhead(); // dusre page par ho to peeche ka prefetch bhi band
};

// BACKGROUND FIX: app chhoda / power button se screen band -> For You ki SAARI videos turant
// pause + mute. Pehle background me koi nahi rokta tha aur 1-sec wala watchdog kuch der baad
// video dobara chala deta tha = jeb me phone, achanak awaaz.
let appActive = AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
export const isAppActive = () => appActive;
try {
  AppState.addEventListener('change', (st) => {
    if (st === 'active') { appActive = true; return; }
    if (st === 'background' || st === 'inactive') {
      appActive = false;
      silenceOthers(null); // sab band (koi exception nahi)
    }
  });
} catch (e) {}

// INSTA: swipe par naya video React re-render ka wait kiye bina TURANT chalu
// (registry ke player par seedha unmute + play)
export const playActiveNow = (activeId: string | null | undefined) => {
  if (!activeId || !feedFocused || !appActive) return; // background me kabhi play nahi
  const p = feedPlayers.get(activeId);
  if (!p) return;
  try { p.muted = false; } catch (e) {}
  try { p.play(); } catch (e) {}
};

// Sirf awaaz band/chalu (video wahi rahe) -> swipe ke beech me halka
export const setActiveMuted = (activeId: string | null | undefined, muted: boolean) => {
  if (!activeId) return;
  const p = feedPlayers.get(activeId);
  if (!p) return;
  try { p.muted = muted; } catch (e) {}
};


// DEBUG LABEL (sirf official account): har video par chhota likha - kahan se chali, kitne ms me shuru
export let feedDebug = false;
export const setFeedDebug = (v: boolean) => { feedDebug = !!v; };
