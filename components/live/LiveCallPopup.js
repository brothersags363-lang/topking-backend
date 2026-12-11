// =====================================================================
// LIVE CALL POPUP (app me kahin bhi) - kisi host ne Friends / Family se seat par bulaya:
// "Invitation to connect" -> Video join / Voice join / Refuse.
// Sirf apna ek doc sunta hai: liveCalls/{meri uid} (badalne par hi 1 read - bajat safe).
// app/_layout.tsx me ek baar render hota hai.
// =====================================================================
import React, { useEffect, useRef, useState } from 'react';
import { useGlobalSearchParams, usePathname } from 'expo-router';
import { doc, onSnapshot } from '@react-native-firebase/firestore';
import { getAuth, onAuthStateChanged } from '@react-native-firebase/auth';
import { db } from '../../app/firebaseConfig';
import { useRouter } from '../../utils/safeRouter';
import { callApi } from '../../utils/api';
import JoinInviteCard from './JoinInviteCard';

export default function LiveCallPopup() {
  const router = useRouter();
  const pathname = usePathname();
  const gp = useGlobalSearchParams();
  const [uid, setUid] = useState(null);
  const [call, setCall] = useState(null);
  const seenRef = useRef(0);

  useEffect(() => {
    try {
      return onAuthStateChanged(getAuth(), (u) => setUid(u ? u.uid : null));
    } catch (e) { return undefined; }
  }, []);

  useEffect(() => {
    if (!uid) { setCall(null); return undefined; }
    let unsub = () => {};
    try {
      unsub = onSnapshot(doc(db, 'liveCalls', uid), (s) => {
        const d = s && s.exists() ? s.data() : null;
        if (!d || !d.roomId || !d.at) { setCall(null); return; }
        if (Date.now() - Number(d.at) > Number(d.ttl || 120000)) { setCall(null); return; }
        if (seenRef.current === d.at) return;
        setCall(d);
      }, () => {});
    } catch (e) {}
    return () => { try { unsub(); } catch (e) {} };
  }, [uid]);

  // time khatam -> apne aap band
  useEffect(() => {
    if (!call) return undefined;
    const left = Number(call.ttl || 120000) - (Date.now() - Number(call.at));
    const t = setTimeout(() => { seenRef.current = call.at; setCall(null); }, Math.max(0, left));
    return () => clearTimeout(t);
  }, [call]);

  if (!call) return null;
  // usi room me hai to wahan ka apna popup chalega (do popup nahi)
  const curId = gp && gp.id ? String(Array.isArray(gp.id) ? gp.id[0] : gp.id) : '';
  if (curId && curId === call.roomId && /MultiGuestRoom|LiveRoom|LivePrivate|videolive/.test(String(pathname || ''))) return null;

  const clear = () => {
    seenRef.current = call.at;
    setCall(null);
    callApi('/live/guest-call-clear', {}).catch(() => {});
  };

  const join = (mode) => {
    const c = call;
    clear();
    const lay = String(c.layout || '');
    if (lay === 'multiguest') {
      router.push({ pathname: '/MultiGuestRoom', params: { id: String(c.roomId), join: mode } });
    } else if (lay === 'video') {
      router.push({ pathname: '/videolive', params: { id: String(c.roomId), role: 'viewer', join: mode } });
    } else {
      router.push({ pathname: '/openLive', params: { id: String(c.roomId), join: mode } }); // Live Room / Private
    }
  };

  return (
    <JoinInviteCard
      visible
      mode={String(call.layout || '') === 'audio' ? 'voice' : String(call.layout || '') === 'video' ? 'video' : 'both'}
      img={call.fromImg}
      fromName={call.fromName}
      roomName={call.roomName}
      onVideo={() => join('video')}
      onVoice={() => join('voice')}
      onRefuse={clear}
    />
  );
}
