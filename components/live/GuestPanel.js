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
import { ActivityIndicator, Alert, FlatList, Modal, Pressable, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { callApi } from '../../utils/api';
import UserTick from '../UserTick';

const DEFAULT_AVATAR = 'https://cdn-icons-png.flaticon.com/512/149/149071.png';
const TABS = [
  { key: 'waiting', label: 'Waiting' },
  { key: 'viewers', label: 'Viewers' },
  { key: 'friends', label: 'Friends' },
  { key: 'family', label: 'Family' },
];

const ROW_H = 64; // fixed row height -> getItemLayout (lambi list bhi makkhan jaisi)

// Row sirf tab dobara bane jab USKA data / status badle (parent ke har render par nahi)
const Row = memo(function Row({ item, btn, btnOff, onBtn, onReject, sub }) {
  return (
    <View style={s.row}>
      <ExpoImage
        source={{ uri: item.img || DEFAULT_AVATAR }}
        recyclingKey={item.uid}
        style={s.ava}
        cachePolicy="memory-disk"
        transition={0}
      />
      <View style={{ flex: 1, marginLeft: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={s.name} numberOfLines={1}>{item.name || item.username || 'User'}</Text>
          {/* ASLI TICK (poore app jaisa): White / Grey V / Blue + face verify ka dhal.
              Pehle har verified ko neela tick, aur face verify walon ko kuch nahi dikhta tha. */}
          <UserTick uid={item.uid} verified={!!item.verified} verifiedColor={item.verifiedColor} size={15} viaServer />
          {item.mode === 'video' ? <Ionicons name="videocam" size={13} color="#FFD60A" style={{ marginLeft: 6 }} /> : null}
          {item.mode === 'voice' ? <Ionicons name="mic" size={13} color="#FFD60A" style={{ marginLeft: 6 }} /> : null}
        </View>
        {sub ? <Text style={s.sub} numberOfLines={1}>{sub}</Text> : null}
      </View>
      {onReject ? (
        <TouchableOpacity style={s.reject} onPress={() => onReject(item)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 4 }}>
          <Ionicons name="close" size={16} color="#A1A1AA" />
        </TouchableOpacity>
      ) : null}
      {btn ? (
        <TouchableOpacity activeOpacity={0.85} disabled={btnOff} style={[s.pill, btnOff && s.pillOff]} onPress={() => onBtn(item)}>
          <Text style={[s.pillTxt, btnOff && s.pillTxtOff]}>{btn}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
});

const keyOf = (i) => i.uid;
const layoutOf = (_, index) => ({ length: ROW_H, offset: ROW_H * index, index });
const LIST_PROPS = {
  keyExtractor: keyOf,
  getItemLayout: layoutOf,
  initialNumToRender: 9,
  maxToRenderPerBatch: 8,
  updateCellsBatchingPeriod: 40,
  windowSize: 5,
  removeClippedSubviews: true,
  keyboardShouldPersistTaps: 'handled',
  showsVerticalScrollIndicator: false,
  nestedScrollEnabled: true,
};

const sigList = (a) => (Array.isArray(a) ? a.map((x) => `${x.uid}|${x.name || ''}|${x.img || ''}|${x.mode || ''}`).join(',') : '');
const sigSet = (st) => (st && st.size ? Array.from(st).sort().join(',') : '');
const sigObj = (o) => { try { return JSON.stringify(o || {}); } catch (_) { return ''; } };
function GuestPanel({
  visible, onClose, roomId, height = 600, bottomInset = 0,
  requests = [], viewers = [], onSeatUids, invites = {}, inviteTtl = 60000,
  autoAccept = false, onToggleAuto, onAccept, onReject, onInvite, initialTab = 'waiting',
}) {
  // parent har render naye arrays deta hai -> andar se sirf asli badlav par naya (rows dobara nahi bante)
  const reqSig = visible ? sigList(requests) : '';
  const viewSig = visible ? sigList(viewers) : '';
  const seatSig = visible ? sigSet(onSeatUids) : '';
  const invSig = visible ? sigObj(invites) : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  requests = useMemo(() => requests, [reqSig]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  viewers = useMemo(() => viewers, [viewSig]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  onSeatUids = useMemo(() => onSeatUids, [seatSig]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  invites = useMemo(() => invites, [invSig]);

  const [tab, setTab] = useState(initialTab);
  const [lists, setLists] = useState({}); // friends / family
  const [loading, setLoading] = useState({});
  const [errs, setErrs] = useState({}); // list na aaye to asli wajah (pehle chup-chap "No friends yet")
  const [sentLocal, setSentLocal] = useState({}); // turant "Invited" (server ka wait nahi)
  const loadedRef = useRef({});

  // parent ke functions har render naye hote hain -> ref me rakho, rows stable rahen
  const fnRef = useRef({});
  fnRef.current = { onAccept, onReject, onInvite, onToggleAuto, onClose };

  useEffect(() => { if (visible) setTab(initialTab); }, [visible, initialTab]);
  useEffect(() => { loadedRef.current = {}; setLists({}); }, [roomId]);

  const load = useCallback(async (t, force) => {
    if (!roomId || (loadedRef.current[t] && !force)) return;
    loadedRef.current[t] = true;
    setLoading((p) => ({ ...p, [t]: true }));
    try {
      const r = await callApi('/live/guest-candidates', { roomId, tab: t }, { timeoutMs: 12000 });
      setLists((p) => ({ ...p, [t]: Array.isArray(r && r.list) ? r.list : [] }));
      setErrs((p) => ({ ...p, [t]: '' }));
    } catch (e) {
      loadedRef.current[t] = false;
      setLists((p) => ({ ...p, [t]: p[t] || [] }));
      const m = String((e && e.message) || '');
      setErrs((p) => ({
        ...p,
        [t]: /not allowed|403/i.test(m)
          ? 'Only the host or a room moderator can invite friends.'
          : 'Could not load the list. Check your internet and open this tab again.',
      }));
    }
    setLoading((p) => ({ ...p, [t]: false }));
  }, [roomId]);

  // Panel khulte hi Friends + Family dono pehle se (tab dabane par turant list)
  useEffect(() => {
    if (!visible) return;
    load('friends');
    load('family');
  }, [visible, load]);

  const viewerUids = useMemo(() => new Set((viewers || []).map((v) => v.uid)), [viewers]);

  // invite status ek baar map me (har row me Date.now + lookup nahi)
  const invitedMap = useMemo(() => {
    const now = Date.now();
    const m = {};
    Object.keys(invites || {}).forEach((uid) => {
      const inv = invites[uid];
      if (inv && now - (inv.at || inv.invitedAt || 0) < (inv.ttl || inviteTtl)) m[uid] = true;
    });
    Object.keys(sentLocal).forEach((uid) => { if (now - sentLocal[uid] < inviteTtl) m[uid] = true; });
    return m;
  }, [invites, sentLocal, inviteTtl]);

  const doInvite = useCallback((u) => {
    if (!u || !u.uid) return;
    setSentLocal((p) => ({ ...p, [u.uid]: Date.now() }));
    const fn = fnRef.current.onInvite;
    Promise.resolve(fn && fn(u)).then((ok) => {
      if (ok === false) setSentLocal((p) => { const n = { ...p }; delete n[u.uid]; return n; });
    }).catch(() => setSentLocal((p) => { const n = { ...p }; delete n[u.uid]; return n; }));
  }, []);
  const doAccept = useCallback((it) => { const f = fnRef.current.onAccept; f && f(it); }, []);
  const doReject = useCallback((it) => { const f = fnRef.current.onReject; f && f(it); }, []);
  const close = useCallback(() => { const f = fnRef.current.onClose; f && f(); }, []);

  const help = () => Alert.alert(
    'Guests',
    'Waiting: seat ke liye aayi requests. "Automatic" on karo to koi bhi seedha seat par aa jayega.\n\n' +
    'Viewers: abhi live me baithe log.\nFriends: jo aapko follow karte hain aur aap unhe.\nFamily: aapki family ke members.\n\n' +
    'Invite karne par user ko "Invitation to connect" popup jata hai - live me na ho to bhi (notification ke saath).'
  );

  const renderInviteRow = useCallback(({ item }) => {
    const onSeat = !!(onSeatUids && onSeatUids.has(item.uid));
    const inRoom = viewerUids.has(item.uid);
    const inv = !!invitedMap[item.uid];
    const sub = onSeat ? 'On seat' : inRoom ? 'In this live' : item.role === 'leader' ? 'Family leader' : '';
    return (
      <Row
        item={item}
        sub={sub}
        btn={onSeat ? 'On seat' : inv ? 'Invited' : 'Invite'}
        btnOff={onSeat || inv}
        onBtn={doInvite}
      />
    );
  }, [onSeatUids, viewerUids, invitedMap, doInvite]);

  const renderReqRow = useCallback(({ item }) => (
    <Row item={item} btn="Accept" onBtn={doAccept} onReject={doReject} />
  ), [doAccept, doReject]);

  // FlatList ko sirf tab naya data do jab rows sach me badlein
  const extra = useMemo(() => [invitedMap, onSeatUids, viewerUids], [invitedMap, onSeatUids, viewerUids]);
  const viewerRows = useMemo(
    () => (viewers || []).filter((v) => !(onSeatUids && onSeatUids.has(v.uid))),
    [viewers, onSeatUids]
  );

  if (!visible) return null; // band ho to kuch render nahi (live screen halki)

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
            onValueChange={(v) => { const f = fnRef.current.onToggleAuto; f && f(v); }}
            trackColor={{ false: '#3F3F46', true: '#FFD60A' }}
            thumbColor="#fff"
          />
        </View>
        {requests.length === 0 ? empty(autoAccept ? 'Automatic is on - users join directly.' : 'No requests yet.') : (
          <FlatList {...LIST_PROPS} style={s.list} data={requests} renderItem={renderReqRow} />
        )}
      </>
    );
  } else if (tab === 'viewers') {
    body = viewerRows.length === 0 ? empty('No viewers yet. Share the live!') : (
      <FlatList {...LIST_PROPS} style={s.list} data={viewerRows} extraData={extra} renderItem={renderInviteRow} />
    );
  } else {
    const list = lists[tab];
    body = loading[tab] && !list ? (
      <ActivityIndicator color="#FFD60A" style={{ marginTop: 30 }} />
    ) : !list || list.length === 0 ? (
      errs[tab] ? empty(errs[tab]) : empty(tab === 'friends' ? 'No friends yet.\nFriends = people who follow you AND you follow them back.\nTo invite anyone else, use the Viewers tab (people in this live).' : 'You are not in a family yet (or it has no other members).')
    ) : (
      <FlatList
        {...LIST_PROPS}
        key={tab}
        style={s.list}
        data={list}
        extraData={extra}
        renderItem={renderInviteRow}
        onRefresh={() => load(tab, true)}
        refreshing={false}
      />
    );
  }

  // SCROLL FIX: pehle list ek TouchableOpacity ke andar thi -> touch wahi pakad leta tha, list atakti thi.
  // Ab: peeche alag Pressable (bahar tap = band), sheet ek saada View.
  return (
    <Modal transparent visible animationType="slide" onRequestClose={close} statusBarTranslucent hardwareAccelerated>
      <View style={s.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} />
        <View style={[s.sheet, { height: Math.round(height * 0.58), paddingBottom: 10 + bottomInset }]}>
          <View style={s.tabs}>
            {TABS.map((t) => {
              const on = tab === t.key;
              return (
                <TouchableOpacity key={t.key} style={s.tab} onPress={() => { setTab(t.key); if (t.key === 'friends' || t.key === 'family') load(t.key); }} activeOpacity={0.7}>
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
        </View>
      </View>
    </Modal>
  );
}

// Parent (live screen) har second re-render hota hai (likes / heartbeat / timer).
// Band panel ke liye kuch nahi; khula ho to sirf asli data badalne par re-render.
// Band panel: parent ke re-render par kuch nahi. Khula: functions hamesha taaze (data andar stable).
function same(a, b) {
  return !a.visible && !b.visible;
}

export default memo(GuestPanel, same);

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
  list: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, height: ROW_H },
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
