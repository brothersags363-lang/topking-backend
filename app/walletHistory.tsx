// Wallet History (Tiki jaisa): "2026-11 ▾" mahina + "All ▾" type filter, har line:
//   Gift Income            +3 (coin)
//   Received gifts from X
//   2026-11-28 16:00:24
// mode=gift  -> Gift Stars ki kamai: Gift Income / Withdrawal / Convert
// mode=stars -> Stars: Recharge / Gift Sent / Convert se mile
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Modal, Platform, Pressable,  StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import SafeAreaView from '../components/SafeView';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { collection, doc, getDoc, getDocs, limit, orderBy, query, Timestamp, where } from '@react-native-firebase/firestore';
import { useRouter } from '../utils/safeRouter';
import { fmtRs, fmtTk, tkToRupees, wdTk } from '../utils/withdrawMoney';
import { auth, db } from './firebaseConfig';

const GIFT_STARS_PER_TK = 600;
const pad = (n: number) => String(n).padStart(2, '0');
const monthKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const toMs = (v: any) => (v?.toMillis ? v.toMillis() : typeof v === 'number' ? v : v?.seconds ? v.seconds * 1000 : 0);
const fmtDate = (ms: number) => {
  if (!ms) return '';
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

const TYPES: Record<string, string[]> = {
  gift: ['All', 'Gift Income', 'Withdrawal', 'Convert'],
  stars: ['All', 'Recharge', 'Gift Sent', 'Convert'],
};

// Ek mahine ki ek subcollection (createdAt range) - single field index, koi composite index nahi chahiye
async function readMonth(uid: string, sub: string, from: Date, to: Date) {
  try {
    const q = query(
      collection(db, 'wallets', uid, sub),
      where('createdAt', '>=', Timestamp.fromDate(from)),
      where('createdAt', '<', Timestamp.fromDate(to)),
      orderBy('createdAt', 'desc'),
      limit(300)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  } catch (e) {
    if (__DEV__) console.log('HISTORY READ ERROR', sub, e);
    return [];
  }
}

export default function WalletHistory() {
  const router = useRouter();
  const params: any = useLocalSearchParams();
  const mode: 'gift' | 'stars' = params?.mode === 'stars' ? 'stars' : 'gift';

  const now = new Date();
  const [month, setMonth] = useState(monthKey(now));
  const [type, setType] = useState('All');
  const [picker, setPicker] = useState<null | 'month' | 'type'>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const months = useMemo(() => {
    const out: string[] = [];
    for (let i = 0; i < 12; i++) out.push(monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1)));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    let alive = true;
    setLoading(true);
    const [y, m] = month.split('-').map(Number);
    const from = new Date(y, m - 1, 1);
    const to = new Date(y, m, 1);
    (async () => {
      let list: any[] = [];
      if (mode === 'gift') {
        const [gifts, wds, convs] = await Promise.all([
          readMonth(uid, 'giftHistory', from, to),
          readMonth(uid, 'withdrawHistory', from, to),
          readMonth(uid, 'convertHistory', from, to),
        ]);
        // purane records me naam nahi hota -> fromUserId se username (har user ek hi baar, max 30)
        const needIds = Array.from(
          new Set(gifts.filter((g) => g.type === 'received' && !g.fromName && g.fromUserId).map((g) => g.fromUserId))
        ).slice(0, 30);
        const names: Record<string, string> = {};
        await Promise.all(
          needIds.map(async (id: string) => {
            try {
              const u = await getDoc(doc(db, 'users', id));
              if (u.exists()) names[id] = (u.data() as any).username || (u.data() as any).name || '';
            } catch (_) {}
          })
        );
        gifts
          .filter((g) => g.type === 'received')
          .forEach((g) =>
            list.push({
              key: 'g' + g.id,
              kind: 'Gift Income',
              title: 'Gift Income',
              sub: `Received gifts from ${g.fromName || names[g.fromUserId] || 'a user'}`,
              amount: Number(g.stars || 0),
              at: toMs(g.createdAt),
            })
          );
        wds.forEach((w) => {
          const tk = wdTk(w);
          const st = String(w.status || 'Pending');
          list.push({
            key: 'w' + w.id,
            kind: 'Withdrawal',
            title: `Withdrawal · ${fmtTk(tk)}`,
            sub: `${fmtRs(tkToRupees(tk))} · ${w.method === 'BANK' ? 'Bank' : 'UPI'} · ${st === 'Success' ? 'Completed' : st}`,
            amount: -Math.round(tk * GIFT_STARS_PER_TK),
            status: st,
            at: toMs(w.createdAt),
          });
        });
        convs.forEach((c) =>
          list.push({
            key: 'c' + c.id,
            kind: 'Convert',
            title: 'Convert to Stars',
            sub: `${c.tk} TK → ${c.starsAdded} Stars`,
            amount: -Number(c.giftStarsUsed || 0),
            at: toMs(c.createdAt),
          })
        );
      } else {
        const [buys, gifts, convs] = await Promise.all([
          readMonth(uid, 'purchaseHistory', from, to),
          readMonth(uid, 'giftHistory', from, to),
          readMonth(uid, 'convertHistory', from, to),
        ]);
        buys.forEach((b) => {
          const pid = String(b.paymentId || '');
          const how =
            pid === 'ADMIN' ? 'Added by TopKing' : pid.startsWith('REWARD') ? 'Reward' : b.gateway === 'google_play' ? 'Google Play' : 'Recharge';
          const pending = String(b.status || '') === 'Pending';
          list.push({
            key: 'p' + b.id,
            kind: 'Recharge',
            title: pid.startsWith('REWARD') ? 'Reward' : 'Recharge',
            sub: `${how}${b.amount ? ` · ₹${b.amount}` : ''}${pending ? ' · Pending' : ''}`,
            amount: Number(b.stars || 0),
            pending,
            at: toMs(b.createdAt),
          });
        });
        gifts.forEach((g) => {
          // wallet se Stars gift (live gift ka "received" Gift Stars me jata hai -> wo yahan nahi)
          if (g.type === 'sent') {
            list.push({
              key: 'gs' + g.id,
              kind: 'Gift Sent',
              title: 'Gift Sent',
              sub: `Sent to ${g.toUsername || 'a user'}`,
              amount: -Number(g.stars || 0),
              at: toMs(g.createdAt),
            });
          }
        });
        convs.forEach((c) =>
          list.push({
            key: 'c' + c.id,
            kind: 'Convert',
            title: 'From TK Convert',
            sub: `${c.tk} TK → Stars`,
            amount: Number(c.starsAdded || 0),
            at: toMs(c.createdAt),
          })
        );
      }
      list.sort((a, b) => b.at - a.at);
      if (alive) {
        setRows(list);
        setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [month, mode]);

  const shown = type === 'All' ? rows : rows.filter((r) => r.kind === type);

  const Coin = () =>
    mode === 'gift' ? (
      <View style={st.coin}>
        <Text style={st.coinTxt}>T</Text>
      </View>
    ) : (
      <Image source={require('../assets/star-logo.webp')} style={{ width: 18, height: 18, marginLeft: 6 }} resizeMode="contain" />
    );

  return (
    <SafeAreaView style={st.container}>
      <StatusBar backgroundColor="#141414" barStyle="light-content" />
      <View style={st.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="chevron-back" size={28} color="#fff" />
        </TouchableOpacity>
        <Text style={st.title}>History</Text>
      </View>

      <View style={st.filters}>
        <TouchableOpacity style={st.filterBtn} onPress={() => setPicker('month')}>
          <Text style={st.filterTxt}>{month}</Text>
          <Ionicons name="chevron-down" size={14} color="#9a9a9a" />
        </TouchableOpacity>
        <TouchableOpacity style={st.filterBtn} onPress={() => setPicker('type')}>
          <Text style={st.filterTxt}>{type === 'All' ? 'Total' : type}</Text>
          <Ionicons name="chevron-down" size={14} color="#9a9a9a" />
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator color="#FFE600" style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          style={st.list}
          data={shown}
          keyExtractor={(r) => r.key}
          initialNumToRender={14}
          contentContainerStyle={{ paddingBottom: 60, flexGrow: 1 }}
          showsVerticalScrollIndicator
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={st.empty}>No records this month</Text>}
          renderItem={({ item }) => (
            <View style={st.row}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={st.rowTitle}>{item.title}</Text>
                <Text style={st.rowSub} numberOfLines={2}>{item.sub}</Text>
                <Text style={st.rowSub}>{fmtDate(item.at)}</Text>
              </View>
              <View style={st.amtWrap}>
                <Text style={[st.amt, item.amount < 0 && { color: '#fff' }, item.pending && { color: '#888' }]}>
                  {item.amount > 0 ? `+${item.amount}` : item.amount}
                </Text>
                <Coin />
              </View>
            </View>
          )}
        />
      )}

      {/* Mahina / type chunne ki list */}
      <Modal transparent visible={!!picker} animationType="fade" onRequestClose={() => setPicker(null)}>
        <Pressable style={st.pickBg} onPress={() => setPicker(null)}>
          <View style={st.pickBox}>
            {(picker === 'month' ? months : TYPES[mode]).map((v) => {
              const on = picker === 'month' ? v === month : v === type;
              return (
                <TouchableOpacity
                  key={v}
                  style={st.pickRow}
                  onPress={() => {
                    if (picker === 'month') setMonth(v);
                    else setType(v);
                    setPicker(null);
                  }}
                >
                  <Text style={[st.pickTxt, on && { color: '#FFE600', fontWeight: 'bold' }]}>{v === 'All' ? 'Total' : v}</Text>
                  {on && <Ionicons name="checkmark" size={18} color="#FFE600" />}
                </TouchableOpacity>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#141414' },
  list: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, height: 48, marginTop: Platform.OS === 'android' ? 34 : 6 },
  title: { color: '#fff', fontSize: 19, fontWeight: 'bold', marginLeft: 22 },
  filters: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 14 },
  filterBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  filterTxt: { color: '#9a9a9a', fontSize: 15 },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#2a2a2a',
  },
  rowTitle: { color: '#fff', fontSize: 16, fontWeight: '500', marginBottom: 6 },
  rowSub: { color: '#8a8a8a', fontSize: 13, marginTop: 2 },
  amtWrap: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  amt: { color: '#FFD84D', fontSize: 18, fontWeight: '500' },
  coin: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#F7A928',
    borderWidth: 1.5,
    borderColor: '#FFD36B',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
  },
  coinTxt: { color: '#fff', fontSize: 10, fontWeight: '900' },
  empty: { color: '#777', textAlign: 'center', marginTop: 50 },
  pickBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 40 },
  pickBox: { backgroundColor: '#1f1f1f', borderRadius: 12, paddingVertical: 6 },
  pickRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 13, paddingHorizontal: 18 },
  pickTxt: { color: '#ddd', fontSize: 15 },
});
