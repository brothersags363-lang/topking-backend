// components/live/LiveAway.js
// =====================================================================
// USER LIVE ME NAHI HAI (Tiki jaisa): seat par baitha user jaise hi live room chhodkar
// kahin aur jaaye (koi bhi page, ya app band / background) -> uski seat / tile par
// tirchi pattiyan. Wapas aate hi hat jaati hain.
//
// Har room me sirf do cheezein:
//   1) <LiveAwaySync roomId={roomId} room={roomData} myUid={uid} onSeat={seatPar} />   (ek baar)
//   2) seat / tile ke andar: <AwayStripes uid={seat.userId} />
//
// Firestore: rooms/{roomId}.away.{uid} = "away"  (sirf haalat badalne par likha)
// =====================================================================
import React, { memo, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { usePathname } from 'expo-router';
import Svg, { Defs, Pattern, Rect, Line } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { doc, updateDoc, deleteField } from '@react-native-firebase/firestore';

let db = null;
try { db = require('../../app/firebaseConfig').db; } catch (_) {}

// ---- sabki haalat (room doc se) ----
const awayStore = {
  map: {},
  subs: new Set(),
  set(m) {
    const next = m && typeof m === 'object' ? m : {};
    const a = JSON.stringify(next);
    if (a === this._sig) return;
    this._sig = a;
    this.map = next;
    this.subs.forEach((f) => f());
  },
  get(uid) { return uid ? this.map[uid] || null : null; },
};
export function useAway(uid) {
  const [v, setV] = useState(() => awayStore.get(uid));
  useEffect(() => {
    const f = () => setV((p) => { const n = awayStore.get(uid); return p === n ? p : n; });
    f();
    awayStore.subs.add(f);
    return () => { awayStore.subs.delete(f); };
  }, [uid]);
  return v;
}

/** Room me ek baar. Sabki haalat padhta hai + seat par ho to apni likhta hai. */
export const LiveAwaySync = memo(function LiveAwaySync({ roomId, room, myUid, onSeat }) {
  // 1) sabki haalat store me
  useEffect(() => { awayStore.set(room && room.away); }, [room && room.away]);

  // 2) apni haalat
  const pathname = usePathname();
  const homePath = useRef(null);
  if (homePath.current == null && pathname) homePath.current = pathname; // room khulte waqt ka page
  const [appState, setAppState] = useState(AppState.currentState);
  useEffect(() => {
    const sub = AppState.addEventListener('change', setAppState);
    return () => { try { sub.remove(); } catch (_) {} };
  }, []);

  // live room chhoda (doosra page) ya app band / background -> away
  const left = appState !== 'active' || (!!pathname && !!homePath.current && pathname !== homePath.current);
  const want = onSeat && left ? 'away' : null;

  const written = useRef(undefined);
  const roomRef = useRef(room);
  roomRef.current = room;
  const timer = useRef(null);
  useEffect(() => {
    if (!roomId || !myUid || !db) return undefined;
    if (timer.current) clearTimeout(timer.current);
    const write = () => {
      if (written.current === want) return;
      // kharcha bachao: kuch likha hi nahi hai to "saaf" karne ki write mat karo
      if (want === null && !(roomRef.current && roomRef.current.away && roomRef.current.away[myUid])) { written.current = null; return; }
      written.current = want;
      updateDoc(doc(db, 'rooms', String(roomId)), { [`away.${myUid}`]: want ? want : deleteField() }).catch(() => {});
    };
    // app background / wapas aana turant; page badalna 0.8s baad (jaldi aana-jaana par jhapke nahi)
    if (appState !== 'active' || want === null) write();
    else timer.current = setTimeout(write, 800);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [want, roomId, myUid, appState]);

  // live screen band hui: seat par ho (mini player / peeche se) to "away", warna entry saaf.
  // (seat khaali ho gayi to patti waise bhi nahi dikhti; dobara aane par khud saaf hoti hai)
  const seatRef = useRef(onSeat);
  seatRef.current = onSeat;
  useEffect(() => () => {
    if (!roomId || !myUid || !db) return;
    if (seatRef.current) {
      updateDoc(doc(db, 'rooms', String(roomId)), { [`away.${myUid}`]: 'away' }).catch(() => {});
    } else if (written.current) {
      updateDoc(doc(db, 'rooms', String(roomId)), { [`away.${myUid}`]: deleteField() }).catch(() => {});
    }
  }, [roomId, myUid]);

  return null;
});

// ek hi look (purani "call/video/other" entry bhi isi me)
const LOOK = { a: '#3a3a3a', b: '#111111', icon: 'exit-outline', text: 'Away' };

/** Seat / tile ke andar (absolute). round = gol seat (audio room) */
export const AwayStripes = memo(function AwayStripes({ uid, round, compact, radius }) {
  const st = useAway(uid);
  if (!st) return null;
  const L = LOOK;
  const pid = 'aw_away';
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.wrap, round && styles.round, radius != null && { borderRadius: radius }]}>
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <Pattern id={pid} patternUnits="userSpaceOnUse" width="14" height="14" patternTransform="rotate(45)">
            <Rect x="0" y="0" width="14" height="14" fill={L.b} />
            <Line x1="0" y1="0" x2="0" y2="14" stroke={L.a} strokeWidth="14" />
          </Pattern>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${pid})`} opacity={0.92} />
      </Svg>
      <View style={styles.center}>
        <View style={styles.iconBox}>
          <Ionicons name={L.icon} size={compact ? 14 : 20} color="#fff" />
        </View>
        {!compact ? <Text style={styles.txt} numberOfLines={1}>{L.text}</Text> : null}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { overflow: 'hidden', zIndex: 12, elevation: 12 },
  round: { borderRadius: 999 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  iconBox: { backgroundColor: 'rgba(0,0,0,0.35)', borderRadius: 14, padding: 5 },
  txt: { color: '#fff', fontSize: 10, fontWeight: '800', marginTop: 3, textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } },
});
