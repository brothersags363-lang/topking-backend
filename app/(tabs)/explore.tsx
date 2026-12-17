import { useIsFocused } from '@react-navigation/native';
import { useBannerSlides } from '../../utils/appBanners';
import SharedLevelBadge from '../../components/LevelBadge';
import { SvipTag } from '../../components/SvipBadge';
import { svipForLevel } from '../../utils/svip';
import { getLevelProgress } from '../../utils/levelProgress';
import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  View,
  Text,
  StyleSheet,
  
  ScrollView,
  TextInput,
  TouchableOpacity,
  Dimensions,
  Platform,
  FlatList,
  Image as RNImage,
  ActivityIndicator,
  BackHandler,
  RefreshControl,
  Animated,
  Easing,
  Keyboard,
} from 'react-native';
import SafeAreaView from '../../components/SafeView';
import AppBottomNav from '../../components/AppBottomNav';
import { scopedBackHandler } from '../../utils/scopedBack';
import { usePathname } from 'expo-router';
import { useRouter } from '../../utils/safeRouter';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';

// FIREBASE IMPORT
import { db, auth } from '../firebaseConfig';
import { useBlockedIds } from '../../utils/useBlockedIds';

import {
  collection,
  query,
  where,
  getDocs,
  limit,
  startAfter,
  orderBy,
  doc,
  getDoc,
  runTransaction,
} from '@react-native-firebase/firestore';
import { callApi } from '../../utils/api'; // Accounts search server se
import UserTick, { isFaceVerified } from '../../components/UserTick';
import { cleanTag, formatCount } from '../../services/hashtags/hashtagService';
import Image from '../../components/FastImage'; // disk+memory cache: avatars/thumbnails turant, flicker nahi
import { monthEarnField, walletMonthStars, agencyMonthStars, monthlyActive } from '../../utils/monthStars';

const { width } = Dimensions.get('window');
const BANNER_W = width - 32;
const DEFAULT_AVATAR = 'https://cdn.topkingapp.com/static/default-avatar.png';
// video thumbnail missing ho to avatar icon nahi, khali dark box dikhe
const BLANK_THUMB = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/* ------------------------------------------------------------------ */
/*  STATIC DATA (module level => never re-created on re-render)        */
/* ------------------------------------------------------------------ */

const THEME_50 = { bg: '#7B1FFF', border: '#FFD700', text: '#fff', icon: '#FFD700' };
const THEME_40 = { bg: '#00BFFF', border: '#9EF8FF', text: '#fff', icon: '#fff' };
const THEME_30 = { bg: '#FF0066', border: '#FFB6C1', text: '#fff', icon: '#fff' };
const THEME_20 = { bg: '#FFC107', border: '#FFE082', text: '#000', icon: '#fff' };
const THEME_10 = { bg: '#BDBDBD', border: '#fff', text: '#fff', icon: '#fff' };
const THEME_0 = { bg: '#222', border: '#555', text: '#FFD700', icon: '#00E5FF' };

const getLevelTheme = (level = 1) => {
  if (level >= 50) return THEME_50;
  if (level >= 40) return THEME_40;
  if (level >= 30) return THEME_30;
  if (level >= 20) return THEME_20;
  if (level >= 10) return THEME_10;
  return THEME_0;
};


// Order (screenshot jaisa): Family Ranking -> Meetup -> LIVE -> Creator Verification -> Agency
// NOTE: '/meetup' aur '/creator-verification' route apne asli route name se badal lena
const TROPHY_ITEMS = [
  { key: 'family', label: 'Family Ranking', route: '../family' },
  { key: 'meetup', label: 'Meetup', route: '/meetup' },
  { key: 'live', label: 'LIVE', route: '/all-live' },
  { key: 'creator', label: 'Creator Verification', route: '/creator-verification' },
  { key: 'agency', label: 'Agency', route: '../AgencyTop' },
] as const;

/* ---- Code se bane icons (koi image file nahi) ---- */
const QuickIcon = memo(function QuickIcon({ k }: { k: string }) {
  if (k === 'family') {
    return (
      <View style={qi.box}>
        <MaterialCommunityIcons name="trophy" size={38} color="#FFB21E" />
      </View>
    );
  }
  if (k === 'meetup') {
    return (
      <View style={qi.box}>
        <View style={qi.shield}>
          <RNImage source={TOPKING_LOGO} style={qi.shieldLogo} resizeMode="contain" />
          <Text style={qi.shieldBottom}>MEETUP</Text>
        </View>
      </View>
    );
  }
  if (k === 'live') {
    return (
      <View style={qi.box}>
        <Ionicons name="wifi" size={18} color="#8A2BE2" style={qi.wave} />
        <View style={qi.liveBadge}>
          <Text style={qi.liveText}>LIVE</Text>
        </View>
      </View>
    );
  }
  if (k === 'creator') {
    return (
      <View style={qi.box}>
        <MaterialCommunityIcons name="decagram" size={42} color="#3FA9F5" />
        <Ionicons name="checkmark" size={20} color="#fff" style={qi.tick} />
      </View>
    );
  }
  return (
    <View style={qi.box}>
      <MaterialCommunityIcons name="office-building" size={36} color="#FF8A3D" />
    </View>
  );
});

// constant style objects (avoid new object every render)
const SCROLL_STYLE = { backgroundColor: '#000' };
const SCROLL_CONTENT = { paddingBottom: 100 };
const TOPKING_LOGO = require('../../assets/images/topking-logo.webp');
const TROPHY_PAD = 0;
const TROPHY_GAP = 7;
// 4 card screen me poore dikhte hain, 5th (Agency) scroll karke
const TROPHY_CARD_W = Math.floor((width - 32 - TROPHY_GAP * 3) / 4);
const TROPHY_CONTENT = { padding: TROPHY_PAD };
const TOPVIDEO_CONTENT = { paddingRight: 0 };
const ACCOUNTS_CONTENT = { paddingTop: 10, paddingBottom: 120 };
const VIDEOS_CONTENT = { paddingTop: 10, paddingBottom: 120, gap: 6 };
const VIDEOS_COLUMN = { gap: 6 };
const RESULTS_WRAP = { flex: 1, backgroundColor: '#08080a' };
const ROW_CENTER = { flexDirection: 'row' as const, alignItems: 'center' as const };

const qi = StyleSheet.create({
  box: { width: 46, height: 42, alignItems: 'center', justifyContent: 'center' },
  shield: {
    width: 40, height: 40, backgroundColor: '#7B2FF7', alignItems: 'center', justifyContent: 'center',
    borderTopLeftRadius: 8, borderTopRightRadius: 8,
    borderBottomLeftRadius: 20, borderBottomRightRadius: 20,
    borderWidth: 2.5, borderColor: '#A66BFF',
  },
  shieldTop: { color: '#fff', fontSize: 13, fontWeight: '900', fontStyle: 'italic', textShadowColor: '#3b0a8f', textShadowRadius: 2 },
  shieldLogo: { width: 22, height: 22 },
  shieldBottom: { color: '#fff', fontSize: 6, fontWeight: '900', marginTop: -1 },
  wave: { marginBottom: -3 },
  liveBadge: {
    backgroundColor: '#E94BC0', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3,
  },
  liveText: { color: '#fff', fontSize: 12, fontWeight: '900', letterSpacing: 0.5 },
  tick: { position: 'absolute' },
});

const keyById = (item: any) => item.id;

// Top Video: screenshot jaisa => box ke andar 3 bade cards ek row me
const TV_GAP = 8;
const TV_PAD = 12;
const TV_CARD_W = Math.floor((width - 32 - TV_PAD * 2 - TV_GAP * 2) / 3);
const TV_CARD_H = Math.round(TV_CARD_W * 1.42);
const TV_HEAD = { paddingHorizontal: 0, paddingTop: 0, paddingBottom: 10 };
const TOPVIDEO_ITEM_W = TV_CARD_W + TV_GAP;
const getTopVideoLayout = (_: any, index: number) => ({
  length: TOPVIDEO_ITEM_W,
  offset: TOPVIDEO_ITEM_W * index,
  index,
});

/* ------------------------------------------------------------------ */
/*  CACHES (module level => survive leaving / re-opening the screen)   */
/* ------------------------------------------------------------------ */

const HOME_TTL = 5 * 60 * 1000; // COST: 1 min -> 5 min
const SEARCH_TTL = 60 * 1000;
const VIDEO_CACHE_TTL = 15 * 60 * 1000; // COST: 5 -> 15 min

const homeCache = {
  ts: 0,
  topVideos: [] as any[],
  trendingTags: [] as any[], // [{ name, uses, videos: [3 top video] }]
  profileImg: '',
  kingStar: [] as any[],
  kingTried: false, // ek baar load ho chuka (khaali ho to tabhi 'No one yet')
  kingAgencies: [] as any[],
  kingFamilies: [] as any[],
  kingMonth: '',
};

/* ------------------------------------------------------------------ */
/*  MONTHLY STAR UP (har mahine 0 se start)                            */
/* ------------------------------------------------------------------ */

// IST (UTC+5:30) se mahina nikalte hain => har phone par same month key
// Koi backend / gift-code change nahi: mahine ke pehle open par page khud
// 'star_baseline/<mahina>' me sabka starting total save karta hai.
// Is mahine ke stars = abhi ka total - starting total  => naya mahina = 0 se start
const IST_OFFSET = 5.5 * 60 * 60 * 1000;
const getMonthKey = (ts = Date.now()) => {
  const d = new Date(ts + IST_OFFSET);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
const getDaysLeftInMonth = () => {
  const d = new Date(Date.now() + IST_OFFSET);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  return last - d.getUTCDate() + 1;
};

const levelCache = new Map<string, number>();
const searchCache = new Map<string, { ts: number; users: any[]; vids: any[] }>();

let videoCache: { ts: number; items: any[]; hays: string[] } | null = null;
let videoCachePromise: Promise<void> | null = null;

// Top Video: home par sirf 3 thumbnail (fast), "All View" par baaki sab
const TOP_PREVIEW = 3;
const ALL_PAGE = 24;
const ALL_TTL = 5 * 60 * 1000;
const TOPVIDEO_ROW = { flexDirection: 'row' as const };
let allVideosCache: { ts: number; items: any[]; last: any; done: boolean } | null = null;
let allVideosPromise: Promise<void> | null = null;

// Page-by-page (24 video) => pehli baar jaldi khulta hai, scroll par aur aate hain
const fetchAllVideosPage = (reset = false): Promise<void> => {
  if (reset) allVideosCache = null;
  if (allVideosCache?.done) return Promise.resolve();
  if (allVideosPromise) return allVideosPromise;
  const prev = allVideosCache;
  const base = [collection(db, 'all_videos'), orderBy('views', 'desc')] as const;
  const q = prev?.last
    ? query(base[0], base[1], startAfter(prev.last), limit(ALL_PAGE))
    : query(base[0], base[1], limit(ALL_PAGE));
  allVideosPromise = getDocs(q)
    .then((snap) => {
      const fresh = snap.docs.map((d) => ({ id: d.id, ...d.data() } as any));
      const old = prev?.items || [];
      const seen = new Set(old.map((i: any) => i.id));
      allVideosCache = {
        ts: prev?.ts || Date.now(),
        items: old.concat(fresh.filter((i: any) => !seen.has(i.id))),
        last: snap.docs.length ? snap.docs[snap.docs.length - 1] : prev?.last || null,
        done: snap.docs.length < ALL_PAGE,
      };
      // pehle 12 thumbnails pehle se download => grid turant dikhta hai
      fresh.slice(0, 12).forEach((i: any) => {
        if (i.thumbnail) Image.prefetch(i.thumbnail).catch(() => {});
      });
    })
    .catch((e) => __DEV__ && console.log(e))
    .finally(() => {
      allVideosPromise = null;
    });
  return allVideosPromise;
};

const BASE_SIZE = 50; // starting snapshot: top 50 wallets
const LIVE_SIZE = 30; // live compare: top 30 wallets (kam reads => fast)

/* ------------------------------------------------------------------ */
/*  SHARED FETCH + DISK CACHE (ek hi read, sab sections ke liye)       */
/* ------------------------------------------------------------------ */

const HOME_STORAGE_KEY = '@explore_home_v2';

// user docs: ek baar padh liye to dobara Firestore ko haath nahi
const userDocCache = new Map<string, any>();
const getUserCached = async (id: string) => {
  if (userDocCache.has(id)) return userDocCache.get(id);
  const s = await getDoc(doc(db, 'users', id));
  const data = s.exists() ? s.data() : null;
  if (data) userDocCache.set(id, data);
  return data;
};

// Top wallets (receivedStars): Star Up Earning + TopKing Star dono yahi use karte hain
const WALLET_TTL = 3 * 60 * 1000; // COST: 30s -> 3 min
let walletTopCache: { ts: number; rows: { id: string; data: any }[] } | null = null;
let walletTopPromise: Promise<{ id: string; data: any }[]> | null = null;
const fetchTopWallets = (force = false) => {
  if (!force && walletTopCache && Date.now() - walletTopCache.ts < WALLET_TTL) {
    return Promise.resolve(walletTopCache.rows);
  }
  if (!walletTopPromise) {
    walletTopPromise = getDocs(
      query(collection(db, 'wallets'), orderBy('receivedStars', 'desc'), limit(LIVE_SIZE))
    )
      .then((snap) => {
        const rows = snap.docs.map((d) => ({ id: d.id, data: d.data() as any }));
        walletTopCache = { ts: Date.now(), rows };
        return rows;
      })
      .finally(() => {
        walletTopPromise = null;
      });
  }
  return walletTopPromise as Promise<{ id: string; data: any }[]>;
};

// Home data disk par => app band karke dobara kholo to bhi blank nahi
const saveHomeToDisk = () => {
  try {
    AsyncStorage.setItem(HOME_STORAGE_KEY, JSON.stringify(homeCache)).catch(() => {});
  } catch (e) {}
};
const readHomeFromDisk = async () => {
  try {
    const raw = await AsyncStorage.getItem(HOME_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
};
// import hote hi disk padhna shuru => component mount hone tak data ready
const homeDiskPromise = readHomeFromDisk();
const baselineCaches: Record<
  string,
  { month: string; base: Record<string, number>; floor: number }
> = {};

// Naye mahine me pehla user snapshot banata hai (transaction => sirf ek hi banta hai)
// field: 'receivedStars' (creator ne kamaye) ya 'spentStars' (kisne kharide)
const ensureBaselineInner = async (monthKey: string, field: string = 'receivedStars') => {
  const cached = baselineCaches[field];
  if (cached && cached.month === monthKey) return cached;

  const docId = field === 'receivedStars' ? monthKey : `${monthKey}_${field}`;
  const ref = doc(db, 'star_baseline', docId);
  let base: Record<string, number> | null = null;

  const snap = await getDoc(ref);
  if (snap.exists()) {
    base = snap.data().base || {};
  } else {
    const top = await getDocs(
      query(collection(db, 'wallets'), orderBy(field, 'desc'), limit(BASE_SIZE))
    );
    const fresh: Record<string, number> = {};
    top.docs.forEach((d) => {
      fresh[d.id] = d.data()[field] || 0;
    });
    base = await runTransaction(db, async (tx) => {
      const again = await tx.get(ref);
      if (again.exists()) return again.data().base || {};
      tx.set(ref, { base: fresh, createdAt: Date.now() });
      return fresh;
    });
  }

  const b = base || {};
  const vals = Object.values(b) as number[];
  // snapshot me na ho wala user => uska total snapshot ke sabse chhote total se kam tha
  const floor = vals.length >= BASE_SIZE ? Math.min(...vals) : 0;
  baselineCaches[field] = { month: monthKey, base: b, floor };
  return baselineCaches[field];
};

type Baseline = { month: string; base: Record<string, number>; floor: number };
const baselinePromises: Record<string, Promise<Baseline>> = {};
// Do section ek saath maangen to Firestore par ek hi request jaati hai
const ensureBaseline = (monthKey: string, field: string = 'receivedStars'): Promise<Baseline> => {
  const cached = baselineCaches[field];
  if (cached && cached.month === monthKey) return Promise.resolve(cached);
  const k = `${monthKey}_${field}`;
  if (!baselinePromises[k]) {
    baselinePromises[k] = ensureBaselineInner(monthKey, field).finally(() => {
      delete baselinePromises[k];
    });
  }
  return baselinePromises[k];
};

// "1.2M" / "523K" style short number
const fmtStars = (n: number) => {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
};

// Is mahine ke top 3 (field ke hisaab se) => [{id, stars}]
const loadMonthTop3 = async (field: string, force = false) => {
  // TopKing Star (receivedStars): naya MONTHLY counter (withdraw / convert se rank nahi girta)
  if (field === 'receivedStars' && monthlyActive()) return loadStarMonthTop3(); // 1 Jan 2027 se
  const monthKey = getMonthKey();
  const [{ base, floor }, walletRows] = await Promise.all([
    ensureBaseline(monthKey, field),
    field === 'receivedStars'
      ? fetchTopWallets(force) // Star Up Earning ke saath shared => ek hi Firestore read
      : getDocs(
          query(collection(db, 'wallets'), orderBy(field, 'desc'), limit(LIVE_SIZE))
        ).then((snap) => snap.docs.map((d) => ({ id: d.id, data: d.data() as any }))),
  ]);
  const ranked = walletRows
    .map((w) => ({
      id: w.id,
      stars: Math.max(0, (w.data[field] || 0) - (base[w.id] ?? floor)),
    }))
    .filter((x) => x.stars > 0)
    .sort((a, b) => b.stars - a.stars)
    .slice(0, 3);

  const rows = await Promise.all(
    ranked.map(async (r) => {
      const d: any = await getUserCached(r.id);
      if (!d) return null;
      return {
        id: r.id,
        stars: r.stars,
        name: d.username || d.name || 'user',
        img: d.profileImg || '',
        verified: !!d.verified,
        verifiedColor: d.verifiedColor,
        faceVerified: isFaceVerified(d),
      };
    })
  );
  return rows.filter(Boolean) as any[];
};

// TopKing Star top 3: wallets/{uid}.monthEarn.mYYYYMM (is mahine, kabhi nahi ghat-ta)
const loadStarMonthTop3 = async () => {
  const snap = await getDocs(
    query(collection(db, 'wallets'), orderBy(monthEarnField(), 'desc'), limit(5))
  );
  const ranked = snap.docs
    .map((d) => ({ id: d.id, stars: walletMonthStars(d.data()) }))
    .filter((x) => x.stars > 0)
    .slice(0, 3);
  const rows = await Promise.all(
    ranked.map(async (r) => {
      const d: any = await getUserCached(r.id);
      if (!d) return null;
      return {
        id: r.id,
        stars: r.stars,
        name: d.username || d.name || 'user',
        img: d.profileImg || '',
        verified: !!d.verified,
        verifiedColor: d.verifiedColor,
        faceVerified: isFaceVerified(d),
      };
    })
  );
  return rows.filter(Boolean) as any[];
};

// Top 3 agency - AgencyTop.js jaisa hi: agencies, is mahine ke stars desc, blocked chhod ke
const loadTopAgencies = async () => {
  // 1 Jan 2027 se server wala mStars (is mahine), usse pehle purana totalStars
  const snap = await getDocs(
    query(collection(db, 'agencies'), orderBy(monthlyActive() ? 'mStars' : 'totalStars', 'desc'), limit(10))
  );
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as any) }))
    // 1 Jan se pehle bilkul purane jaisa (sirf blocked hatao, order wahi). 1 Jan se: is mahine wale hi
    .filter((a: any) => a.status !== 'blocked' && (!monthlyActive() || agencyMonthStars(a) > 0))
    .sort((a: any, b: any) => (monthlyActive() ? agencyMonthStars(b) - agencyMonthStars(a) : 0))
    .slice(0, 3)
    .map((a: any) => ({
      id: a.id,
      stars: agencyMonthStars(a),
      name: a.agencyName || 'Agency',
      img: a.logo || '',
      verified: false,
      verifiedColor: undefined,
    }));
};

// Top 3 family: sirf admin se approved families, points desc (family.js jaisa hi)
const loadTopFamilies = async () => {
  // Pehle sirf top 3 laao (fast, kam reads). Agar Firestore composite index
  // (status + points) nahi bana ho to purane tareeke par fallback.
  let snap;
  try {
    snap = await getDocs(
      query(
        collection(db, 'families'),
        where('status', '==', 'approved'),
        orderBy('points', 'desc'),
        limit(3)
      )
    );
  } catch (e) {
    snap = await getDocs(
      query(collection(db, 'families'), where('status', '==', 'approved'))
    );
  }
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as any) }))
    .sort((a: any, b: any) => (b.points || 0) - (a.points || 0))
    .slice(0, 3)
    .map((f: any) => ({
      id: f.id,
      stars: f.points || 0,
      name: f.name || 'Family',
      img: f.logo || '',
      verified: false,
      verifiedColor: undefined,
    }));
};


/* ------------------------------------------------------------------ */
/*  TRENDING HASHTAGS: sabse zyada use hue # + har # ke top 3 video    */
/* ------------------------------------------------------------------ */

const TAG_COUNT = 5; // kitne top hashtag dikhane hain
const TAG_VIDEOS = 3; // har hashtag ke kitne top video

const loadTrendingTags = async () => {
  const snap = await getDocs(
    query(collection(db, 'hashtags'), orderBy('uses', 'desc'), limit(TAG_COUNT + 5))
  );
  const seen = new Set<string>();
  const tags: { name: string; uses: number }[] = [];
  snap.docs.forEach((d) => {
    const x: any = d.data();
    const name = cleanTag(x?.name ?? d.id);
    if (!name || seen.has(name)) return;
    seen.add(name);
    tags.push({ name, uses: Number(x?.uses || 0) });
  });

  const myUid = auth.currentUser?.uid;
  const rows = await Promise.all(
    tags.slice(0, TAG_COUNT).map(async (t) => {
      const base = [collection(db, 'all_videos'), where('hashtags', 'array-contains', '#' + t.name)] as const;
      let docs: any[] = [];
      try {
        // sabse zyada views wale pehle (composite index chahiye: hashtags + views)
        const vs = await getDocs(query(base[0], base[1], orderBy('views', 'desc'), limit(12)));
        docs = vs.docs;
      } catch (e) {
        // index nahi bana ho to fallback: kuch video laao, phone par views se sort
        try {
          const vs = await getDocs(query(base[0], base[1], limit(40)));
          docs = vs.docs.sort((a: any, b: any) => (b.data().views || 0) - (a.data().views || 0));
        } catch (e2) {
          docs = [];
        }
      }
      const videos = docs
        .map((d: any) => ({ id: d.id, ...d.data() } as any))
        .filter((v: any) => v.privacy !== 'private' || v.userId === myUid)
        .slice(0, TAG_VIDEOS);
      videos.forEach((v: any) => {
        if (v.thumbnail) Image.prefetch(v.thumbnail).catch(() => {});
      });
      return { name: t.name, uses: t.uses, videos };
    })
  );
  // jis hashtag ka koi video nahi => mat dikhao
  return rows.filter((r) => r.videos.length > 0);
};


/* ------------------------------------------------------------------ */
/*  SEARCH HELPERS (pure, outside component)                           */
/* ------------------------------------------------------------------ */

// "@love" / "#love" / " Love " -> "love"
const cleanTerm = (t: string) => t.trim().replace(/^[@#]+/, '').toLowerCase();

const buildHay = (v: any) =>
  [
    v.caption,
    Array.isArray(v.hashtags) ? v.hashtags.join(' ') : '',
    v.username,
    v.userName,
    v.songName,
    v.musicName,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

// Latest 200 videos ek baar fetch -> lowercase text pehle se ready.
// Concurrent calls ek hi request share karte hain.
const ensureVideoCache = (): Promise<void> => {
  if (videoCache && Date.now() - videoCache.ts < VIDEO_CACHE_TTL) {
    return Promise.resolve();
  }
  if (!videoCachePromise) {
    videoCachePromise = getDocs(
      query(collection(db, 'all_videos'), orderBy('createdAt', 'desc'), limit(100)) /* COST: 200 -> 100 */
    )
      .then((snap) => {
        const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        videoCache = { ts: Date.now(), items, hays: items.map(buildHay) };
      })
      .catch((e) => {
        __DEV__ && console.log('Video cache error:', e);
        // 10 sec baad dobara try karega
        videoCache = {
          ts: Date.now() - VIDEO_CACHE_TTL + 10000,
          items: videoCache?.items || [],
          hays: videoCache?.hays || [],
        };
      })
      .finally(() => {
        videoCachePromise = null;
      });
  }
  return videoCachePromise;
};

// SPEED FIX: net slow ho to Firestore getDocs kabhi-kabhi bahut der latakta tha -> search "leta hi rehta".
// Ab har query max 7 sec, phir jo mila wahi dikha do (spinner hamesha band hoga).
// aakhri search me kya galat hua (sab query fail -> "No accounts" ki jagah asli wajah dikhe)
let lastSearchErr = '';
const withTimeout = <T,>(p: Promise<T>, ms = 7000): Promise<T | null> =>
  new Promise((resolve) => {
    const t = setTimeout(() => { lastSearchErr = lastSearchErr || 'timeout (slow internet)'; resolve(null); }, ms);
    p.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e: any) => {
        clearTimeout(t);
        lastSearchErr = String(e?.code || e?.message || 'error');
        __DEV__ && console.log('SEARCH QUERY ERROR', e?.code, e?.message);
        resolve(null);
      }
    );
  });

const searchAccounts = async (term: string, raw = '') => {
  if (!term) return [];
  lastSearchErr = '';
  let serverErr = '';
  // PEHLE SERVER SE (tez + bharosemand). Server na mile tabhi phone se seedha Firestore.
  try {
    const r: any = await callApi('/search/users', { q: raw || term });
    if (r && Array.isArray(r.users)) {
      return r.users.map((u: any) => ({ ...u, level: levelCache.get(u.id) ?? u.level ?? 1 }));
    }
  } catch (e: any) {
    __DEV__ && console.log('SERVER SEARCH FAIL -> phone search', e?.message);
    serverErr = `server ${e?.status || ''} ${e?.message || ''}`.trim();
  }
  const cap = term.charAt(0).toUpperCase() + term.slice(1);

  // FIX: "ags" likhne par "ags_aman_bhai" nahi aata tha - "ags" se shuru hone wale bahut users the
  // (ags.xxx, ags1.. alphabet me "_" se pehle aate hain) aur sirf 15 aate the. Username ke liye 30.
  const mk = (field: string, value: string, n = /username/i.test(field) ? 30 : 12) =>
    withTimeout(
      getDocs(
        query(
          collection(db, 'users'),
          where(field, '>=', value),
          where(field, '<=', value + '\uf8ff'),
          limit(n)
        )
      )
    );

  const jobs: Promise<any>[] = [mk('username', term), mk('name', term), mk('name', cap)];
  // NAAM / USERNAME kaise bhi likho: chhote akshar wala naam (nameLower), har shabd bada
  // ("rohit patel" -> "Rohit Patel"), aur space ki jagah _ / bina space ("rohit patel" -> rohit_patel)
  jobs.push(mk('nameLower', term), mk('usernameLower', term, 15));
  const words = term.replace(/\s+/g, ' ').trim();
  if (words.includes(' ')) {
    const title = words.split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    jobs.push(mk('name', title), mk('username', words.replace(/ /g, '_')), mk('username', words.replace(/ /g, '')));
  }
  // ID SEARCH: profile ke ID card wala "TOPKING ID" (8 akshar) ya poora user ID
  const idRaw = raw.trim().replace(/^[@#]+/, '').replace(/^id[:\s]*/i, '');
  if (/^[a-z0-9]{6,12}$/i.test(idRaw)) {
    jobs.push(withTimeout(getDocs(query(collection(db, 'users'), where('shortId', '==', idRaw.toUpperCase()), limit(5)))));
    jobs.push(withTimeout(getDocs(query(collection(db, 'users'), where('topkingId', '==', idRaw), limit(2)))));
  }
  if (/^[A-Za-z0-9]{20,40}$/.test(idRaw)) {
    jobs.push(withTimeout(getDoc(doc(db, 'users', idRaw)).then((d: any) => ({ docs: d.exists() ? [d] : [] }))));
  }
  // user ne bade akshar me likha (jaise "Rahul_King") -> wo bhi dhundo
  const r = raw.trim().replace(/^[@#]+/, '');
  if (r && r !== term && r !== cap) jobs.push(mk('username', r), mk('name', r));
  const snaps = await Promise.all(jobs);
  // sab query fail hui (ek ka bhi jawab nahi) -> asli wajah upar bhejo
  if (snaps.every((x: any) => !x) && lastSearchErr) {
    throw Object.assign(new Error(serverErr ? `${serverErr} / phone ${lastSearchErr}` : lastSearchErr), { searchFailed: true });
  }

  const map = new Map<string, any>();
  snaps.forEach((snap: any) => {
    snap?.docs.forEach((d: any) => {
      if (!map.has(d.id)) map.set(d.id, { id: d.id, ...d.data() });
    });
  });

  // SPEED: level ka wallet read yahan nahi (pehle 20 wallets ka wait hota tha).
  // Cache me ho to turant, warna baad me fillLevels() bharta hai.
  const users = Array.from(map.values())
    .slice(0, 60)
    .map((u) => ({ ...u, level: levelCache.get(u.id) ?? u.level ?? 1 }));

  // exact / starts-with username pehle
  const idUp = idRaw.toUpperCase();
  users.sort((a: any, b: any) => {
    const ai = a.shortId === idUp || a.id === idRaw ? -1 : 0;
    const bi = b.shortId === idUp || b.id === idRaw ? -1 : 0;
    if (ai !== bi) return ai - bi;
    const au = String(a.username || '').toLowerCase();
    const bu = String(b.username || '').toLowerCase();
    const ae = au === term ? 0 : au.startsWith(term) ? 1 : 2;
    const be = bu === term ? 0 : bu.startsWith(term) ? 1 : 2;
    return ae - be;
  });

  return users;
};

// Results dikhne ke BAAD level (SVIP badge) peeche se aata hai
const fillLevels = async (users: any[]) => {
  // BUDGET: sirf upar ke 20 ka level (baaki ke wallet reads bekaar)
  const need = users.slice(0, 20).filter((u) => !levelCache.has(u.id));
  if (!need.length) return null;
  await Promise.all(
    need.map(async (u) => {
      try {
        const walletSnap: any = await withTimeout(getDoc(doc(db, 'wallets', u.id)), 6000);
        let level = 1;
        if (walletSnap && walletSnap.exists()) {
          const w: any = walletSnap.data();
          level = getLevelProgress(Number(w.totalSpent) || 0, Number(w.level) || 0).level || 1;
        }
        if (walletSnap) levelCache.set(u.id, level);
      } catch (e) {}
    })
  );
  return users.map((u) => ({ ...u, level: levelCache.get(u.id) ?? u.level ?? 1 }));
};

const searchVideos = async (term: string) => {
  if (!term) return [];

  const tagQuery = withTimeout(
    getDocs(
      query(
        collection(db, 'all_videos'),
        where('hashtags', 'array-contains', '#' + term),
        limit(40)
      )
    )
  );

  // cache aur hashtag query parallel chalte hain (dono max ~7 sec)
  await withTimeout(ensureVideoCache(), 7000);
  const tagSnap: any = await tagQuery;

  const myUid = auth.currentUser?.uid;
  const map = new Map<string, any>();

  tagSnap?.docs.forEach((d: any) => map.set(d.id, { id: d.id, ...d.data() }));

  const vc = videoCache;
  if (vc) {
    for (let i = 0; i < vc.items.length; i++) {
      if (vc.hays[i].includes(term)) map.set(vc.items[i].id, vc.items[i]);
    }
  }

  return Array.from(map.values())
    .filter((v: any) => v.privacy !== 'private' || v.userId === myUid)
    .sort((a: any, b: any) => (b.views || 0) - (a.views || 0));
};

const getFreshSearch = (term: string) => {
  const hit = searchCache.get(term);
  return hit && Date.now() - hit.ts < SEARCH_TTL ? hit : null;
};

/* ------------------------------------------------------------------ */
/*  MEMOIZED PIECES - sirf tab re-render jab unka data badle           */
/* ------------------------------------------------------------------ */

const LevelBadge = memo(function LevelBadge({
  level,
  iconSize,
  fontSize,
}: {
  level: number;
  iconSize: number;
  fontSize: number;
}) {
  const theme = getLevelTheme(level);
  return (
    <SharedLevelBadge level={level || 0} size={iconSize} style={{ marginLeft: 3 }} />
  );
});

const UserCard = memo(function UserCard({
  item,
  onPress,
}: {
  item: any;
  onPress: (id: string) => void;
}) {
  return (
    <TouchableOpacity
      style={styles.userCard}
      activeOpacity={0.8}
      onPress={() => onPress(item.id)}
    >
      <Image
        source={{ uri: item.profileImg || DEFAULT_AVATAR }}
        style={styles.userAvatar}
      />

      <View style={styles.userTextInfo}>
        <View style={ROW_CENTER}>
          <Text style={styles.userName}>@{item.username}</Text>

          <UserTick uid={item.id} verified={item.verified} verifiedColor={item.verifiedColor} faceVerified={item.faceVerified} size={16} whiteColor="#f8fbff" />

          {/* Lv 50+ -> sirf SVIP badge, usse kam -> level badge (profile jaisa) */}
          {svipForLevel(item.level) > 0 ? (
            <SvipTag level={item.level} height={17} style={{ marginLeft: 6 }} />
          ) : (
            <LevelBadge level={item.level} iconSize={12} fontSize={11} />
          )}
        </View>

        <Text style={styles.userSub}>{item.name || 'User'}</Text>
      </View>

      <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.2)" />
    </TouchableOpacity>
  );
});

const SearchVideoCard = memo(function SearchVideoCard({
  item,
  index,
  onPress,
}: {
  item: any;
  index: number;
  onPress: (id: string, index: number) => void;
}) {
  return (
    <TouchableOpacity
      style={styles.searchVideoCard}
      activeOpacity={0.85}
      onPress={() => onPress(item.id, index)}
    >
      <Image source={{ uri: item.thumbnail }} fallback={BLANK_THUMB} style={styles.searchVideoImage} />
      <View style={styles.searchVideoShade} />
      <View style={styles.searchVideoMeta}>
        <Ionicons name="eye" size={11} color="#fff" />
        <Text style={styles.searchVideoViews}>{item.views || 0}</Text>
      </View>
      {!!item.caption && (
        <Text style={styles.searchVideoCaption} numberOfLines={1}>
          {item.caption}
        </Text>
      )}
    </TouchableOpacity>
  );
});

const TopVideoCard = memo(function TopVideoCard({
  item,
  index,
  onPress,
}: {
  item: any;
  index: number;
  onPress: (id: string, index: number) => void;
}) {
  return (
    <TouchableOpacity
      style={styles.topVideoCard}
      activeOpacity={0.85}
      onPress={() => onPress(item.id, index)}
    >
      <Image source={{ uri: item.thumbnail }} fallback={BLANK_THUMB} style={styles.topVideoImage} />
      <View style={styles.viewBox}>
        <Ionicons name="eye" size={11} color="#fff" />
        <Text style={styles.viewText}>{item.views || 0}</Text>
      </View>
      {!!item.caption && (
        <View style={styles.tvCaption}>
          <Text style={styles.tvCaptionText} numberOfLines={1}>
            {item.caption}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
});

const AllVideosScreen = memo(function AllVideosScreen({
  onClose,
  onOpen,
}: {
  onClose: () => void;
  onOpen: (id: string, index: number, list: any[]) => void;
}) {
  const [items, setItems] = useState<any[]>(() =>
    allVideosCache?.items.length ? allVideosCache.items : homeCache.topVideos
  );
  const [loadingFirst, setLoadingFirst] = useState(!allVideosCache?.items.length);
  const [loadingMore, setLoadingMore] = useState(false);
  const itemsRef = useRef<any[]>(items);
  itemsRef.current = items;
  const aliveRef = useRef(true);
  const busyRef = useRef(false);

  useEffect(() => {
    aliveRef.current = true;
    (async () => {
      const stale = !!allVideosCache && Date.now() - allVideosCache.ts > ALL_TTL;
      await fetchAllVideosPage(stale);
      if (!aliveRef.current) return;
      if (allVideosCache) setItems(allVideosCache.items);
      setLoadingFirst(false);
    })();
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const onEnd = useCallback(async () => {
    if (busyRef.current || !allVideosCache || allVideosCache.done) return;
    busyRef.current = true;
    setLoadingMore(true);
    await fetchAllVideosPage();
    busyRef.current = false;
    if (!aliveRef.current) return;
    if (allVideosCache) setItems(allVideosCache.items);
    setLoadingMore(false);
  }, []);

  const press = useCallback(
    (id: string, index: number) => onOpen(id, index, itemsRef.current),
    [onOpen]
  );
  const renderItem = useCallback(
    ({ item, index }: any) => <SearchVideoCard item={item} index={index} onPress={press} />,
    [press]
  );

  return (
    <View style={styles.allOverlay}>
      <View style={styles.allHeader}>
        <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="chevron-back" size={26} color="#fff" />
        </TouchableOpacity>
        <Text style={styles.allTitle}>Top Videos</Text>
      </View>

      <FlatList
        data={items}
        keyExtractor={keyById}
        renderItem={renderItem}
        numColumns={3}
        columnWrapperStyle={VIDEOS_COLUMN}
        contentContainerStyle={VIDEOS_CONTENT}
        showsVerticalScrollIndicator={false}
        initialNumToRender={12}
        maxToRenderPerBatch={9}
        updateCellsBatchingPeriod={40}
        windowSize={5}
        removeClippedSubviews
        onEndReached={onEnd}
        onEndReachedThreshold={0.6}
        ListFooterComponent={
          loadingFirst || loadingMore ? (
            <ActivityIndicator color="#f1c40f" style={{ marginVertical: 16 }} />
          ) : null
        }
      />
    </View>
  );
});

const RANK_COLORS = ['#FFD700', '#E3E8EE', '#E39A55'];

// TopKing card: title + top 3 rows (rank, avatar, naam + tick, stars)
// Top 1 / 2 / 3 ke avatar par frame: ring + upar ribbon (NO.1/2/3) + crown + wings + sparkle
// Sab code se bana hai => koi image file nahi
const RANK_FRAMES = [
  { ring: '#FFC83D', glow: '#FFF1A8', crown: '#FFC400', ribbon: '#7B2FF7', ribbonBorder: '#C9A7FF', label: 'NO.1' },
  { ring: '#CFD8E3', glow: '#FFFFFF', crown: '#E6EDF5', ribbon: '#2E7CF6', ribbonBorder: '#A9CBFF', label: 'NO.2' },
  { ring: '#D98A4A', glow: '#F6C79B', crown: '#E39A55', ribbon: '#E4572E', ribbonBorder: '#FFB08F', label: 'NO.3' },
];
const AvatarFrame = memo(function AvatarFrame({ uri, rank }: { uri: string; rank: number }) {
  const f = RANK_FRAMES[rank];
  if (!f) return <Image source={{ uri }} style={styles.kingAvatarPlain} />;
  return (
    <View style={styles.frameWrap}>
      {/* avatar + double ring */}
      <View style={[styles.frameOuter, { borderColor: f.ring, shadowColor: f.ring }]}>
        <View style={[styles.frameInner, { borderColor: f.glow }]}>
          <Image source={{ uri }} style={styles.frameImg} />
        </View>
      </View>

      {/* wings (right side arcs) */}
      <View pointerEvents="none" style={[styles.wingArc, { borderTopColor: f.ring, borderRightColor: f.ring }]} />
      <View pointerEvents="none" style={[styles.wingArc2, { borderTopColor: f.glow, borderRightColor: f.glow }]} />

      {/* sparkles */}
      <MaterialCommunityIcons name="star-four-points" size={8} color={f.glow} style={styles.spark1} />
      <MaterialCommunityIcons name="star-four-points" size={6} color={f.glow} style={styles.spark2} />

      {/* crown (top-left, thoda tilted) */}
      <MaterialCommunityIcons name="crown" size={17} color={f.crown} style={styles.frameCrown} />

      {/* ribbon: NO.1 / NO.2 / NO.3 */}
      <View style={[styles.ribbon, { backgroundColor: f.ribbon, borderColor: f.ribbonBorder }]}>
        <Text style={[styles.ribbonText, { textShadowColor: f.ring }]}>{f.label}</Text>
      </View>
    </View>
  );
});

const RankCard = memo(function RankCard({
  title,
  icon,
  rows,
  onRowPress,
  onViewAll,
  valueIcon = 'star',
  valueSuffix = '',
}: {
  title: string;
  icon: string;
  rows: any[];
  onRowPress?: (id: string) => void;
  onViewAll?: () => void;
  valueIcon?: string;
  valueSuffix?: string;
}) {
  return (
    <View style={styles.kingCard}>
      <View style={styles.kingCardHead}>
        <View style={ROW_CENTER}>
          <RNImage source={TOPKING_LOGO} style={styles.kingLogoImg} resizeMode="contain" />
          <Text style={styles.kingCardTitle}>{title}</Text>
        </View>
        <TouchableOpacity onPress={onViewAll} disabled={!onViewAll}>
          <Text style={styles.kingViewAll}>View All &gt;</Text>
        </TouchableOpacity>
      </View>

      {rows.length === 0 && !homeCache.kingTried ? (
        // LOAD HO RAHA HAI: "No one yet" galat tha -> grey dhancha (YouTube jaisa)
        <View style={{ paddingVertical: 6 }}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', marginVertical: 6 }}>
              <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: '#2a2a2a' }} />
              <View style={{ marginLeft: 10, width: '55%', height: 10, borderRadius: 5, backgroundColor: '#2a2a2a' }} />
            </View>
          ))}
        </View>
      ) : rows.length === 0 ? (
        <Text style={styles.kingEmpty}>No one yet this month</Text>
      ) : (
        rows.map((r, i) => (
          <TouchableOpacity
            key={r.id}
            style={styles.kingRow}
            activeOpacity={onRowPress ? 0.7 : 1}
            onPress={() => onRowPress && onRowPress(r.id)}
          >
            <View style={styles.kingRankCol}>
              <MaterialCommunityIcons name="crown" size={12} color={RANK_COLORS[i]} />
              <Text style={[styles.kingRank, { color: RANK_COLORS[i] }]}>{i + 1}</Text>
            </View>
            <AvatarFrame uri={r.img || DEFAULT_AVATAR} rank={i} />
            <View style={{ flex: 1 }}>
              <View style={ROW_CENTER}>
                <Text style={styles.kingName} numberOfLines={1}>
                  {r.name}
                </Text>
                <UserTick uid={r.id} verified={r.verified} verifiedColor={r.verifiedColor} faceVerified={r.faceVerified} size={14} whiteColor="#f8fbff" />
              </View>
              <View style={ROW_CENTER}>
                <MaterialCommunityIcons name={valueIcon as any} size={16} color="#FFC107" />
                <Text style={styles.kingStars}>
                  {fmtStars(r.stars)}
                  {valueSuffix}
                </Text>
              </View>
            </View>
          </TouchableOpacity>
        ))
      )}
    </View>
  );
});

// Banner apni state khud sambhalta hai => har 3 sec par poora page re-render nahi hota
const BannerSlider = memo(function BannerSlider({ paused }: { paused?: boolean }) {
  // ADMIN BANNERS (bina update): Admin Panel -> Banners se jode hue, sabse aage
  const slides = useBannerSlides('explore'); // [{ key, src }] - purane 6 bhi isi me (admin hata sakta hai)
  const [active, setActive] = useState(0);
  const scrollRef = useRef<ScrollView>(null);
  const focused = useIsFocused(); // SMOOTH: doosre tab / page par ho to slide band

  useEffect(() => {
    if (paused || !focused || slides.length < 2) return; // search khula / tab chhupa / ek hi banner => timer band
    const timer = setTimeout(() => {
      const next = (active + 1) % slides.length;
      scrollRef.current?.scrollTo({ x: next * BANNER_W, animated: true });
      setActive(next);
    }, 3000);
    return () => clearTimeout(timer);
  }, [active, paused, focused, slides.length]);

  // admin ne banner kam kiye -> index range me rakho
  useEffect(() => {
    if (active >= slides.length && slides.length) { setActive(0); scrollRef.current?.scrollTo({ x: 0, animated: false }); }
  }, [slides.length, active]);

  const onScrollEnd = useCallback((e: any) => {
    setActive(Math.round(e.nativeEvent.contentOffset.x / BANNER_W));
  }, []);

  if (!slides.length) return null; // admin ne saare banner hata diye

  return (
    <View style={styles.pinkSliderBannerContainer}>
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        snapToInterval={BANNER_W}
        decelerationRate="fast"
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onScrollEnd}
        style={{ width: '100%', height: '100%' }}
      >
        {slides.map((it) => (
          <View key={it.key} style={styles.pinkSliderBanner}>
            <RNImage source={it.src} style={styles.bannerImageMainElement} resizeMode="cover" />
          </View>
        ))}
      </ScrollView>

      <View style={styles.sliderDotIndicatorRow}>
        {slides.map((_, i) => (
          <View
            key={i}
            style={[styles.sliderDotMesh, active === i && styles.activeDot]}
          />
        ))}
      </View>
    </View>
  );
});

/* ------------------------------------------------------------------ */
/*  HOME CONTENT - memo => search type karte waqt re-render nahi hota   */
/*  Hamesha mounted rehta hai (search me sirf hide) => wapas aate hi    */
/*  instant, banners / lists dobara build nahi hote                     */
/* ------------------------------------------------------------------ */

const HIDDEN_STYLE = { display: 'none' as const, height: 0 };
const HOME_WRAP = { flex: 1 };

const HomeContent = memo(function HomeContent({
  hidden,
  refreshControl,
  topVideos,
  trendingTags,
  kingStar,
  kingAgencies,
  kingFamilies,
  openUser,
  renderTopVideo,
  openTag,
  openTagVideo,
  openAllVideos,
}: any) {
  const router = useRouter();
  const goAgencyTop = useCallback(() => router.push('../AgencyTop' as any), [router]);
  const goTopKingStar = useCallback(() => router.push('../TopKingStar' as any), [router]);
  const goFamily = useCallback(() => router.push('../family' as any), [router]);
  const openFamily = useCallback(
    (id: string) => router.push({ pathname: '/familyDetail', params: { id } } as any),
    [router]
  );

  return (
    <View style={hidden ? HIDDEN_STYLE : HOME_WRAP}>
        <ScrollView
          style={SCROLL_STYLE}
          contentContainerStyle={SCROLL_CONTENT}
          showsVerticalScrollIndicator={false}
          alwaysBounceVertical
          refreshControl={refreshControl}
        >
          <BannerSlider paused={hidden} />

          {/* QUICK ACTIONS ROW: Family Ranking, Meetup, LIVE, Creator Verification, Agency */}
          <View style={styles.trophyWrap}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={TROPHY_CONTENT}
            >
              {TROPHY_ITEMS.map((t, i) => (
                <TouchableOpacity
                  key={t.key}
                  style={[styles.trophyBox, i < TROPHY_ITEMS.length - 1 && { marginRight: TROPHY_GAP }]}
                  activeOpacity={0.8}
                  onPress={() => router.push(t.route as any)}
                >
                  <View style={styles.trophyIconContainer}>
                    <QuickIcon k={t.key} />
                  </View>
                  <Text style={styles.trophyBoxLabelText} numberOfLines={2}>
                    {t.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>

          {/* TOP VIDEO */}
          <View style={styles.topVideoBox}>
          <View style={[styles.sectionHead, TV_HEAD]}>
            <View style={styles.sectionHeadingWrapper}>
              <MaterialCommunityIcons name="emoticon-happy" size={20} color="#FFD700" style={{ marginRight: 6 }} />
              <Text style={styles.sectionTitle}>Top Video</Text>
            </View>
            <TouchableOpacity
              onPress={openAllVideos}
              activeOpacity={0.7}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Text style={styles.viewsText}>
                All View{' '}
                <Ionicons name="chevron-forward" size={13} color="#f1c40f" />
              </Text>
            </TouchableOpacity>
          </View>

          {/* sirf 3 card => FlatList ki zarurat nahi, seedha row (fast) */}
          <View style={TOPVIDEO_ROW}>
            {topVideos.length > 0
              ? topVideos.slice(0, TOP_PREVIEW).map((item: any, index: number) => (
                  <React.Fragment key={item.id}>{renderTopVideo({ item, index })}</React.Fragment>
                ))
              : [0, 1, 2].map((i) => <View key={i} style={styles.topVideoCard} />)}
          </View>

          </View>

          {/* TOPKING STAR */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.kingScroll}
          >
            <RankCard
              title="TopKing Star"
              icon="logo"
              rows={kingStar}
              onRowPress={openUser}
              onViewAll={goTopKingStar}
            />
            <RankCard
              title="Top Agency"
              icon="logo"
              rows={kingAgencies}
              onViewAll={goAgencyTop}
            />
            <RankCard
              title="Top Family"
              icon="logo"
              rows={kingFamilies}
              valueIcon="fire"
              onRowPress={openFamily}
              onViewAll={goFamily}
            />
          </ScrollView>

          {/* TRENDING HASHTAGS: sabse zyada use hue # + unke top 3 video */}
          {trendingTags.length > 0 && (
            <View>
              <View style={styles.sectionHead}>
                <View style={styles.sectionHeadingWrapper}>
                  <MaterialCommunityIcons
                    name="pound"
                    size={18}
                    color="#f1c40f"
                    style={{ marginRight: 4 }}
                  />
                  <Text style={styles.sectionTitle}>Trending Hashtags</Text>
                </View>
              </View>

              {trendingTags.map((tag: any, ti: number) => (
                <View key={tag.name} style={styles.topVideoBox}>
                  <TouchableOpacity
                    style={[styles.sectionHead, TV_HEAD]}
                    activeOpacity={0.7}
                    onPress={() => openTag(tag.name)}
                  >
                    <View style={styles.sectionHeadingWrapper}>
                      <Text style={styles.tagRank}>{ti + 1}</Text>
                      <Text style={styles.tagName} numberOfLines={1}>
                        #{tag.name}
                      </Text>
                    </View>
                    <Text style={styles.viewsText}>
                      {formatCount(tag.uses)} uses{' '}
                      <Ionicons name="chevron-forward" size={13} color="#f1c40f" />
                    </Text>
                  </TouchableOpacity>

                  <View style={TOPVIDEO_ROW}>
                    {tag.videos.map((item: any, index: number) => (
                      <TopVideoCard
                        key={item.id}
                        item={item}
                        index={index}
                        onPress={(id: string, i: number) => openTagVideo(id, i, tag.videos)}
                      />
                    ))}
                  </View>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
    </View>
  );
});


/* ------------------------------------------------------------------ */
/*  SCREEN                                                             */
/* ------------------------------------------------------------------ */

export default function ExplorePage() {
  const router = useRouter();
  const pathname = usePathname();

  const [searchQuery, setSearchQuery] = useState('');
  const { blocked: blockedIds } = useBlockedIds();
  const [rawSearchResults, setSearchResults] = useState<any[]>([]);
  const [rawVideoResults, setVideoResults] = useState<any[]>([]);
  // BLOCK: search me blocked users / unke videos nahi dikhenge
  const searchResults = useMemo(() => rawSearchResults.filter((u: any) => !blockedIds.has(u.id)), [rawSearchResults, blockedIds]);
  const videoResults = useMemo(() => rawVideoResults.filter((v: any) => !blockedIds.has(v.userId)), [rawVideoResults, blockedIds]);
  const [loading, setLoading] = useState(false);
  const [searchErr, setSearchErr] = useState(''); // search fail hua to wajah (No accounts ki jagah)
  const [activeTab, setActiveTab] = useState<'accounts' | 'videos'>('accounts');

  // cache se start => screen khulte hi data dikhta hai (blank/spinner nahi)
  const [profileImg, setProfileImg] = useState(homeCache.profileImg);
  const [trendingTags, setTrendingTags] = useState<any[]>(homeCache.trendingTags);
  const [topVideos, setTopVideos] = useState<any[]>(homeCache.topVideos.slice(0, TOP_PREVIEW));
  const [refreshing, setRefreshing] = useState(false);
  const [showAll, setShowAll] = useState(false);

  // TopKing Star: creators / spenders / agencies (is mahine ke top 3)
  const [kingStar, setKingStar] = useState<any[]>(
    homeCache.kingMonth === getMonthKey() ? homeCache.kingStar : []
  );
  const [kingAgencies, setKingAgencies] = useState<any[]>(homeCache.kingAgencies);
  const [kingFamilies, setKingFamilies] = useState<any[]>(homeCache.kingFamilies);

  // tab bar poori screen width ka hai - pehle frame se hi sahi width
  const [tabBarWidth, setTabBarWidth] = useState(width);

  const tabAnim = useRef(new Animated.Value(0)).current; // 0 = accounts, 1 = videos
  const resultsFade = useRef(new Animated.Value(0)).current;
  const searchReqId = useRef(0);
  const searchDebounceRef = useRef<any>(null);
  // Uncontrolled TextInput: har akshar par JS se value wapas nahi bhejte -> typing kabhi atakti / chhoot-ti nahi
  const searchInputRef = useRef<TextInput>(null);

  // latest lists ko press handlers me bina re-create kiye use karne ke liye
  const videoResultsRef = useRef<any[]>([]);
  const topVideosRef = useRef<any[]>([]);
  videoResultsRef.current = videoResults;
  topVideosRef.current = topVideos;

  const hasQuery = searchQuery.length > 0;

  /* ---------------- DATA LOADERS ---------------- */

  const getCurrentUserProfile = async () => {
    try {
      const user = auth.currentUser;
      if (!user) return;
      const userSnap = await getDoc(doc(db, 'users', user.uid));
      if (userSnap.exists()) {
        const img = userSnap.data().profileImg || '';
        homeCache.profileImg = img;
        setProfileImg(img);
      }
    } catch (error) {
      __DEV__ && console.log(error);
    }
  };

  // Firestore me hi orderBy + limit => sirf jitna dikhana hai utna hi download
  const loadTopVideos = async () => {
    try {
      const snap = await getDocs(
        query(collection(db, 'all_videos'), orderBy('views', 'desc'), limit(TOP_PREVIEW))
      );
      const arr = snap.docs.map((d) => ({ id: d.id, ...d.data() } as any));
      arr.forEach((v: any) => {
        if (v.thumbnail) Image.prefetch(v.thumbnail).catch(() => {});
      });
      homeCache.topVideos = arr;
      setTopVideos(arr);
    } catch (e) {
      __DEV__ && console.log(e);
    }
  };

  // Sabse zyada use hue hashtags + har ek ke top 3 video
  // Fail hone par purana (cached) data hata ke khali nahi karte
  const loadTags = async () => {
    try {
      const rows = await loadTrendingTags();
      homeCache.trendingTags = rows;
      setTrendingTags(rows);
    } catch (e) {
      __DEV__ && console.log('Trending tags error:', e);
    }
  };

  // Har section apni baari par khud dikhta hai => sabse slow wale ka intezaar nahi
  // Fail hone par purana (cached) data hata ke khali nahi karte
  const loadTopKing = (force = false) => {
    const monthKey = getMonthKey();
    return Promise.all([
      loadMonthTop3('receivedStars', force)
        .then((rows) => {
          homeCache.kingStar = rows;
          homeCache.kingMonth = monthKey;
          homeCache.kingTried = true;
          setKingStar(rows);
        })
        .catch(() => { homeCache.kingTried = true; setKingStar((p) => p.slice()); }),
      loadTopAgencies()
        .then((rows) => {
          homeCache.kingAgencies = rows;
          homeCache.kingTried = true;
          setKingAgencies(rows);
        })
        .catch(() => {}),
      loadTopFamilies()
        .then((rows) => {
          homeCache.kingFamilies = rows;
          homeCache.kingTried = true;
          setKingFamilies(rows);
        })
        .catch(() => {}),
    ]);
  };

  // Mount: pehle disk cache se turant dikhao (app restart ke baad bhi),
  // phir sirf tab fetch karo jab data purana ho
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!homeCache.ts) {
        const saved = await homeDiskPromise;
        if (saved && alive && !homeCache.ts) {
          Object.assign(homeCache, saved);
          const m = getMonthKey();
          setProfileImg(saved.profileImg || '');
          setTopVideos((saved.topVideos || []).slice(0, TOP_PREVIEW));
          setTrendingTags(saved.trendingTags || []);
          if (saved.kingMonth === m) setKingStar(saved.kingStar || []);
          setKingAgencies(saved.kingAgencies || []);
          setKingFamilies(saved.kingFamilies || []);
        }
      }

      const fresh =
        Date.now() - homeCache.ts < HOME_TTL &&
        homeCache.topVideos.length > 0;
      if (fresh || !alive) return;

      await Promise.all([
        loadTopVideos(),
        loadTags(),
        loadTopKing(),
      ]);
      homeCache.ts = Date.now();
      saveHomeToDisk();
      // All View pehle se tayyar => click par instant khulta hai
      fetchAllVideosPage();
    })();
    return () => {
      alive = false;
    };
  }, []);

  const onRefresh = useCallback(async () => {
    try {
      setRefreshing(true);
      videoCache = null; // search cache bhi naya
      allVideosCache = null;
      searchCache.clear();
      userDocCache.clear();
      await Promise.all([
        loadTopVideos(),
        loadTags(),
        loadTopKing(true),
      ]);
      homeCache.ts = Date.now();
      saveHomeToDisk();
    } catch (e) {
      __DEV__ && console.log(e);
    } finally {
      setRefreshing(false);
    }
  }, []);

  /* ---------------- SEARCH ---------------- */

  const clearSearch = useCallback(() => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchReqId.current++;
    Keyboard.dismiss();
    searchInputRef.current?.clear();
    setSearchQuery('');
    setLoading(false);
    setSearchResults([]);
    setVideoResults([]);
    setActiveTab('accounts');
    tabAnim.setValue(0);
  }, [tabAnim]);

  const runSearch = useCallback(async (text: string) => {
    const term = cleanTerm(text);
    const reqId = ++searchReqId.current;

    if (!term) {
      setSearchResults([]);
      setVideoResults([]);
      setLoading(false);
      return;
    }

    // same term dobara (backspace etc.) => instant, Firestore ko haath nahi
    const hit = getFreshSearch(term);
    if (hit) {
      setSearchResults(hit.users);
      setVideoResults(hit.vids);
      setLoading(false);
      return;
    }

    // SPEED: accounts aate hi dikha do (videos ka wait nahi). Videos alag se aate hain.
    let users: any[] = [];
    let vids: any[] = [];
    const vidsP = searchVideos(term)
      .then((v) => {
        vids = v;
        if (reqId === searchReqId.current) setVideoResults(v);
      })
      .catch(() => {});
    try {
      users = await searchAccounts(term, text);
      if (reqId !== searchReqId.current) return; // purana result ignore
      setSearchErr('');
      setSearchResults(users);
    } catch (error: any) {
      __DEV__ && console.log('Search Error:', error);
      if (reqId === searchReqId.current) {
        setSearchResults([]);
        setSearchErr(String(error?.message || 'error'));
      }
    } finally {
      if (reqId === searchReqId.current) setLoading(false);
    }

    fillLevels(users).then((lv) => {
      if (lv) users = lv;
      if (lv && reqId === searchReqId.current) setSearchResults(lv);
    }).catch(() => {});

    await vidsP;
    if (users.length || vids.length) {
      searchCache.set(term, { ts: Date.now(), users, vids });
      if (searchCache.size > 30) {
        searchCache.delete(searchCache.keys().next().value as string);
      }
    }
  }, []);

  const handleSearch = useCallback(
    (text: string) => {
      // sirf 'khali / bhara' badle tab re-render (har akshar par poori screen re-render nahi)
      setSearchQuery(text.length ? 'q' : '');

      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);

      if (text.trim().length === 0) {
        searchReqId.current++;
        setLoading(false);
        setSearchResults([]);
        setVideoResults([]);
        return;
      }

      setLoading(true);

      // cached term => bina wait ke, nahi to 300ms debounce
      const delay = getFreshSearch(cleanTerm(text)) ? 0 : 250;
      searchDebounceRef.current = setTimeout(() => runSearch(text), delay);
    },
    [runSearch]
  );

  // Search box par focus aate hi videos ka cache background me load
  const onSearchFocus = useCallback(() => {
    ensureVideoCache();
  }, []);

  /* ---------------- TABS / ANIMATION ---------------- */

  const switchTab = useCallback(
    (tab: 'accounts' | 'videos') => {
      setActiveTab(tab);
      Animated.timing(tabAnim, {
        toValue: tab === 'accounts' ? 0 : 1,
        duration: 250,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    },
    [tabAnim]
  );

  const indicatorX = useMemo(
    () =>
      tabAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [0, tabBarWidth / 2],
      }),
    [tabAnim, tabBarWidth]
  );

  const pagesX = useMemo(
    () =>
      tabAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [0, -tabBarWidth],
      }),
    [tabAnim, tabBarWidth]
  );

  const onTabBarLayout = useCallback((e: any) => {
    setTabBarWidth(e.nativeEvent.layout.width);
  }, []);

  // Search result area fade-in
  useEffect(() => {
    Animated.timing(resultsFade, {
      toValue: hasQuery ? 1 : 0,
      duration: 150,
      useNativeDriver: true,
    }).start();
  }, [hasQuery, resultsFade]);

  /* ---------------- BACK BUTTON ---------------- */

  // hasQuery boolean par depend => har keystroke par re-subscribe nahi hota
  useEffect(() => {
    const handleBackButton = () => {
      if (showAll) {
        setShowAll(false);
        return true;
      }
      if (hasQuery) {
        clearSearch();
        return true;
      }
      try {
        if (router.canGoBack()) router.back();
        else router.replace('/');
      } catch (error) {
        __DEV__ && console.log('Navigation Error: ', error);
        router.replace('/');
      }
      return true;
    };

    const sub = scopedBackHandler('/explore', 'hardwareBackPress', handleBackButton);
    return () => sub.remove();
  }, [router, hasQuery, showAll, clearSearch]);

  useEffect(() => {
    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    };
  }, []);

  /* ---------------- STABLE PRESS HANDLERS + RENDERERS ---------------- */

  const openUser = useCallback(
    (id: string) => router.push({ pathname: '/userProfile', params: { userId: id } }),
    [router]
  );

  const openSearchVideo = useCallback(
    (id: string, index: number) =>
      router.push({
        pathname: '/allvideo',
        params: {
          videoId: id,
          videos: JSON.stringify(videoResultsRef.current),
          index,
          from: 'explore',
        },
      }),
    [router]
  );

  const openTopVideo = useCallback(
    (id: string, index: number) =>
      router.push({
        pathname: '/allvideo',
        params: {
          videoId: id,
          videos: JSON.stringify(topVideosRef.current),
          index,
          from: 'explore',
        },
      }),
    [router]
  );

  const openAllVideos = useCallback(() => setShowAll(true), []);
  const closeAllVideos = useCallback(() => setShowAll(false), []);
  const openAllVideoItem = useCallback(
    (id: string, index: number, list: any[]) => {
      // poori list route params me bhejna bhaari hai => sirf aas-paas ke 30
      const start = Math.max(0, index - 5);
      router.push({
        pathname: '/allvideo',
        params: {
          videoId: id,
          videos: JSON.stringify(list.slice(start, start + 30)),
          index: index - start,
          from: 'explore',
        },
      });
    },
    [router]
  );

  const renderUser = useCallback(
    ({ item }: any) => <UserCard item={item} onPress={openUser} />,
    [openUser]
  );
  const renderSearchVideo = useCallback(
    ({ item, index }: any) => (
      <SearchVideoCard item={item} index={index} onPress={openSearchVideo} />
    ),
    [openSearchVideo]
  );
  const renderTopVideo = useCallback(
    ({ item, index }: any) => (
      <TopVideoCard item={item} index={index} onPress={openTopVideo} />
    ),
    [openTopVideo]
  );
  // Hashtag par tap => search me us # ke saare video khul jaate hain
  const openTag = useCallback(
    (name: string) => {
      handleSearch('#' + name);
      switchTab('videos');
    },
    [handleSearch, switchTab]
  );

  const openTagVideo = useCallback(
    (id: string, index: number, list: any[]) =>
      router.push({
        pathname: '/allvideo',
        params: {
          videoId: id,
          videos: JSON.stringify(list),
          index,
          from: 'explore',
        },
      }),
    [router]
  );

  const refreshControl = useMemo(
    () => (
      <RefreshControl
        refreshing={refreshing}
        onRefresh={onRefresh}
        tintColor="#FFD700"
        colors={['#FFD700']}
      />
    ),
    [refreshing, onRefresh]
  );

  /* ---------------- RENDER ---------------- */

  return (
    <SafeAreaView style={styles.container}>
      {/* SEARCH HEADER */}
      <View style={styles.header}>
        {/* Profile Image Left Side */}
        <TouchableOpacity
          style={styles.profileButton}
          onPress={() => router.push('/profile')}
        >
          {/* SIMPLE: neeche menu jaisa profile icon (pehle apni DP aati thi -> uske liye Firestore read + photo load) */}
          <View style={styles.profileHeaderIcon}>
            <Ionicons name="person-outline" size={24} color="#fff" />
          </View>
        </TouchableOpacity>

        {/* Search Box */}
        <View style={styles.searchBarWrapper}>
          <Ionicons
            name="search-outline"
            size={22}
            color="rgba(255,255,255,0.55)"
            style={styles.searchIconFrame}
          />

          <TextInput
            style={styles.searchInput}
            placeholder="Search"
            placeholderTextColor="rgba(255,255,255,0.4)"
            ref={searchInputRef}
            onChangeText={handleSearch}
            onFocus={onSearchFocus}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
          />

          {loading && (
            <ActivityIndicator size="small" color="#f1c40f" style={{ marginRight: 10 }} />
          )}
        </View>
      </View>

      {/* HOME CONTENT (hamesha mounted => search band karne par dobara build nahi hota) */}
      <HomeContent
        hidden={hasQuery}
        refreshControl={refreshControl}
        topVideos={topVideos}
        trendingTags={trendingTags}
        kingStar={kingStar}
        kingAgencies={kingAgencies}
        kingFamilies={kingFamilies}
        openUser={openUser}
        renderTopVideo={renderTopVideo}
        openTag={openTag}
        openTagVideo={openTagVideo}
        openAllVideos={openAllVideos}
      />

      {/* SEARCH RESULTS: Accounts | Videos tabs */}
      {hasQuery && (
        <Animated.View style={[RESULTS_WRAP, { opacity: resultsFade }]}>
          {/* TAB BAR */}
          <View style={styles.tabBar} onLayout={onTabBarLayout}>
            <TouchableOpacity
              style={styles.tabBtn}
              activeOpacity={0.7}
              onPress={() => switchTab('accounts')}
            >
              <Ionicons
                name="person-outline"
                size={15}
                color={activeTab === 'accounts' ? '#FFD700' : 'rgba(255,255,255,0.45)'}
              />
              <Text
                style={[styles.tabText, activeTab === 'accounts' && styles.tabTextActive]}
              >
                Accounts{searchResults.length > 0 ? ` (${searchResults.length})` : ''}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.tabBtn}
              activeOpacity={0.7}
              onPress={() => switchTab('videos')}
            >
              <Ionicons
                name="play-circle-outline"
                size={16}
                color={activeTab === 'videos' ? '#FFD700' : 'rgba(255,255,255,0.45)'}
              />
              <Text
                style={[styles.tabText, activeTab === 'videos' && styles.tabTextActive]}
              >
                Videos{videoResults.length > 0 ? ` (${videoResults.length})` : ''}
              </Text>
            </TouchableOpacity>

            {/* sliding underline */}
            <Animated.View
              style={[
                styles.tabIndicator,
                { width: tabBarWidth / 2, transform: [{ translateX: indicatorX }] },
              ]}
            />
          </View>

          {/* PAGES (slide left/right) */}
          <View style={{ flex: 1, overflow: 'hidden' }}>
            <Animated.View
              style={{
                flex: 1,
                flexDirection: 'row',
                width: tabBarWidth * 2,
                transform: [{ translateX: pagesX }],
              }}
            >
              {/* ACCOUNTS PAGE */}
              <View style={{ width: tabBarWidth }}>
                <FlatList
                  data={searchResults}
                  keyExtractor={keyById}
                  renderItem={renderUser}
                  keyboardShouldPersistTaps="handled"
                  keyboardDismissMode="on-drag"
                  contentContainerStyle={ACCOUNTS_CONTENT}
                  initialNumToRender={10}
                  maxToRenderPerBatch={10}
                  windowSize={7}
                  removeClippedSubviews={false}
                  ListEmptyComponent={
                    !loading ? (
                      <Text style={styles.emptyText}>
                        {searchErr ? `Search failed (${searchErr}). Check internet and try again.` : 'No accounts found'}
                      </Text>
                    ) : null
                  }
                />
              </View>

              {/* VIDEOS PAGE */}
              <View style={{ width: tabBarWidth }}>
                <FlatList
                  data={videoResults}
                  keyExtractor={keyById}
                  renderItem={renderSearchVideo}
                  numColumns={3}
                  keyboardShouldPersistTaps="handled"
                  keyboardDismissMode="on-drag"
                  columnWrapperStyle={VIDEOS_COLUMN}
                  contentContainerStyle={VIDEOS_CONTENT}
                  initialNumToRender={12}
                  maxToRenderPerBatch={9}
                  windowSize={5}
                  removeClippedSubviews={false}
                  ListEmptyComponent={
                    !loading ? <Text style={styles.emptyText}>No videos found</Text> : null
                  }
                />
              </View>
            </Animated.View>
          </View>
        </Animated.View>
      )}

      {/* ALL VIDEOS (All View click par) */}
      {showAll && <AllVideosScreen onClose={closeAllVideos} onOpen={openAllVideoItem} />}

      {/* BOTTOM NAVBAR */}
      <AppBottomNav />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  header: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: 'center',
    backgroundColor: '#000',
    marginTop: Platform.OS === 'ios' ? 45 : 30,
  },
  
  // CHANGED: SEARCH BOX WRAPPER ME GOLDEN MESH PARAT (BORDER OVERLAY) CHADHA DIYA HAI
  searchBarWrapper: {
    flex: 1,
    height: 44,
    backgroundColor: '#1a1a1d',
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  
  searchIconFrame: { marginRight: 8 },
  searchInput: {
    flex: 1,
    height: '100%',
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600'
  },
  tabBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
    backgroundColor: '#08080a',
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    gap: 6,
  },
  tabText: { color: 'rgba(255,255,255,0.45)', fontSize: 13, fontWeight: '700' },
  tabTextActive: { color: '#FFD700' },
  tabIndicator: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: '#FFD700',
  },
  searchVideoCard: {
    flex: 1 / 3,
    aspectRatio: 0.62,
    maxWidth: '33%',
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#111',
  },
  searchVideoImage: { width: '100%', height: '100%' },
  searchVideoShade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 46,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  searchVideoMeta: {
    position: 'absolute',
    left: 6,
    bottom: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  searchVideoViews: { color: '#fff', fontSize: 11, fontWeight: 'bold' },
  searchVideoCaption: {
    position: 'absolute',
    left: 6,
    right: 6,
    bottom: 5,
    color: 'rgba(255,255,255,0.85)',
    fontSize: 10,
  },
  userCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    backgroundColor: '#11121a',
    borderRadius: 16,
    marginBottom: 10,
    marginHorizontal: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.02)'
  },
  userAvatar: { width: 44, height: 44, borderRadius: 22, marginRight: 14, backgroundColor: '#1a1b24' },
  userTextInfo: { flex: 1 },
  userName: { color: '#ffffff', fontSize: 14, fontWeight: '700', letterSpacing: 0.1 },
  userSub: { color: 'rgba(255,255,255,0.4)', fontSize: 11, marginTop: 2, fontWeight: '500' },
  emptyText: { color: 'rgba(255,255,255,0.3)', textAlign: 'center', marginTop: 30, fontSize: 13, fontWeight: '500' },
  
  // SLIDER CONTAINMENT
  pinkSliderBannerContainer: {
    width: width - 32,
    height: 160, 
    alignSelf: 'center',
    marginTop: 16,
    position: 'relative',
    backgroundColor: '#11121a',
    borderRadius: 12,
    overflow: 'hidden'
  },
  pinkSliderBanner: { 
    width: width - 32, 
    height: '100%', 
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden', 
  },
  bannerImageMainElement: {
    width: '100%',
    height: '100%',
    alignSelf: 'center'
  },
  sliderDotIndicatorRow: { flexDirection: 'row', alignItems: 'center', position: 'absolute', bottom: 12, alignSelf: 'center', zIndex: 10, backgroundColor: 'rgba(0, 0, 0, 0.5)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 }, 
  sliderDotMesh: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.4)', marginHorizontal: 4 },
  activeDot: { width: 12, backgroundColor: '#ebd500', borderRadius: 3 },
  
  trophyRow: { paddingVertical: 10 },

  // QUICK ACTIONS ROW (screenshot jaisa)
  trophyWrap: {
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 6,
  },
  trophyBox: {
    width: TROPHY_CARD_W,
    height: 96,
    backgroundColor: '#1c1c1f',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },

profileButton: {
  marginRight: 10,
},

profileHeaderIcon: {
  width: 42,
  height: 42,
  borderRadius: 21,
  alignItems: 'center',
  justifyContent: 'center',
  backgroundColor: 'rgba(255,255,255,0.08)',
},

profileHeaderImage: {
  width: 42,
  height: 42,
  borderRadius: 21,
  borderWidth: 2,
  borderColor: '#f1c40f',
},

  
  trophyIconContainer: {
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 6,
  },
  trophyBoxLabelText: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: 10.5,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 14,
  },

  forYouTitle: { color: '#fff', fontWeight: '800', fontSize: 15 },
  moreText: { color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: '600' },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 4 },
  sectionHeadingWrapper: { flexDirection: 'row', alignItems: 'center' },
  sectionTitle: { color: '#ffffff', fontWeight: '900', fontSize: 15, letterSpacing: 0.2 },
  viewsText: { color: '#f1c40f', fontSize: 12, fontWeight: '700', flexDirection: 'row', alignItems: 'center' },
  
  rankRow: { flexDirection: 'row', paddingHorizontal: 12, marginTop: 12 },
  rankCard: { flex: 1, backgroundColor: '#11121a', marginHorizontal: 4, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.03)' },
  rankTitle: { color: '#f1c40f', fontWeight: '800', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.04)', paddingBottom: 6, marginBottom: 10 },
  rankCardRowLine: { flexDirection: 'row', alignItems: 'center' },
  rankNumberBadge: { width: 18, height: 18, borderRadius: 9, backgroundColor: 'rgba(241,200,15,0.1)', justifyContent: 'center', alignItems: 'center', marginRight: 8 },
  rankNumberText: { color: '#f1c40f', fontSize: 10, fontWeight: '900' },
  rankUserText: { color: 'rgba(255,255,255,0.7)', fontSize: 12, fontWeight: '600', flex: 1 },
  
  bottomSection: {
    position: 'absolute',
    bottom: 0,
    width: '100%',
    backgroundColor: '#000',
    paddingTop: 0,
  },
  bottomNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    height: 56,
  },
  navItem: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  plusBtn: {
    width: 48,
    height: 34,
    borderRadius: 14,
    backgroundColor: '#FFD400',
    justifyContent: 'center',
    alignItems: 'center',
  },
  plusText: { fontSize: 28, fontWeight: 'bold', color: '#000', marginTop: -4 },


verifiedBadge: {
  marginLeft: 6,
  justifyContent: "center",
  alignItems: "center",
},

levelBadge: {
  marginLeft: 6,
  flexDirection: "row",
  alignItems: "center",
  borderWidth: 1,
  paddingHorizontal: 8,
  paddingVertical: 3,
  borderRadius: 20,
},

topVideoCard:{
width:TV_CARD_W,
height:TV_CARD_H,
marginRight:TV_GAP,
borderRadius:10,
overflow:"hidden",
backgroundColor:"#111",
},

topVideoBox:{
marginHorizontal:16,
marginTop:6,
marginBottom:6,
backgroundColor:"#17171a",
borderRadius:16,
borderWidth:1,
borderColor:"rgba(255,255,255,0.06)",
padding:TV_PAD,
overflow:"hidden",
},

tvCaption:{
position:"absolute",
left:6,
right:6,
bottom:6,
backgroundColor:"rgba(0,0,0,0.55)",
borderRadius:6,
paddingVertical:4,
paddingHorizontal:6,
},

tvCaptionText:{
color:"#fff",
fontSize:10,
fontWeight:"bold",
textAlign:"center",
},

topVideoImage:{
width:"100%",
height:"100%",
},

viewBox:{
position:"absolute",
top:8,
left:8,
flexDirection:"row",
alignItems:"center",
backgroundColor:"rgba(0,0,0,0.45)",
paddingHorizontal:6,
paddingVertical:2,
borderRadius:10,
},

viewText:{
color:"#fff",
fontSize:11,
marginLeft:3,
fontWeight:"bold",
},




tagRank: { color: '#000', backgroundColor: '#FFD700', width: 20, height: 20, borderRadius: 10, textAlign: 'center', lineHeight: 20, fontSize: 11, fontWeight: '900', overflow: 'hidden', marginRight: 8 },
tagName: { color: '#fff', fontWeight: '900', fontSize: 15, flexShrink: 1 },

kingLogo: {
  width: 24,
  height: 24,
  borderRadius: 12,
  backgroundColor: '#FFD700',
  justifyContent: 'center',
  alignItems: 'center',
  marginRight: 6,
},
kingScroll: { paddingHorizontal: 14, paddingTop: 8 },
kingCard: {
  width: width * 0.7,
  backgroundColor: '#161619',
  borderRadius: 16,
  borderWidth: 1,
  borderColor: 'rgba(255,255,255,0.06)',
  padding: 14,
  marginRight: 10,
},
kingCardHead: {
  flexDirection: 'row',
  justifyContent: 'space-between',
  alignItems: 'center',
  marginBottom: 10,
},
kingCardTitle: { color: '#fff', fontWeight: '800', fontSize: 15, marginLeft: 8 },
kingLogoImg: { width: 26, height: 26 },
kingLogoTK: { width: 22, height: 22, borderRadius: 5, backgroundColor: '#FFD700', alignItems: 'center', justifyContent: 'center' },
kingLogoTKText: { color: '#000', fontSize: 10, fontWeight: '900' },
kingViewAll: { color: 'rgba(255,255,255,0.55)', fontSize: 12, fontWeight: '600' },
kingRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
kingRankCol: { width: 22, alignItems: 'center', justifyContent: 'center', marginRight: 2 },
kingRank: { fontWeight: '900', fontSize: 18, fontStyle: 'italic', marginTop: -2 },
kingAvatarPlain: { width: 38, height: 38, borderRadius: 19, marginRight: 10, backgroundColor: '#222' },
frameWrap: { width: 62, height: 62, marginRight: 8, alignItems: 'center', justifyContent: 'flex-end' },
frameOuter: { width: 48, height: 48, borderRadius: 24, borderWidth: 2.5, padding: 1.5, shadowOpacity: 0.85, shadowRadius: 6, shadowOffset: { width: 0, height: 0 }, elevation: 6, backgroundColor: '#000' },
frameInner: { flex: 1, borderRadius: 22, borderWidth: 1, overflow: 'hidden' },
frameImg: { width: '100%', height: '100%', backgroundColor: '#222' },
frameCrown: { position: 'absolute', top: -1, left: 1, zIndex: 4, transform: [{ rotate: '-22deg' }] },
ribbon: { position: 'absolute', top: 3, alignSelf: 'center', height: 16, minWidth: 34, paddingHorizontal: 6, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center', zIndex: 3 },
ribbonText: { color: '#fff', fontSize: 10, fontWeight: '900', fontStyle: 'italic', letterSpacing: 0.3, textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 3, includeFontPadding: false },
wingArc: { position: 'absolute', top: 5, right: 0, width: 22, height: 22, borderRadius: 11, borderWidth: 2.5, borderColor: 'transparent', transform: [{ rotate: '-8deg' }], zIndex: 1 },
wingArc2: { position: 'absolute', top: 8, right: 3, width: 15, height: 15, borderRadius: 8, borderWidth: 2, borderColor: 'transparent', transform: [{ rotate: '-8deg' }], zIndex: 1, opacity: 0.9 },
spark1: { position: 'absolute', top: 0, right: 8, zIndex: 4 },
spark2: { position: 'absolute', top: 14, right: -2, zIndex: 4 },
kingAvatar: { width: 36, height: 36, borderRadius: 18, marginRight: 10, backgroundColor: '#222' },
kingName: { color: '#fff', fontWeight: '900', fontSize: 15, flexShrink: 1 },
kingStars: { color: '#fff', fontWeight: '700', fontSize: 14, marginLeft: 4 },
allOverlay: {
  ...StyleSheet.absoluteFillObject,
  backgroundColor: '#08080a',
  paddingTop: Platform.OS === 'ios' ? 45 : 30,
},
allHeader: {
  flexDirection: 'row',
  alignItems: 'center',
  paddingHorizontal: 16,
  paddingVertical: 12,
  borderBottomWidth: 1,
  borderColor: 'rgba(255,255,255,0.05)',
},
allTitle: { color: '#fff', fontSize: 17, fontWeight: '800', marginLeft: 10 },
kingEmpty: { color: 'rgba(255,255,255,0.35)', fontSize: 12, textAlign: 'center', paddingVertical: 20 },

});     
