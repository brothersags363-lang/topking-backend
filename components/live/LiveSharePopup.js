// components/live/LiveSharePopup.js
// =====================================================================
// LIVE SHARE POPUP — For You feed (index.tsx) wale "Share to" popup jaisa hi.
//
//   Row 1: TopKing Friends | WhatsApp | Telegram | Facebook | Messenger | Instagram | X | SMS | More
//   Row 2: Copy link
//
// "TopKing Friends" dabate hi ISI popup ke andar dosto ki list khulti hai (live chhodni nahi padti).
// Dost chuno -> "Send" -> unki chat me "🎙 Live Invite" (tap = live join) + push notification.
// Private room: jinhe bheja unhe room me aane ki permission bhi mil jati hai.
//
// Chaaro live rooms (LiveRoom, LivePrivate, MultiGuestRoom, videolive) yahi popup use karte hain.
// =====================================================================
import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  View, Text, TouchableOpacity, Pressable, StyleSheet, ScrollView, FlatList, Modal,
  ActivityIndicator, TextInput, Platform, Share, Linking, Alert,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import {
  collection, query, where, getDocs, getDoc, doc, addDoc, setDoc, updateDoc,
  serverTimestamp, increment, documentId,
} from '@react-native-firebase/firestore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { db, auth } from '../../app/firebaseConfig';
import { callApi } from '../../utils/api';

const AVATAR = 'https://cdn-icons-png.flaticon.com/512/3135/3135715.png';
const LINK_BASE = 'https://topking-short.vercel.app/live/';

// feed (useShare.ts) jaise hi apps
const SHARE_APPS = [
  { key: 'friends',   label: 'TopKing\nFriends', icon: 'people',        lib: 'ion', bg: '#FFD700', color: '#000' },
  { key: 'whatsapp',  label: 'WhatsApp',   icon: 'whatsapp',      lib: 'mci', bg: '#25D366', color: '#fff' },
  { key: 'telegram',  label: 'Telegram',   icon: 'telegram',      lib: 'mci', bg: '#229ED9', color: '#fff' },
  { key: 'facebook',  label: 'Facebook',   icon: 'facebook',      lib: 'mci', bg: '#1877F2', color: '#fff' },
  { key: 'messenger', label: 'Messenger',  icon: 'facebook-messenger', lib: 'mci', bg: '#A033FF', color: '#fff' },
  { key: 'instagram', label: 'Instagram',  icon: 'instagram',     lib: 'mci', bg: '#E1306C', color: '#fff' },
  { key: 'twitter',   label: 'X',          icon: 'twitter',       lib: 'mci', bg: '#000',    color: '#fff' },
  { key: 'sms',       label: 'SMS',        icon: 'message-text',  lib: 'mci', bg: '#34C759', color: '#fff' },
  { key: 'more',      label: 'More',       icon: 'ellipsis-horizontal', lib: 'ion', bg: '#333', color: '#fff' },
];

// =====================================================================
// FRIENDS — TEZ + THODA-THODA (pehle 10, phir scroll par 5-5)
//
// Pehle: saare dosto ki ids + HAR dost ka alag getDoc (100 dost = 100 reads) -> sab aane ke
//        BAAD list dikhti thi (kai second).
// Ab:
//   1) Popup khulte hi (TopKing Friends dabane se pehle) peeche load shuru.
//   2) Pichli baar ki list phone me save -> agli baar 0 sec me dikhti hai, taaza data peeche aata hai.
//   3) Profiles 10-10 ki EK query me (documentId 'in'), pehle sirf 10, scroll par 5-5 aur.
// =====================================================================
const FRIENDS_TTL = 5 * 60 * 1000;
const FIRST_PAGE = 10;
const NEXT_PAGE = 5;
const STORE_KEY = (uid) => 'liveShareFriends_v1_' + uid;

const fc = { uid: null, idsAt: 0, ids: [], profiles: new Map(), idsInflight: null };

const resetFor = (uid) => {
  if (fc.uid === uid) return;
  fc.uid = uid; fc.idsAt = 0; fc.ids = []; fc.profiles = new Map(); fc.idsInflight = null;
};

const toProfile = (id, u = {}) => ({
  id,
  username: u.username || u.name || 'user',
  name: u.name || '',
  img: u.profileImg || u.photoURL || '',
});

// Phone me save list (turant dikhane ke liye)
async function readStored(uid) {
  try {
    const raw = await AsyncStorage.getItem(STORE_KEY(uid));
    const d = raw ? JSON.parse(raw) : null;
    if (!d || !Array.isArray(d.ids)) return null;
    return d;
  } catch (e) { return null; }
}
function writeStored(uid) {
  try {
    const list = fc.ids.slice(0, 30).map((id) => fc.profiles.get(id)).filter(Boolean);
    AsyncStorage.setItem(STORE_KEY(uid), JSON.stringify({ ids: fc.ids, list })).catch(() => {});
  } catch (e) {}
}

// Mutual follow ids (do chhoti queries, ek saath)
function loadFriendIds(uid, force = false) {
  resetFor(uid);
  if (!force && fc.ids.length && Date.now() - fc.idsAt < FRIENDS_TTL) return Promise.resolve(fc.ids);
  if (fc.idsInflight) return fc.idsInflight;
  fc.idsInflight = (async () => {
    const [ing, ers] = await Promise.all([
      getDocs(query(collection(db, 'follows'), where('followerId', '==', uid))),
      getDocs(query(collection(db, 'follows'), where('followingId', '==', uid))),
    ]);
    const followers = new Set(ers.docs.map((d) => d.data().followerId));
    // naye follow pehle (createdAt ho to), warna jaisa aaya
    const rows = ing.docs.map((d) => d.data()).filter((x) => x && x.followingId && followers.has(x.followingId));
    rows.sort((x, y) => (Number(y.createdAt) || 0) - (Number(x.createdAt) || 0));
    if (fc.uid !== uid) return [];
    fc.ids = [...new Set(rows.map((x) => x.followingId))];
    fc.idsAt = Date.now();
    return fc.ids;
  })();
  return fc.idsInflight.finally(() => { fc.idsInflight = null; });
}

// In ids ki profiles laao (jo cache me nahi). 10-10 ki ek query = bahut kam reads + tez.
async function loadProfiles(uid, ids) {
  const need = ids.filter((id) => !fc.profiles.has(id));
  const chunks = [];
  for (let i = 0; i < need.length; i += 10) chunks.push(need.slice(i, i + 10));
  await Promise.all(chunks.map(async (chunk) => {
    try {
      const snap = await getDocs(query(collection(db, 'users'), where(documentId(), 'in', chunk)));
      if (fc.uid !== uid) return;
      snap.forEach((d) => fc.profiles.set(d.id, toProfile(d.id, d.data())));
    } catch (e) {}
  }));
  // photos pehle se cache me (list me turant dikhein)
  try {
    const urls = ids.map((id) => fc.profiles.get(id)?.img).filter(Boolean);
    if (urls.length) ExpoImage.prefetch(urls, 'memory-disk');
  } catch (e) {}
  return ids.map((id) => fc.profiles.get(id)).filter(Boolean);
}

// Popup khulte hi bulao: ids + pehle 10 peeche taiyar
export function prefetchLiveShareFriends() {
  const uid = auth?.currentUser?.uid;
  if (!uid) return;
  loadFriendIds(uid)
    .then((ids) => loadProfiles(uid, ids.slice(0, FIRST_PAGE)))
    .then(() => writeStored(uid))
    .catch(() => {});
}

const FriendRow = memo(function FriendRow({ item, selected, sent, onPress }) {
  return (
    <TouchableOpacity style={st.fRow} activeOpacity={0.7} onPress={() => onPress(item.id)} disabled={sent}>
      <ExpoImage source={{ uri: item.img || AVATAR }} style={st.fImg} cachePolicy="memory-disk" transition={0} />
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={st.fName} numberOfLines={1}>@{item.username}</Text>
        {!!item.name && <Text style={st.fSub} numberOfLines={1}>{item.name}</Text>}
      </View>
      {sent ? (
        <View style={st.sentBadge}><Text style={st.sentTxt}>✓ Sent</Text></View>
      ) : (
        <View style={[st.radio, selected && st.radioOn]}>
          {selected && <Ionicons name="checkmark" size={15} color="#000" />}
        </View>
      )}
    </TouchableOpacity>
  );
});

function LiveSharePopup({ visible, onClose, roomId, hostName, isPrivate = false, inviteKey = null, kind = 'audio' }) {
  const [mode, setMode] = useState('apps'); // 'apps' | 'friends'
  const [friends, setFriends] = useState([]);   // abhi dikh rahe dost (10, 15, 20 ...)
  const [loadingF, setLoadingF] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const shownCountRef = React.useRef(0);
  const loadingMoreRef = React.useRef(false);
  const [selected, setSelected] = useState({});
  const [sent, setSent] = useState({});
  const [sending, setSending] = useState(false);
  const [search, setSearch] = useState('');

  const link = useMemo(() => {
    const base = LINK_BASE + roomId;
    return isPrivate && inviteKey ? `${base}?key=${inviteKey}` : base;
  }, [roomId, isPrivate, inviteKey]);
  const text = `${isPrivate ? '🔒' : '🎥'} Join ${hostName || 'Host'}'s Live now!\n${link}`;

  // popup band -> agli baar fir apps se shuru. Khulte hi dosto ka load PEECHE shuru (tap se pehle).
  useEffect(() => {
    if (!visible) { setMode('apps'); setSelected({}); setSearch(''); return; }
    prefetchLiveShareFriends();
  }, [visible]);

  // ek page aur dikhao (pehli baar 10, phir 5-5)
  const showMore = useCallback(async (uid, count) => {
    const ids = fc.ids;
    const target = Math.min(ids.length, count);
    const list = await loadProfiles(uid, ids.slice(0, target));
    if (fc.uid !== uid) return;
    shownCountRef.current = target;
    setFriends(list);
    setHasMore(target < ids.length);
    writeStored(uid);
  }, []);

  const openFriends = useCallback(async () => {
    const uid = auth?.currentUser?.uid;
    setMode('friends');
    if (!uid) return;
    resetFor(uid);

    // 1) TURANT: memory ya phone me save list
    let instant = fc.ids.length ? fc.ids.slice(0, Math.max(FIRST_PAGE, shownCountRef.current)).map((id) => fc.profiles.get(id)).filter(Boolean) : [];
    if (!instant.length) {
      const stored = await readStored(uid);
      if (stored && stored.list && stored.list.length) {
        stored.list.forEach((p) => { if (p && p.id && !fc.profiles.has(p.id)) fc.profiles.set(p.id, p); });
        if (!fc.ids.length) fc.ids = stored.ids; // idsAt 0 -> taaza ids peeche aayengi
        instant = stored.list.slice(0, FIRST_PAGE);
      }
    }
    if (instant.length) {
      shownCountRef.current = instant.length;
      setFriends(instant);
      setHasMore(fc.ids.length > instant.length);
    } else {
      setLoadingF(true);
    }

    // 2) taaza ids + pehle 10 (ya jitne dikh rahe the)
    try {
      await loadFriendIds(uid);
      await showMore(uid, Math.max(FIRST_PAGE, shownCountRef.current));
    } catch (e) {
    } finally {
      setLoadingF(false);
    }
  }, [showMore]);

  // scroll neeche -> 5 aur
  const onEndReached = useCallback(() => {
    const uid = auth?.currentUser?.uid;
    if (!uid || loadingMoreRef.current || search) return;
    if (shownCountRef.current >= fc.ids.length) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    showMore(uid, shownCountRef.current + NEXT_PAGE)
      .catch(() => {})
      .finally(() => { loadingMoreRef.current = false; setLoadingMore(false); });
  }, [showMore, search]);

  // search: sab dosto me dhoondo (bache hue profiles ek saath peeche aate hain)
  useEffect(() => {
    const uid = auth?.currentUser?.uid;
    if (!search.trim() || !uid || mode !== 'friends') return;
    let alive = true;
    const t = setTimeout(() => {
      loadProfiles(uid, fc.ids).then((all) => {
        if (alive) setSearchPool(all);
      }).catch(() => {});
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [search, mode]);
  const [searchPool, setSearchPool] = useState([]);

  const systemShare = useCallback(() => {
    Share.share({ message: text }).catch(() => {});
  }, [text]);

  const onPick = useCallback(async (key) => {
    if (key === 'friends') { openFriends(); return; }
    onClose && onClose();
    if (key === 'more' || key === 'instagram') { setTimeout(systemShare, 250); return; }
    const enc = encodeURIComponent(text);
    const encLink = encodeURIComponent(link);
    const urls = {
      whatsapp: `whatsapp://send?text=${enc}`,
      telegram: `tg://msg?text=${enc}`,
      facebook: `https://www.facebook.com/sharer/sharer.php?u=${encLink}`,
      messenger: `fb-messenger://share?link=${encLink}`,
      twitter: `twitter://post?message=${enc}`,
      sms: Platform.OS === 'ios' ? `sms:&body=${enc}` : `sms:?body=${enc}`,
    };
    try {
      await Linking.openURL(urls[key]);
    } catch (e) {
      setTimeout(systemShare, 250); // app nahi hai -> phone ka share
    }
  }, [openFriends, onClose, systemShare, text, link]);

  const copyLink = useCallback(async () => {
    onClose && onClose();
    try {
      const Clipboard = require('expo-clipboard');
      await Clipboard.setStringAsync(link);
      Alert.alert('Link copied', 'Live link copied');
    } catch (e) {
      Share.share({ message: link }).catch(() => {});
    }
  }, [link, onClose]);

  const toggle = useCallback((id) => {
    setSelected((p) => { const n = { ...p }; if (n[id]) delete n[id]; else n[id] = true; return n; });
  }, []);

  const selectedIds = Object.keys(selected);

  const sendToFriends = useCallback(async () => {
    const me = auth?.currentUser;
    const targets = Object.keys(selected).filter((u) => !sent[u]);
    if (!me || !targets.length || sending || !roomId) return;
    setSending(true);
    try {
      let myName = '';
      let myImg = '';
      try {
        const s = await getDoc(doc(db, 'users', me.uid));
        const d = s.exists() ? s.data() : {};
        myName = d.username || d.name || '';
        myImg = d.profileImg || '';
      } catch (e) {}

      // private room: jinhe bheja unhe andar aane do
      if (isPrivate) {
        const allow = {};
        targets.forEach((u) => { allow[`allowedUsers.${u}`] = true; });
        await updateDoc(doc(db, 'rooms', String(roomId)), allow).catch(() => {});
      }

      const results = await Promise.all(targets.map(async (uid) => {
        const chatId = [me.uid, uid].sort().join('_');
        const f = fc.profiles.get(uid) || friends.find((x) => x.id === uid) || {};
        try {
          await Promise.all([
            addDoc(collection(db, 'chats', chatId, 'messages'), {
              type: 'liveInvite',
              senderId: me.uid,
              receiverId: uid,
              roomId: String(roomId),
              roomLink: link,
              isPrivate: !!isPrivate,
              inviteKey: isPrivate ? (inviteKey || null) : null,
              liveKind: kind,
              text: `${myName || 'Your friend'} invited you to join live`,
              createdAt: serverTimestamp(),
            }),
            setDoc(doc(db, 'userChats', uid, 'friends', me.uid), {
              userId: me.uid,
              username: myName,
              profileImg: myImg,
              lastMessage: '🎙 Live Invite',
              hasNewMessage: true,
              unreadCount: increment(1),
              updatedAt: serverTimestamp(),
            }, { merge: true }),
            setDoc(doc(db, 'userChats', me.uid, 'friends', uid), {
              userId: uid,
              username: f.username || '',
              profileImg: f.img || '',
              lastMessage: '🎙 Live Invite',
              updatedAt: serverTimestamp(),
            }, { merge: true }),
          ]);
          return uid;
        } catch (e) {
          return null;
        }
      }));

      const ok = results.filter(Boolean);
      if (ok.length) {
        callApi('/notify/share', { type: 'live', roomId: String(roomId), receiverUids: ok }).catch(() => {});
        setSent((p) => { const n = { ...p }; ok.forEach((u) => { n[u] = true; }); return n; });
        setSelected({});
      }
      if (ok.length < targets.length) Alert.alert('Some invites were not sent', 'Check your internet connection and try again.');
    } finally {
      setSending(false);
    }
  }, [selected, sent, sending, roomId, isPrivate, inviteKey, link, kind, friends]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return friends;
    const pool = searchPool.length ? searchPool : friends;
    return pool.filter((f) => (f.username + ' ' + f.name).toLowerCase().includes(q));
  }, [friends, search, searchPool]);

  const renderFriend = useCallback(({ item }) => (
    <FriendRow item={item} selected={!!selected[item.id]} sent={!!sent[item.id]} onPress={toggle} />
  ), [selected, sent, toggle]);

  return (
    <Modal visible={!!visible} transparent animationType="slide" statusBarTranslucent onRequestClose={() => (mode === 'friends' ? setMode('apps') : onClose && onClose())}>
      <View style={st.wrap}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

        {mode === 'apps' ? (
          <View style={st.sheet}>
            <View style={st.header}>
              <Text style={st.title}>Share to</Text>
              <TouchableOpacity style={st.headerBtn} onPress={onClose} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
                <Ionicons name="chevron-down" size={24} color="#fff" />
              </TouchableOpacity>
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.row} keyboardShouldPersistTaps="handled">
              {SHARE_APPS.map((a) => (
                <TouchableOpacity key={a.key} style={st.item} activeOpacity={0.7} onPress={() => onPick(a.key)}>
                  <View style={[st.circle, { backgroundColor: a.bg }]}>
                    {a.lib === 'ion'
                      ? <Ionicons name={a.icon} size={28} color={a.color} />
                      : <MaterialCommunityIcons name={a.icon} size={28} color={a.color} />}
                  </View>
                  <Text style={st.itemTxt} numberOfLines={2}>{a.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.row} keyboardShouldPersistTaps="handled">
              <TouchableOpacity style={st.item} activeOpacity={0.7} onPress={copyLink}>
                <View style={st.circleDark}><Ionicons name="link" size={24} color="#fff" /></View>
                <Text style={st.itemTxt}>Copy link</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        ) : (
          <View style={[st.sheet, st.friendSheet]}>
            <View style={st.header}>
              <TouchableOpacity style={st.headerBtnLeft} onPress={() => setMode('apps')} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
                <Ionicons name="chevron-back" size={24} color="#fff" />
              </TouchableOpacity>
              <Text style={st.title}>TopKing Friends</Text>
              <TouchableOpacity style={st.headerBtn} onPress={onClose} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
                <Ionicons name="close" size={22} color="#fff" />
              </TouchableOpacity>
            </View>

            <View style={st.searchBox}>
              <Ionicons name="search" size={16} color="#888" />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search friends"
                placeholderTextColor="#777"
                style={st.searchInput}
                autoCorrect={false}
              />
            </View>

            {loadingF && !friends.length ? (
              <View style={st.center}><ActivityIndicator color="#FFD700" /></View>
            ) : (
              <FlatList
                data={shown}
                keyExtractor={(f) => f.id}
                renderItem={renderFriend}
                extraData={selected}
                initialNumToRender={10}
                maxToRenderPerBatch={5}
                windowSize={7}
                keyboardShouldPersistTaps="handled"
                style={{ flex: 1 }}
                onEndReached={onEndReached}
                onEndReachedThreshold={0.4}
                ListFooterComponent={
                  loadingMore || (hasMore && !search)
                    ? <View style={st.footer}><ActivityIndicator color="#FFD700" size="small" /></View>
                    : null
                }
                ListEmptyComponent={
                  <Text style={st.empty}>
                    {search ? 'No friends found' : 'No friends yet (people who follow you and you follow back)'}
                  </Text>
                }
              />
            )}

            <TouchableOpacity
              style={[st.sendBtn, (!selectedIds.length || sending) && { opacity: 0.5 }]}
              disabled={!selectedIds.length || sending}
              onPress={sendToFriends}
              activeOpacity={0.8}
            >
              {sending
                ? <ActivityIndicator color="#000" />
                : <Text style={st.sendTxt}>{selectedIds.length ? `Send (${selectedIds.length})` : 'Send'}</Text>}
            </TouchableOpacity>
          </View>
        )}
      </View>
    </Modal>
  );
}

export default memo(LiveSharePopup);

// Android Modal me neeche nav bar ke liye jagah
const BOTTOM_GAP = Platform.OS === 'android' ? 48 : 30;

const st = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#1c1c1e', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 16, paddingBottom: BOTTOM_GAP },
  friendSheet: { height: '70%' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, marginBottom: 14 },
  headerBtn: { position: 'absolute', right: 16 },
  headerBtnLeft: { position: 'absolute', left: 16 },
  title: { color: '#fff', fontSize: 16, fontWeight: 'bold' },
  row: { paddingHorizontal: 10, paddingVertical: 10 },
  item: { width: 74, alignItems: 'center', marginHorizontal: 2 },
  circle: { width: 52, height: 52, borderRadius: 26, justifyContent: 'center', alignItems: 'center' },
  circleDark: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#3a3a3c', justifyContent: 'center', alignItems: 'center' },
  itemTxt: { color: '#ddd', fontSize: 11, marginTop: 6, textAlign: 'center' },

  searchBox: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 12, height: 40, borderRadius: 20, backgroundColor: '#2c2c2e' },
  searchInput: { flex: 1, color: '#fff', marginLeft: 8, fontSize: 14, paddingVertical: 0 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  empty: { color: '#888', textAlign: 'center', marginTop: 30, paddingHorizontal: 24 },
  footer: { paddingVertical: 14, alignItems: 'center' },
  fRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 },
  fImg: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#333' },
  fName: { color: '#fff', fontSize: 15, fontWeight: '700' },
  fSub: { color: '#999', fontSize: 12, marginTop: 1 },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  radioOn: { backgroundColor: '#FFD700', borderColor: '#FFD700' },
  sentBadge: { backgroundColor: 'rgba(0,255,136,0.15)', borderColor: '#00ff88', borderWidth: 1, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  sentTxt: { color: '#00ff88', fontWeight: 'bold', fontSize: 12 },
  sendBtn: { marginHorizontal: 16, marginTop: 8, height: 46, borderRadius: 23, backgroundColor: '#FFD700', alignItems: 'center', justifyContent: 'center' },
  sendTxt: { color: '#000', fontWeight: '800', fontSize: 15 },
});
