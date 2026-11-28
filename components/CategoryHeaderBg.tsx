// Creator category screens ka upar wala design (peeli roshni + gol-kone wale dabbe)
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

// Upar ka design: halki peeli roshni + gol-kone wale dabbe (Tiki jaisa)
export default function CategoryHeaderBg() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={['rgba(255,214,0,0.22)', 'rgba(255,214,0,0)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.7, y: 0.6 }}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 260 }}
      />
      {[
        { top: -20, right: 70, s: 90, r: 18 },
        { top: 70, right: -10, s: 80, r: 10 },
        { top: 40, right: 140, s: 46, r: 6 },
      ].map((b, i) => (
        <View
          key={i}
          style={{
            position: 'absolute',
            top: b.top,
            right: b.right,
            width: b.s,
            height: b.s,
            borderRadius: b.s * 0.28,
            borderWidth: 14,
            borderColor: 'rgba(255,255,255,0.06)',
            transform: [{ rotate: `${b.r}deg` }],
          }}
        />
      ))}
    </View>
  );
}

