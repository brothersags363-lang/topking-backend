// components/live/GiftFly.js
// =====================================================================
// GIFT JISKO BHEJA USI PAR (Tiki jaisa)
// Gift bhejne wale ki seat (ya neeche gift button) se udkar paane wale ki seat par jaata hai,
// wahan bada hokar uchhalta hai, thoda rukta hai, phir gayab.
//
// Teeno room (LiveRoom / LivePrivate / MultiGuestRoom) me same:
//   1) seat / tile par:   const spot = useGiftSpot(seat.userId)   ->  <View ref={spot} collapsable={false}>
//   2) screen me ek baar: <GiftFlyLayer />
//   3) gift aane par:     giftFly({ giftId, toUid, fromUid })      (toUid khaali = sab seats)
//
// Halka: sirf Reanimated (UI thread), ek saath max 6, ek hi seat par 280ms me ek.
// =====================================================================
import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View, Dimensions } from 'react-native';
import ReAnimated, {
  Easing, runOnJS, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import GiftIcon from './GiftIcon';
import { gifts } from '../../assets/giftsData';

// ---- seat registry: uid -> View ref ----
const spots = new Map(); // uid -> Set(ref)
function addSpot(uid, ref) {
  if (!uid) return;
  let s = spots.get(uid);
  if (!s) { s = new Set(); spots.set(uid, s); }
  s.add(ref);
}
function removeSpot(uid, ref) {
  const s = spots.get(uid);
  if (!s) return;
  s.delete(ref);
  if (!s.size) spots.delete(uid);
}

/** Seat / tile ke View par lagao: <View ref={useGiftSpot(uid)} collapsable={false}> */
export function useGiftSpot(uid) {
  const ref = useRef(null);
  const id = uid ? String(uid) : '';
  useEffect(() => {
    if (!id) return undefined;
    addSpot(id, ref);
    return () => removeSpot(id, ref);
  }, [id]);
  return ref;
}

function measure(ref) {
  return new Promise((ok) => {
    const n = ref && ref.current;
    if (!n || typeof n.measureInWindow !== 'function') return ok(null);
    try {
      n.measureInWindow((x, y, w, h) => ok(w > 0 && h > 0 ? { x, y, w, h } : null));
    } catch (_) { ok(null); }
  });
}
async function rectOf(uid) {
  const s = spots.get(String(uid || ''));
  if (!s) return null;
  for (const r of s) {
    const m = await measure(r);
    if (m) return m;
  }
  return null;
}

// ---- emitter ----
const listeners = new Set();
const lastHit = new Map(); // toUid -> time

/**
 * giftFly({ giftId, toUid, fromUid, toUids })
 * toUid khaali aur toUids nahi -> sab seats (max 6)
 */
export function giftFly(opts) {
  if (!opts || !opts.giftId || !listeners.size) return;
  listeners.forEach((f) => { try { f(opts); } catch (_) {} });
}

const MAX_ACTIVE = 6;
const { width: SW, height: SH } = Dimensions.get('window');

const FlyItem = memo(function FlyItem({ item, onDone }) {
  const t = useSharedValue(0);
  const s = useSharedValue(0.6);
  const o = useSharedValue(1);
  const { sx, sy, dx, dy, size, icon } = item;

  useEffect(() => {
    // 1) udna (arc)  2) bada hokar uchhalna  3) rukna  4) gayab
    t.value = withTiming(1, { duration: 620, easing: Easing.out(Easing.cubic) });
    s.value = withSequence(
      withTiming(1, { duration: 620, easing: Easing.out(Easing.quad) }),
      withSpring(1.35, { damping: 6, stiffness: 220, mass: 0.6 }),
      withTiming(1.15, { duration: 160 }),
    );
    o.value = withDelay(1700, withTiming(0, { duration: 260 }, (fin) => {
      if (fin) runOnJS(onDone)(item.key);
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const st = useAnimatedStyle(() => {
    const p = t.value;
    // quadratic bezier, beech ka point upar uthta hai (arc)
    const cx = (sx + dx) / 2;
    const cy = Math.min(sy, dy) - 90;
    const q = 1 - p;
    const x = q * q * sx + 2 * q * p * cx + p * p * dx;
    const y = q * q * sy + 2 * q * p * cy + p * p * dy;
    return {
      opacity: o.value,
      transform: [
        { translateX: x - size / 2 },
        { translateY: y - size / 2 },
        { scale: s.value },
      ],
    };
  });

  return (
    <ReAnimated.View pointerEvents="none" style={[styles.item, { width: size, height: size }, st]}>
      <GiftIcon source={icon} style={{ width: size, height: size }} />
    </ReAnimated.View>
  );
});

export const GiftFlyLayer = memo(function GiftFlyLayer() {
  const [items, setItems] = useState([]);
  const boxRef = useRef(null);
  const activeRef = useRef(0);
  const seq = useRef(0);

  const onDone = useCallback((key) => {
    activeRef.current = Math.max(0, activeRef.current - 1);
    setItems((p) => p.filter((i) => i.key !== key));
  }, []);

  useEffect(() => {
    const onFly = async (opts) => {
      const gd = gifts.find((g) => String(g.id) === String(opts.giftId));
      if (!gd || !gd.icon) return;
      const box = (await measure(boxRef)) || { x: 0, y: 0, w: SW, h: SH };

      let targets = [];
      if (opts.toUid && String(opts.toUid) !== 'ALL') targets = [String(opts.toUid)];
      else if (Array.isArray(opts.toUids) && opts.toUids.length) targets = opts.toUids.map(String);
      else targets = Array.from(spots.keys());
      targets = targets.filter((u) => u && u !== 'ALL' && u !== String(opts.fromUid || '')).slice(0, 6);
      if (!targets.length) return;

      const from = opts.fromUid ? await rectOf(opts.fromUid) : null;
      const sx0 = from ? from.x + from.w / 2 : box.x + box.w / 2;
      const sy0 = from ? from.y + from.h / 2 : box.y + box.h - 90; // neeche gift button ke paas se

      const now = Date.now();
      const add = [];
      for (const uid of targets) {
        if (activeRef.current + add.length >= MAX_ACTIVE) break;
        if (now - (lastHit.get(uid) || 0) < 280) continue; // combo spam par har tap nahi
        const r = await rectOf(uid);
        if (!r) continue;
        lastHit.set(uid, now);
        const size = Math.max(44, Math.min(r.w, r.h, 140) * 0.72);
        add.push({
          key: `g${++seq.current}`,
          icon: gd.icon,
          size,
          sx: sx0 - box.x,
          sy: sy0 - box.y,
          dx: r.x + r.w / 2 - box.x,
          dy: r.y + r.h / 2 - box.y,
        });
      }
      if (lastHit.size > 200) lastHit.clear();
      if (!add.length) return;
      activeRef.current += add.length;
      setItems((p) => [...p, ...add]);
    };
    listeners.add(onFly);
    return () => listeners.delete(onFly);
  }, []);

  return (
    <View ref={boxRef} collapsable={false} pointerEvents="none" style={styles.layer}>
      {items.map((it) => <FlyItem key={it.key} item={it} onDone={onDone} />)}
    </View>
  );
});

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFillObject, zIndex: 99997, elevation: 99997 },
  item: { position: 'absolute', left: 0, top: 0 },
});
