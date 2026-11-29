import React, { memo, useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useFrameInfo, useFrameSpec, ADMIN_FRAMES } from './adminFrames';

// ============================================================
// LEVEL FRAME - poore app me EK hi rule:
//   1) User ne frame band kiya ('off')            -> koi frame nahi
//   2) User ne apna frame chuna (lv30/lv40/lv50 ya admin ka diya) -> wahi
//   3) Kuch chuna nahi (AUTO): admin ne frame diya ho to wo, warna level se:
//        Level 30 - 39 -> lv30 (Sky Blue), 40 - 49 -> lv40 (Royal Blue), 50+ -> lv50 (SVIP1)
//        Level 30 se kam -> koi frame nahi
// Admin ka diya frame user ke "Mere Frames" me bhi aata hai, wahan se wo badal sakta hai.
// ============================================================

const STATIC = {
  30: require('../assets/frames/lv30.webp'),
  40: require('../assets/frames/lv40.webp'),
  50: require('../assets/frames/lv50.webp'),   // SVIP 1
  // SVIP 2 / 3 / 4 ke frames (privileges + SVIP page me dikhte hain)
  60: require('../assets/frames/svip2.webp'),
  65: require('../assets/frames/svip3.webp'),
  70: require('../assets/frames/svip4.webp'),
};

// FIT v3: har frame image me DP kahan aur kitni badi baithe - poori image ka fraction.
//   cx, cy = DP ka center,  d = DP ka diameter (frame image ki chaudai ka hissa).
// Har frame ke andar ke khule hole ko image se naap kar (ek hi formula se) nikala hai:
//   d = hole ko poora dhakne wala gola + thoda (DP ka kinara ring ke NEECHE chhupe, ring ke BAHAR na nikle).
// Pehle har frame ka d alag tarike se naapa tha (+ 0.84 overlap) -> lv30/lv40 me DP ring ke bahar nikalti thi,
// Gold Heart / Wings me side me khali gap dikhta tha. Ab sab frames DP ke saath ek jaisa baithte hain.
export const LEVEL_FIT = {
  // naye blue frames (Lv.30 halka blue, Lv.40 gehra blue) - hole naap kar (+6.6% ring ke neeche)
  30: { cx: 0.499, cy: 0.536, d: 0.780 },
  40: { cx: 0.499, cy: 0.535, d: 0.785 },
  50: { cx: 0.504, cy: 0.548, d: 0.730 }, // naya SVIP1 (bronze) frame
  60: { cx: 0.498, cy: 0.496, d: 0.610 },
  65: { cx: 0.498, cy: 0.496, d: 0.610 },
  70: { cx: 0.498, cy: 0.496, d: 0.605 },
};
// d ab seedha DP ka size hai, isliye overlap 1 (purane callers ke liye naam rakha hai)
const RING_OVERLAP = 1;

// frame image + DP size -> frame ko kahan aur kitna bada rakhna hai (box ke center = DP ka center)
export const fitRect = (fit, photo, box, overlap = RING_OVERLAP) => {
  const side = (photo / fit.d) * overlap;
  return { position: 'absolute', width: side, height: side, left: box / 2 - fit.cx * side, top: box / 2 - fit.cy * side };
};

// source (require id) -> fit. Frames & Entries jaise preview bhi isi se DP fit karte hain.
const SRC_FIT = new Map();
Object.keys(STATIC).forEach((k) => SRC_FIT.set(STATIC[k], LEVEL_FIT[k]));
Object.keys(ADMIN_FRAMES).forEach((k) => {
  const f = ADMIN_FRAMES[k];
  if (f.fit) { SRC_FIT.set(f.still, f.fit); SRC_FIT.set(f.img, f.fit); }
});
export const fitForSource = (src) => (src != null ? SRC_FIT.get(src) || null : null);
// ANIMATED FRAMES HATA DIYE: ab har jagah sirf halka static WEBP (smooth scroll, kam RAM, koi flicker nahi).
// ANIM purane callers ke liye STATIC ka hi naam hai.
const ANIM = STATIC;

const FIT_AVATAR_RATIO = 1.33; // sirf fallback: jab photo size pata na ho tab frame box / avatar size

// Angel pendant ko DP ke bilkul barabar fit karne ke liye asli DP (photo) size chahiye.
// Har jagah frame box alag ratio ka hota hai (seat 1.7x, chat 1.7x, profile 1.3x ...), isliye
// 1.33 maan lena galat tha -> seat par angel DP se bahut bada dikhta tha.
// Style object wali jagah (seat / chat / list) framePhoto(style, photoSize) se size yaad rakhte hain,
// baaki jagah <LevelFrame photo={84} .../> prop se do.
const PHOTO_OF = new WeakMap();
export const framePhoto = (style, photo) => {
  if (style && typeof style === 'object') PHOTO_OF.set(style, photo);
  return style;
};
export const MIN_FRAME_LEVEL = 30;
// Jitna level, utna frame (My Privileges page ke hisaab se): 30 / 40 / 50 (SVIP1) / 60 (SVIP2) / 65 (SVIP3) / 70 (SVIP4)
export const FRAME_TIERS = [30, 40, 50, 60, 65, 70];
export const FRAME_TIER_LABEL = { 30: 'Sky Blue', 40: 'Royal Blue', 50: 'SVIP 1', 60: 'SVIP 2', 65: 'SVIP 3', 70: 'SVIP 4' };
export const FRAME_IMAGES = { STATIC, ANIM };

// level -> tier (30 / 40 / 50 / 60 / 65 / 70) ya 0 (frame nahi)
export const getTier = (level = 0) => {
  const lv = Number(level) || 0;
  let t = 0;
  for (let i = 0; i < FRAME_TIERS.length; i += 1) if (lv >= FRAME_TIERS[i]) t = FRAME_TIERS[i];
  return t;
};

// uid do -> frame apne aap (server ki chhoti map se, koi extra Firestore read nahi).
// special: chat/seat data me aaya admin frame key (map aane tak ka fallback) - optional.
// lookup (default true): AUTO me level prop 30 se kam ho aur uid diya ho to user ka asli level
// (cached, ek hi baar read) dekh leta hai - feed / list jaisi jagah jahan level stale ho sakta hai.
// Live room jaisi tez screens me lookup={false} do: level se turant frame, koi Firestore read nahi
// (user ki choice / admin frame phir bhi dikhega, kyunki wo map se aata hai).
// animated prop ab ignore hota hai: har jagah static WEBP frame.
const LevelFrame = ({ level = 0, size, style, animated = false, uid, special, lookup = true, photo }) => {
  const propLv = Number(level) || 0;
  const spec = useFrameSpec(uid, special);
  // FIX: user ka ASLI level wallets/{uid}.level me hai (users doc ka level kabhi update nahi hota tha,
  // isliye 33 level wale ka frame gayab / lock, aur 30 wale ko purane level ka 50 frame dikhta tha).
  // uid ho to hamesha asli level lao (cached, 1 read / 5 min). lookup={false} wali jagah (live room)
  // prop level turant use hota hai, asli level aate hi theek ho jata hai.
  const info = useFrameInfo(uid && (lookup || propLv < MIN_FRAME_LEVEL || !!spec) ? uid : undefined);
  void animated; // animated frames band - prop sirf purane callers ke liye

  if (spec === 'off') return null;
  const realLv = info.loaded && info.level != null ? Number(info.level) || 0 : null;
  // asli level pata ho to wahi sach; warna prop level (live room me wallet se aata hai)
  const lv = realLv != null ? realLv : propLv;
  const levelTier = getTier(lv);

  const adminKey = spec && ADMIN_FRAMES[spec] ? spec : null;
  let chosenTier = spec && /^lv\d+$/.test(spec) && STATIC[Number(spec.slice(2))] ? Number(spec.slice(2)) : 0;
  // user ne jo level frame chuna tha wo uske ASLI level se bada nahi ho sakta (level gira to frame bhi)
  if (chosenTier && realLv != null && chosenTier > levelTier) chosenTier = levelTier;
  const tier = adminKey ? 0 : chosenTier || levelTier;
  if (!adminKey && !tier) return null;

  const flat = StyleSheet.flatten(style) || {};
  const S = size || flat.width || 50;
  const box = [style, { width: S, height: flat.height || S }];

  if (adminKey) {
    const def = ADMIN_FRAMES[adminKey];
    const src = def.still || def.img;
    // FIT: pendant ka hole image ke center me nahi hota -> hole ko photo ke bilkul beech me laao.
    // Photo = box / FIT_AVATAR_RATIO maana gaya (FramedAvatar 1.35, profile 1.3). Hole thoda chhota => ring photo ke kinare par baithti hai.
    if (def.fit) {
      const P = Number(photo) || (style && typeof style === 'object' && PHOTO_OF.get(style)) || S / FIT_AVATAR_RATIO;
      return (
        <View pointerEvents="none" style={box}>
          <ExpoImage
            key={`afr-${adminKey}`}
            source={src}
            contentFit="fill"
            autoplay={false}
            cachePolicy="memory-disk"
            transition={0}
            style={fitRect(def.fit, P, S, RING_OVERLAP)}
          />
        </View>
      );
    }
    return (
      <View pointerEvents="none" style={box}>
        <ExpoImage
          key={`afr-${adminKey}`}
          source={src}
          contentFit="contain"
          autoplay={false}
          cachePolicy="memory-disk"
          transition={0}
          style={{ width: '100%', height: '100%' }}
        />
      </View>
    );
  }

  // DP ke size se frame (har jagah ek jaisa: DP hole me, ring kinare par)
  const P = Number(photo) || (style && typeof style === 'object' && PHOTO_OF.get(style)) || S / FIT_AVATAR_RATIO;
  return (
    <View pointerEvents="none" style={box}>
      <ExpoImage
        // key: tier badalne par image naye sire se load ho (purana frame atka na rahe)
        key={`frame-${tier}`}
        source={STATIC[tier]}
        contentFit="fill"
        autoplay={false}
        cachePolicy="memory-disk"
        transition={0}
        style={fitRect(LEVEL_FIT[tier], P, S)}
      />
    </View>
  );
};

// ---- FRAME KI JAGAH (profile jaisi badi jagah ke liye) ----
// Frame DP ke bahar kitna failta hai (upar / neeche / left / right, dp me). LevelFrame jaisa hi hisaab.
// Isse profile header frame ke liye utni hi jagah chhodta hai -> frame upar ka naam / neeche ka text nahi dhakta.
const NO_EXTENT = { top: 0, bottom: 0, left: 0, right: 0 };
export function frameExtent(spec, lv, photo) {
  if (spec === 'off' || !photo) return NO_EXTENT;
  let fit = null;
  let overlap = RING_OVERLAP;
  const def = spec && ADMIN_FRAMES[spec];
  if (def) {
    if (!def.fit) return NO_EXTENT;
    fit = def.fit;
    overlap = RING_OVERLAP;
  } else {
    const levelTier = getTier(lv);
    let t = spec && /^lv\d+$/.test(spec) && STATIC[Number(spec.slice(2))] ? Number(spec.slice(2)) : 0;
    if (t > levelTier) t = levelTier;
    t = t || levelTier;
    if (!t) return NO_EXTENT;
    fit = LEVEL_FIT[t];
  }
  const side = (photo / fit.d) * overlap;
  const half = photo / 2;
  return {
    top: Math.max(0, Math.ceil(fit.cy * side - half)),
    bottom: Math.max(0, Math.ceil((1 - fit.cy) * side - half)),
    left: Math.max(0, Math.ceil(fit.cx * side - half)),
    right: Math.max(0, Math.ceil((1 - fit.cx) * side - half)),
  };
}
export function useFrameExtent(uid, level, photo) {
  const spec = useFrameSpec(uid);
  const info = useFrameInfo(uid || undefined);
  const lv = info.loaded && info.level != null ? Number(info.level) || 0 : Number(level) || 0;
  return useMemo(() => frameExtent(spec, lv, photo), [spec, lv, photo]);
}

// PREVIEW (Frames & Entries, admin page, privileges page): frame poore box me, DP uske hole ke size ki.
// Frame box se bahar nahi jata, isliye card / list me safe.
//   <FramePreview uri={dp} source={FRAME_IMAGES.STATIC[50]} size={84} />
export const FramePreview = memo(function FramePreview({ uri, source, size = 84, fallback, fit, overlap }) {
  const f = fit || fitForSource(source);
  const ov = overlap || RING_OVERLAP;
  // fit na mile (anjaan frame) to purana tarika: DP 72%, frame contain
  const P = f ? (size * f.d) / ov : size * 0.72;
  const left = f ? f.cx * size - P / 2 : (size - P) / 2;
  const top = f ? f.cy * size - P / 2 : (size - P) / 2;
  const img = uri ? { uri } : fallback;
  return (
    <View style={{ width: size, height: size }}>
      {img ? (
        <ExpoImage
          source={img}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={0}
          style={{ position: 'absolute', left, top, width: P, height: P, borderRadius: P / 2, backgroundColor: '#333' }}
        />
      ) : null}
      {source ? (
        <ExpoImage
          source={source}
          contentFit="fill"
          autoplay={false}
          cachePolicy="memory-disk"
          transition={0}
          style={{ position: 'absolute', left: 0, top: 0, width: size, height: size }}
        />
      ) : null}
    </View>
  );
});

export default memo(LevelFrame);
