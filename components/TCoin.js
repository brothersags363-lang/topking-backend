// components/TCoin.js
// Live (video live + live room) me gift ki currency ka icon.
// STAR FIX: pehle yahan gol peela "T" coin tha. Ab app ka asli STAR logo (assets/star-logo.webp)
// dikhta hai - seat ke neeche, viewers online list, top bar, gift sheet - sab jagah ek jaisa star.
// Naam TCoin hi rakha hai taaki saare purane imports bina badle chalte rahein.
import React, { memo } from 'react';
import { Image } from 'react-native';

const STAR = require('../assets/star-logo.webp');

const TCoin = memo(function TCoin({ size = 12, style }) {
  // star logo me thoda khaali kinara hai, isliye coin se ~25% bada rakhte hain taaki same dikhe
  const s = Math.round(size * 1.25);
  return (
    <Image
      source={STAR}
      style={[{ width: s, height: s }, style]}
      resizeMode="contain"
      fadeDuration={0}
    />
  );
});

export default TCoin;
