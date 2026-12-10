// =====================================================================
// LIVE PLACEHOLDER (TikTok jaisa): live par tap karte hi pehle hi frame me us live ki
// dhundhli cover + host ki DP + naam. Pehle yahan sirf kaala page + spinner tha (0.5-1 sec).
// withDeferredMount(LiveRoom, LivePlaceholder) se use hota hai.
// =====================================================================
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { peekLivePreview } from '../../utils/livePreview';
import { fixCdn } from '../../utils/videoSource';

export default function LivePlaceholder() {
  const p = useLocalSearchParams();
  const id = p && p.id ? String(Array.isArray(p.id) ? p.id[0] : p.id) : null;
  const pv = id ? peekLivePreview(id) : null;
  const cover = pv && (pv.cover || pv.hostImg);
  const dp = pv && (pv.hostImg || pv.cover);
  return (
    <View style={s.box}>
      {cover ? (
        <>
          <ExpoImage source={{ uri: fixCdn(cover) }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={18} cachePolicy="memory-disk" transition={0} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.4)' }]} />
        </>
      ) : null}
      {dp ? (
        <ExpoImage source={{ uri: fixCdn(dp) }} style={s.dp} cachePolicy="memory-disk" transition={0} />
      ) : (
        <ActivityIndicator color="#FFD700" />
      )}
      {!!(pv && pv.hostName) && <Text style={s.name} numberOfLines={1}>{pv.hostName}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  box: { flex: 1, backgroundColor: '#0b0b0f', alignItems: 'center', justifyContent: 'center' },
  dp: { width: 84, height: 84, borderRadius: 42, borderWidth: 2, borderColor: 'rgba(255,255,255,0.85)', marginBottom: 12 },
  name: { color: '#fff', fontWeight: '800', fontSize: 15, maxWidth: '70%' },
});
