// SPEED: release build me console.log band (sabse pehle, taaki baaki imports ke logs bhi band hon)
import DpMagicPlayer from '../components/live/DpMagicPlayer';
// @ts-ignore (JS file)
import { GiftWarmup } from '../components/live/GiftIcon';
// @ts-ignore (JS file)
import LiveCallPopup from '../components/live/LiveCallPopup';
// @ts-ignore (JS file)
import { setMeterRoute } from '../utils/fsMeter';
import '../utils/silenceLogs';
import { Stack, usePathname, useGlobalSearchParams, router as expoRouter } from 'expo-router';
import { useRouter } from '../utils/safeRouter';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, BackHandler,  Linking, Platform, View, Text, TouchableOpacity } from 'react-native';
import { runAfterInteractions } from '../utils/afterInteractions';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { getApp } from '@react-native-firebase/app';
import {
  getMessaging,
  onMessage,
  onNotificationOpenedApp,
  getInitialNotification,
  setBackgroundMessageHandler,
} from '@react-native-firebase/messaging';
import * as NavigationBar from 'expo-navigation-bar';
import * as Notifications from 'expo-notifications';
import { onAuthStateChanged, signOut } from '@react-native-firebase/auth';
import { doc, setDoc } from '@react-native-firebase/firestore';

import { Image as ExpoImage } from 'expo-image';
import { AVATAR_FALLBACK } from '../utils/profileHelpers';
import LiveMiniPlayer from '../components/LiveMiniPlayer';
// @ts-ignore (JS file)
import ForceUpdate from '../components/ForceUpdate';
import ScreenDepthGate from '../components/ScreenDepthGate';
import ResumeReconnect from '../components/ResumeReconnect';
import { LiveProvider } from '../context/LiveContext';
import { registerDevice } from '../utils/api';
import { onDeviceBanned } from '../utils/deviceId';
import { startKeepWarm } from '../utils/warmBackend';
// @ts-ignore (JS file)
import { cleanupStaleLiveOnLaunch } from '../utils/singleLive';
import { setCurrentPath } from '../utils/scopedBack';
// @ts-ignore (JS file)
import { GUEST_ALLOWED } from '../utils/requireLogin';
import { auth, db, getFCMToken } from './firebaseConfig';
import { claimSession } from '../utils/session';
import { loginLock } from '../utils/authFlow';


// ---------------------------------------------------------------
// SPEED: release build me console.log band (JS thread free rahta hai)
// ---------------------------------------------------------------
if (!__DEV__) {
  // Non-fatal JS errors poori app crash na karein (Play Console: ExceptionsManager JavaScriptException).
  try {
    const EU = (global as any).ErrorUtils;
    const prev = EU && EU.getGlobalHandler && EU.getGlobalHandler();
    if (EU && prev) {
      EU.setGlobalHandler((err: any, isFatal?: boolean) => {
        if (isFatal) prev(err, isFatal);
      });
    }
  } catch (e) {}
  console.log = () => {};
  console.info = () => {};
  console.debug = () => {};
}


// ---------------------------------------------------------------
// NOTIFICATIONS (module level - app band ho tab bhi register rehta hai)
// ---------------------------------------------------------------

// Android: "messages" channel = sound + popup (heads-up) wala notification
if (Platform.OS === 'android') {
  const makeChannel = (id: string, name: string) =>
    Notifications.setNotificationChannelAsync(id, {
      name,
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    }).catch(() => {});

  makeChannel('messages', 'Messages'); // chat
  makeChannel('live', 'Live');         // followed user live aaya
  makeChannel('activity', 'Activity'); // likes milestone, new follower
}

// App khula ho tab (foreground) local banner dikhane ke liye
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// App background/killed ho tab FCM message aaye to ye handler chalta hai.
// ("notification" wala message system khud tray me dikha deta hai)
try {
  setBackgroundMessageHandler(getMessaging(getApp()), async () => {});
} catch (e) {}


// SPEED (app start): jo kaam pehli screen dikhne ke liye zaroori nahi, wo pehla
// feed/video ban jane ke BAAD chale. Pehle sab ek saath app khulte hi chalta tha
// (permission dialog, device register, purana live cleanup, image prefetch) aur
// pehla video / feed der se aata tha.
function afterStartup(fn: () => void, ms = 1200) {
  let task: any = null;
  const t = setTimeout(() => {
    task = runAfterInteractions(() => { try { fn(); } catch (e) {} });
  }, ms);
  return () => { clearTimeout(t); try { task && task.cancel && task.cancel(); } catch (e) {} };
}


// Sirf ye chhota component route badalne par re-render hota hai (UI kuch nahi dikhata).
function RouteTracker({ currentRef, pathRef }: { currentRef: any; pathRef: any }) {
  const pathname = usePathname();
  const params = useGlobalSearchParams();
  const u = Array.isArray(params.userId) ? params.userId[0] : params.userId;
  const idp = Array.isArray(params.id) ? params.id[0] : params.id;

  useEffect(() => {
    currentRef.current = { pathname, userId: u || '', id: idp || '' };
    pathRef.current = pathname;
    setCurrentPath(pathname); // scoped back handlers ko batao ki abhi kaunsi screen upar hai
    try { setMeterRoute(pathname); } catch (e) {} // bajat meter: reads kis screen ke
  }, [pathname, u, idp]);

  return null;
}


// AUTH GATE: bina login sirf For You feed (aur login page). Kisi bhi aur page par
// (button, notification, share link, kuch bhi) bina login pahunche to login page.
function AuthGate() {
  const pathname = usePathname();
  const router = useRouter();
  const [authReady, setAuthReady] = useState(false);
  const [hasUser, setHasUser] = useState(!!auth.currentUser);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setHasUser(!!u);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || hasUser) return;
    const p = pathname || '/';
    if (GUEST_ALLOWED.includes(p)) return;
    try { router.replace('/login' as any); } catch (e) {}
  }, [authReady, hasUser, pathname]);

  return null;
}


export default function RootLayout() {
  // SPEED: jinki photo nahi unki default photo (flaticon) app khulte hi ek baar phone me.
  // Pehle har list / comment / chat me pehli baar net se aati thi (slow net par khaali gola).
  useEffect(() => {
    return afterStartup(() => { ExpoImage.prefetch([AVATAR_FALLBACK], 'memory-disk').catch(() => {}); }, 800);
  }, []);


  const router = useRouter();

  // Abhi kaunsi chat khuli hai - usi ka banner nahi dikhana.
  // SPEED: usePathname/useGlobalSearchParams yaha NAHI hain (har navigation par poora
  // root + LiveProvider re-render hota tha). Unhe chhota RouteTracker component sambhalta hai.
  const currentRef = useRef({ pathname: '', userId: '', id: '' });

  // Render server ko app khulte hi jagao + khula rahe to jagaye rakho ("Waking up server" 30-40 sec wali deri)
  useEffect(() => startKeepWarm(), []);

  // EK ID = EK LIVE: pichli baar app kill hua tha to kisi live me atka naam hatao
  useEffect(() => afterStartup(() => { cleanupStaleLiveOnLaunch(); }, 1500), []);


  useEffect(() => {
    NavigationBar.setButtonStyleAsync('light');
  }, []);


  // APP KHULTE HI notification permission maango (Android 13+ / iOS).
  // - Pehli baar: system ka "Allow notifications?" dialog aata hai.
  // - Agar user ne pehle "Don't allow" kar diya (dobara system dialog nahi aata):
  //   ek chhota "Turn on" popup -> seedha Settings kholta hai (har baar app khulne par, jab tak ON na ho).
  // permReady: jab tak ye dialog khula hai tab tak FCM token wala code ruka rahe (double dialog na aaye)
  const permReady = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    let cancelled = false;

    permReady.current = (async () => {
      try {
        // App khulte hi pucho (bas pehla frame aane do, warna Android dialog nahi dikhata)
        await new Promise<void>((r) => setTimeout(r, 400));
        if (cancelled) return;
        let perm = await Notifications.getPermissionsAsync();
        if (cancelled || perm.granted) return;

        if (perm.canAskAgain) {
          await Notifications.requestPermissionsAsync();
          return;
        }

        // canAskAgain = false -> sirf Settings se on ho sakta hai.
        // Ab HAR BAAR app khulne par poochte hain (pehle din me sirf 1 baar), jab tak ON na ho.
        if (cancelled) return;

        Alert.alert(
          'Turn on notifications',
          'Turn ON notifications to get alerts for messages, lives and payments.',
          [
            { text: 'Not now', style: 'cancel' },
            { text: 'Open Settings', onPress: () => { Linking.openSettings().catch(() => {}); } },
          ]
        );
      } catch (e) {}
    })();

    return () => { cancelled = true; };
  }, []);


  // SAFETY NET: kisi bhi screen par back dabane se app band na ho.
  // History hai to normal back (return false), history nahi hai to Home par jao.
  // Screen ka apna handler (wallet jaisa) pehle chalta hai; ye sabse last me.
  const pathRef = useRef('');
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      try {
        if (router.canGoBack()) return false;
        const p = pathRef.current || '/';
        if (p === '/' || p === '/index') return false; // Home par hi ho to app band hone do
        router.replace('/' as any);
        return true;
      } catch (e) {
        return false;
      }
    });
    return () => sub.remove();
  }, [router]);


  // Notification dabane par Messages screen (messages.tsx) khule
  const openFromData = (data: any) => {
    if (!data || !data.type) return;

    setTimeout(() => {
      try {
        if (data.type === 'chat') {
          router.replace('/messages');
        } else if (data.type === 'live' && data.roomId) {
          // live room kholo (openLive.js khud check karta hai ki live chal rahi hai ya nahi)
          router.push({ pathname: '/openLive', params: { id: String(data.roomId) } } as any);
        } else if (
          (data.type === 'video_like' || data.type === 'comment' || data.type === 'video_share') &&
          data.videoId
        ) {
          // like / comment / bheja hua video -> wahi video kholo
          router.push({ pathname: '/openVideo', params: { id: String(data.videoId) } } as any);
        } else if (data.type === 'live_share' && data.roomId) {
          // dost ne live room share kiya -> live kholo
          router.push({ pathname: '/openLive', params: { id: String(data.roomId) } } as any);
        } else if (data.type === 'follow' && data.senderUid) {
          router.push({ pathname: '/userProfile', params: { userId: String(data.senderUid) } } as any);
        } else if (data.type === 'payment') {
          // admin ne payment bheji -> payment details + screenshot
          router.push({ pathname: '/paymentProofs', params: { id: String(data.proofId || '') } } as any);
        } else if (data.type === 'agency_withdraw') {
          // agency ke host ne withdraw kiya -> owner ka Agency page
          router.push('/agency' as any);
        } else if (data.type === 'announcement') {
          // admin ki ghoshna
          router.push({ pathname: '/announcements', params: { id: String(data.announcementId || '') } } as any);
        }
      } catch (e) {}
    }, 400);
  };


  useEffect(() => {

    const messaging = getMessaging(getApp());

    // 1) App khula hai: banner dikhao (agar usi ki chat khuli nahi hai)
    const unsubForeground = onMessage(messaging, async (remoteMessage: any) => {

      const data = remoteMessage?.data || {};
      if (!['chat', 'live', 'video_like', 'follow', 'comment', 'video_share', 'live_share', 'payment', 'announcement', 'agency_withdraw'].includes(data.type)) return;

      const cur = currentRef.current;
      // jis chat/live me pehle se ho uska banner nahi
      if (data.type === 'chat' && cur.pathname === '/chat' && cur.userId === data.senderUid) return;
      if ((data.type === 'live' || data.type === 'live_share') && cur.id && cur.id === data.roomId) return;

      try {
        await Notifications.scheduleNotificationAsync({
          content: {
            title: remoteMessage?.notification?.title || (data.type === 'chat' ? 'New message' : 'TopKing'),
            body: remoteMessage?.notification?.body || '',
            data,
            sound: true,
          },
          trigger:
            Platform.OS === 'android'
              ? ({ channelId: data.type === 'chat' || data.type === 'video_share' ? 'messages' : data.type === 'live' || data.type === 'live_share' ? 'live' : 'activity' } as any)
              : null,
        });
      } catch (e) {}
    });

    // 2) App background me tha, notification dabaya
    const unsubOpened = onNotificationOpenedApp(messaging, (remoteMessage: any) => {
      openFromData(remoteMessage?.data);
    });

    // 3) App band (killed) thi, notification dabane se khuli
    getInitialNotification(messaging)
      .then((remoteMessage: any) => {
        if (remoteMessage) openFromData(remoteMessage.data);
      })
      .catch(() => {});

    // 4) Foreground wale local banner par tap
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      openFromData(response?.notification?.request?.content?.data);
    });

    return () => {
      unsubForeground();
      unsubOpened();
      sub.remove();
    };

  }, []);


  // Device ban: koi bhi API "DEVICE_BANNED" de to turant logout + login screen
  useEffect(() => {
    let shown = false;
    const off = onDeviceBanned(() => {
      signOut(auth).catch(() => {});
      if (!shown) {
        shown = true;
        Alert.alert('Device Banned', 'This device has been banned.', [
          { text: 'OK', onPress: () => { shown = false; } },
        ]);
      }
      try { router.replace('/login' as any); } catch (e) {}
    });
    return off;
  }, []);


  // EK ID = EK PHONE: app khulte / wapas aate waqt check. Ye ID kisi aur phone par chal rahi hai
  // (pehle se dono me login tha) -> is phone se logout. Login ke time block authFlow.finishLogin karta hai.
  useEffect(() => {
    let lastAt = 0;
    let busy = false;
    let shown = false;
    const check = async (force = false) => {
      const u = auth.currentUser;
      if (!u || busy || loginLock.busy) return;
      if (!force && Date.now() - lastAt < 2 * 60 * 1000) return; // baar baar nahi
      busy = true;
      lastAt = Date.now();
      try {
        const r = await claimSession();
        if (r.blocked && auth.currentUser && auth.currentUser.uid === u.uid) {
          await signOut(auth).catch(() => {});
          try { router.replace('/login' as any); } catch (e) {}
          if (!shown) {
            shown = true;
            Alert.alert('Logged out', 'This account is active on another phone. Log out there to use it here.', [
              { text: 'OK', onPress: () => { shown = false; } },
            ]);
          }
        }
      } finally {
        busy = false;
      }
    };
    const unsub = onAuthStateChanged(auth, (user) => {
      if (user) setTimeout(() => check(true), 2500);
    });
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') check(false);
    });
    return () => { unsub(); sub.remove(); };
  }, []);

  // Login ke baad har baar fresh FCM token save (pehle sirf login screen par hota tha)
  useEffect(() => {

    const unsub = onAuthStateChanged(auth, async (user) => {

      if (!user) return;

      // Har app launch par device ko user se jodo (banned ho to api.js khud DEVICE_BANNED event deta hai)
      setTimeout(() => { registerDevice().catch(() => {}); }, 2000);

      try {
        await permReady.current; // permission dialog khatam hone do, phir token lo
        const token = await getFCMToken();
        if (token) {
          // WRITES SAVER: har launch par users doc likhna (aur uska Cloud Function trigger) band.
          // Token sirf tab likho jab badla ho, ya 7 din se dobara confirm na hua ho.
          const tkKey = 'fcmTokenSaved:' + user.uid;
          const saved = await AsyncStorage.getItem(tkKey).catch(() => null);
          let prev: any = null;
          try { prev = saved ? JSON.parse(saved) : null; } catch (_) {}
          if (!prev || prev.t !== token || Date.now() - (prev.at || 0) > 7 * 24 * 60 * 60 * 1000) {
            await setDoc(doc(db, 'users', user.uid), { fcmToken: token }, { merge: true });
            AsyncStorage.setItem(tkKey, JSON.stringify({ t: token, at: Date.now() })).catch(() => {});
          }
        }
      } catch (e) {}

    });

    return unsub;

  }, []);


  // (Server jagane ka kaam ab sirf startKeepWarm karta hai - wahi app khulte + wapas aate
  // hi /health ping karta hai. Pehle yahan dusra duplicate ping bhi tha.)


  return (

    <LiveProvider>

      <Stack
        screenOptions={{
          headerShown: false,
          // SPEED: Instagram (Android) jaisi tez right-se-slide animation
          animation: 'slide_from_right',
          animationDuration: 220,
          // SPEED: neeche wali (chhupi) screens re-render nahi hoti (jaise feed / profile jab
          // aap chat ya live me ho). Listener / audio chalte rehte hain, sirf screen ka
          // dobara banna wapas aane tak ruk jaata hai. Tabs me ye pehle se tha.
          freezeOnBlur: true,
        }}
        // Sirf upar ki 3 screens mounted; neeche wali unload (live/editor protected)
        screenLayout={({ route, children }: any) => (
          <ScreenDepthGate route={route}>{children}</ScreenDepthGate>
        )}
      />

      <RouteTracker currentRef={currentRef} pathRef={pathRef} />

      <AuthGate />

      <ResumeReconnect />

      <LiveMiniPlayer />

      {/* DP MAGIC gift: 11 sec full screen (sirf jab ye gift aaye, warna kuch render nahi) */}
      <DpMagicPlayer />

      {/* Gift icons ek baar decode (chhupe) -> live me har gift turant dikhe */}
      <GiftWarmup />
      {/* Friends / Family ne live seat par bulaya -> app me kahin bhi popup */}
      <LiveCallPopup />
      {/* purana version -> Update (Render env MIN_VERSION_CODE / LATEST_VERSION_CODE) */}
      <ForceUpdate />

    </LiveProvider>

  );

}


// Kisi screen ke render me error aaye to poori app band nahi hogi,
// sirf ye screen dikhegi aur "Try again" se wapas chalegi.
// AUTO-RESET: pehli baar chup-chap khud retry (user ko kuch dikhta bhi nahi);
// 15 sec me dobara crash ho tabhi ye page dikhega, "Home" se seedha feed par.
let rootLastAutoRetry = 0;
export function ErrorBoundary({ retry }: { error: Error; retry: () => Promise<void> }) {
  const [auto] = useState(() => Date.now() - rootLastAutoRetry > 15000);
  useEffect(() => {
    if (!auto) return;
    rootLastAutoRetry = Date.now();
    const t = setTimeout(() => { retry().catch(() => {}); }, 300);
    return () => clearTimeout(t);
  }, [auto]);

  if (auto) return <View style={{ flex: 1, backgroundColor: '#000' }} />;

  const goHome = () => {
    try { expoRouter.replace('/' as any); } catch (e) {}
    retry().catch(() => {});
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <Text style={{ color: '#fff', fontSize: 18, fontWeight: '700', marginBottom: 8 }}>Something went wrong</Text>
      <Text style={{ color: '#aaa', fontSize: 14, textAlign: 'center', marginBottom: 20 }}>Please try again.</Text>
      <View style={{ flexDirection: 'row' }}>
        <TouchableOpacity
          onPress={() => { retry().catch(() => {}); }}
          style={{ backgroundColor: '#f1c40f', paddingHorizontal: 24, paddingVertical: 12, borderRadius: 24, marginHorizontal: 6 }}
        >
          <Text style={{ color: '#000', fontWeight: '700' }}>Try again</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={goHome}
          style={{ borderWidth: 1, borderColor: '#555', paddingHorizontal: 24, paddingVertical: 12, borderRadius: 24, marginHorizontal: 6 }}
        >
          <Text style={{ color: '#fff', fontWeight: '600' }}>Home</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
