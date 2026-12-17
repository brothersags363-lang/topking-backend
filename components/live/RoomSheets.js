import { GIF_KEYS, gifSource } from '../../assets/emojiGifs';
import TCoin from '../TCoin';
import React, { memo, useMemo, useEffect, useState } from 'react';
import { doc, getDoc } from '@react-native-firebase/firestore';
import {
  View, Text, Modal, FlatList, TouchableOpacity, Pressable, StyleSheet, ScrollView,
} from 'react-native';
import Image from '../FastImage'; // MEMORY/CRASH FIX: expo-image (downsample + cache) instead of RN Image
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import LevelFrame from '../LevelFrame';
import { T } from './liveTheme';
import UserTick from '../UserTick';
import { UserLabel } from './UserLabel';

const AVATAR = 'https://cdn.topkingapp.com/static/default-avatar.png';

// ---------- common bottom sheet ----------
// `extraBottom` = sheet ke andar niche se kitna zyada gap chahiye (icons upar aayenge)
const Sheet = ({ visible, onClose, title, children, tall, extraBottom = 0 }) => (
  <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
    <Pressable style={s.backdrop} onPress={onClose} />
    <View style={[s.sheet, tall && { height: '68%' }, extraBottom > 0 && { paddingBottom: 26 + extraBottom }]}>
      <View style={s.handle} />
      <Text style={s.title}>{title}</Text>
      {children}
    </View>
  </Modal>
);

// Tick sirf tab jab verified === true ('true' string bhi chalega).
// Color: yellow -> Grey V tick, baaki sab -> white tick. Blue kabhi nahi.
const isTrue = (v) => v === true || v === 'true';

const Verified = ({ user }) => (
  <UserTick
    uid={user.uid || user.userId}
    verified={isTrue(user.verified)}
    verifiedColor={user.verifiedColor}
    size={15}
  />
);

// ---------- viewers ----------
const ViewerRow = memo(({ user, canKick, onKick, onPressUser }) => (
  <TouchableOpacity style={s.row} activeOpacity={0.7} onPress={() => onPressUser && onPressUser(user)}>
    <View style={s.avaWrap}>
      <Image source={{ uri: user.img || user.userImg || AVATAR }} style={s.ava} />
      {((user.level || 0) >= 30 || !!(user.uid || user.userId)) && (
        <LevelFrame level={user.level} uid={user.uid || user.userId} lookup={false} animated={false} photo={40}
          style={{ position: 'absolute', width: 52, height: 52, top: -6, left: -6 }} />
      )}
    </View>
    <View style={{ flex: 1, marginLeft: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <UserLabel level={user.level} name={user.name || user.userName || user.senderName || 'User'} uid={user.uid || user.userId} verified={user.verified} verifiedColor={user.verifiedColor} nameStyle={s.name} />
      </View>
      <Text style={s.sub}>LV {user.level || 1}</Text>
    </View>
    {canKick && (
      <TouchableOpacity style={s.kickBtn} onPress={() => onKick(user)}>
        <Text style={s.kickTxt}>Remove</Text>
      </TouchableOpacity>
    )}
  </TouchableOpacity>
));

// ---------- viewers (video live jaisa: "Viewers online (N)", jisne zyada gift bheja wo upar,
// "+34 T", Follow button) ----------
const fmtShort = (n) => {
  const v = Number(n) || 0;
  const t = (x) => String(Number(x.toFixed(2)));
  if (v >= 1e6) return t(v / 1e6) + 'M';
  if (v >= 1e3) return t(v / 1e3) + 'K';
  return String(Math.floor(v));
};

// follows/{me}_{uid} ka result session bhar yaad (list baar baar kholne par dobara read nahi)
const followCache = new Map(); // "me_uid" -> true/false

const VlRow = memo(({ user, stars, me, db, canKick, onKick, onPressUser, onFollow }) => {
  const uid = user.uid || user.userId;
  const key = me + '_' + uid;
  const isMe = !uid || uid === me;
  const [following, setFollowing] = useState(followCache.has(key) ? followCache.get(key) : null);
  useEffect(() => {
    if (isMe || !db || !me || followCache.has(key)) return;
    let alive = true;
    getDoc(doc(db, 'follows', key))
      .then((sn) => { const v = sn.exists(); followCache.set(key, v); if (alive) setFollowing(v); })
      .catch(() => {});
    return () => { alive = false; };
  }, [key, isMe, db, me]);
  const follow = async () => {
    followCache.set(key, true);
    setFollowing(true);
    const ok = onFollow ? await onFollow(user) : false;
    if (ok === false) { followCache.delete(key); setFollowing(false); }
  };
  return (
    <View style={vl.row}>
      <TouchableOpacity style={vl.rowLeft} activeOpacity={0.75} onPress={() => onPressUser && onPressUser(user)}>
        <Image source={{ uri: user.img || user.userImg || AVATAR }} style={vl.ava} />
        <View style={{ flex: 1, marginLeft: 18 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={vl.name} numberOfLines={1}>{user.username || user.name || user.userName || 'User'}</Text>
            <Verified user={user} />
          </View>
          {stars > 0 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
              <Text style={vl.stars}>+{fmtShort(stars)} </Text>
              <TCoin size={13} />
            </View>
          )}
        </View>
      </TouchableOpacity>
      {!isMe && (
        <TouchableOpacity
          style={[vl.follow, following && vl.following]}
          activeOpacity={0.85}
          disabled={!!following}
          onPress={follow}
        >
          <Text style={[vl.followTxt, following && { color: '#bbb' }]}>{following ? 'Following' : 'Follow'}</Text>
        </TouchableOpacity>
      )}
      {canKick && !isMe && (
        <TouchableOpacity style={vl.kick} hitSlop={8} onPress={() => onKick(user)}>
          <Ionicons name="person-remove-outline" size={20} color="#ff6b6b" />
        </TouchableOpacity>
      )}
    </View>
  );
});

export const ViewersSheet = ({ visible, onClose, users, isHost, onKick, onUserPress, gifters, db, currentUid, onFollow }) => {
  const starsOf = (uid) => Number(gifters?.[uid]?.stars || 0);
  // jisne is live me sabse zyada gift bheja wo upar (stable sort: barabar par purana order)
  const list = useMemo(
    () => (users || []).slice().sort((a, b) => starsOf(b.uid) - starsOf(a.uid)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [users, gifters]
  );
  return (
    <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={vl.backdrop} onPress={onClose} />
      <View style={vl.sheet}>
        <Text style={vl.title}>Viewers online{list.length ? ` (${list.length})` : ''}</Text>
        <FlatList
          data={list}
          keyExtractor={(u) => u.uid}
          initialNumToRender={10}
          maxToRenderPerBatch={8}
          windowSize={5}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 24 }}
          ListEmptyComponent={<Text style={s.empty}>No viewers yet. Share the live to get people in!</Text>}
          renderItem={({ item }) => (
            <VlRow
              user={item}
              stars={starsOf(item.uid)}
              me={currentUid}
              db={db}
              canKick={isHost}
              onKick={onKick}
              onPressUser={onUserPress}
              onFollow={onFollow}
            />
          )}
        />
      </View>
    </Modal>
  );
};

const vl = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { height: '60%', backgroundColor: '#0E0E0E', borderTopLeftRadius: 14, borderTopRightRadius: 14, paddingHorizontal: 18, paddingTop: 18 },
  title: { color: '#fff', fontSize: 18, fontWeight: '800', textAlign: 'center', marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', marginTop: 18 },
  rowLeft: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  ava: { width: 62, height: 62, borderRadius: 18, backgroundColor: '#2a2a2a' },
  name: { color: '#fff', fontSize: 16, fontWeight: '700', flexShrink: 1, marginRight: 4 },
  stars: { color: '#ddd', fontSize: 14 },
  follow: { backgroundColor: '#FFE600', minWidth: 82, height: 40, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, marginLeft: 10 },
  following: { backgroundColor: '#2a2a2a' },
  followTxt: { color: '#111', fontSize: 16, fontWeight: '700' },
  kick: { marginLeft: 10, padding: 4 },
});

// ---------- top gifters ----------
const MEDAL = ['#F5C451', '#C9CED6', '#D08A4E'];

export const GiftersSheet = ({ visible, onClose, gifters }) => {
  const list = useMemo(
    () =>
      Object.values(gifters || {})
        .filter((g) => g && g.stars > 0)
        .sort((a, b) => b.stars - a.stars)
        .slice(0, 30),
    [gifters]
  );
  return (
    <Sheet visible={visible} onClose={onClose} title="Top gifters" tall>
      <FlatList maxToRenderPerBatch={8}
        data={list}
        keyExtractor={(g, i) => g.uid || String(i)}
        initialNumToRender={10}
        windowSize={5}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={<Text style={s.empty}>Send the first gift and become the top gifter</Text>}
        renderItem={({ item, index }) => (
          <View style={s.row}>
            <View style={s.rank}>
              {index < 3 ? (
                <MaterialCommunityIcons name="crown" size={20} color={MEDAL[index]} />
              ) : (
                <Text style={s.rankTxt}>{index + 1}</Text>
              )}
            </View>
            <Image source={{ uri: item.profileImg || AVATAR }} style={[s.ava, index < 3 && { borderWidth: 2, borderColor: MEDAL[index] }]} />
            <Text numberOfLines={1} style={[s.name, { flex: 1, marginLeft: 12 }]}>{item.name || item.username || 'User'}</Text>
            <TCoin size={13} />
            <Text style={s.stars}>{item.stars}</Text>
          </View>
        )}
      />
    </Sheet>
  );
};

// ---------- room menu ----------
const Item = ({ icon, label, onPress, danger, active }) => (
  <TouchableOpacity style={s.menuItem} onPress={onPress} activeOpacity={0.8}>
    <View style={[s.menuIcon, active && { backgroundColor: 'rgba(139,92,246,0.35)' }]}>
      <Ionicons name={icon} size={20} color={danger ? T.live : '#fff'} />
    </View>
    <Text style={[s.menuTxt, danger && { color: T.live }]}>{label}</Text>
  </TouchableOpacity>
);

// Lock room / Share / Leave menu ko upar karne ke liye. Zyada upar chahiye to number badhao.
const MENU_LIFT = 45;

export const RoomMenuSheet = ({ visible, onClose, isHost, locked, onToggleLock, onShare, onExit }) => (
  <Sheet visible={visible} onClose={onClose} title="Room" extraBottom={MENU_LIFT}>
    <View style={s.menuGrid}>
      <Item icon="share-social" label="Share" onPress={() => { onClose(); onShare(); }} />
      {isHost && (
        <Item
          icon={locked ? 'lock-closed' : 'lock-open'}
          label={locked ? 'Unlock room' : 'Lock room'}
          active={locked}
          onPress={() => { onToggleLock(); onClose(); }}
        />
      )}
      <Item icon="exit-outline" label="Leave" danger onPress={() => { onClose(); onExit(); }} />
    </View>
  </Sheet>
);

// ---------- quick emoji strip ----------
const EMOJIS = ['😂', '🔥', '👏', '😍', '🥳', '😮', '💯', '🙏'];
export const EmojiStrip = memo(({ onPick }) => (
  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.emojiRow} keyboardShouldPersistTaps="handled">
    {GIF_KEYS.map((g) => (
      <TouchableOpacity key={g} style={s.emojiBtn} onPress={() => onPick(g)}>
        <Image source={gifSource(g)} style={{ width: 38, height: 38 }} resizeMode="contain" />
      </TouchableOpacity>
    ))}
    {EMOJIS.map((e) => (
      <TouchableOpacity key={e} style={s.emojiBtn} onPress={() => onPick(e)}>
        <Text style={{ fontSize: 22 }}>{e}</Text>
      </TouchableOpacity>
    ))}
  </ScrollView>
));

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: {
    backgroundColor: '#14112B', borderTopLeftRadius: 26, borderTopRightRadius: 26,
    paddingHorizontal: 18, paddingBottom: 26, paddingTop: 10,
    borderTopWidth: 1, borderColor: T.line,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)', marginBottom: 14 },
  title: { color: '#fff', fontSize: 18, fontWeight: '800', marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9 },
  avaWrap: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  ava: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#2a2b38' },
  name: { color: '#fff', fontSize: 15, fontWeight: '700', maxWidth: 190 },
  sub: { color: T.sub, fontSize: 11, marginTop: 2 },
  empty: { color: T.sub, textAlign: 'center', marginTop: 40 },
  kickBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: 'rgba(255,59,92,0.16)' },
  kickTxt: { color: T.live, fontSize: 12, fontWeight: '700' },
  rank: { width: 30, alignItems: 'center' },
  rankTxt: { color: T.sub, fontWeight: '800', fontSize: 14 },
  stars: { color: T.gold, fontWeight: '800', marginLeft: 4, fontSize: 14 },
  menuGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  menuItem: { width: '25%', alignItems: 'center', marginBottom: 12 },
  menuIcon: { width: 50, height: 50, borderRadius: 25, backgroundColor: T.glass, justifyContent: 'center', alignItems: 'center' },
  menuTxt: { color: '#fff', fontSize: 11, marginTop: 6, textAlign: 'center' },
  emojiRow: { paddingHorizontal: 12, paddingVertical: 6 },
  emojiBtn: { paddingHorizontal: 8, paddingVertical: 2 },
});
