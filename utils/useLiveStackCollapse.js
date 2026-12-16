// =====================================================================
// LIVE STACK SAAF: live -> profile -> doosra live -> profile -> teesra live ...
// Pehle har live "push" se upar jamta tha -> Back dabane par saare pichhle live (aur profile)
// ek-ek karke wapas aate the. Ab koi bhi live khulte hi (thodi der baad, animation ke baad)
// peeche ki list se pehle wale saare live + unke beech ki screens hata di jaati hain.
// => Back = seedha wahin jahan se PEHLA live khola tha (For You / All Live / Follow / Chat).
// Screen dobara nahi banti (route key wahi rehti hai) -> live atakta nahi.
//
// kind "list": All Live list ke liye — pehle se khuli All Live (purani copy) hata do.
// =====================================================================
import { useEffect } from 'react';
import { useNavigation, CommonActions } from '@react-navigation/native';

const LIVE_SCREENS = new Set(['LiveRoom', 'videolive', 'MultiGuestRoom', 'LivePrivate', 'openLive']);
const LIST_SCREENS = new Set(['all-live']);

export default function useLiveStackCollapse(kind = 'live') {
  const nav = useNavigation();
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const st = nav.getState && nav.getState();
        if (!st || !Array.isArray(st.routes) || st.routes.length < 3) return;
        const idx = typeof st.index === 'number' ? st.index : st.routes.length - 1;
        const me = st.routes[idx];
        const names = kind === 'list' ? LIST_SCREENS : LIVE_SCREENS;
        if (!me || !names.has(me.name)) return; // ye screen abhi upar nahi (kahin aur chale gaye)
        const first = st.routes.findIndex((r, i) => i < idx && names.has(r.name));
        if (first < 0) return;
        // HOST ki apni live peeche ho (wo kisi aur ke live me gaya) -> mat hatao, warna uska live band
        {
          let myUid = '';
          try { myUid = require('../app/firebaseConfig').auth?.currentUser?.uid || ''; } catch (e) {}
          const hostBehind = st.routes.some((r, i) => {
            if (i >= idx || i < first || !LIVE_SCREENS.has(r.name)) return false;
            const p = r.params || {};
            const id = Array.isArray(p.id) ? p.id[0] : p.id;
            return String(p.role || '') === 'host' || (!!myUid && String(id || '') === myUid);
          });
          if (hostBehind) return;
        }
        const routes = [...st.routes.slice(0, first), me];
        if (!routes.length) return;
        nav.dispatch({
          ...CommonActions.reset({ ...st, routes, index: routes.length - 1 }),
          target: st.key,
        });
      } catch (e) {}
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
