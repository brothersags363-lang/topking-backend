// components/ResumeReconnect.tsx
// =====================================================================
// "App thodi der background me raha, wapas khola to kuch load hi nahi hota / atka rehta hai"
//
// Wajah: phone background me network connection (Firestore ka live stream) chup-chap tod deta hai.
// Firestore SDK ko ye pata chalne me kabhi 30-60 sec lagte hain -> tab tak lists, chat,
// coins, sab purane / khali dikhte hain.
//
// Fix: app 3 min se zyada background me rahi ho to wapas aate hi Firestore connection
// turant naya (disableNetwork -> enableNetwork). Saare listeners apne aap fresh data le aate hain.
// Live room / mini live chal raha ho to kuch nahi chhedte (wahan audio/video chal raha hota hai).
// UI kuch nahi dikhata.
// =====================================================================
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { usePathname } from 'expo-router';
import { enableNetwork } from '@react-native-firebase/firestore';
import { db } from '../app/firebaseConfig';
// @ts-ignore (JS file)
import { useLive } from '../context/LiveContext';

const MIN_BG_MS = 3 * 60 * 1000;
const LIVE_PATHS = ['/liveroom', '/liveprivate', '/multiguestroom', '/videolive', '/livevideostart', '/livestart', '/openlive'];

export default function ResumeReconnect() {
  const pathname = usePathname();
  const { mini, activeLive } = useLive() as any;
  const pathRef = useRef(pathname);
  const liveRef = useRef(false);
  pathRef.current = pathname;
  liveRef.current = !!mini || !!activeLive;

  useEffect(() => {
    let bgAt = 0;
    let busy = false;
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'background') {
        bgAt = Date.now();
        return;
      }
      if (st !== 'active' || !bgAt) return;
      const away = Date.now() - bgAt;
      bgAt = 0;
      if (away < MIN_BG_MS || busy || !db) return;
      const p = String(pathRef.current || '').toLowerCase();
      if (liveRef.current || LIVE_PATHS.some((x) => p.startsWith(x))) return;
      busy = true;
      // NATIVE FIX: pehle disableNetwork -> enableNetwork hota tha (web SDK ke liye zaroori tha).
      // Native Firebase khud dobara judta hai; aur beech me reload/fail ho jaye to net BAND hi
      // reh jata tha -> har jagah "firestore/unavailable". Ab sirf pakka karo ki net ON hai.
      enableNetwork(db)
        .catch(() => {})
        .finally(() => { busy = false; });
    });
    return () => sub.remove();
  }, []);

  return null;
}
