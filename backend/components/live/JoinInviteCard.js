// =====================================================================
// "Invitation to connect" (Tiki Chat Room jaisa premium popup)
// Room ke andar host ka invite ho ya app me kahin bhi (Friends / Family invite) - yahi card.
//   [ Video join ]  (peela)
//   [ Voice join ]  (dark)
//      Refuse
// =====================================================================
import React, { memo } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';

const DEFAULT_AVATAR = 'https://cdn-icons-png.flaticon.com/512/149/149071.png';

function JoinInviteCard({ visible, img, fromName, roomName, onVideo, onVoice, onRefuse, mode = 'both' }) {
  // mode: 'both' (Chat Room) | 'voice' (Live Room - sirf aawaz) | 'video' (Video Live - camera ke saath)
  return (
    <Modal transparent visible={!!visible} animationType="fade" onRequestClose={onRefuse} statusBarTranslucent>
      <View style={s.overlay}>
        <LinearGradient colors={['#2A2A33', '#141418']} style={s.card}>
          <TouchableOpacity style={s.close} onPress={onRefuse} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
            <Ionicons name="close" size={20} color="#9CA3AF" />
          </TouchableOpacity>

          <LinearGradient colors={['#FFE45C', '#FFB800']} style={s.ring}>
            <ExpoImage source={{ uri: img || DEFAULT_AVATAR }} style={s.ava} cachePolicy="memory-disk" transition={0} />
          </LinearGradient>

          <View style={s.titleRow}>
            <MaterialCommunityIcons name="link-variant" size={18} color="#FFD60A" />
            <Text style={s.title}>Invitation to connect</Text>
          </View>
          <Text style={s.sub} numberOfLines={3}>
            <Text style={s.subName}>{fromName || 'Host'}</Text> invites you to join the connection!
            {roomName ? `\n${roomName}` : ''}
          </Text>

          {mode !== 'voice' ? (
            <TouchableOpacity activeOpacity={0.85} style={s.videoBtn} onPress={onVideo}>
              <Ionicons name="videocam-outline" size={19} color="#111" />
              <Text style={s.videoTxt}>Video join</Text>
            </TouchableOpacity>
          ) : null}
          {mode !== 'video' ? (
            <TouchableOpacity activeOpacity={0.85} style={mode === 'voice' ? s.videoBtn : s.voiceBtn} onPress={onVoice}>
              <Ionicons name="mic-outline" size={19} color={mode === 'voice' ? '#111' : '#fff'} />
              <Text style={mode === 'voice' ? s.videoTxt : s.voiceTxt}>Voice join</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity onPress={onRefuse} style={s.refuse} hitSlop={{ top: 8, bottom: 8, left: 20, right: 20 }}>
            <Text style={s.refuseTxt}>Refuse</Text>
          </TouchableOpacity>
        </LinearGradient>
      </View>
    </Modal>
  );
}

export default memo(JoinInviteCard);

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: 28 },
  card: {
    width: '100%', maxWidth: 330, borderRadius: 22, paddingTop: 26, paddingBottom: 18, paddingHorizontal: 20,
    alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,214,10,0.18)',
  },
  close: { position: 'absolute', top: 12, right: 12, padding: 2 },
  ring: { width: 88, height: 88, borderRadius: 26, padding: 3, alignItems: 'center', justifyContent: 'center' },
  ava: { width: 82, height: 82, borderRadius: 23, backgroundColor: '#222' },
  titleRow: { flexDirection: 'row', alignItems: 'center', marginTop: 16 },
  title: { color: '#fff', fontSize: 17, fontWeight: '800', marginLeft: 6 },
  sub: { color: '#A1A1AA', fontSize: 13.5, textAlign: 'center', marginTop: 8, lineHeight: 19 },
  subName: { color: '#fff', fontWeight: '700' },
  videoBtn: {
    marginTop: 20, width: '100%', height: 46, borderRadius: 12, backgroundColor: '#FFD60A',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
  },
  videoTxt: { color: '#111', fontWeight: '800', fontSize: 15, marginLeft: 8 },
  voiceBtn: {
    marginTop: 10, width: '100%', height: 46, borderRadius: 12, backgroundColor: '#2E2E36',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
  },
  voiceTxt: { color: '#fff', fontWeight: '700', fontSize: 15, marginLeft: 8 },
  refuse: { marginTop: 14 },
  refuseTxt: { color: '#D4D4D8', fontWeight: '700', fontSize: 14 },
});
