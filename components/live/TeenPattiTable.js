// =====================================================
// TEEN PATTI TABLE (Live Room, 3 log aapas me) - premium design
// Daav sirf FREE game chips ka (khareed / gift / star me badal nahi sakte). Jeet par 7% chips commission.
// Patte server baant'ta hai (backend/teenPatti.js) - phone par kisi ke patte nahi aate,
// sirf apne (/tp/my-cards) aur khel khatam hone par sabke (reveal).
// =====================================================
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, Dimensions, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { doc, getFirestore, onSnapshot } from '@react-native-firebase/firestore';
import Image from '../FastImage';
import { callApi } from '../../utils/api';

const { width: W, height: H } = Dimensions.get('window');
const PANEL_H = Math.round(Math.min(H * 0.6, 580));
const DEFAULT_DP = 'https://cdn-icons-png.flaticon.com/512/3135/3135715.png';
const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
const GOLD = '#F7C948';
const SEAT_LETTER = ['A', 'B', 'C'];
const COMMISSION_PCT = 7; // backend/teenPatti.js jaisa (150 -> 140)
const winnerGets = (pot) => (Number(pot) || 0) - Math.floor((Number(pot) || 0) * COMMISSION_PCT / 100);

const fmt = (n = 0) => (n >= 100000 ? (n / 1000).toFixed(0) + 'k' : Number(n || 0).toLocaleString('en-IN'));

// ---------- card ----------
const Card = memo(function Card({ card, size = 'md', tilt = 0, faceDown }) {
  const w = size === 'lg' ? 62 : size === 'sm' ? 30 : 40;
  const h = Math.round(w * 1.42);
  if (faceDown || !card) {
    return (
      <View style={{ transform: [{ rotate: `${tilt}deg` }], marginLeft: size === 'lg' ? 6 : -w * 0.45 }}>
        <LinearGradient colors={['#2B4FD8', '#1B2E8F']} style={[s.card, { width: w, height: h }]}>
          <View style={[s.cardBackInner, { borderRadius: w * 0.12 }]}>
            <MaterialCommunityIcons name="crown" size={w * 0.42} color="rgba(255,255,255,0.55)" />
          </View>
        </LinearGradient>
      </View>
    );
  }
  const red = card.s === 'H' || card.s === 'D';
  const col = red ? '#E01E37' : '#111';
  return (
    <View style={[s.card, s.cardFace, { width: w, height: h, transform: [{ rotate: `${tilt}deg` }], marginLeft: size === 'lg' ? 6 : -w * 0.3 }]}>
      <Text style={[s.cardRank, { color: col, fontSize: w * 0.36 }]}>{card.r}</Text>
      <Text style={{ color: col, fontSize: w * 0.3, marginTop: -2 }}>{SUIT[card.s]}</Text>
      <Text style={{ position: 'absolute', right: w * 0.08, bottom: w * 0.02, color: col, fontSize: w * 0.5 }}>{SUIT[card.s]}</Text>
    </View>
  );
});

// ---------- seat ----------
const Seat = memo(function Seat({ p, idx, isTurn, revealCards, isMe, style, winner, onSit }) {
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!isTurn) { pulse.setValue(1); return undefined; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1.08, duration: 500, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: 500, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [isTurn, pulse]);

  if (!p) {
    return (
      <TouchableOpacity style={[s.seat, style]} activeOpacity={0.8} onPress={onSit} disabled={!onSit}>
        <View style={s.letter}><Text style={s.letterTxt}>{SEAT_LETTER[idx]}</Text></View>
        <View style={s.emptyRing}>
          <Ionicons name="add" size={26} color={GOLD} />
        </View>
        <View style={s.namePlate}>
          <Text style={s.seatName}>Seat {SEAT_LETTER[idx]}</Text>
          <Text style={s.emptySeat}>{onSit ? 'Tap to sit' : 'Empty'}</Text>
        </View>
      </TouchableOpacity>
    );
  }
  return (
    <View style={[s.seat, style, p.packed && { opacity: 0.45 }]}>
      <View style={s.letter}><Text style={s.letterTxt}>{SEAT_LETTER[idx]}</Text></View>
      <Animated.View style={{ transform: [{ scale: pulse }] }}>
        <LinearGradient colors={winner ? ['#3BE07A', '#11994A'] : isTurn ? ['#FFE58A', '#E2A400'] : ['#F7C948', '#9C6B00']} style={s.avatarRing}>
          <Image source={{ uri: p.img || DEFAULT_DP }} style={s.avatar} />
        </LinearGradient>
      </Animated.View>
      <View style={s.namePlate}>
        <Text style={s.seatName} numberOfLines={1}>{isMe ? 'You' : p.name}</Text>
        <View style={s.betRow}>
          <MaterialCommunityIcons name="poker-chip" size={12} color={GOLD} />
          <Text style={s.betTxt}>{fmt(p.bet || 0)}</Text>
          {p.packed ? <Text style={s.tag}>PACK</Text> : p.seen ? <Text style={[s.tag, { color: '#7CF0A9' }]}>SEEN</Text> : <Text style={[s.tag, { color: '#9EC5FF' }]}>BLIND</Text>}
        </View>
      </View>
      {!isMe && (
        <View style={s.seatCards}>
          {[0, 1, 2].map((i) => (
            <Card key={i} size="sm" card={revealCards ? revealCards[i] : null} faceDown={!revealCards} tilt={(i - 1) * 8} />
          ))}
        </View>
      )}
    </View>
  );
});

// =====================================================
export default memo(function TeenPattiTable({ visible, roomId, uid, onClose, bottom = 0 }) {
  // phone ke neeche wale navigation bar (back / home) ke UPAR rahe
  const insets = useSafeAreaInsets();
  const navPad = Math.max(insets.bottom, 12);
  const [g, setG] = useState(null);
  const [chips, setChips] = useState(null);
  const [myCards, setMyCards] = useState(null);
  const [myHand, setMyHand] = useState('');
  const [busy, setBusy] = useState('');
  const [now, setNow] = useState(Date.now());
  const tickSentRef = useRef('');
  const slide = useRef(new Animated.Value(PANEL_H + 80)).current;

  useEffect(() => {
    Animated.timing(slide, { toValue: visible ? 0 : PANEL_H + 80, duration: 220, useNativeDriver: true }).start();
  }, [visible, slide]);

  // table ka live haal (sirf jab khula ho -> reads bachao)
  useEffect(() => {
    if (!visible || !roomId) return undefined;
    const unsub = onSnapshot(doc(getFirestore(), 'tpGames', roomId), (sn) => {
      setG(sn.exists() ? sn.data() : null);
    }, () => {});
    return () => unsub();
  }, [visible, roomId]);

  const refreshChips = useCallback(() => {
    callApi('/tp/chips', {}).then((r) => setChips(r.chips)).catch(() => {});
  }, []);
  useEffect(() => { if (visible) refreshChips(); }, [visible, refreshChips]);

  const status = g?.status || 'waiting';
  const players = g?.players || [];
  const meIdx = players.findIndex((p) => p.uid === uid);
  const me = meIdx >= 0 ? players[meIdx] : null;
  const myTurn = status === 'playing' && g?.turn === uid && me && !me.packed;
  const activeCount = players.filter((p) => !p.packed).length;
  // ASLI NIYAM: blind = stake, patte dekh liye to chaal = 2x stake; raise = stake double
  const MAX_STAKE = 400;
  const stake = Number(g?.stake || 50);
  const myAmt = me?.seen ? stake * 2 : stake;
  const canRaise = stake < MAX_STAKE;
  const raiseAmt = (me?.seen ? 2 : 1) * Math.min(MAX_STAKE, stake * 2);
  // side show: 3 bache, maine dekha, mujhse pehle wale ne bhi dekha
  const prevActive = useMemo(() => {
    if (meIdx < 0) return null;
    for (let k = 1; k < players.length; k++) {
      const p = players[(meIdx - k + players.length) % players.length];
      if (p && !p.packed) return p;
    }
    return null;
  }, [players, meIdx]);
  const canSideShow = activeCount >= 3 && !!me?.seen && !!prevActive?.seen;

  // round badla -> purane patte hatao; round khatam -> chips taaza
  const roundRef = useRef(0);
  useEffect(() => {
    if (!g) return;
    if (g.round !== roundRef.current) { roundRef.current = g.round; setMyCards(null); setMyHand(''); }
    if (g.status === 'done') refreshChips();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g?.round, g?.status]);

  // pehle se "seen" hai (table dobara khola) -> apne patte le aao
  useEffect(() => {
    if (!visible || !me || !me.seen || myCards || status === 'waiting') return;
    callApi('/tp/my-cards', { roomId }).then((r) => {
      if (r.round === g?.round) { setMyCards(r.cards); setMyHand(r.hand || ''); }
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, me?.seen, g?.round, status]);

  // timer (baari ka + auto start ka)
  const autoAt = status !== 'playing' ? Number(g?.autoStartAt || 0) : 0;
  useEffect(() => {
    if (!visible || (status !== 'playing' && !autoAt)) return undefined;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [visible, status, autoAt]);
  const startIn = autoAt ? Math.max(0, Math.ceil((autoAt - now) / 1000)) : 0;

  // 3 log baith gaye -> 5 sec baad apne aap shuru (baithe hue phone se ek baar; server double start rokta hai)
  const autoSentRef = useRef(0);
  useEffect(() => {
    if (!autoAt || !me || status === 'playing') return;
    if (now < autoAt) return;
    if (autoSentRef.current === autoAt) return;
    autoSentRef.current = autoAt;
    const jitter = Math.max(0, meIdx) * 400; // teeno ek saath na bulaayen
    setTimeout(() => { callApi('/tp/start', { roomId }).catch(() => {}); }, jitter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, autoAt, status]);
  const left = status === 'playing' && g?.turnEndsAt ? Math.max(0, Math.ceil((g.turnEndsAt - now) / 1000)) : 0;

  // time khatam -> server ko batao (ek baar per baari)
  useEffect(() => {
    if (status !== 'playing' || !g?.turnEndsAt) return;
    if (now < g.turnEndsAt + 2000) return;
    const key = `${g.round}_${g.turn}_${g.turnEndsAt}`;
    if (tickSentRef.current === key) return;
    tickSentRef.current = key;
    callApi('/tp/tick', { roomId }).catch(() => {});
  }, [now, status, g?.turnEndsAt, g?.turn, g?.round, roomId]);

  const run = useCallback(async (path, body, label) => {
    if (busy) return;
    setBusy(label);
    try {
      await callApi(path, { roomId, ...body });
      if (path !== '/tp/action') refreshChips();
    } catch (e) {
      Alert.alert('Teen Patti', e?.message || 'Try again');
    }
    setBusy('');
  }, [busy, roomId, refreshChips]);

  const see = useCallback(async () => {
    if (busy) return;
    setBusy('see');
    try {
      await callApi('/tp/action', { roomId, action: 'see' });
      const r = await callApi('/tp/my-cards', { roomId });
      setMyCards(r.cards); setMyHand(r.hand || '');
    } catch (e) { Alert.alert('Teen Patti', e?.message || 'Try again'); }
    setBusy('');
  }, [busy, roomId]);

  // seat order: A = pehla, B = doosra, C = teesra (join order)
  const seatAt = (i) => players[i] || null;
  const reveal = g?.reveal || {};
  const winUid = status === 'done' ? g?.winner?.uid : null;

  const actionBtn = (label, sub, colors, onPress, enabled, key) => (
    <TouchableOpacity key={key} style={{ flex: 1 }} activeOpacity={0.85} onPress={onPress} disabled={!enabled || !!busy}>
      <LinearGradient colors={enabled ? colors : ['#444', '#2a2a2a']} style={s.actBtn}>
        {busy === key ? <ActivityIndicator color="#fff" /> : (
          <>
            <Text style={s.actTxt}>{label}</Text>
            {!!sub && <Text style={s.actSub}>{sub}</Text>}
          </>
        )}
      </LinearGradient>
    </TouchableOpacity>
  );

  const myRevealed = myCards || (status === 'done' && reveal[uid]) || null;

  if (!visible && !g) return null;

  return (
    <Animated.View pointerEvents={visible ? 'auto' : 'none'} style={[s.panel, { bottom, height: PANEL_H + navPad, paddingBottom: navPad, transform: [{ translateY: slide }] }]}>
      <LinearGradient colors={['#2A0F57', '#160634']} style={StyleSheet.absoluteFill} />

      {/* header */}
      <View style={s.header}>
        <View style={s.titleBox}>
          <MaterialCommunityIcons name="crown" size={20} color={GOLD} />
          <Text style={s.title}>Teen Patti</Text>
          <Text style={{ color: GOLD, fontSize: 16 }}>♠</Text>
        </View>
        <View style={s.chipsBox}>
          <MaterialCommunityIcons name="poker-chip" size={18} color={GOLD} />
          <Text style={s.chipsTxt}>{chips == null ? '…' : fmt(chips)}</Text>
          <Text style={s.freeTag}>FREE</Text>
        </View>
        <TouchableOpacity
          style={s.closeBtn}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          onPress={() => Alert.alert('How to play', [
            'Free game chips only (1000 free every day). No stars or money.',
            'Boot 50 each. Blind = current bet. After See, Chaal = 2x bet.',
            'Raise doubles the bet (max blind 400).',
            'Show: only when 2 players are left.',
            'Side Show: 3 players left, you and the previous player both have seen cards. Loser packs (tie: you lose).',
            'Hands: Trail > Pure Sequence > Sequence > Color > Pair > High Card.',
            'Winner gets the pot minus 7% chips commission (150 -> 140).',
            '25 seconds per turn, then auto pack.',
          ].join('\n\n'))}
        >
          <Ionicons name="help" size={18} color="#fff" />
        </TouchableOpacity>
        <TouchableOpacity onPress={onClose} style={s.closeBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="close" size={20} color="#fff" />
        </TouchableOpacity>
      </View>

      {/* table */}
      <View style={s.tableWrap}>
        <LinearGradient colors={['#F7C948', '#A8770A', '#F7C948']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.rim}>
          <LinearGradient colors={['#5B23B0', '#3A1380']} style={s.felt}>
            <View style={s.potBox}>
              <Text style={s.potLbl}>Total Pot</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <MaterialCommunityIcons name="poker-chip" size={20} color={GOLD} />
                <Text style={s.potTxt}>{fmt(g?.pot || 0)}</Text>
              </View>
              {(g?.pot || 0) > 0 && (
                <Text style={s.commTxt}>Winner gets {fmt(winnerGets(g.pot))} · Commission {COMMISSION_PCT}%</Text>
              )}
            </View>
            {status === 'done' && g?.winner ? (
              <LinearGradient colors={['#1F9D55', '#0E6B35']} style={s.winBanner}>
                <Text style={s.winTxt} numberOfLines={1}>🏆 {g.winner.uid === uid ? 'You' : g.winner.name} won {fmt(g.winner.amount)}</Text>
                {!!g.winner.hand && <Text style={s.winSub}>{g.winner.hand}</Text>}
              </LinearGradient>
            ) : null}
            {autoAt ? (
              <Text style={s.startIn}>Game starts in {startIn}s</Text>
            ) : status !== 'done' ? (
              <Text style={s.logTxt} numberOfLines={1}>{g?.log || 'Sit at the table to play'}</Text>
            ) : null}
          </LinearGradient>
        </LinearGradient>

        <Seat p={seatAt(0)} idx={0} style={s.seatA} isMe={seatAt(0)?.uid === uid} isTurn={status === 'playing' && g?.turn === seatAt(0)?.uid} revealCards={reveal[seatAt(0)?.uid]} winner={winUid && winUid === seatAt(0)?.uid} onSit={!me && status !== 'playing' ? () => run('/tp/join', {}, 'join') : null} />
        <Seat p={seatAt(1)} idx={1} style={s.seatB} isMe={seatAt(1)?.uid === uid} isTurn={status === 'playing' && g?.turn === seatAt(1)?.uid} revealCards={reveal[seatAt(1)?.uid]} winner={winUid && winUid === seatAt(1)?.uid} onSit={!me && status !== 'playing' ? () => run('/tp/join', {}, 'join') : null} />
        <Seat p={seatAt(2)} idx={2} style={s.seatC} isMe={seatAt(2)?.uid === uid} isTurn={status === 'playing' && g?.turn === seatAt(2)?.uid} revealCards={reveal[seatAt(2)?.uid]} winner={winUid && winUid === seatAt(2)?.uid} onSit={!me && status !== 'playing' ? () => run('/tp/join', {}, 'join') : null} />
      </View>

      {/* bottom: mere patte + buttons */}
      <View style={s.bottomRow}>
        {me && status !== 'waiting' ? (
          <>
            <View style={s.turnBox}>
              {status === 'playing' ? (
                <>
                  <Ionicons name="timer-outline" size={16} color={GOLD} />
                  <Text style={s.turnLbl}>{myTurn ? 'Your turn' : 'Wait'}</Text>
                  <Text style={[s.turnSec, left <= 5 && { color: '#FF6B6B' }]}>{left}s</Text>
                </>
              ) : (
                <Text style={s.turnLbl}>Round over</Text>
              )}
            </View>
            <View style={{ alignItems: 'center' }}>
              <TouchableOpacity
                activeOpacity={0.9}
                disabled={!!myRevealed || status !== 'playing' || !!me.packed || !!busy}
                onPress={see}
                style={{ flexDirection: 'row' }}
              >
                {[0, 1, 2].map((i) => (
                  <Card key={i} size="lg" card={myRevealed ? myRevealed[i] : null} faceDown={!myRevealed} tilt={(i - 1) * 6} />
                ))}
                {!myRevealed && status === 'playing' && !me.packed && (
                  <View style={s.seePill}>
                    {busy === 'see' ? <ActivityIndicator color="#000" size="small" /> : (
                      <><Ionicons name="eye" size={14} color="#000" /><Text style={s.seeTxt}>See cards</Text></>
                    )}
                  </View>
                )}
              </TouchableOpacity>
              {!!myHand && <Text style={s.handName}>{myHand}</Text>}
            </View>
          </>
        ) : (
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={s.hintBig}>
              {me
                ? autoAt ? `Starting in ${startIn}s…` : players.length < 2 ? 'Waiting for players…' : players.length < 3 ? 'Waiting for 1 more…' : 'Ready!'
                : status === 'playing' ? 'A round is going on' : 'Tap Sit & Play to join'}
            </Text>
            <Text style={s.hint}>
              {me
                ? `Players ${players.length}/3 · Game starts by itself when 3 sit · Or tap Start with 2`
                : status === 'playing' ? 'You can join after this round' : 'Free chips only · Boot 50 · Starts when 3 sit'}
            </Text>
          </View>
        )}
      </View>

      <View style={s.btnRow}>
        {!me && actionBtn('Sit & Play', 'boot 50', ['#2F6BFF', '#1A3FC2'], () => run('/tp/join', {}, 'join'), status !== 'playing' && players.length < 3, 'join')}
        {me && status !== 'playing' && actionBtn('Start', `${players.length} players`, ['#20C060', '#0E8A3E'], () => run('/tp/start', {}, 'start'), players.length >= 2, 'start')}
        {me && status !== 'playing' && actionBtn('Leave', '', ['#7A3CFF', '#4A1BB8'], () => run('/tp/leave', {}, 'leave'), true, 'leave')}
        {me && status === 'playing' && !me.packed && (
          <>
            {!me.seen
              ? actionBtn('Blind', fmt(myAmt), ['#2F6BFF', '#1A3FC2'], () => run('/tp/action', { action: 'blind' }, 'blind'), myTurn, 'blind')
              : actionBtn('Chaal', fmt(myAmt), ['#20C060', '#0E8A3E'], () => run('/tp/action', { action: 'chaal' }, 'chaal'), myTurn, 'chaal')}
            {actionBtn('Raise', canRaise ? fmt(raiseAmt) : 'max', ['#F2A100', '#B86E00'], () => run('/tp/action', { action: 'raise' }, 'raise'), myTurn && canRaise, 'raise')}
            {actionBtn('Pack', '', ['#7A3CFF', '#4A1BB8'], () => run('/tp/action', { action: 'pack' }, 'pack'), myTurn, 'pack')}
            {activeCount >= 3
              ? actionBtn('Side Show', canSideShow ? fmt(stake * 2) : 'both seen', ['#FF3B3B', '#B31212'], () => run('/tp/action', { action: 'sideshow' }, 'sideshow'), myTurn && canSideShow, 'sideshow')
              : actionBtn('Show', fmt(myAmt), ['#FF3B3B', '#B31212'], () => run('/tp/action', { action: 'show' }, 'show'), myTurn && activeCount === 2, 'show')}
          </>
        )}
        {me && status === 'playing' && me.packed && <Text style={s.hint}>You packed. Wait for the next round.</Text>}
      </View>
    </Animated.View>
  );
});

const s = StyleSheet.create({
  panel: { position: 'absolute', left: 0, right: 0, height: PANEL_H, borderTopLeftRadius: 22, borderTopRightRadius: 22, overflow: 'hidden', zIndex: 999, elevation: 60 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingTop: 10, gap: 8 },
  titleBox: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.35)', borderWidth: 1, borderColor: 'rgba(247,201,72,0.6)', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
  title: { color: GOLD, fontSize: 18, fontWeight: '900', fontStyle: 'italic' },
  chipsBox: { flexDirection: 'row', alignItems: 'center', gap: 5, marginLeft: 'auto', backgroundColor: 'rgba(0,0,0,0.4)', borderRadius: 16, paddingHorizontal: 10, paddingVertical: 6 },
  chipsTxt: { color: '#fff', fontWeight: 'bold', fontSize: 15 },
  freeTag: { color: '#7CF0A9', fontSize: 10, fontWeight: 'bold', borderWidth: 1, borderColor: '#7CF0A9', borderRadius: 6, paddingHorizontal: 4 },
  closeBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center' },
  tableWrap: { flex: 1, marginTop: 8, marginHorizontal: 10 },
  rim: { position: 'absolute', left: W * 0.1, right: W * 0.1, top: '40%', bottom: '4%', borderRadius: 200, padding: 5 },
  felt: { flex: 1, borderRadius: 200, alignItems: 'center', justifyContent: 'center' },
  potBox: { alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 16, borderWidth: 1, borderColor: 'rgba(247,201,72,0.7)', paddingHorizontal: 20, paddingVertical: 4 },
  potLbl: { color: GOLD, fontSize: 12, fontWeight: 'bold' },
  potTxt: { color: '#fff', fontSize: 24, fontWeight: '900', marginLeft: 4 },
  commTxt: { color: '#7CF0A9', fontSize: 10, fontWeight: 'bold', marginTop: 1 },
  startIn: { color: '#FFE58A', fontSize: 15, fontWeight: '900', marginTop: 6 },
  logTxt: { color: 'rgba(255,255,255,0.85)', fontSize: 12, marginTop: 6, maxWidth: W * 0.6 },
  winBanner: { marginTop: 6, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 4, alignItems: 'center', borderWidth: 1, borderColor: GOLD },
  winTxt: { color: '#fff', fontWeight: 'bold', fontSize: 14, maxWidth: W * 0.6 },
  winSub: { color: '#FFE58A', fontSize: 11, fontWeight: 'bold' },
  seat: { position: 'absolute', alignItems: 'center', width: 110 },
  seatA: { left: -4, top: '30%' },
  seatB: { alignSelf: 'center', left: (W - 20) / 2 - 55, top: -2 },
  seatC: { right: -4, top: '30%' },
  letter: { position: 'absolute', top: -8, zIndex: 2, width: 22, height: 22, borderRadius: 11, backgroundColor: '#6A3DE8', borderWidth: 1.5, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  letterTxt: { color: '#fff', fontWeight: 'bold', fontSize: 11 },
  avatarRing: { width: 58, height: 58, borderRadius: 29, padding: 3, alignItems: 'center', justifyContent: 'center', borderWidth: 0 },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#222' },
  emptySeat: { color: '#9EC5FF', fontSize: 10, fontWeight: 'bold' },
  emptyRing: { width: 54, height: 54, borderRadius: 27, borderWidth: 2, borderStyle: 'dashed', borderColor: GOLD, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  hintBig: { color: '#fff', fontSize: 16, fontWeight: 'bold', marginBottom: 2 },
  namePlate: { marginTop: -6, backgroundColor: 'rgba(0,0,0,0.75)', borderRadius: 10, borderWidth: 1, borderColor: 'rgba(247,201,72,0.6)', paddingHorizontal: 8, paddingVertical: 2, alignItems: 'center', maxWidth: 108 },
  seatName: { color: '#fff', fontSize: 12, fontWeight: 'bold', maxWidth: 96 },
  betRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  betTxt: { color: '#fff', fontSize: 11, fontWeight: 'bold' },
  tag: { color: '#ff8a8a', fontSize: 9, fontWeight: 'bold', marginLeft: 3 },
  seatCards: { flexDirection: 'row', marginTop: 4, paddingLeft: 14 },
  card: { borderRadius: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#fff' },
  cardFace: { backgroundColor: '#fff', alignItems: 'flex-start', justifyContent: 'flex-start', paddingLeft: 4, paddingTop: 2, borderColor: '#ddd' },
  cardBackInner: { position: 'absolute', top: 3, left: 3, right: 3, bottom: 3, borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)', alignItems: 'center', justifyContent: 'center' },
  cardRank: { fontWeight: '900' },
  bottomRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, minHeight: 92, gap: 14 },
  turnBox: { alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.45)', borderWidth: 1, borderColor: 'rgba(247,201,72,0.7)', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6, minWidth: 82 },
  turnLbl: { color: GOLD, fontSize: 12, fontWeight: 'bold' },
  turnSec: { color: '#fff', fontSize: 22, fontWeight: '900' },
  seePill: { position: 'absolute', alignSelf: 'center', left: '22%', top: '35%', flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#F7C948', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  seeTxt: { color: '#000', fontWeight: 'bold', fontSize: 12 },
  handName: { color: '#FFE58A', fontSize: 12, fontWeight: 'bold', marginTop: 4 },
  hint: { color: 'rgba(255,255,255,0.8)', fontSize: 13, textAlign: 'center', flex: 1 },
  btnRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 10, paddingBottom: 6, paddingTop: 4 },
  actBtn: { height: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)' },
  actTxt: { color: '#fff', fontSize: 15, fontWeight: 'bold' },
  actSub: { color: 'rgba(255,255,255,0.9)', fontSize: 11, fontWeight: 'bold' },
});
