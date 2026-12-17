import useLiveStackCollapse from '../utils/useLiveStackCollapse';
import { useBannerSlides } from '../utils/appBanners';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, memo } from 'react';
import { useBlockedIds } from '../utils/useBlockedIds';

import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Dimensions,
  Easing,
  FlatList,
  Image,
  
  Platform,
  
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import { runAfterInteractions } from '../utils/afterInteractions';
import SafeAreaView from '../components/SafeView';
import { scopedBackHandler } from '../utils/scopedBack';

import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useNavigation } from 'expo-router';
import { useRouter } from '../utils/safeRouter';
import { listenRecentRooms } from '../utils/recentRooms';
import { setLivePreview } from '../utils/livePreview';
import { prefetchLiveRooms } from '../utils/serverFirst';
import useSwipeTabs from '../utils/useSwipeTabs';
import { ensureUsername, hasUsernameCached, checkUsername } from '../utils/usernameGate';

import AppBottomNav from "../components/AppBottomNav";
// SMOOTH SCROLL: expo-image = disk+memory cache + photo ko card ke size me hi decode karta hai.
// Pehle RN <Image> har card ki badi cover photo poori size me decode karta tha (scroll par atak).
import FastImage from "../components/FastImage";
const coverPrefetched = new Set(); // All Live: jin card photo ko pehle se le chuke

let db;

try {
  const firebaseModule = require('./firebaseConfig');
  db = firebaseModule.db;
} catch (e) {
  try {
    const firebaseModuleFallback = require('../firebaseConfig');
    db = firebaseModuleFallback.db;
  } catch (err) {
    __DEV__ && console.log("Firebase config file not found.");
  }
}

import { collection, query, where, documentId, getDocs } from '@react-native-firebase/firestore';
import { Image as ExpoImage } from 'expo-image';
import { fixCdn } from '../utils/videoSource';
import { peekScreenCache, readScreenCache, writeScreenCache } from '../utils/screenCache';
import { SkeletonGrid } from '../components/Skeleton';
const LIVE_CACHE_KEY = 'all_live';
const LIVE_CACHE_AGE = 10 * 60 * 1000;

const { width } = Dimensions.get('window');

// ------------------------------------
// LAYOUT
// ------------------------------------

const SIDE_PADDING = 16;
const CARD_GAP = 12;
const CARD_WIDTH = (width - SIDE_PADDING * 2 - CARD_GAP) / 2;
const CARD_HEIGHT = Math.round(CARD_WIDTH * 1.28);
const BANNER_WIDTH = width - 32;

// ------------------------------------
// FALLBACKS
// ------------------------------------

const STABLE_DEFAULT_BANNER = 'https://picsum.photos/seed/livecover/400/400';
const STABLE_DEFAULT_AVATAR = 'https://cdn.topkingapp.com/static/default-avatar.png';

// ------------------------------------
// SETTINGS
// ------------------------------------

// Host LiveRoom se har ~20 sec me `hostHeartbeat` likhta hai.
const HEARTBEAT_TIMEOUT = 10 * 60 * 1000;
const HEARTBEAT_CHECK_INTERVAL = 30 * 1000;

// List ko itni der me ek hi baar update karte hain (gifts ki barish me
// har snapshot par re-render + re-sort nahi hota => taps turant chalte hain).
const LIST_FLUSH_MS = 1500;

// Ek tap ke baad itni der tak dusra tap ignore (4-5 baar tap = 4-5 LiveRoom
// ek ke upar khul jate the, isi se app hang hota tha).
const OPEN_LOCK_MS = 1500;

// ------------------------------------
// BANNERS
// ------------------------------------


// ------------------------------------
// HELPERS
// ------------------------------------

const fmtCount = (n = 0) =>
  n >= 1000000
    ? (n / 1000000).toFixed(1).replace('.0', '') + 'M'
    : n >= 1000
      ? (n / 1000).toFixed(1).replace('.0', '') + 'K'
      : String(n);

const getTimeInMilliseconds = (value) => {
  if (!value) return 0;
  try {
    if (typeof value === 'number') return value;
    if (typeof value === 'object' && value.seconds) return value.seconds * 1000;
    const parsed = new Date(value).getTime();
    return isNaN(parsed) ? 0 : parsed;
  } catch (error) {
    return 0;
  }
};

// LiveRoom `hostHeartbeat` likhta hai (purana naam `lastHeartbeat`).
const getHeartbeatMs = (rawData) =>
  getTimeInMilliseconds(rawData.hostHeartbeat) ||
  getTimeInMilliseconds(rawData.lastHeartbeat);

const isRoomAlive = (rawData) => {
  const currentStatus = rawData.status
    ? String(rawData.status).toLowerCase().trim()
    : '';

  if (
    currentStatus === 'ended' ||
    currentStatus === 'inactive' ||
    currentStatus === 'closed'
  ) {
    return false;
  }

  const heartbeatTime = getHeartbeatMs(rawData);
  if (!heartbeatTime) return true;

  return Date.now() - heartbeatTime <= HEARTBEAT_TIMEOUT;
};

const validUrl = (v) =>
  typeof v === 'string' && v.trim().length > 10 ? v.trim() : null;

// Asli DP sirf wahi jo user ne khud lagayi ho. Default/random placeholder images "DP nahi" maani jaati hain
// -> card par random photo ki jagah user (person) icon dikhega.
const NO_DP_RE = /avatar\.iran\.liara\.run|ui-avatars\.com|picsum\.photos|flaticon\.com|static\/default-avatar\.png/i;
const realDp = (v) => {
  const u = validUrl(v);
  return u && !NO_DP_RE.test(u) ? u : null;
};

// ------------------------------------
// LIVE USER PROFILE (users/{uid}) - dp / naam badalte hi card turant badle
// ------------------------------------
// COST FIX: pehle har card/seat ke liye users/{uid} par LIVE listener tha (list me ~100 uid x
// har star/level/lastSeen write = hazaron reads). Ab ek uid ka ek hi baar getDoc, 10 min cache.
// DP/naam list ke data (hostImg/userImg) se pehle hi aa jata hai; ye sirf taaza DP/naam ke liye hai.
const PROFILE_TTL = 10 * 60 * 1000;
const profileStore = new Map(); // uid -> { data, at, subs:Set, loading }

// ------------------------------------
// SCROLL GATE (smooth scroll ka asli ilaaj)
// ------------------------------------
// Pehle: scroll karte hi naye cards bante -> har card (host + 9 seats) ka users/{uid} getDoc
// turant chalta + jawab aate hi card dobara banta + list har 1.5s re-sort hoti (cards
// scroll ke beech jagah badalte). Sab JS thread par = 20-30 live par scroll atakta tha.
// Ab: ungli scroll kar rahi ho tab ye sab RUKA rehta hai, scroll rukte hi ek saath chalta hai.
const scrollGate = { busy: false, pending: new Set(), onIdle: new Set(), safety: null };

const runPendingProfiles = () => {
  const uids = Array.from(scrollGate.pending);
  scrollGate.pending.clear();
  uids.forEach((uid) => {
    const e = profileStore.get(uid);
    if (e && e.subs.size) fetchProfile(uid, e);
  });
};

const setScrolling = (busy) => {
  if (scrollGate.safety) { clearTimeout(scrollGate.safety); scrollGate.safety = null; }
  if (busy) {
    scrollGate.busy = true;
    // koi scroll-end event chhoot jaye to bhi 4 sec baad khud khul jaye
    scrollGate.safety = setTimeout(() => setScrolling(false), 4000);
    return;
  }
  if (!scrollGate.busy) return;
  scrollGate.busy = false;
  runAfterInteractions(() => {
    if (scrollGate.busy) return;
    runPendingProfiles();
    scrollGate.onIdle.forEach((fn) => { try { fn(); } catch (e) {} });
  });
};

// INSTANT DP: pichli baar ki DP/naam phone me (app dobara khule to pehle frame me hi DP)
const DP_CACHE_KEY = 'allLiveDp:v1';
const DP_CACHE_AGE = 7 * 24 * 60 * 60 * 1000;
let dpSaveTimer = null;
const saveDpCache = () => {
  if (dpSaveTimer) return;
  dpSaveTimer = setTimeout(() => {
    dpSaveTimer = null;
    const out = {};
    let n = 0;
    profileStore.forEach((e, uid) => { if (e.data && n < 400) { out[uid] = e.data; n++; } });
    try { writeScreenCache(DP_CACHE_KEY, out); } catch (e) {}
  }, 1500);
};
const seedFromCache = (map) => {
  if (!map || typeof map !== 'object') return;
  Object.keys(map).forEach((uid) => {
    if (profileStore.has(uid)) return;
    // at: 0 -> purani copy turant dikhe, phir server se taaza aaye
    profileStore.set(uid, { data: map[uid], at: 0, subs: new Set(), loading: false });
  });
};
seedFromCache(peekScreenCache(DP_CACHE_KEY, DP_CACHE_AGE));
readScreenCache(DP_CACHE_KEY, DP_CACHE_AGE).then((m) => {
  if (!m) return;
  Object.keys(m).forEach((uid) => {
    const e = profileStore.get(uid);
    if (e && !e.data) { e.data = m[uid]; e.subs.forEach((fn) => fn(e.data)); }
  });
  seedFromCache(m);
}).catch(() => {});

// SPEED: pehle har uid ka ALAG getDoc (100 card/seat = 100 request ek-ek karke).
// Ab 40ms me jitne uid aaye sab ek saath, 10-10 ke group me EK query.
const batchQueue = new Set();
let batchTimer = null;
const flushBatch = () => {
  batchTimer = null;
  const uids = Array.from(batchQueue);
  batchQueue.clear();
  for (let i = 0; i < uids.length; i += 10) {
    const part = uids.slice(i, i + 10);
    getDocs(query(collection(db, 'users'), where(documentId(), 'in', part)))
      .then((qs) => {
        const found = new Set();
        const imgs = [];
        qs.forEach((snap) => {
          found.add(snap.id);
          const e = profileStore.get(snap.id);
          if (!e) return;
          const d = snap.data() || {};
          e.data = {
            img: realDp(d.profileImg) || realDp(d.photoURL),
            name: d.username || d.name || null,
          };
          e.at = Date.now();
          if (e.data.img) imgs.push(fixCdn(e.data.img));
          e.subs.forEach((fn) => fn(e.data));
        });
        part.forEach((uid) => {
          const e = profileStore.get(uid);
          if (!e) return;
          e.loading = false;
          if (!found.has(uid)) e.at = Date.now(); // user hi nahi -> dobara mat poochho
        });
        if (imgs.length) { try { ExpoImage.prefetch(imgs, 'memory-disk'); } catch (er) {} }
        saveDpCache();
      })
      .catch(() => {
        part.forEach((uid) => {
          const e = profileStore.get(uid);
          if (e) { e.loading = false; e.at = Date.now() - PROFILE_TTL + 30000; } // fail => 30 sec baad
        });
      });
  }
};

const fetchProfile = (uid, entry) => {
  if (entry.loading || Date.now() - entry.at <= PROFILE_TTL) return;
  if (scrollGate.busy) { scrollGate.pending.add(uid); return; }
  entry.loading = true;
  batchQueue.add(uid);
  if (!batchTimer) batchTimer = setTimeout(flushBatch, 40);
};

const subscribeProfile = (uid, cb) => {
  let entry = profileStore.get(uid);
  if (!entry) {
    entry = { data: null, at: 0, subs: new Set(), loading: false };
    profileStore.set(uid, entry);
  }
  entry.subs.add(cb);
  if (entry.data) cb(entry.data);
  fetchProfile(uid, entry);
  return () => { entry.subs.delete(cb); };
};

const useUserProfile = (uid, enabled = true) => {
  const [p, setP] = useState(() => (uid ? profileStore.get(uid)?.data || null : null));
  useEffect(() => {
    if (!uid || !db || !enabled) return undefined;
    return subscribeProfile(uid, setP);
  }, [uid, enabled]);
  return p;
};

// DP ho to photo, nahi ho to user (account) icon
const DpAvatar = memo(function DpAvatar({ uri, style, iconSize = 18 }) {
  if (uri) return <FastImage source={{ uri }} style={style} transition={0} />;
  return (
    <View style={[style, { alignItems: 'center', justifyContent: 'center', backgroundColor: '#2b2b2b' }]}>
      <Ionicons name="person" size={iconSize} color="rgba(255,255,255,0.6)" />
    </View>
  );
});

// Sab se zyada star pane wala broadcaster upar; barabar ho to naya room pehle.
const compareStreams = (a, b) => {
  if (b.stars !== a.stars) return b.stars - a.stars;
  return b.createdAt - a.createdAt;
};

const sameList = (a, b) => {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

// Ek room doc -> card ka data (ya null agar dikhana nahi hai)
const parseRoom = (docId, rawData, now) => {
  if (!isRoomAlive(rawData)) return null;
  // FAMILY LIVE bhi sabko dikhe (sirf private chhupa) - pehle family room list se gayab tha
  if (!['public', 'family'].includes(String(rawData.roomType || 'public').toLowerCase())) return null;

  const roomTime = getTimeInMilliseconds(rawData.createdAt);
  if (roomTime && now - roomTime > 24 * 60 * 60 * 1000) return null;

  const hostImg = realDp(rawData.hostImg) || realDp(rawData.profileImg);
  // Room banner: host ne alag cover lagaya ho to wahi. Cover agar host ki (purani) DP ki copy hai
  // (LiveStart me default cover = host DP) to use custom nahi maante -> card live DP dikhayega.
  const rawCover =
    realDp(rawData.roomCover) ||
    realDp(rawData.cover) ||
    realDp(rawData.banner) ||
    realDp(rawData.roomImg);
  const cover = rawCover && rawCover !== validUrl(rawData.hostImg) && rawCover !== validUrl(rawData.profileImg)
    ? rawCover
    : null;

  const hostId = rawData.hostId || rawData.seatsData?.seat_1?.userId || null;

  // LiveRoom gift par `seatStars.{uid}` badhata hai -> host ke stars yahan se.
  const stars = hostId ? Math.max(0, Number(rawData.seatStars?.[hostId]) || 0) : 0;

  return {
    id: docId,
    hostId,
    title: rawData.title || rawData.roomName || 'Live Broadcast',
    host: rawData.hostName || rawData.host || 'User',
    type: String(rawData.type || 'audio').toLowerCase(),
    users: Math.max(0, Number(rawData.viewerCount) || 0),
    stars,
    roomCover: cover,
    hostImg: hostImg || null,
    createdAt: roomTime,
    layout: String(rawData.roomLayout || 'chat').toLowerCase(),
    isFamily: String(rawData.roomType || '').toLowerCase() === 'family' || !!rawData.isFamily,
    seats: Object.keys(rawData.seatsData || {})
      .sort((a, b) => Number(a.split('_')[1]) - Number(b.split('_')[1]))
      .slice(0, 9)
      .map((k) => {
        const st = rawData.seatsData[k] || {};
        return { uid: st.userId || null, img: realDp(st.userImg), taken: !!st.userId, muted: !!st.isMuted };
      }),
  };
};

// Card ki "pehchan": sirf tab badalta hai jab card me kuch dikhne wala badle.
const streamSig = (s) =>
  [
    s.id, s.hostId, s.title, s.host, s.type, s.users, s.stars, s.roomCover,
    s.hostImg, s.createdAt, s.layout,
    s.seats.map((x) => (x.taken ? '1' : '0') + (x.uid || '') + (x.img || '')).join(','),
  ].join('|');

// ------------------------------------
// SCREEN FOCUS (jab LiveRoom khula ho to ye screen kuch kaam na kare)
// ------------------------------------

const FocusContext = createContext(true);

const useScreenFocused = () => {
  const navigation = useNavigation();
  const [focused, setFocused] = useState(() => {
    try { return navigation.isFocused(); } catch (e) { return true; }
  });

  useEffect(() => {
    const a = navigation.addListener('focus', () => setFocused(true));
    const b = navigation.addListener('blur', () => setFocused(false));
    return () => { a(); b(); };
  }, [navigation]);

  return focused;
};

// ------------------------------------
// ONE SHARED "LIVE" PULSE
// ------------------------------------

const livePulse = new Animated.Value(1);
const claimTouch = () => true;
const noTerminate = () => false;

// ------------------------------------
// VIEWER COUNT (video live = room ke andar ke log, real-time)
// ------------------------------------
// Sirf video cards ka apna chhota component: count badle to sirf ye pill
// re-render hota hai, poora card nahi. Screen blur hone par listener band.

const VideoViewerPill = memo(function VideoViewerPill({ roomId, hostId, fallback }) {
  // COST FIX: pehle har video-live card apni poori `audience` collection sun-ta tha
  // (10 cards x har viewer ka join/leave/heartbeat = hazaron reads). Ab host ka likha hua
  // `viewerCount` (rooms doc me pehle se aa raha hai) dikhate hain -> 0 extra reads.
  return (
    <View style={styles.viewerPill}>
      <Ionicons name="people" size={12} color="#fff" />
      <Text style={styles.viewerText}>{fmtCount(fallback)}</Text>
    </View>
  );
});

// ------------------------------------
// LIVE CARD
// ------------------------------------

const SeatAvatar = memo(function SeatAvatar({ uid, fallbackImg }) {
  const focused = useContext(FocusContext);
  const prof = useUserProfile(uid, focused);
  const img = prof ? prof.img : fallbackImg;   // profile aate hi wahi sach (DP hata di to icon)
  return <DpAvatar uri={img} style={styles.seatImg} iconSize={12} />;
});

const LiveCard = memo(function LiveCard({ stream, onPress, opening, isTop, firstScreen }) {
  const handlePress = useCallback(() => onPress(stream), [onPress, stream]);

  const focused = useContext(FocusContext);
  // LIVE: host ne DP / naam badla to room doc ka wait nahi, users/{hostId} se turant
  const prof = useUserProfile(stream.hostId, focused);
  const liveHostImg = prof ? prof.img : stream.hostImg;
  const liveHostName = (prof && prof.name) || stream.host;
  // COVER = HOST KI APNI DP (custom cover band) -> DP badli to card me turant nayi
  const coverUri = liveHostImg || stream.hostImg || stream.roomCover;

  return (
    <TouchableOpacity
      style={[styles.liveCard, isTop && styles.liveCardTop]}
      activeOpacity={0.88}
      onPress={handlePress}
    >
      {/* Host / room banner */}
      {coverUri ? (
        <FastImage
          source={{ uri: coverUri }}
          style={styles.cardImage}
          contentFit="cover"
          transition={0} // SMOOTH: scroll me har naya card fade animation nahi chalata
          // pehli screen ke 6 card sabse pehle (baaki baad me) -> jo dikh raha hai wo turant
          priority={firstScreen ? "high" : "normal"}
        />
      ) : (
        // DP / cover dono nahi -> random photo nahi, user (account) icon
        <View style={[styles.cardImage, { alignItems: 'center', justifyContent: 'center', backgroundColor: '#1d1d1d' }]}>
          <Ionicons name="person" size={Math.round(CARD_WIDTH * 0.42)} color="rgba(255,255,255,0.22)" />
        </View>
      )}

      {/* Soft top shade so badges are readable on any image */}
      <LinearGradient
        colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0)']}
        style={styles.topShade}
        pointerEvents="none"
      />

      {/* Bottom shade for name + title */}
      <LinearGradient
        colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.85)']}
        style={styles.bottomShade}
        pointerEvents="none"
      />

      {/* Multi-guest: 3x3 mini grid of seats */}
      {stream.layout === 'multiguest' && (
        <View style={styles.seatGrid} pointerEvents="none">
          {Array.from({ length: 9 }).map((_, i) => {
            const st = stream.seats?.[i];
            return (
              <View key={i} style={[styles.seatCell, st?.taken && styles.seatCellTaken]}>
                {st?.taken ? (
                  <SeatAvatar uid={st.uid} fallbackImg={st.img} />
                ) : (
                  <Ionicons name="person" size={12} color="rgba(255,255,255,0.25)" />
                )}
              </View>
            );
          })}
        </View>
      )}

      {/* LIVE badge */}
      <View style={styles.liveBadge}>
        <Animated.View style={[styles.liveDot, { opacity: livePulse }]} />
        <Text style={styles.liveBadgeText}>LIVE</Text>
      </View>
      {stream.isFamily && (
        <View style={styles.familyBadge}>
          <Ionicons name="people" size={10} color="#000" />
          <Text style={styles.familyBadgeText}>FAMILY</Text>
        </View>
      )}

      {/* TOP broadcaster tag (sab se zyada stars) */}
      {isTop && (
        <View style={styles.topTag}>
          <Ionicons name="trophy" size={10} color="#000" />
          <Text style={styles.topTagText}>TOP</Text>
        </View>
      )}

      {/* Viewer count */}
      {stream.type === 'video' ? (
        <VideoViewerPill roomId={stream.id} hostId={stream.hostId} fallback={stream.users} />
      ) : (
        <View style={styles.viewerPill}>
          <Ionicons name="people" size={12} color="#fff" />
          <Text style={styles.viewerText}>{fmtCount(stream.users)}</Text>
        </View>
      )}

      {/* Host info */}
      <View style={styles.bottomInfo}>
        <View style={styles.avatarRing}>
          <DpAvatar uri={liveHostImg} style={styles.profilePic} iconSize={20} />
        </View>

        <View style={styles.bottomTextCol}>
          <Text style={styles.hostName} numberOfLines={1}>
            {liveHostName}
          </Text>
          <Text style={styles.roomTitle} numberOfLines={1}>
            {stream.title}
          </Text>
          {stream.stars > 0 && (
            <View style={styles.starRow}>
              <Ionicons name="star" size={10} color="#ebd500" />
              <Text style={styles.starText}>{fmtCount(stream.stars)}</Text>
            </View>
          )}
        </View>

        <View style={styles.typeBadge}>
          <Ionicons
            name={stream.layout === 'multiguest' ? 'grid' : stream.type === 'video' ? 'videocam' : 'mic'}
            size={14}
            color="#fff"
          />
        </View>
      </View>

      {/* Tap par turant feedback: room khul raha hai, dobara tap mat karo */}
      {opening && (
        <View style={styles.openingOverlay} pointerEvents="none">
          <ActivityIndicator size="small" color="#ebd500" />
        </View>
      )}
    </TouchableOpacity>
  );
});

// ------------------------------------
// BANNER SLIDER (own state => 3s tick never re-renders the live list)
// ------------------------------------

const TrendingBanner = memo(function TrendingBanner() {
  // ADMIN BANNERS (bina update): Admin Panel -> Banners se jode hue, sabse aage
  const slides = useBannerSlides('live'); // [{ key, src }] - purane 6 bhi isi me (admin hata sakta hai)
  const focused = useContext(FocusContext);
  const [activeIndex, setActiveIndex] = useState(0);
  const scrollRef = useRef(null);
  const indexRef = useRef(0);

  useEffect(() => {
    if (!focused || slides.length < 2) return; // LiveRoom khula ho / ek hi banner -> timer band
    const timer = setInterval(() => {
      let next = indexRef.current + 1;
      if (next >= slides.length) next = 0;
      indexRef.current = next;
      scrollRef.current?.scrollTo({ x: next * BANNER_WIDTH, animated: true });
      setActiveIndex(next);
    }, 3500);
    return () => clearInterval(timer);
  }, [focused, slides.length]);

  const onScrollEnd = useCallback((e) => {
    const idx = Math.round(e.nativeEvent.contentOffset.x / BANNER_WIDTH);
    indexRef.current = idx;
    setActiveIndex(idx);
  }, []);

  // admin ne banner kam kiye -> index range me rakho
  useEffect(() => {
    if (indexRef.current >= slides.length && slides.length) {
      indexRef.current = 0;
      setActiveIndex(0);
      scrollRef.current?.scrollTo({ x: 0, animated: false });
    }
  }, [slides.length]);

  if (!slides.length) return null; // admin ne saare banner hata diye

  return (
    // Banner par left/right swipe sirf banner badle, All Live band na ho (parent swipe yahan nahi chalega)
    <View style={styles.bannerContainer} onStartShouldSetResponder={claimTouch} onResponderTerminationRequest={noTerminate}>
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        snapToInterval={BANNER_WIDTH}
        decelerationRate="fast"
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onScrollEnd}
        style={{ width: '100%', height: '100%' }}
      >
        {slides.map((it) => (
          <View key={it.key} style={styles.bannerSlide}>
            <Image source={it.src} style={styles.bannerImage} resizeMode="cover" />
          </View>
        ))}
      </ScrollView>

      <View style={styles.dotRow}>
        {slides.map((_, i) => (
          <View
            key={i}
            style={[styles.dot, activeIndex === i && styles.activeDot]}
          />
        ))}
      </View>
    </View>
  );
});

// ------------------------------------
// TABS
// ------------------------------------

const TabButton = memo(function TabButton({ label, icon, active, count, onPress }) {
  return (
    <TouchableOpacity
      style={styles.tabButton}
      activeOpacity={0.8}
      onPress={onPress}
    >
      <Ionicons
        name={icon}
        size={16}
        color={active ? '#ebd500' : 'rgba(255,255,255,0.4)'}
        style={{ marginRight: 6 }}
      />
      <Text style={[styles.tabText, active && styles.tabTextActive]}>
        {label}
      </Text>
      {count > 0 && (
        <View style={[styles.tabCount, active && styles.tabCountActive]}>
          <Text style={[styles.tabCountText, active && styles.tabCountTextActive]}>
            {count}
          </Text>
        </View>
      )}
      {active && <View style={styles.tabUnderline} />}
    </TouchableOpacity>
  );
});

// ------------------------------------
// MAIN SCREEN
// ------------------------------------

export default function AllLive() {
  useLiveStackCollapse('list'); // purani All Live copy peeche ho to hata do (Back bar-bar All Live na khole)
  const router = useRouter();
  const { blocked: blockedIds } = useBlockedIds(); // BLOCK
  const focused = useScreenFocused();

  // Swipe left -> wapas (Discover). Order: Live | Discover | Follow | For You
  const swipe = useSwipeTabs({
    onSwipeLeft: () => {
      try {
        if (router.canGoBack()) router.back();
        else router.replace('/');
      } catch (error) {
        router.replace('/');
      }
    },
  });

  const [activeTab, setActiveTab] = useState('audio');
  // INSTANT: pichli live list (10 min tak) turant dikhao, Firestore se naya aate hi badal jaati hai
  const [liveStreams, setLiveStreams] = useState(() => peekScreenCache(LIVE_CACHE_KEY, LIVE_CACHE_AGE) || []);
  const [loading, setLoading] = useState(() => !peekScreenCache(LIVE_CACHE_KEY, LIVE_CACHE_AGE));
  useEffect(() => {
    if (peekScreenCache(LIVE_CACHE_KEY, LIVE_CACHE_AGE)) return;
    readScreenCache(LIVE_CACHE_KEY, LIVE_CACHE_AGE)
      .then((c) => {
        if (!Array.isArray(c) || !c.length) return;
        setLiveStreams((prev) => (prev.length ? prev : c));
        setLoading(false);
      })
      .catch(() => {});
  }, []);
  const [openingId, setOpeningId] = useState(null);

  // Rooms React state me nahi, map me: snapshot aate hi sirf badle hue room update.
  const streamMapRef = useRef(new Map()); // id -> {stream, sig}
  const orderRef = useRef(null);   // dikh rahe cards ka order (scroll ke baad cards na koodein)
  const resortRef = useRef(true);  // true = agli baar poora stars wala sort
  const heartbeatMapRef = useRef({});
  const flushTimerRef = useRef(null);
  const navLockRef = useRef(0);

  // ------------------------------------
  // BACK BUTTON
  // ------------------------------------

  useEffect(() => {
    const handleBackButton = () => {
      try {
        if (router.canGoBack()) router.back();
        else router.replace('/');
      } catch (error) {
        router.replace('/');
      }
      return true;
    };

    const sub = scopedBackHandler('/all-live', 'hardwareBackPress', handleBackButton);
    return () => sub.remove();
  }, [router]);

  // ------------------------------------
  // SHARED LIVE-DOT PULSE (one loop for all cards, focus me hi chale)
  // ------------------------------------

  useEffect(() => {
    if (!focused) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(livePulse, {
          toValue: 0.25,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(livePulse, {
          toValue: 1,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [focused]);

  // ------------------------------------
  // OPEN ROOM (double-tap guard + instant feedback)
  // ------------------------------------

  const openLiveRoom = useCallback((stream) => {
    const now = Date.now();
    if (now - navLockRef.current < OPEN_LOCK_MS) return; // pehle tap se room khul raha hai
    navLockRef.current = now;
    setOpeningId(stream.id);
    // TURANT ENTRY (TikTok jaisa): card ka naam / DP / cover live screen ko pehle se de do
    setLivePreview(stream.id, { hostId: stream.hostId, hostName: stream.host, hostImg: stream.hostImg, roomCover: stream.roomCover, title: stream.title });

    const go = () => {
      if (stream.type === 'video') {
        router.push({
          pathname: '/videolive',
          params: { id: stream.id, role: 'viewer' },
        });
        return;
      }

      if (stream.layout === 'multiguest') {
        router.push({ pathname: '/MultiGuestRoom', params: { id: stream.id } });
        return;
      }

      router.push({
        pathname: '/LiveRoom',
        params: { id: stream.id, from: 'alllive', layout: stream.layout },
      });
    };

    // USERNAME GATE: username ke bina live me entry nahi.
    // Pehle confirm ho chuka ho to turant khulta hai (smooth), warna ek baar check.
    if (hasUsernameCached()) { go(); return; }
    // 1-TAP FIX: pehle yahan Firestore ka jawab aane tak (slow net par 2-5 sec) kuch nahi hota tha,
    // user ko lagta tha tap laga hi nahi -> 3-4 baar dabana padta tha. Video live aur audio LiveRoom
    // khud andar username check karte hain, isliye unhe turant kholo. MultiGuest me andar check nahi,
    // wahan purana tareeka.
    if (stream.layout !== 'multiguest') { go(); checkUsername().catch(() => {}); return; }
    // MultiGuest: jawab 700ms tak ka intezaar, phir bhi na aaye to room khol do (1-tap). Baad me pata
    // chale ki username nahi hai to tab Edit Profile.
    let decided = false;
    const t = setTimeout(() => { if (!decided) { decided = true; go(); } }, 700);
    checkUsername().then((ok) => {
      if (ok) { if (!decided) { decided = true; clearTimeout(t); go(); } return; }
      const late = decided;
      decided = true;
      clearTimeout(t);
      if (!late) { navLockRef.current = 0; setOpeningId(null); }
      ensureUsername(router).catch(() => {});
    }).catch(() => { if (!decided) { decided = true; clearTimeout(t); go(); } });
  }, [router]);

  // Username check pehle se (screen khulte hi) -> tap par wait nahi
  useEffect(() => {
    if (focused) checkUsername().catch(() => {});
  }, [focused]);

  // Screen wapas aaye to lock + spinner saaf (+ agli list poore stars order me)
  useEffect(() => {
    if (focused) {
      resortRef.current = true;
      navLockRef.current = 0;
      setOpeningId(null);
    }
  }, [focused]);

  // Agar push na ho paya to spinner atka na rahe
  useEffect(() => {
    if (!openingId) return;
    const t = setTimeout(() => setOpeningId(null), 3500);
    return () => clearTimeout(t);
  }, [openingId]);

  // ------------------------------------
  // LIST FLUSH (throttled + sorted by stars)
  // ------------------------------------

  const prefetchedOnceRef = useRef(false); // list ki pehli baar hi prefetch (har update par nahi)
  const flushNow = useCallback(() => {
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const all = [];
    streamMapRef.current.forEach((v) => all.push(v.stream));
    // SMOOTH (TikTok jaisa): jo cards dikh rahe hain unki jagah scroll ke baad NAHI badalti.
    // Pehle har update (stars / viewers) par poori list dobara sort hoti thi -> scroll rukte hi
    // cards upar-neeche kood jaate the (jhatka / lag jaisa lagta tha). Ab purane rooms apni jagah,
    // naye room stars ke hisaab se beech me. Poora sort sirf screen dobara khulne par.
    let arr;
    const order = orderRef.current;
    if (!order || resortRef.current) {
      arr = all.sort(compareStreams);
      resortRef.current = false;
    } else {
      const pos = new Map();
      order.forEach((id, i) => pos.set(id, i));
      const known = all.filter((x) => pos.has(x.id)).sort((a, b) => pos.get(a.id) - pos.get(b.id));
      const fresh = all.filter((x) => !pos.has(x.id)).sort(compareStreams);
      arr = [];
      let i = 0;
      known.forEach((k) => {
        while (i < fresh.length && compareStreams(fresh[i], k) < 0) arr.push(fresh[i++]);
        arr.push(k);
      });
      while (i < fresh.length) arr.push(fresh[i++]);
    }
    orderRef.current = arr.map((x) => x.id);
    // INSTANT DP: pehle sirf PEHLI SCREEN (8 card) ki cover/DP. Pehle 24 card + har card ki 9 seat DP
    // (200+ photo) ek saath maangte the -> net jam, jo card dikh raha tha uski DP bhi 9-10 sec me aati thi.
    // Baaki card ki DP scroll par apne aap (card bante hi) aati hai.
    try {
      if (!prefetchedOnceRef.current) {
        const urls = [];
        arr.slice(0, 8).forEach((st, i) => {
          const c = profileStore.get(st.hostId)?.data?.img || st.hostImg || st.roomCover;
          if (c) urls.push(fixCdn(c));
          if (i < 2) (st.seats || []).forEach((x) => {
            const u = profileStore.get(x.uid)?.data?.img || x.img;
            if (u) urls.push(fixCdn(u));
          });
        });
        if (urls.length) {
          prefetchedOnceRef.current = true;
          ExpoImage.prefetch(Array.from(new Set(urls)).slice(0, 16), 'memory-disk');
        }
      }
      // TAB BADALTE HI PHOTO: Video Live / Multi Guest ke pehle 6-6 card ki cover bhi pehle se
      // (pehle sirf pehle 8 card = zyadatar Audio -> doosre tab par 2-4 sec kaale card).
      // Sirf NAYI photo (pehle li hui dobara nahi) -> halka.
      const per = { audio: 0, video: 0, multi: 0 };
      const more = [];
      for (const st of arr) {
        const k = st.layout === 'multiguest' ? 'multi' : st.type === 'video' ? 'video' : 'audio';
        if (per[k] >= 6) continue;
        per[k] += 1;
        const c = profileStore.get(st.hostId)?.data?.img || st.hostImg || st.roomCover;
        const u = c ? fixCdn(c) : null;
        if (u && !coverPrefetched.has(u)) { coverPrefetched.add(u); more.push(u); }
      }
      if (coverPrefetched.size > 300) coverPrefetched.clear();
      if (more.length) ExpoImage.prefetch(more, 'memory-disk');
    } catch (e) {}
    setLiveStreams((prev) => (sameList(prev, arr) ? prev : arr));
    try { writeScreenCache(LIVE_CACHE_KEY, arr.slice(0, 40)); } catch (e) {}
  }, []);

  const flushPendingRef = useRef(false);

  // Scroll chal raha ho to sirf yaad rakho; scroll rukte hi ek baar update
  // 1-TAP FIX: ungli card par ho (ya abhi room khul raha ho) tab list ka order / ginti mat badlo.
  // Pehle viewers / stars badalte hi cards apni jagah se khisak jaate the -> ungli uthate waqt card
  // neeche nahi hota tha -> tap "gayab" (5-6 baar dabana padta tha).
  const touchingRef = useRef(false);
  const flushOrDefer = useCallback(() => {
    if (scrollGate.busy || touchingRef.current || Date.now() - navLockRef.current < 2500) {
      flushPendingRef.current = true;
      return;
    }
    flushPendingRef.current = false;
    flushNow();
  }, [flushNow]);

  const scheduleFlush = useCallback(() => {
    if (flushTimerRef.current) return;
    flushTimerRef.current = setTimeout(() => {
      flushTimerRef.current = null;
      flushOrDefer();
    }, LIST_FLUSH_MS);
  }, [flushOrDefer]);

  useEffect(() => {
    const onIdle = () => { if (flushPendingRef.current) flushOrDefer(); };
    scrollGate.onIdle.add(onIdle);
    return () => {
      scrollGate.onIdle.delete(onIdle);
      if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
    };
  }, [flushOrDefer]);

  // Scroll events: drag shuru = busy; momentum khatam (ya bina momentum chhoda) = idle
  const dragEndTimerRef = useRef(null);
  const onScrollBegin = useCallback(() => {
    if (dragEndTimerRef.current) { clearTimeout(dragEndTimerRef.current); dragEndTimerRef.current = null; }
    setScrolling(true);
  }, []);
  const onDragEnd = useCallback(() => {
    // momentum shuru na ho (dheere chhoda) to thodi der baad idle
    if (dragEndTimerRef.current) clearTimeout(dragEndTimerRef.current);
    dragEndTimerRef.current = setTimeout(() => { dragEndTimerRef.current = null; setScrolling(false); }, 120);
  }, []);
  const onMomentumEnd = useCallback(() => {
    if (dragEndTimerRef.current) { clearTimeout(dragEndTimerRef.current); dragEndTimerRef.current = null; }
    setScrolling(false);
  }, []);
  useEffect(() => () => {
    if (dragEndTimerRef.current) clearTimeout(dragEndTimerRef.current);
    setScrolling(false);
  }, []);

  // ------------------------------------
  // FETCH LIVE ROOMS (sirf jab ye screen samne ho)
  // ------------------------------------

  useEffect(() => {
    if (!db) {
      setLiveStreams([]);
      setLoading(false);
      return;
    }
    if (!focused) return; // LiveRoom khula hai -> listener band, CPU free

    let unsubscribe = () => {};
    streamMapRef.current = new Map();
    heartbeatMapRef.current = {};

    // Map me ek room daalo; purana object reuse (taaki card re-render na ho)
    const upsert = (map, id, stream) => {
      const sig = streamSig(stream);
      const prev = streamMapRef.current.get(id);
      if (prev && prev.sig === sig) {
        map.set(id, prev);
        return false;
      }
      map.set(id, { stream, sig });
      return true;
    };

    try {
      // SPEED: sirf pichhle 24 ghante ke rooms (do query), diff-based updates pehle jaise.
      const firstByKey = { num: true, ts: true };
      unsubscribe = listenRecentRooms(
        db,
        (snapshot, key) => {
          const now = Date.now();
          const map = streamMapRef.current;
          let changed = false;

          // Pehla snapshot bhi docChanges me sab 'added' aata hai -> alag branch ki zarurat nahi
          snapshot.docChanges().forEach((change) => {
            const id = change.doc.id;
            if (change.type === 'removed') {
              if (map.delete(id)) changed = true;
              delete heartbeatMapRef.current[id];
              return;
            }
            const raw = change.doc.data();
            const s = parseRoom(id, raw, now);
            if (!s) {
              if (map.delete(id)) changed = true;
              delete heartbeatMapRef.current[id];
              return;
            }
            heartbeatMapRef.current[id] = getHeartbeatMs(raw);
            const prev = map.get(id);
            const sig = streamSig(s);
            if (!prev || prev.sig !== sig) {
              map.set(id, { stream: s, sig });
              changed = true;
            }
          });

          if (firstByKey[key]) {
            firstByKey[key] = false;
            flushNow(); // pehli baar turant dikhao
            setLoading(false);
            return;
          }
          // Heartbeat-only snapshot => changed=false => koi re-render nahi
          if (changed) scheduleFlush();
        },
        (error) => {
          __DEV__ && console.log('Firebase Sync Error:', error);
          setLoading(false);
        }
      );
    } catch (err) {
      __DEV__ && console.log('Firestore Connection Error:', err);
      setLiveStreams([]);
      setLoading(false);
    }

    return () => unsubscribe();
  }, [focused, flushNow, scheduleFlush]);

  // ------------------------------------
  // LOCAL HEARTBEAT CLEANUP
  // ------------------------------------

  useEffect(() => {
    if (!focused) return;
    const checkTimer = setInterval(() => {
      const now = Date.now();
      let removed = false;
      streamMapRef.current.forEach((_, id) => {
        const hb = heartbeatMapRef.current[id];
        if (hb && now - hb > HEARTBEAT_TIMEOUT) {
          streamMapRef.current.delete(id);
          removed = true;
        }
      });
      if (removed) flushOrDefer();
    }, HEARTBEAT_CHECK_INTERVAL);

    return () => clearInterval(checkTimer);
  }, [focused, flushOrDefer]);

  // ------------------------------------
  // DERIVED DATA
  // ------------------------------------

  const { filteredStreams, audioCount, videoCount, multiCount } = useMemo(() => {
    const audio = [];
    const video = [];
    const multi = [];
    liveStreams.forEach((s) => {
      if (!s) return;
      if (s.hostId && blockedIds.has(s.hostId)) return; // BLOCK
      if (s.layout === 'multiguest') multi.push(s);
      else if (s.type === 'video') video.push(s);
      else if (s.type === 'audio') audio.push(s);
    });
    return {
      filteredStreams:
        activeTab === 'video' ? video : activeTab === 'multi' ? multi : audio,
      audioCount: audio.length,
      videoCount: video.length,
      multiCount: multi.length,
    };
  }, [liveStreams, activeTab, blockedIds]);

  // TIKTOK JAISA: screen khulte / tab badalte hi upar ke 8 rooms ka data pehle se (EK request) -> tap = room
  // turant. Har update par nahi (bajat): sirf focus / tab badalne par. Baaki ungli lagte hi (onPressIn).
  const streamsRef = useRef(filteredStreams);
  streamsRef.current = filteredStreams;
  const hasStreams = filteredStreams.length > 0;
  useEffect(() => {
    if (!focused || !hasStreams) return undefined;
    const t = setTimeout(() => {
      prefetchLiveRooms((streamsRef.current || []).filter((x) => x && x.id).slice(0, 8).map((x) => x.id));
    }, 800);
    return () => clearTimeout(t);
  }, [focused, activeTab, hasStreams]);

  const setAudio = useCallback(() => setActiveTab('audio'), []);
  const setVideo = useCallback(() => setActiveTab('video'), []);
  const setMulti = useCallback(() => setActiveTab('multi'), []);

  // ------------------------------------
  // LIST PARTS
  // ------------------------------------

  // TOP tag: jiske sabse zyada stars (order ab har update par nahi badalta, isliye index 0 nahi)
  const topId = useMemo(() => {
    let best = null;
    filteredStreams.forEach((x) => { if (x && x.stars > 0 && (!best || x.stars > best.stars)) best = x; });
    return best ? best.id : null;
  }, [filteredStreams]);

  const renderItem = useCallback(
    ({ item, index }) => (
      <LiveCard
        stream={item}
        onPress={openLiveRoom}
        opening={item.id === openingId}
        isTop={item.id === topId}
        firstScreen={index < 6}
      />
    ),
    [openLiveRoom, openingId, topId]
  );

  const keyExtractor = useCallback((item) => item.id, []);

  const onListTouchStart = useCallback(() => { touchingRef.current = true; }, []);
  const onListTouchEnd = useCallback(() => {
    touchingRef.current = false;
    // tap poora hone do, phir ruka hua update (agar room nahi khula)
    setTimeout(() => { if (!touchingRef.current && flushPendingRef.current) flushOrDefer(); }, 400);
  }, [flushOrDefer]);

  const header = useMemo(
    () => (
      <View>
        <TrendingBanner />

        <View style={styles.tabStrip}>
          <TabButton
            label="Audio Live"
            icon="mic-outline"
            active={activeTab === 'audio'}
            count={audioCount}
            onPress={setAudio}
          />
          <TabButton
            label="Video Live"
            icon="videocam-outline"
            active={activeTab === 'video'}
            count={videoCount}
            onPress={setVideo}
          />
          <TabButton
            label="Multi Guest"
            icon="grid-outline"
            active={activeTab === 'multi'}
            count={multiCount}
            onPress={setMulti}
          />
        </View>
      </View>
    ),
    [activeTab, audioCount, videoCount, multiCount, setAudio, setVideo, setMulti]
  );

  const emptyComponent = useMemo(() => {
    if (loading) {
      // Spinner ki jagah live cards ka dhancha
      return <SkeletonGrid count={6} columns={2} gap={8} ratio={1.25} />;
    }
    return (
      <View style={styles.centerBox}>
        <Ionicons
          name={activeTab === 'audio' ? 'mic-off-outline' : activeTab === 'multi' ? 'grid-outline' : 'videocam-off-outline'}
          size={46}
          color="rgba(255,255,255,0.12)"
        />
        <Text style={styles.emptyText}>
          No active {activeTab === 'multi' ? 'multi-guest' : activeTab} rooms live right now
        </Text>
      </View>
    );
  }, [loading, activeTab]);

  // ------------------------------------
  // RENDER
  // ------------------------------------

  return (
    <FocusContext.Provider value={focused}>
      <SafeAreaView style={styles.container} {...swipe}>
        <StatusBar backgroundColor="#08080a" barStyle="light-content" translucent={false} />

        {/* HEADER */}
        <View style={styles.headerBar}>
          <View>
            <Text style={styles.headerLogoText}>LIVES</Text>
            <Text style={styles.headerSubLogoText}>audio & video rooms</Text>
          </View>

          <View style={styles.headerRight}>
            <TouchableOpacity style={styles.headerIconButton} activeOpacity={0.7}>
              <Ionicons name="search-outline" size={18} color="#ffffff" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.headerIconButton} activeOpacity={0.7}>
              <Ionicons name="notifications-outline" size={18} color="#ffffff" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.headerIconButton} activeOpacity={0.7}>
              <Ionicons name="options-outline" size={18} color="#ebd500" />
            </TouchableOpacity>
          </View>
        </View>

        {/* FEED (virtualized grid: sirf screen par dikhne wale cards render) */}
        <FlatList
          data={filteredStreams}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          numColumns={2}
          columnWrapperStyle={styles.columnWrapper}
          ListHeaderComponent={header}
          ListEmptyComponent={emptyComponent}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          onScrollBeginDrag={onScrollBegin}
          onMomentumScrollBegin={onScrollBegin}
          onScrollEndDrag={onDragEnd}
          onMomentumScrollEnd={onMomentumEnd}
          onTouchStart={onListTouchStart}
          onTouchEnd={onListTouchEnd}
          onTouchCancel={onListTouchEnd}
          initialNumToRender={6}
          maxToRenderPerBatch={4}
          updateCellsBatchingPeriod={50}
          windowSize={7}
          // SMOOTH: Android par screen ke bahar wale cards GPU se hatao (sirf photo cards, video nahi)
          removeClippedSubviews={Platform.OS === 'android'}
        />

        <AppBottomNav />
      </SafeAreaView>
    </FocusContext.Provider>
  );
}

// ------------------------------------
// STYLES
// ------------------------------------

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#08080a' },

  // header
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    height: Platform.OS === 'android' ? 85 : 75,
    paddingTop: Platform.OS === 'android' ? 20 : 15,
    backgroundColor: '#08080a',
    borderBottomWidth: 1,
    borderColor: 'rgba(255,255,255,0.04)',
  },
  headerLogoText: {
    fontSize: 20,
    fontWeight: '900',
    color: '#ebd500',
    letterSpacing: 1,
  },
  headerSubLogoText: {
    fontSize: 11,
    fontWeight: '500',
    color: 'rgba(255,255,255,0.4)',
    marginTop: -2,
  },
  headerRight: { flexDirection: 'row', alignItems: 'center' },
  headerIconButton: {
    marginLeft: 8,
    backgroundColor: 'rgba(255,255,255,0.03)',
    width: 38,
    height: 38,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.03)',
  },

  // list
  listContent: { paddingBottom: 110 },
  columnWrapper: {
    justifyContent: 'space-between',
    paddingHorizontal: SIDE_PADDING,
    marginBottom: CARD_GAP,
  },

  // banner
  bannerContainer: {
    width: BANNER_WIDTH,
    height: 160, // Explore jaisa hi (ek hi size ka banner dono jagah)
    alignSelf: 'center',
    marginTop: 16,
    backgroundColor: '#11121a',
    borderRadius: 12, // Explore jaisa
    overflow: 'hidden',
  },
  bannerSlide: {
    width: BANNER_WIDTH,
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  bannerImage: { width: '100%', height: '100%', alignSelf: 'center' },
  dotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'absolute',
    bottom: 12,
    alignSelf: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.4)',
    marginHorizontal: 4,
  },
  activeDot: { width: 14, backgroundColor: '#ebd500' },

  // tabs
  tabStrip: {
    width: BANNER_WIDTH,
    height: 50,
    backgroundColor: '#12131a',
    marginTop: 20,
    marginBottom: 18,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    alignSelf: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.03)',
  },
  tabButton: {
    flex: 1,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
  },
  tabText: { fontSize: 12, fontWeight: '700', color: 'rgba(255,255,255,0.4)' },
  tabTextActive: { color: '#ffffff', fontWeight: '800' },
  tabCount: {
    marginLeft: 6,
    minWidth: 18,
    paddingHorizontal: 5,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(255,255,255,0.08)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabCountActive: { backgroundColor: '#ebd500' },
  tabCountText: { fontSize: 11, fontWeight: '800', color: 'rgba(255,255,255,0.5)' },
  tabCountTextActive: { color: '#000' },
  tabUnderline: {
    position: 'absolute',
    bottom: -4,
    width: '40%',
    height: 3,
    backgroundColor: '#ebd500',
    borderRadius: 2,
  },

  // empty / loader
  centerBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyText: {
    color: 'rgba(255,255,255,0.35)',
    fontSize: 13,
    marginTop: 12,
    fontWeight: '600',
    textAlign: 'center',
  },

  // card
  liveCard: {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    backgroundColor: '#14151c',
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  cardImage: { width: '100%', height: '100%', backgroundColor: '#1d1d1d' }, // photo aane tak grey (kaala khaali nahi)
  topShade: { position: 'absolute', top: 0, left: 0, right: 0, height: 70 },
  bottomShade: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 95 },

  liveBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,45,85,0.92)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#fff',
    marginRight: 5,
  },
  familyBadge: {
    position: 'absolute',
    top: 32,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FFD700',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    zIndex: 2,
  },
  familyBadgeText: { color: '#000', fontSize: 9, fontWeight: '800' },
  liveBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.8,
  },

  viewerPill: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  viewerText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '800',
    marginLeft: 4,
  },

  bottomInfo: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarRing: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: '#ebd500',
    overflow: 'hidden',
    backgroundColor: '#222',
  },
  profilePic: { width: '100%', height: '100%' },
  bottomTextCol: { flex: 1, marginLeft: 8 },
  hostName: { color: '#fff', fontSize: 14, fontWeight: '800' },
  roomTitle: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 11,
    marginTop: 1,
  },
  seatGrid: {
    position: 'absolute',
    top: 38,
    left: 10,
    right: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  seatCell: {
    width: (CARD_WIDTH - 20 - 12) / 3,
    height: (CARD_WIDTH - 20 - 12) / 3,
    marginBottom: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  seatCellTaken: { borderWidth: 1.5, borderColor: '#ebd500' },
  seatImg: { width: '100%', height: '100%' },
  typeBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(18,0,255,0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 6,
  },

  // NEW: top broadcaster (most stars), star count, opening feedback
  liveCardTop: { borderColor: '#ebd500', borderWidth: 2 },
  topTag: {
    position: 'absolute',
    top: 34,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ebd500',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  topTagText: { color: '#000', fontSize: 9, fontWeight: '900', marginLeft: 3, letterSpacing: 0.6 },
  starRow: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  starText: { color: '#ebd500', fontSize: 11, fontWeight: '800', marginLeft: 3 },
  openingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
