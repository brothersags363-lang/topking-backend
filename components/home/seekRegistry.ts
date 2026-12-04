
import { VideoSeekBar } from './VideoSeekBar';

// ======================================================
// SEEK BAR (niche menu se chipka PEELA line)
// ======================================================
// Active video ka player yahan register hota hai. VideoSeekBar (jo niche
// menu me hai) isi ko sunta hai -> video ke hisaab se line chalti hai,
// time (0:12 / 0:30) dikhta hai, aur ungli se aage-peeche kar sakte ho.
export let seekTarget: { player: any; videoId: string } | null = null;
export const seekListeners = new Set<() => void>();
export const setSeekTarget = (t: { player: any; videoId: string } | null) => {
  seekTarget = t;
  seekListeners.forEach((fn) => fn());
};

export const fmtTime = (sec: number) => {
  const t = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};


// ======================================================
// LOADING LINE (TikTok jaisa): net slow ho to beech me gol spinner NAHI,
// niche seek line par safed chamakti line beech se dono taraf failti hai.
// FeedVideo (sirf current video) yahan batata hai, VideoSeekBar sunta hai.
// ======================================================
export let feedLoading = false;
let loadingOwner: string | null = null;
export const loadingListeners = new Set<() => void>();
export const setFeedLoading = (videoId: string, on: boolean) => {
  if (on) loadingOwner = videoId;
  else if (loadingOwner !== videoId) return; // purana video band karke naye ka loading na mitaye
  else loadingOwner = null;
  if (feedLoading === on) return;
  feedLoading = on;
  loadingListeners.forEach((fn) => fn());
};
