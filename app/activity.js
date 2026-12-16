// =====================================================
// ACTIVITY PAGE: Messages -> Comments / Likes / Followers (alag-alag page, Tiki jaisa)
//   /activity?type=comment | like | follow
//
// - Sirf usi type ki notifications (server se, 30-30 karke, neeche scroll par aur)
// - Page khulte hi us type ki saari unread "padhi" -> Messages ka count hat jaata hai
// - Comment row: DP, naam, "Commented on your video: ...", time, video ki photo,
//   [Like] (us comment ko like) [Reply] (neeche reply box, wahin se jawab)
// - Like row: "Liked your video"   Follow row: "Started following you"
// Index chahiye: notifications (type ASC, createdAt DESC) -> firestore.indexes.json
// Index na ho to bhi chalta hai (aakhri 300 me se filter).
// =====================================================
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { markSeen } from '../utils/messages/notifSeen';
import { peekScreenCache, readScreenCache, writeScreenCache } from '../utils/screenCache';
import {
  ActivityIndicator, Alert, FlatList, Keyboard, KeyboardAvoidingView, Platform, RefreshControl,
  StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  addDoc, collection, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, startAfter, where, writeBatch,
} from '@react-native-firebase/firestore';
import { db, auth } from './firebaseConfig';
import { useRouter } from '../utils/safeRouter';
import FastImage from '../components/FastImage';
import UserTick from '../components/UserTick';
import { CommentLike } from '../components/home/CommentLike';
import { useLiveProfiles, goodImg } from '../utils/messages/useLiveProfiles';
import { blockIfProfane, blockIfLiveText } from '../utils/guardText';

const PAGE = 30;
const DEFAULT_AVATAR = 'https://cdn-icons-png.flaticon.com/512/149/149071.png';
const TITLES = { comment: 'Comments', like: 'Likes', follow: 'Followers' };
const EMPTY = { comment: 'No comments yet', like: 'No likes yet', follow: 'No new followers' };

const toMs = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : t && t.seconds ? t.seconds * 1000 : 0);
function ago(ms) {
  if (!ms) return '';
  const m = Math.floor((Date.now() - ms) / 60000);
  if (m < 1) return 'now';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hrs`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} d`;
  return new Date(ms).toLocaleDateString();
}
function dayLabel(ms) {
  if (!ms) return 'Earlier';
  const d = new Date(ms); const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ms >= start) return 'Today';
  if (ms >= start - 86400000) return 'Yesterday';
  if (ms >= start - 6 * 86400000) return 'This week';
  return 'Earlier';
}

const Row = memo(function Row({ item, prof, type, onProfile, onVideo, onReply }) {
  const name = prof?.username || prof?.name || item.senderName || 'User';
  const photo = goodImg(prof?.profileImg) || goodImg(item.senderPhoto) || DEFAULT_AVATAR;
  const ms = toMs(item.createdAt);
  const action =
    type === 'comment' ? 'Commented on your video: ' : type === 'like' ? 'Liked your video' : 'Started following you';
  return (
    <View style={s.row}>
      <TouchableOpacity onPress={() => onProfile(item.senderId)} activeOpacity={0.8}>
        <FastImage source={{ uri: photo }} style={s.avatar} />
        {item.isRead === false ? <View style={s.dot} /> : null}
      </TouchableOpacity>

      <View style={s.mid}>
        <TouchableOpacity onPress={() => onProfile(item.senderId)} activeOpacity={0.8} style={s.nameRow}>
          <Text style={s.name} numberOfLines={1}>{name}</Text>
          <UserTick uid={item.senderId} size={14} />
        </TouchableOpacity>
        <Text style={s.action} numberOfLines={4}>
          {action}
          {type === 'comment' ? <Text style={s.cText}>{item.text || ''}</Text> : null}
          <Text style={s.time}>{'  '}{ago(ms)}</Text>
        </Text>

        {type === 'comment' && item.commentId ? (
          <View style={s.btnRow}>
            <View style={s.btn}>
              <CommentLike videoId={item.videoId} commentId={item.commentId} count={0} />
            </View>
            <TouchableOpacity style={s.btn} onPress={() => onReply(item, name)}>
              <Ionicons name="chatbubble-outline" size={15} color="#aaa" />
              <Text style={s.btnTxt}>Reply</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      {type !== 'follow' && item.videoId ? (
        <TouchableOpacity onPress={() => onVideo(item.videoId)} activeOpacity={0.8}>
          {item.videoThumbnail ? (
            <FastImage source={{ uri: item.videoThumbnail }} style={s.thumb} />
          ) : (
            <View style={[s.thumb, s.thumbEmpty]}><Ionicons name="play" size={18} color="#666" /></View>
          )}
        </TouchableOpacity>
      ) : null}
    </View>
  );
});

export default function ActivityScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { type: rawType } = useLocalSearchParams();
  const type = ['comment', 'like', 'follow'].includes(String(rawType)) ? String(rawType) : 'comment';
  const uid = auth.currentUser?.uid;

  // INSTANT (slow net me bhi): pichli baar ki list turant, naya data peeche se
  const cacheKey = 'activity_' + (uid || '') + '_' + type;
  const [items, setItems] = useState(() => {
    const c = peekScreenCache(cacheKey);
    return Array.isArray(c) ? c : [];
  });
  const [loading, setLoading] = useState(() => !Array.isArray(peekScreenCache(cacheKey)));
  useEffect(() => {
    if (peekScreenCache(cacheKey)) return;
    readScreenCache(cacheKey).then((c) => {
      if (Array.isArray(c) && c.length) {
        setItems((p) => (p.length ? p : c));
        setLoading(false);
      }
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [refreshing, setRefreshing] = useState(false);
  const [more, setMore] = useState(false);
  const lastRef = useRef(null);
  const doneRef = useRef(false);
  const fallbackRef = useRef(false); // index nahi bana -> purana tarika

  const [replyTo, setReplyTo] = useState(null); // { item, name }
  const [replyText, setReplyText] = useState('');
  const inputRef = useRef(null);

  const baseCol = uid ? collection(db, 'users', uid, 'notifications') : null;

  const fetchPage = useCallback(async (reset) => {
    if (!baseCol) return [];
    if (!fallbackRef.current) {
      try {
        const parts = [where('type', '==', type), orderBy('createdAt', 'desc')];
        if (!reset && lastRef.current) parts.push(startAfter(lastRef.current));
        parts.push(limit(PAGE));
        const snap = await getDocs(query(baseCol, ...parts));
        lastRef.current = snap.docs[snap.docs.length - 1] || lastRef.current;
        doneRef.current = snap.docs.length < PAGE;
        return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      } catch (e) {
        // FAILED_PRECONDITION = index nahi bana. Tab tak: aakhri 300 me se filter.
        __DEV__ && console.log('ACTIVITY INDEX MISSING?', e?.message);
        fallbackRef.current = true;
      }
    }
    if (!reset) { doneRef.current = true; return []; }
    const snap = await getDocs(query(baseCol, orderBy('createdAt', 'desc'), limit(300)));
    doneRef.current = true;
    return snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((n) => n.type === type);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, type]);

  // page khulte hi count 0 (server par isRead Messages se click par likha jaata hai -> dobara reads nahi)
  const markAllRead = useCallback(() => {
    if (uid) markSeen(uid, type);
  }, [uid, type]);

  const load = useCallback(async (isRefresh) => {
    if (isRefresh) setRefreshing(true);
    lastRef.current = null;
    doneRef.current = false;
    try {
      const list = await fetchPage(true);
      setItems(list);
      writeScreenCache(cacheKey, list.slice(0, 30));
    } catch (e) {
      // purani list dikh rahi ho to popup se pareshan mat karo
      if (!peekScreenCache(cacheKey)) Alert.alert(TITLES[type], 'Could not load. Check your internet.');
    }
    setLoading(false);
    setRefreshing(false);
  }, [fetchPage, type, cacheKey]);

  useEffect(() => {
    load(false);
    markAllRead();
  }, [load, markAllRead]);

  const loadMore = useCallback(async () => {
    if (more || doneRef.current || loading) return;
    setMore(true);
    try {
      const list = await fetchPage(false);
      if (list.length) setItems((p) => {
        const seen = new Set(p.map((x) => x.id));
        return [...p, ...list.filter((x) => !seen.has(x.id))];
      });
    } catch (e) {}
    setMore(false);
  }, [more, loading, fetchPage]);

  // live DP + naam (10 min cache)
  const ids = useMemo(() => items.map((n) => n.senderId).filter(Boolean), [items]);
  const live = useLiveProfiles(ids);

  // "Today / Yesterday / ..." headers
  const data = useMemo(() => {
    const out = [];
    let last = '';
    items.forEach((n) => {
      const lbl = dayLabel(toMs(n.createdAt));
      if (lbl !== last) { out.push({ id: 'h_' + lbl, _header: lbl }); last = lbl; }
      out.push(n);
    });
    return out;
  }, [items]);

  const onProfile = useCallback((sid) => {
    if (sid) router.push({ pathname: '/userProfile', params: { userId: sid } });
  }, [router]);

  const onVideo = useCallback(async (videoId) => {
    try {
      const snap = await getDoc(doc(db, 'all_videos', videoId));
      if (!snap.exists()) return Alert.alert('Video', 'This video was deleted.');
      router.push({
        pathname: '/videoedite',
        params: { videos: JSON.stringify([{ id: snap.id, ...snap.data() }]), index: '0', userId: uid || '' },
      });
    } catch (e) {}
  }, [router, uid]);

  const onReply = useCallback((item, name) => {
    setReplyTo({ item, name });
    setReplyText('');
    setTimeout(() => inputRef.current?.focus(), 150);
  }, []);

  const sendReply = useCallback(async () => {
    const user = auth.currentUser;
    const text = replyText.trim();
    if (!user || !replyTo || !text) return;
    if (blockIfLiveText(text)) return;
    const { item } = replyTo;
    setReplyText('');
    setReplyTo(null);
    Keyboard.dismiss();
    try {
      const me = (await getDoc(doc(db, 'users', user.uid))).data() || {};
      await addDoc(collection(db, 'all_videos', item.videoId, 'comments', item.commentId, 'replies'), {
        text,
        username: me.username || me.name || 'User',
        profilePic: me.profileImg || '',
        userId: user.uid,
        verified: !!me.verified,
        verifiedColor: me.verifiedColor || 'white',
        createdAt: serverTimestamp(),
      });
      Alert.alert('Reply', 'Reply sent ✅');
    } catch (e) {
      Alert.alert('Reply', 'Reply not sent. Try again.');
    }
  }, [replyText, replyTo]);

  const renderItem = useCallback(({ item }) => {
    if (item._header) return <Text style={s.header}>{item._header}</Text>;
    return <Row item={item} prof={live[item.senderId]} type={type} onProfile={onProfile} onVideo={onVideo} onReply={onReply} />;
  }, [live, type, onProfile, onVideo, onReply]);

  return (
    <KeyboardAvoidingView style={[s.container, { paddingTop: insets.top }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.top}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={12}>
          <Ionicons name="chevron-back" size={28} color="#fff" />
        </TouchableOpacity>
        <Text style={s.title}>{TITLES[type]}</Text>
        <View style={{ width: 28 }} />
      </View>

      {loading ? (
        <ActivityIndicator color="#FFD700" style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={data}
          keyExtractor={(x) => x.id}
          renderItem={renderItem}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          initialNumToRender={10}
          maxToRenderPerBatch={8}
          windowSize={7}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor="#FFD700" />}
          ListEmptyComponent={
            <View style={s.empty}>
              <Ionicons name={type === 'like' ? 'heart-outline' : type === 'follow' ? 'person-add-outline' : 'chatbubble-outline'} size={56} color="#444" />
              <Text style={s.emptyTxt}>{EMPTY[type]}</Text>
            </View>
          }
          ListFooterComponent={more ? <ActivityIndicator color="#888" style={{ margin: 16 }} /> : null}
          contentContainerStyle={{ paddingBottom: replyTo ? 80 : 30 }}
        />
      )}

      {replyTo ? (
        <View style={[s.replyBar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
          <TextInput
            ref={inputRef}
            style={s.replyInput}
            value={replyText}
            onChangeText={setReplyText}
            placeholder={`Reply to ${replyTo.name}`}
            placeholderTextColor="#777"
            maxLength={300}
            returnKeyType="send"
            onSubmitEditing={sendReply}
          />
          <TouchableOpacity onPress={() => { setReplyTo(null); Keyboard.dismiss(); }} style={{ padding: 6 }}>
            <Ionicons name="close" size={22} color="#888" />
          </TouchableOpacity>
          <TouchableOpacity onPress={sendReply} style={s.sendBtn} disabled={!replyText.trim()}>
            <Ionicons name="send" size={18} color="#000" />
          </TouchableOpacity>
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#08080a' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10 },
  title: { color: '#fff', fontSize: 18, fontWeight: '800' },
  header: { color: '#fff', fontSize: 15, fontWeight: '800', paddingHorizontal: 16, paddingTop: 16, paddingBottom: 4 },
  row: { flexDirection: 'row', paddingHorizontal: 14, paddingVertical: 12 },
  avatar: { width: 50, height: 50, borderRadius: 25, backgroundColor: '#1a1a1f' },
  dot: { position: 'absolute', top: 0, right: 0, width: 11, height: 11, borderRadius: 6, backgroundColor: '#F0155F', borderWidth: 2, borderColor: '#08080a' },
  mid: { flex: 1, marginHorizontal: 12 },
  nameRow: { flexDirection: 'row', alignItems: 'center' },
  name: { color: '#fff', fontSize: 15, fontWeight: '700', maxWidth: '85%', marginRight: 4 },
  action: { color: '#9a9aa0', fontSize: 13, marginTop: 3, lineHeight: 18 },
  cText: { color: '#e6e6e6' },
  time: { color: '#666', fontSize: 12 },
  btnRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
  btn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1a1a1f', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 5, marginRight: 10 },
  btnTxt: { color: '#aaa', fontSize: 12, marginLeft: 5, fontWeight: '600' },
  thumb: { width: 58, height: 76, borderRadius: 6, backgroundColor: '#1a1a1f' },
  thumbEmpty: { justifyContent: 'center', alignItems: 'center' },
  empty: { alignItems: 'center', marginTop: 120 },
  emptyTxt: { color: '#888', marginTop: 10, fontSize: 14 },
  replyBar: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#121216', paddingHorizontal: 10, paddingTop: 8, borderTopWidth: 0.5, borderTopColor: '#222' },
  replyInput: { flex: 1, backgroundColor: '#1d1d22', color: '#fff', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9, fontSize: 14 },
  sendBtn: { backgroundColor: '#FFD700', borderRadius: 18, width: 36, height: 36, justifyContent: 'center', alignItems: 'center', marginLeft: 4 },
});
