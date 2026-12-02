// components/TKCoin.js
// TopKing ka asli "TK" gold coin logo (assets/tk-coin.png).
// Sirf 2 jagah: live room ke upar host ke stars ke paas, aur Wallet > Gift Stars balance.
// Baaki jagah (seat, viewers list, gift sheet) star hi rahega -> components/TCoin.js
import React, { memo } from 'react';
import { Image } from 'react-native';

const TK = require('../assets/tk-coin.png');

const TKCoin = memo(function TKCoin({ size = 14, style }) {
  return <Image source={TK} style={[{ width: size, height: size }, style]} resizeMode="contain" fadeDuration={0} />;
});

export default TKCoin;
