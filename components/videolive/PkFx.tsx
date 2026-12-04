// @ts-nocheck
// PK effects (Tiki jaisa):
//  1) PkBarSparks: score bar ka beech wala hissa gift par idhar-udhar hota hai -> wahan se roshni ki
//     chingariyan udti hain + halki chamak. Sab native driver (60fps, JS par load nahi).
//  2) PkFirstBlood: beech me EK "First Blood x2.0" pill + "PK score of the first gift x2.0".
//     Har host ka PEHLA gift double. Pill us host ki jiske room me ho; uska pehla gift aate hi hatti hai.
import React, { memo, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PK_BAR_H, width } from './constants';
import { BOMB_BOOM_AT } from './PkLoserPunish';

const N = 10;
const BLUE = '#1E8CFF';
const PINK = '#FF2D75';

// Beech (neela | laal jod) par HAMESHA udti chhoti chingariyan. Har particle ka apna loop (alag delay /
// disha / rang) -> lagatar jalta hua dikhe. Native driver loops = JS thread free.
const IDLE_N = 9;
const IdleSparks = memo(function IdleSparks({ jx, live }: any) {
  const parts = useRef(
    Array.from({ length: IDLE_N }, (_, i) => ({
      t: new Animated.Value(0),
      dx: (Math.random() - 0.5) * 34,
      dy: -(6 + Math.random() * 18) * (i % 2 ? 1 : -1), // upar aur neeche dono taraf
      delay: Math.round((i / IDLE_N) * 700 + Math.random() * 120),
      dur: 520 + Math.round(Math.random() * 380),
      size: 2.5 + Math.random() * 2.5,
      color: i % 3 === 0 ? '#9FD0FF' : i % 3 === 1 ? '#FFB3CC' : '#FFF6C9',
    }))
  ).current;
  useEffect(() => {
    if (!live) return;
    const loops = parts.map((pt) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(pt.delay),
          Animated.timing(pt.t, { toValue: 1, duration: pt.dur, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.timing(pt.t, { toValue: 0, duration: 0, useNativeDriver: true }),
        ])
      )
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [live]);
  if (!live) return null;
  return (
    <>
      {parts.map((pt, i) => (
        <Animated.View
          key={i}
          style={[
            fx.spark,
            {
              width: pt.size,
              height: pt.size,
              borderRadius: pt.size,
              top: PK_BAR_H / 2 - pt.size / 2,
              left: -pt.size / 2,
              backgroundColor: pt.color,
              opacity: pt.t.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 1, 0] }),
              transform: [
                { translateX: jx },
                { translateX: pt.t.interpolate({ inputRange: [0, 1], outputRange: [0, pt.dx] }) },
                { translateY: pt.t.interpolate({ inputRange: [0, 1], outputRange: [0, pt.dy] }) },
                { scale: pt.t.interpolate({ inputRange: [0, 1], outputRange: [1, 0.3] }) },
              ],
            },
          ]}
        />
      ))}
    </>
  );
});

export const PkBarSparks = memo(function PkBarSparks({ pkBarAnim, my, opp, live = true }: any) {
  const parts = useRef(
    Array.from({ length: N }, () => ({
      x: new Animated.Value(0),
      y: new Animated.Value(0),
      o: new Animated.Value(0),
      s: new Animated.Value(1),
    }))
  ).current;
  const flare = useRef(new Animated.Value(0)).current;
  const prev = useRef({ my, opp, ready: false });
  const [color, setColor] = useState('#fff');

  useEffect(() => {
    const p = prev.current;
    const dMy = Number(my || 0) - Number(p.my || 0);
    const dOpp = Number(opp || 0) - Number(p.opp || 0);
    prev.current = { my, opp, ready: true };
    if (!p.ready || (dMy <= 0 && dOpp <= 0)) return; // pehli baar / score kam hua (reset) -> kuch nahi
    // jis side ko gift mila, chingariyan usi rang ki aur usi taraf zyada
    const dir = dMy >= dOpp ? 1 : -1;
    setColor(dMy >= dOpp ? '#BFE0FF' : '#FFC2D6');

    const anims = parts.map((pt) => {
      const ang = (Math.random() - 0.5) * Math.PI * 1.4; // aage ki taraf phaila hua
      const dist = 22 + Math.random() * 38;
      pt.x.setValue(0);
      pt.y.setValue(0);
      pt.o.setValue(1);
      pt.s.setValue(0.6 + Math.random() * 0.8);
      const dur = 520 + Math.random() * 380;
      return Animated.parallel([
        Animated.timing(pt.x, { toValue: Math.cos(ang) * dist * dir, duration: dur, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(pt.y, { toValue: Math.sin(ang) * dist * 0.8, duration: dur, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(pt.o, { toValue: 0, duration: dur, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        Animated.timing(pt.s, { toValue: 0.2, duration: dur, useNativeDriver: true }),
      ]);
    });
    flare.setValue(0);
    Animated.parallel([
      ...anims,
      Animated.timing(flare, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
  }, [my, opp]);

  const jx = pkBarAnim.interpolate({ inputRange: [0, 100], outputRange: [0, width], extrapolate: 'clamp' });

  return (
    <View pointerEvents="none" style={fx.layer}>
      {/* lagatar udti chingariyan (PK chalte waqt) */}
      <IdleSparks jx={jx} live={live} />
      {/* chamak (beech se phailti roshni) */}
      <Animated.View
        style={[
          fx.flare,
          {
            opacity: flare.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.9, 0] }),
            transform: [{ translateX: jx }, { scale: flare.interpolate({ inputRange: [0, 1], outputRange: [0.4, 2.2] }) }],
          },
        ]}
      />
      {parts.map((pt, i) => (
        <Animated.View
          key={i}
          style={[
            fx.spark,
            {
              backgroundColor: i % 3 === 0 ? color : '#fff',
              opacity: pt.o,
              transform: [{ translateX: jx }, { translateX: pt.x }, { translateY: pt.y }, { scale: pt.s }],
            },
          ]}
        />
      ))}
    </View>
  );
});

// First Blood (photo jaisa EK pill, bilkul beech me seats ki line par).
// Pill us host ki hai jiske ROOM me aap ho (left panel = is room ka host):
//  - is host ko abhi tak gift nahi mila -> pill dikhti hai (pehla gift x2)
//  - is host ko pehla gift mila (double hua) -> pill hat jati hai
// Doosre host ke room me jaoge to wahan uski apni pill (uske gift ke hisaab se) dikhegi.
export const PkFirstBlood = memo(function PkFirstBlood({ active, panelTop, panelH }: any) {
  const o = useRef(new Animated.Value(active ? 1 : 0)).current;
  const [shown, setShown] = useState(!!active);
  useEffect(() => {
    if (active) {
      setShown(true);
      Animated.timing(o, { toValue: 1, duration: 250, useNativeDriver: true }).start();
    } else if (shown) {
      Animated.timing(o, { toValue: 0, duration: 450, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => setShown(false));
    }
  }, [active]);
  if (!shown) return null;
  return (
    <>
      <Animated.View
        pointerEvents="none"
        style={[
          fx.pillWrap,
          { top: panelTop + panelH - 8 - 29, opacity: o, transform: [{ scale: o.interpolate({ inputRange: [0, 1], outputRange: [1.25, 1] }) }] },
        ]}
      >
        <LinearGradient colors={['#3D8BFF', '#8A5CFF', '#FF3E8A']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={fx.pill}>
          <MaterialCommunityIcons name="sword-cross" size={14} color="#fff" />
          <Text style={fx.pillTxt}>First Blood x2.0</Text>
        </LinearGradient>
      </Animated.View>
      <Animated.View pointerEvents="none" style={[fx.noteWrap, { top: panelTop + panelH, opacity: o }]}>
        <Text style={fx.noteTxt}>PK score of the first gift ×2.0</Text>
      </Animated.View>
    </>
  );
});

const fx = StyleSheet.create({
  layer: { position: 'absolute', left: 0, top: 0, width: 0, height: PK_BAR_H, zIndex: 5 },
  spark: {
    position: 'absolute',
    top: PK_BAR_H / 2 - 2.5,
    left: -2.5,
    width: 5,
    height: 5,
    borderRadius: 3,
    shadowColor: '#fff',
    shadowOpacity: 1,
    shadowRadius: 4,
    elevation: 4,
  },
  flare: {
    position: 'absolute',
    top: PK_BAR_H / 2 - 14,
    left: -14,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.85)',
  },
  pillWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 6 },
  pill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, height: 28, borderRadius: 8 },
  pillTxt: { color: '#fff', fontSize: 13, fontWeight: '700', marginLeft: 5 },
  noteWrap: {
    position: 'absolute',
    alignSelf: 'center',
    left: width * 0.22,
    right: width * 0.22,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.28)',
    borderBottomLeftRadius: 6,
    borderBottomRightRadius: 6,
  },
  noteTxt: { color: 'rgba(255,255,255,0.88)', fontSize: 12 },
});

// =====================================================================
// PK RESULT EFFECTS (dono side, dono rooms me):
//  3) PkLoserBlackout: HAARNE wale side par bomb phatte hi (BOMB_BOOM_AT) poora panel KAALA + dhuan.
//     Kaala FILTER jaisa (LOSER_BLACK_OPACITY). Bomb/BOOM (PkLoserPunish bombOnly) iske upar. PK band (result khatam)
//     hote hi component hat jata hai => screen apne aap theek.
//  4) PkWinnerSparks: JEETNE wale side par sunehri chingariyon ke dhamake (har ~1.2s) + chamakta border.
//  Sab native driver: 60fps, JS thread free (PK ke baad bhi live smooth).
// =====================================================================

const SMOKE = [
  { x: 0.22, s: 0.55, d: 0 },
  { x: 0.62, s: 0.7, d: 350 },
  { x: 0.42, s: 0.5, d: 800 },
  { x: 0.8, s: 0.45, d: 1200 },
];

const SmokePuff = memo(function SmokePuff({ w, h, x, s, d }: any) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(d),
        Animated.timing(t, { toValue: 1, duration: 2600, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(t, { toValue: 0, duration: 0, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const size = w * s;
  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: w * x - size / 2,
        top: h * 0.62,
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: '#3a3a3a',
        opacity: t.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.45, 0] }),
        transform: [
          { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, -h * 0.55] }) },
          { scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1.6] }) },
        ],
      }}
    />
  );
});

// 1 = bilkul kaala, 0.85 = kaala filter (piche halka sa video dikhta hai)
export const LOSER_BLACK_OPACITY = 0.88;

export const PkLoserBlackout = memo(function PkLoserBlackout({ panelW, panelH }: any) {
  const a = useRef(new Animated.Value(0)).current;
  const [smoke, setSmoke] = useState(false);
  useEffect(() => {
    // bomb ke BOOM ke saath kaala (PkLoserPunish ka hi timeline)
    const anim = Animated.sequence([
      Animated.delay(BOMB_BOOM_AT + 80),
      Animated.timing(a, { toValue: LOSER_BLACK_OPACITY, duration: 280, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]);
    anim.start();
    const t = setTimeout(() => setSmoke(true), BOMB_BOOM_AT + 200);
    return () => {
      anim.stop();
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000', opacity: a, overflow: 'hidden' }]}>
      {smoke && SMOKE.map((p, i) => <SmokePuff key={i} w={panelW} h={panelH} {...p} />)}
    </Animated.View>
  );
});

const WIN_COLORS = ['#FFD700', '#FFF4A8', '#FFA41B', '#FFFFFF', '#FFCC33', '#FF7AC6'];
const BURSTS = [
  { x: 0.3, y: 0.3, d: 0 },
  { x: 0.72, y: 0.24, d: 420 },
  { x: 0.52, y: 0.52, d: 840 },
];
const BURST_N = 14;
const BURST_PARTS = Array.from({ length: BURST_N }, (_, i) => {
  const ang = (i / BURST_N) * Math.PI * 2 + (i % 2 ? 0.12 : -0.08);
  return { ang, far: 0.75 + ((i * 37) % 25) / 100, size: 4 + (i % 3) * 2, color: WIN_COLORS[i % WIN_COLORS.length] };
});

const SparkBurst = memo(function SparkBurst({ w, h, x, y, d }: any) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(d),
        Animated.timing(t, { toValue: 1, duration: 950, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(t, { toValue: 0, duration: 0, useNativeDriver: true }),
        Animated.delay(Math.max(0, 1250 - d)),
      ])
    );
    loop.start();
    return () => loop.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const R = w * 0.28;
  const cx = w * x;
  const cy = h * y;
  return (
    <>
      {/* beech ka chamakta gola */}
      <Animated.View
        style={{
          position: 'absolute',
          left: cx - 14,
          top: cy - 14,
          width: 28,
          height: 28,
          borderRadius: 14,
          backgroundColor: '#FFF6C2',
          opacity: t.interpolate({ inputRange: [0, 0.12, 0.4], outputRange: [0, 0.95, 0], extrapolate: 'clamp' }),
          transform: [{ scale: t.interpolate({ inputRange: [0, 0.4], outputRange: [0.3, 2.2], extrapolate: 'clamp' }) }],
        }}
      />
      {BURST_PARTS.map((p, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute',
            left: cx - p.size / 2,
            top: cy - p.size / 2,
            width: p.size,
            height: p.size,
            borderRadius: p.size / 2,
            backgroundColor: p.color,
            opacity: t.interpolate({ inputRange: [0, 0.08, 0.7, 1], outputRange: [0, 1, 0.9, 0] }),
            transform: [
              { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(p.ang) * R * p.far] }) },
              // thoda neeche girna (gravity)
              { translateY: t.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, Math.sin(p.ang) * R * p.far, Math.sin(p.ang) * R * p.far + h * 0.06] }) },
              { scale: t.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.4, 1.2, 0.5] }) },
            ],
          }}
        />
      ))}
    </>
  );
});

export const PkWinnerSparks = memo(function PkWinnerSparks({ panelW, panelH }: any) {
  const glow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, { toValue: 1, duration: 600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(glow, { toValue: 0, duration: 600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      {/* sunehra chamakta border */}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            borderWidth: 3,
            borderColor: '#FFD700',
            opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
          },
        ]}
      />
      {BURSTS.map((b, i) => (
        <SparkBurst key={i} w={panelW} h={panelH} {...b} />
      ))}
    </View>
  );
});
