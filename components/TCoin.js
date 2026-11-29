// components/TCoin.js
// Live (video live + live room) me gift ki currency ka icon: gol peela "T" coin.
// Pehle yahan Ionicons "star" / ⭐ tha. Size badlo to coin + "T" dono saath badhte hain.
import React, { memo } from 'react';
import { View, Text } from 'react-native';

const TCoin = memo(function TCoin({ size = 12, style }) {
  return (
    <View
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: '#FFC107',
          borderWidth: Math.max(1, size * 0.08),
          borderColor: '#E09A00',
          alignItems: 'center',
          justifyContent: 'center',
        },
        style,
      ]}
    >
      <Text
        allowFontScaling={false}
        style={{
          color: '#7A4A00',
          fontSize: Math.max(6, size * 0.62),
          lineHeight: Math.max(7, size * 0.8),
          fontWeight: '900',
          includeFontPadding: false,
          textAlign: 'center',
        }}
      >
        T
      </Text>
    </View>
  );
});

export default TCoin;
