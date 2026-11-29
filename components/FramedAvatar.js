import React, { memo } from 'react';
import { View, StyleSheet } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import LevelFrame, { useFrameExtent } from './LevelFrame';

// ============================================================
// FramedAvatar - avatar + uske upar user ka frame (apne aap).
//
// Kahin bhi avatar dikhana ho to bas ye lagao:
//   <FramedAvatar uid={user.uid} uri={user.profileImg} size={48} />
//
// - Admin ne frame diya ho to wo sabse upar (har jagah). Warna frame level se lagta hai: 30-39 -> lv30, 40-49 -> lv40, 50+ -> lv50, 30 se kam -> koi nahi.
//   level na do to uid se user ka level (cached) apne aap aa jata hai.
// - Frame avatar ke BAHAR ki taraf failta hai, isliye layout nahi badalta.
// - Lists me animated=false rakho (smooth scroll), profile/popup me animated.
// ============================================================

const FRAME_RATIO = 1.35; // frame ka size = avatar size * FRAME_RATIO

// Sirf frame overlay chahiye (avatar pehle se bana hai) to ye use karo.
// Parent View avatar ke size ka ho (position: 'relative' by default).
export const AvatarFrame = memo(({ uid, level, special, size = 48, animated = false, ratio = FRAME_RATIO }) => {
  if (!uid && !special && !(Number(level) >= 30)) return null;
  const outer = Math.round(size * ratio);
  const off = -(outer - size) / 2;
  return (
    <View pointerEvents="none" style={[styles.frameWrap, { width: outer, height: outer, top: off, left: off }]}>
      <LevelFrame
        uid={uid}
        level={level}
        special={special}
        animated={animated}
        photo={size}
        style={{ width: outer, height: outer }}
      />
    </View>
  );
});

// FRAME SPACE: avatar ke chaaron taraf utni hi jagah jitna frame bahar failta hai (profile header ke liye).
// Frame na ho to sirf min jagah (purana layout). Frame ho to upar ka naam / neeche ka text nahi dhakta.
export const FrameSpace = memo(({ uid, level, size = 80, minLeft = 12, minRight = 14, gap = 2, style, children }) => {
  const ext = useFrameExtent(uid, level, size);
  return (
    <View
      style={[
        style,
        {
          marginTop: ext.top ? ext.top + gap : 0,
          marginBottom: ext.bottom ? ext.bottom + gap : 0,
          marginLeft: Math.max(minLeft, ext.left + gap),
          marginRight: Math.max(minRight, ext.right + gap),
        },
      ]}
    >
      {children}
    </View>
  );
});

const FramedAvatar = ({
  uid,
  uri,
  fallback,
  size = 48,
  level,
  special,
  animated = false,
  style,
  imageStyle,
  ratio,
  children,
}) => {
  return (
    <View style={[{ width: size, height: size, overflow: 'visible' }, style]}>
      <ExpoImage
        source={uri ? { uri } : fallback}
        style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#222' }, imageStyle]}
        contentFit="cover"
        cachePolicy="memory-disk"
        transition={0}
      />
      <AvatarFrame uid={uid} level={level} special={special} size={size} animated={animated} ratio={ratio} />
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  frameWrap: { position: 'absolute', zIndex: 5, alignItems: 'center', justifyContent: 'center' },
});

export default memo(FramedAvatar);
