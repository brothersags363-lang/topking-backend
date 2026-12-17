// users/{uid}/notifications (follow / like / comment) + derived rows
import {
  collection,
  doc,
  getCountFromServer,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  writeBatch,
  getDoc,
  updateDoc,
  Timestamp,
} from '@react-native-firebase/firestore';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MessageRow, NOTIF_ROWS, timeAgo, toMillis } from '../../components/messages/data';
// @ts-ignore (JS file)
import { peekScreenCache, readScreenCache, writeScreenCache } from '../screenCache';
// @ts-ignore (JS file)
import { loadSeen, markSeen, mergeSeen, onSeenChange, peekSeen } from './notifSeen';

export function useNotifications(uid: string | undefined) {
  const [notifications, setNotifications] = useState<any[]>([]);
  const ref = useRef<any[]>([]);

  useEffect(() => {
    if (!uid) {
      ref.current = [];
      setNotifications([]);
      return;
    }
    // INSTANT: pichli notifications turant (live data aate hi badal jaati hain)
    const cacheKey = 'notifs_' + uid;
    let gotLive = false;
    const show = (c: any) => {
      if (gotLive || !Array.isArray(c) || !c.length) return;
      ref.current = c;
      setNotifications(c);
    };
    const peek = peekScreenCache(cacheKey);
    if (peek) show(peek);
    else readScreenCache(cacheKey).then(show).catch(() => {});

    const q = query(
      collection(getFirestore(), 'users', uid, 'notifications'),
      orderBy('createdAt', 'desc'),
      limit(30) /* SPEED+BUDGET: count server se aata hai, yahan sirf har type ka aakhri preview */
    );
    return onSnapshot(
      q,
      (snap) => {
        gotLive = true;
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        ref.current = list;
        setNotifications(list);
        try { writeScreenCache(cacheKey, list.slice(0, 50)); } catch (e) {}
      },
      (err) => console.log('Notifications error:', err)
    );
  }, [uid]);

  // SAHI UNREAD GINTI (server se): pehle sirf aakhri 100 me ginte the -> follow zyada ho to
  // like / comment ka count galat, aur dekhne ke baad bhi nahi hat-ta tha. (har type = 1 sasta count read)
  const [serverUnread, setServerUnread] = useState<Record<string, number> | null>(null);

  // row click ka time (type -> ms). Iske baad wali hi nayi gini jaati hain.
  const [seen, setSeen] = useState<Record<string, number>>(() => (uid && peekSeen(uid)) || {});
  useEffect(() => {
    if (!uid) { setSeen({}); return; }
    let alive = true;
    loadSeen(uid).then((v: any) => { if (alive) setSeen({ ...(v || {}) }); });
    // server par rakha "kab dekha" (doosra phone / app dobara install)
    getDoc(doc(getFirestore(), 'users', uid))
      .then((snap: any) => { const ns = snap.exists() ? (snap.data() || {}).notifSeen : null; if (ns) mergeSeen(uid, ns); })
      .catch(() => {});
    const off = onSeenChange((u: string) => { if (u === uid) setSeen({ ...(peekSeen(uid) || {}) }); });
    return () => { alive = false; off(); };
  }, [uid]);
  const refreshCounts = useCallback(async () => {
    if (!uid) return;
    const db = getFirestore();
    const types = NOTIF_ROWS.map((c) => c.notifType);
    try {
      const seenNow: Record<string, number> = { ...((await loadSeen(uid)) || {}) };
      const res = await Promise.all(
        types.map((t) =>
          getCountFromServer(
            // BAJAT: dekh liya -> sirf uske BAAD aayi (har doc par isRead likhne ki zarurat nahi)
            seenNow[t]
              ? query(collection(db, 'users', uid, 'notifications'), where('type', '==', t), where('createdAt', '>', Timestamp.fromMillis(Number(seenNow[t]))))
              : query(collection(db, 'users', uid, 'notifications'), where('type', '==', t), where('isRead', '==', false))
          )
            .then((c) => c.data().count || 0)
            .catch(() => null)
        )
      );
      const out: Record<string, number> = {};
      types.forEach((t, i) => { if (res[i] !== null) out[t] = res[i] as number; });
      setServerUnread(out);
    } catch (e) {}
  }, [uid]);
  useEffect(() => { refreshCounts(); }, [refreshCounts, notifications.length]);

  // ek hi pass me: latest + unread count har type ka (pehle 3-4 baar filter hota tha)
  const { notifRows, unreadByType } = useMemo(() => {
    const latest: Record<string, any> = {};
    const unread: Record<string, number> = {};
    const afterSeen: Record<string, number> = {};
    const now = Date.now();
    for (const n of notifications) {
      if (!latest[n.type]) latest[n.type] = n; // desc sorted -> pehla = latest
      if (!n.isRead) {
        unread[n.type] = (unread[n.type] || 0) + 1;
        const at = toMillis(n.createdAt) || now; // abhi-abhi aayi (time pending) = nayi
        if (seen[n.type] && at > seen[n.type]) afterSeen[n.type] = (afterSeen[n.type] || 0) + 1;
      }
    }
    if (serverUnread) Object.keys(serverUnread).forEach((t) => { unread[t] = serverUnread[t]; });
    // ek baar dekh liya -> sirf uske BAAD wali nayi (server ka purana / stale count nahi)
    Object.keys(seen).forEach((t) => {
      if (seen[t]) unread[t] = Math.min(unread[t] || 0, afterSeen[t] || 0);
    });
    const rows: MessageRow[] = NOTIF_ROWS.map((cfg) => {
      const l = latest[cfg.notifType];
      return {
        id: cfg.id,
        type: cfg.rowType,
        title: cfg.title,
        subtitle: l ? `${l.senderName || 'Someone'} ${cfg.action}` : cfg.empty,
        time: l ? timeAgo(toMillis(l.createdAt)) : undefined,
        unread: unread[cfg.notifType] || 0,
        route: '',
      };
    });
    return { notifRows: rows, unreadByType: unread };
  }, [notifications, serverUnread, seen]);

  // Us type ki SAARI unread padhi hui (pehle sirf aakhri 100 me se) -> count turant 0
  const markTypeRead = useCallback(
    async (type: string) => {
      if (!uid) return;
      markSeen(uid, type); // count turant 0 (aur restart ke baad bhi 0)
      setServerUnread((p) => ({ ...(p || {}), [type]: 0 }));
      // BAJAT: PEHLE har unread notification padh kar us par isRead likhte the (400 x 5 round =
      // ek click me 2000 reads + 2000 writes!). AB: sirf "kab dekha" ka samay, 1 write.
      try {
        await updateDoc(doc(getFirestore(), 'users', uid), { [`notifSeen.${type}`]: Date.now() });
      } catch (e) {
        __DEV__ && console.log('MARK SEEN ERROR', (e as any)?.message);
      }
    },
    [uid]
  );

  return { notifications, notifRows, unreadByType, markTypeRead, refreshCounts };
}
