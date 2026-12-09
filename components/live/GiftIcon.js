// =====================================================
// GIFT ICON: ek baar decode -> hamesha turant (memory cache)
// Pehle React Native <Image> har baar gift dikhne par webp dobara decode karta tha
// (combo row / chat line / gift panel me pehli baar halka khaali / jhatka).
// Ab expo-image memory cache + app khulte hi saare gift icons ek baar "garam" (GiftWarmup).
// =====================================================
import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { gifts } from '../../assets/giftsData';

function GiftIconBase({ source, style, size }) {
  const st = size ? [{ width: size, height: size }, style] : style;
  // resizeMode style me ho to expo-image ko pasand nahi -> contentFit se
  const flat = StyleSheet.flatten(st) || {};
  const { resizeMode: _rm, ...clean } = flat;
  return (
    <ExpoImage
      source={source}
      style={clean}
      contentFit="contain"
      cachePolicy="memory"
      transition={0}
      priority="high"
    />
  );
}
export const GiftIcon = memo(GiftIconBase);
export default GiftIcon;

// Root par ek baar: saare gift icons chhupe (0 opacity) render -> decode memory me.
// Live me pehla gift aate hi turant dikhta hai. Sirf ~12 chhoti tasveerein.
export const GiftWarmup = memo(function GiftWarmup() {
  return (
    <View pointerEvents="none" style={warm.box}>
      {gifts.map((g) => (g && g.icon ? (
        <ExpoImage key={g.id} source={g.icon} style={warm.img} cachePolicy="memory" transition={0} />
      ) : null))}
    </View>
  );
});

const warm = StyleSheet.create({
  box: { position: 'absolute', left: -1000, top: 0, width: 46, height: 46, opacity: 0, overflow: 'hidden' },
  img: { position: 'absolute', width: 46, height: 46 },
});
