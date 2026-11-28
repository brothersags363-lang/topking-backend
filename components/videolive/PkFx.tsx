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
