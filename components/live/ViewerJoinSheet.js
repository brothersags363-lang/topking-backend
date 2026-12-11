// =====================================================================
// VIEWER JOIN SHEET (Tiki jaisa) - viewer seat ke liye:
//            Waiting                         (?)
//   [kaun-kaun line me hai]  ... "Me"
//   [ Voice call ]   [ Video call ]
// Host ne "Automatic" on rakha ho to seedha seat (request nahi).
// Line ek baar padhi jaati hai (sheet khulne par) - realtime listener nahi (bajat).
// =====================================================================
import React, { memo, useEffect, useState } from 'react';
import { Alert, FlatList, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { collection, getDocs, limit, orderBy, query } from '@react-native-firebase/firestore';
import { db } from '../../app/firebaseConfig';

const DEFAULT_AVATAR = 'https://cdn-icons-png.flaticon.com/512/149/149071.png';

function ViewerJoinSheet({ visible, onClose, roomId, me, pending, autoAccept, onRequest, onCancel, bottomInset = 0, queue, voiceOnly = false }) {
  // queue = line pehle se room doc me hai (Video Live / Live Room) -> koi extra read nahi
  const [fetched, setFetched] = useState([]);
  const list = Array.isArray(queue) ? queue : fetched;

  useEffect(() => {
    if (!visible || !roomId || Array.isArray(queue)) return;
    let alive = true;
    getDocs(query(collection(db, 'rooms', roomId, 'seatRequests'), orderBy('at', 'asc'), limit(20)))
      .then((s) => { if (alive) setFetched(s.docs.map((d) => ({ uid: d.id, ...d.data() })).filter((x) => x.status !== 'accepted')); })
      .catch(() => {});
    return () => { alive = false; };
  }, [visible, roomId, pending, Array.isArray(queue)]);

  const rows = (() => {
    const out = list.slice();
    if (me && pending && !out.some((x) => x.uid === me.uid)) out.push({ uid: me.uid, name: me.name, img: me.img });
    if (me && !pending) return out.filter((x) => x.uid !== me.uid).concat([{ uid: me.uid, name: me.name, img: me.img, self: true }]);
    return out;
  })();

  const help = () => Alert.alert(
    'Join the seat',
    autoAccept
      ? 'Host ne Automatic on rakha hai - Voice ya Video dabate hi seat mil jayegi.'
      : 'Voice ya Video dabao - host Accept karega to aap seat par aa jaoge. Gift bhej kar host ka dhyan kheench sakte ho 🎁'
  );

  return (
    <Modal transparent visible={!!visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent hardwareAccelerated>
      {/* SCROLL FIX: peeche alag Pressable, sheet saada View (list atakti nahi) */}
      <View style={s.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[s.sheet, { paddingBottom: 14 + bottomInset }]}>
          <View style={s.head}>
            <View style={{ width: 22 }} />
            <Text style={s.title}>{autoAccept ? 'Join now' : 'Waiting'}</Text>
            <TouchableOpacity onPress={help} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="help-circle-outline" size={22} color="#E4E4E7" />
            </TouchableOpacity>
          </View>

          <FlatList
            style={{ maxHeight: 260 }}
            nestedScrollEnabled
            initialNumToRender={8}
            windowSize={5}
            data={rows}
            keyExtractor={(i) => i.uid}
            ListEmptyComponent={<Text style={s.empty}>No one is waiting. Be the first!</Text>}
            renderItem={({ item }) => (
              <View style={s.row}>
                <ExpoImage source={{ uri: item.img || DEFAULT_AVATAR }} style={s.ava} cachePolicy="memory-disk" transition={0} />
                <Text style={s.name} numberOfLines={1}>{item.name || item.username || 'User'}</Text>
                {me && item.uid === me.uid ? <Text style={s.meTag}>Me</Text> : null}
                {item.mode === 'video' ? <Ionicons name="videocam" size={14} color="#FFD60A" style={{ marginLeft: 6 }} /> : null}
              </View>
            )}
          />

          {pending ? (
            <TouchableOpacity activeOpacity={0.85} style={[s.btn, s.cancel]} onPress={onCancel}>
              <Ionicons name="close-circle-outline" size={18} color="#fff" />
              <Text style={s.voiceTxt}>Cancel request</Text>
            </TouchableOpacity>
          ) : (
            <View style={s.btns}>
              <TouchableOpacity activeOpacity={0.85} style={[s.btn, s.voice, voiceOnly && s.voiceOnly]} onPress={() => onRequest && onRequest('voice')}>
                <Ionicons name="mic-outline" size={18} color={voiceOnly ? '#111' : '#fff'} />
                <Text style={voiceOnly ? s.videoTxt : s.voiceTxt}>{voiceOnly ? 'Apply to join' : 'Voice call'}</Text>
              </TouchableOpacity>
              {voiceOnly ? null : (
              <TouchableOpacity activeOpacity={0.85} style={[s.btn, s.video]} onPress={() => onRequest && onRequest('video')}>
                <Ionicons name="videocam-outline" size={18} color="#111" />
                <Text style={s.videoTxt}>Video call</Text>
              </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

export default memo(ViewerJoinSheet);

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#0B0B0E', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 12, paddingHorizontal: 16 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  title: { color: '#fff', fontSize: 16, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  ava: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#222' },
  name: { color: '#fff', fontSize: 15, fontWeight: '700', marginLeft: 12, flexShrink: 1 },
  meTag: { color: '#A1A1AA', fontSize: 12, marginLeft: 'auto' },
  empty: { color: '#71717A', textAlign: 'center', paddingVertical: 20 },
  btns: { flexDirection: 'row', marginTop: 12 },
  btn: { flex: 1, height: 46, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  voice: { backgroundColor: '#2E2E36', marginRight: 10 },
  voiceOnly: { backgroundColor: '#FFD60A', marginRight: 0 },
  video: { backgroundColor: '#FFD60A' },
  cancel: { backgroundColor: '#3F3F46', marginTop: 12, flex: 0 },
  voiceTxt: { color: '#fff', fontWeight: '700', fontSize: 15, marginLeft: 8 },
  videoTxt: { color: '#111', fontWeight: '800', fontSize: 15, marginLeft: 8 },
});
