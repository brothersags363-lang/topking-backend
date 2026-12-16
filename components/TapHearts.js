// =====================================================================
// TAP HEARTS (Instagram Reels jaisa double-tap like) — TopKing rang: PEELA -> GULABI
//
//   const heartsRef = useRef(null);
//   <TapHearts ref={heartsRef} />                 // poori screen ke upar (pointerEvents none)
//   heartsRef.current?.burst(pageX, pageY);       // jahan ungli lagi, wahin dil
//
// Har dil: tap ki jagah ubharta (pop: 0 -> 1.18 -> 0.95 -> 1), thoda tircha (har baar alag),
// ~0.45s rukta, phir upar udte hue chhota + gayab. Har tap = naya dil (ek saath max 10).
// Sab native driver par -> JS busy ho to bhi smooth. Khaali ho to kuch render nahi.
// =====================================================================
import React, { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';

const SIZE = 112;
const MAX = 10;
// peela -> gulabi (thoda-thoda alag, har dil ek jaisa na lage)
const PALETTE = [
  ['#FFE14D', '#FF5FA8'],
  ['#FFD21F', '#FF4F9A'],
  ['#FFE873', '#FF77B8'],
  ['#FFC928', '#FF5C93'],
];
const HEART = 'M50 88 C50 88 8 62 8 34 C8 19 19 9 32 9 C40 9 47 13 50 20 C53 13 60 9 68 9 C81 9 92 19 92 34 C92 62 50 88 50 88 Z';

let seq = 0;

const Heart = memo(function Heart({ id, x, y, rot, colors, onDone }) {
  const scale = useRef(new Animated.Value(0)).current;
  const lift = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const anim = Animated.sequence([
      Animated.timing(scale, { toValue: 1.18, duration: 130, easing: Easing.out(Easing.back(2)), useNativeDriver: true }),
      Animated.timing(scale, { toValue: 0.95, duration: 90, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(scale, { toValue: 1, duration: 80, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.delay(420),
      Animated.parallel([
        Animated.timing(lift, { toValue: -150, duration: 520, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        Animated.timing(fade, { toValue: 0, duration: 520, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        Animated.timing(scale, { toValue: 0.72, duration: 520, useNativeDriver: true }),
      ]),
    ]);
    anim.start(() => onDone(id));
    return () => anim.stop();
  }, [id, onDone, scale, lift, fade]);

  const gid = 'tkh' + id;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        st.heart,
        {
          left: x - SIZE / 2,
          top: y - SIZE * 0.6,
          opacity: fade,
          transform: [{ translateY: lift }, { rotate: rot + 'deg' }, { scale }],
        },
      ]}
    >
      <Svg width={SIZE} height={SIZE} viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id={gid} x1="0.15" y1="0.1" x2="0.85" y2="0.95">
            <Stop offset="0" stopColor={colors[0]} />
            <Stop offset="1" stopColor={colors[1]} />
          </LinearGradient>
        </Defs>
        <Path d={HEART} fill={`url(#${gid})`} />
      </Svg>
    </Animated.View>
  );
});

const TapHearts = forwardRef(function TapHearts(_props, ref) {
  const [hearts, setHearts] = useState([]);
  const originRef = useRef({ x: 0, y: 0 });
  const boxRef = useRef(null);

  // layer khud screen par kahan hai (pageX/pageY ko apne andar ki jagah me badalne ke liye)
  const measure = useCallback(() => {
    try {
      boxRef.current?.measureInWindow?.((x, y) => { originRef.current = { x: x || 0, y: y || 0 }; });
    } catch (e) {}
  }, []);

  useImperativeHandle(ref, () => ({
    burst(pageX, pageY) {
      const x = (Number(pageX) || 0) - originRef.current.x;
      const y = (Number(pageY) || 0) - originRef.current.y;
      const h = {
        id: ++seq,
        x,
        y,
        rot: Math.round(Math.random() * 36 - 18),
        colors: PALETTE[seq % PALETTE.length],
      };
      setHearts((prev) => {
        const next = prev.length >= MAX ? prev.slice(prev.length - MAX + 1) : prev;
        return [...next, h];
      });
    },
  }), []);

  const onDone = useCallback((id) => setHearts((prev) => prev.filter((h) => h.id !== id)), []);

  return (
    <View ref={boxRef} onLayout={measure} pointerEvents="none" style={StyleSheet.absoluteFill}>
      {hearts.map((h) => (
        <Heart key={h.id} {...h} onDone={onDone} />
      ))}
    </View>
  );
});

const st = StyleSheet.create({
  heart: {
    position: 'absolute',
    width: SIZE,
    height: SIZE,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 0,
  },
});

export default memo(TapHearts);
