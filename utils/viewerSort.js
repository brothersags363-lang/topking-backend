// utils/viewerSort.js
// Live room ki viewers / listeners list ka order (LiveRoom, LivePrivate, MultiGuestRoom - sab me same).
//
// 1) SVIP sabse upar: SVIP5 > SVIP4 > SVIP3 > SVIP2 > SVIP1  (SVIP level se aata hai, utils/svip.js)
// 2) Same SVIP (ya koi SVIP nahi) -> jisne is room me sabse zyada gift (stars) bheje wo upar
// 3) Phir bhi barabar -> bada level upar
// 4) Phir bhi barabar -> jo baad me aaya wo upar (pehle jaisa)
//
//   sortViewers(audienceArray, roomData?.topGifters)
import { svipForLevel } from './svip';

const joinedMs = (u) => {
  const j = u && u.joinedAt;
  if (!j) return 0;
  if (typeof j === 'number') return j;
  if (typeof j.toMillis === 'function') return j.toMillis();
  if (typeof j.seconds === 'number') return j.seconds * 1000;
  return Number(j) || 0;
};

export const sortViewers = (users, gifters) => {
  const g = gifters || {};
  const starsOf = (uid) => Number(g[uid] && g[uid].stars) || 0;
  return (users || [])
    .map((u) => ({
      u,
      svip: svipForLevel(u.level),
      stars: starsOf(u.uid),
      level: Number(u.level) || 0,
      at: joinedMs(u),
    }))
    .sort((a, b) =>
      (b.svip - a.svip) ||
      (b.stars - a.stars) ||
      (b.level - a.level) ||
      (b.at - a.at)
    )
    .map((x) => x.u);
};

export default sortViewers;
