// components/live/SpeakMic.js
// Bolne par seat / tile ke kone me peela mic + awaaz ki lehrein (Tiki jaisa).
// Mute ho to kata hua mic. Sirf Reanimated (UI thread) -> JS par bojh nahi.
import React, { memo, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import ReAnimated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming, FadeIn, FadeOut } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';

const Wave = memo(function Wave({ p, delay, r }) {
  const st = useAnimatedStyle(() => {
    const v = (p.value + delay) % 1;
    return { opacity: v < 0.5 ? v * 2 : (1 - v) * 2, transform: [{ scale: 0.85 + v * 0.3 }] };
  });
  return <ReAnimated.View style={[styles.wave, { width: r, height: r, borderRadius: r / 2, marginLeft: -r / 2, marginTop: -r / 2 }, st]} />;
});

/** speaking: bol raha hai | muted: mic band | size: gola (default 18) */
export const SpeakMic = memo(function SpeakMic({ speaking, muted, hostMuted, size = 18, style }) {
  const p = useSharedValue(0);
  useEffect(() => {
    if (speaking && !muted) {
      p.value = 0;
      p.value = withRepeat(withTiming(1, { duration: 900, easing: Easing.linear }), -1, false);
    } else {
      p.value = 0;
    }
  }, [speaking, muted, p]);

  if (muted) {
    return (
      <View pointerEvents="none" style={[styles.box, { width: size, height: size, borderRadius: size / 2 }, hostMuted ? styles.hostMuted : styles.muted, style]}>
        <Ionicons name="mic-off" size={size * 0.62} color="#fff" />
      </View>
    );
  }
  if (!speaking) return null;
  return (
    <ReAnimated.View
      entering={FadeIn.duration(120)}
      exiting={FadeOut.duration(260)}
      pointerEvents="none"
      style={[styles.box, { width: size, height: size, borderRadius: size / 2 }, styles.on, style]}
    >
      <View style={styles.center} pointerEvents="none">
        <Wave p={p} delay={0} r={size * 1.5} />
        <Wave p={p} delay={0.5} r={size * 1.5} />
      </View>
      <Ionicons name="mic" size={size * 0.64} color="#3a2a00" />
    </ReAnimated.View>
  );
});

export default SpeakMic;

// ---- kaun bol raha hai (Agora uid list) - sirf wahi tile re-render jiska haal badla ----
export const talkStore = {
  ids: new Set(),
  sig: '',
  subs: new Set(),
  set(list) {
    const arr = (list || []).map(String).sort();
    const sig = arr.join(',');
    if (sig === this.sig) return;
    this.sig = sig;
    this.ids = new Set(arr);
    this.subs.forEach((f) => f());
  },
  has(id) { return this.ids.has(String(id)); },
  reset() { this.set([]); },
};
export function useTalking(id) {
  const key = id == null || id === '' ? '' : String(id);
  const [on, setOn] = useState(() => !!key && talkStore.has(key));
  useEffect(() => {
    if (!key) { setOn(false); return undefined; }
    const f = () => setOn((p) => { const n = talkStore.has(key); return p === n ? p : n; });
    f();
    talkStore.subs.add(f);
    return () => { talkStore.subs.delete(f); };
  }, [key]);
  return on;
}


const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center' },
  on: { backgroundColor: '#FFD43B', shadowColor: '#FFD43B', shadowOpacity: 0.9, shadowRadius: 6, elevation: 4 },
  muted: { backgroundColor: 'rgba(0,0,0,0.55)' },
  hostMuted: { backgroundColor: '#ff4d6d' },
  center: { position: 'absolute', left: '50%', top: '50%', width: 0, height: 0 },
  wave: { position: 'absolute', left: 0, top: 0, borderWidth: 1.5, borderColor: '#FFD43B' },
});
