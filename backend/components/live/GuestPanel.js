// =====================================================================
// GUEST PANEL (Tiki Chat Room jaisa) - host / mod ke liye
//   Waiting(28) | Viewers | Friends | Family        (?)
//   Waiting:  "Automatic" switch (on = koi bhi seat par seedha, request ki zarurat nahi) + Accept
//   Viewers:  room me baithe log -> Invite
//   Friends:  jo dono ek-doosre ko follow karte hain (room me na hon to bhi invite + push)
//   Family:   apni family ke members (room me na hon to bhi invite + push)
// Friends / Family server se aate hain (/live/guest-candidates) - phone ki Firestore query nahi.
// =====================================================================
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Modal, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { callApi } from '../../utils/api';

const DEFAULT_AVATAR = 'https://cdn-icons-png.flaticon.com/512/149/149071.png';
const TABS = [
  { key: 'waiting', label: 'Waiting' },
  { key: 'viewers', label: 'Viewers' },
  { key: 'friends', label: 'Friends' },
  { key: 'family', label: 'Family' },
];

const Row = memo(function Row({ item, btn, btnOff, onBtn, onReject, sub }) {
  return (
    <View style={s.row}>
      <ExpoImage source={{ uri: item.img || DEFAULT_AVATAR }} style={s.ava} cachePolicy="memory-disk" transition={0} />
      <View style={{ flex: 1, marginLeft: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={s.name} numberOfLines={1}>{item.name || item.username || 'User'}</Text>
          {item.verified ? <Ionicons name="checkmark-circle" size={14} color="#3B82F6" style={{ marginLeft: 4 }} /> : null}
          {item.mode === 'video' ? <Ionicons name="videocam" size={13} color="#FFD60A" style={{ marginLeft: 6 }} /> : null}
          {item.mode === 'voice' ? <Ionicons name="mic" size={13} color="#FFD60A" style={{ marginLeft: 6 }} /> : null}
        </View>
        {sub ? <Text style={s.sub} numberOfLines={1}>{sub}</Text> : null}
      </View>
      {onReject ? (
        <TouchableOpacity style={s.reject} onPress={onReject} hitSlop={{ top: 8, bottom: 8, left: 8, right: 4 }}>
          <Ionicons name="close" size={16} color="#A1A1AA" />
        </TouchableOpacity>
      ) : null}
      {btn ? (
        <TouchableOpacity activeOpacity={0.85} disabled={btnOff} style={[s.pill, btnOff && s.pillOff]} onPress={onBtn}>
          <Text style={[s.pillTxt, btnOff && s.pillTxtOff]}>{btn}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
});

function GuestPanel({
  visible, onClose, roomId, height = 600, bottomInset = 0,
  requests = [], viewers = [], onSeatUids, invites = {}, inviteTtl = 60000,
  autoAccept = false, onToggleAuto, onAccept, onReject, onInvite, initialTab = 'waiting',
}) {
  const [tab, setTab] = useState(initialTab);
  const [lists, setLists] = useState({}); // friends / family
  const [loading, setLoading] = useState({});
  const [sentLocal, setSentLocal] = useState({}); // turant "Invited" (server ka wait nahi)
  const loadedRef = useRef({});

  useEffect(() => { if (visible) setTab(initialTab); }, [visible, initialTab]);
  useEffect(() => { loadedRef.current = {}; setLists({}); }, [roomId]);

  const load = useCallback(async (t, force) => {
    if (!roomId || (loadedRef.current[t] && !force)) return;
    loadedRef.current[t] = true;
    setLoading((p) => ({ ...p, [t]: true }));
    try {
      const r = await callApi('/live/guest-candidates', { roomId, tab: t }, { timeoutMs: 12000 });
      setLists((p) => ({ ...p, [t]: Array.isArray(r && r.list) ? r.list : [] }));
    } catch (e) {
      loadedRef.current[t] = false;
      setLists((p) => ({ ...p, [t]: p[t] || [] }));
    }
    setLoading((p) => ({ ...p, [t]: false }));
  }, [roomId]);

  useEffect(() => {
    if (!visible) return;
    if (tab === 'friends' || tab === 'family') load(tab);
  }, [visible, tab, load]);

  const viewerUids = useMemo(() => new Set((viewers || []).map((v) => v.uid)), [viewers]);
  const invited = (uid) => {
    if (sentLocal[uid] && Date.now() - sentLocal[uid] < inviteTtl) return true;
    const inv = invites && invites[uid];
    return !!inv && Date.now() - (inv.at || inv.invitedAt || 0) < (inv.ttl || inviteTtl);
  };

  const doInvite = (u) => {
    if (!u || !u.uid) return;
    setSentLocal((p) => ({ ...p, [u.uid]: Date.now() }));
    Promise.resolve(onInvite && onInvite(u)).then((ok) => {
      if (ok === false) setSentLocal((p) => { const n = { ...p }; delete n[u.uid]; return n; });
    });
  };

  const help = () => Alert.alert(
    'Guests',
    'Waiting: seat ke liye aayi requests. "Automatic" on karo to koi bhi seedha seat par aa jayega.\n\n' +
    'Viewers: abhi live me baithe log.\nFriends: jo aapko follow karte hain aur aap unhe.\nFamily: aapki family ke members.\n\n' +
    'Invite karne par user ko "Invitation to connect" popup jata hai - live me na ho to bhi (notification ke saath).'
  );

  const renderInviteRow = ({ item }) => {
    const onSeat = onSeatUids && onSeatUids.has(item.uid);
    const inRoom = viewerUids.has(item.uid);
    const sub = onSeat ? 'On seat' : inRoom ? 'In this live' : item.role === 'leader' ? 'Family leader' : '';
    return (
      <Row
        item={item}
        sub={sub}
        btn={onSeat ? 'On seat' : invited(item.uid) ? 'Invited' : 'Invite'}
        btnOff={onSeat || invited(item.uid)}
        onBtn={() => doInvite(item)}
      />
    );
  };

  const empty = (txt) => <Text style={s.empty}>{txt}</Text>;

  let body = null;
  if (tab === 'waiting') {
    body = (
      <>
        <View style={s.autoRow}>
          <View style={{ flex: 1 }}>
            <Text style={s.autoTitle}>Automatic</Text>
            <Text style={s.autoSub} numberOfLines={2}>After opening, other users do not need to apply - they join a seat directly.</Text>
          </View>
          <Switch
            value={!!autoAccept}
            onValueChange={(v) => onToggleAuto && onToggleAuto(v)}
            trackColor={{ false: '#3F3F46', true: '#FFD60A' }}
            thumbColor="#fff"
          />
        </View>
        {requests.length === 0 ? empty(autoAccept ? 'Automatic is on - users join directly.' : 'No requests yet.') : (
          <FlatList
            data={requests}
            keyExtractor={(i) => i.uid}
            initialNumToRender={10}
            windowSize={7}
            renderItem={({ item }) => (
              <Row item={item} btn="Accept" onBtn={() => onAccept && onAccept(item)} onReject={() => onReject && onReject(item)} />
            )}
          />
        )}
      </>
    );
  } else if (tab === 'viewers') {
    const vs = (viewers || []).filter((v) => !(onSeatUids && onSeatUids.has(v.uid)));
    body = vs.length === 0 ? empty('No viewers yet. Share the live!') : (
      <FlatList data={vs} keyExtractor={(i) => i.uid} initialNumToRender={10} windowSize={7} renderItem={renderInviteRow} />
    );
  } else {
    const list = lists[tab];
    body = loading[tab] && !list ? (
      <ActivityIndicator color="#FFD60A" style={{ marginTop: 30 }} />
    ) : !list || list.length === 0 ? (
      empty(tab === 'friends' ? 'No friends yet. Friends = you follow each other.' : 'You are not in a family yet (or it has no other members).')
    ) : (
      <FlatList
        data={list}
        keyExtractor={(i) => i.uid}
        initialNumToRender={10}
        windowSize={7}
        renderItem={renderInviteRow}
        onRefresh={() => load(tab, true)}
        refreshing={!!loading[tab]}
      />
    );
  }

  return (
    <Modal transparent visible={!!visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <TouchableOpacity style={s.overlay} activeOpacity={1} onPress={onClose}>
        <TouchableOpacity activeOpacity={1} style={[s.sheet, { height: Math.round(height * 0.58), paddingBottom: 10 + bottomInset }]}>
          <View style={s.tabs}>
            {TABS.map((t) => {
              const on = tab === t.key;
              return (
                <TouchableOpacity key={t.key} style={s.tab} onPress={() => setTab(t.key)} activeOpacity={0.7}>
                  <View>
                    <Text style={[s.tabTxt, on && s.tabOn]}>{t.label}</Text>
                    {t.key === 'waiting' && requests.length > 0 ? (
                      <View style={s.badge}><Text style={s.badgeTxt}>{requests.length > 99 ? '99+' : requests.length}</Text></View>
                    ) : null}
                  </View>
                  {on ? <View style={s.underline} /> : null}
                </TouchableOpacity>
              );
            })}
            <View style={{ flex: 1 }} />
            <TouchableOpacity onPress={help} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="help-circle-outline" size={22} color="#E4E4E7" />
            </TouchableOpacity>
          </View>
          <View style={{ flex: 1 }}>{body}</View>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

export default memo(GuestPanel);

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#0B0B0E', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 6 },
  tabs: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4 },
  tab: { marginRight: 20, paddingVertical: 6, alignItems: 'center' },
  tabTxt: { color: '#A1A1AA', fontSize: 15, fontWeight: '700' },
  tabOn: { color: '#fff', fontWeight: '800' },
  underline: { marginTop: 5, width: 18, height: 3, borderRadius: 2, backgroundColor: '#FFD60A' },
  badge: {
    position: 'absolute', top: -9, right: -18, minWidth: 18, height: 16, borderRadius: 8, paddingHorizontal: 4,
    backgroundColor: '#FFD60A', alignItems: 'center', justifyContent: 'center',
  },
  badgeTxt: { color: '#111', fontSize: 10, fontWeight: '900' },
  autoRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12 },
  autoTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  autoSub: { color: '#71717A', fontSize: 12, marginTop: 3, marginRight: 12 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 9 },
  ava: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#222' },
  name: { color: '#fff', fontSize: 15, fontWeight: '700', maxWidth: '80%' },
  sub: { color: '#71717A', fontSize: 12, marginTop: 2 },
  pill: { minWidth: 76, height: 32, borderRadius: 9, backgroundColor: '#FFD60A', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  pillOff: { backgroundColor: '#27272A' },
  pillTxt: { color: '#111', fontWeight: '800', fontSize: 13 },
  pillTxtOff: { color: '#A1A1AA' },
  reject: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#1F1F24', alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  empty: { color: '#71717A', textAlign: 'center', marginTop: 34, paddingHorizontal: 24, fontSize: 13.5 },
});
