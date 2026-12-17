import { notifyComment, notifyLike } from '../../utils/activityNotify';
import { walletLevelOf } from '../../utils/levelProgress';
import { blockIfProfane, blockIfLiveText } from "../../utils/guardText";
import { checkVideoAction } from "../../utils/videoLocks";
import { notifyVideoLike } from "../../utils/pushNotify";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Alert,
  Animated,
  BackHandler,
  Dimensions,
  Easing,
  FlatList,
  AppState,
  Keyboard,
  Linking,
  Platform,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { scopedBackHandler } from '../../utils/scopedBack';
import { takeVideoListCache } from '../../utils/videoListCache';
import { CommentLike } from '../../components/home/CommentLike';
import Image from '../../components/FastImage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  Ionicons,
  MaterialCommunityIcons,
} from '@expo/vector-icons';
import { VideoView, useVideoPlayer } from 'expo-video';
import PERF from '../../utils/devicePerf';
import { pickVideoUri, isHlsUri, fixCdn } from '../../utils/videoSource';

import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from '@react-native-firebase/firestore';
import { getLikedHint, loadLikedIds, setLikedId, syncLikedIdsFromServer } from '../../utils/likedVideosCache';
import { queueView } from '../../utils/viewQueue';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { db, auth } from '../firebaseConfig';
import TapHearts from '../../components/TapHearts';
import { callApi } from '../../utils/api';
import { videoLink } from '../../utils/shareLinks';
import StarToastView from '../../utils/StarToastView';
import { rewardShare } from '../../utils/shareReward';

import { getAuth, onAuthStateChanged } from '@react-native-firebase/auth';
import UserTick, { isFaceVerified } from '../../components/UserTick';
import { AvatarFrame } from '../../components/FramedAvatar';

import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useRouter } from '../../utils/safeRouter';
import LevelBar from '../../components/live/LevelBar';

// ---------- VIEWS: ek hi user ek hi video ko har 20 minute baad dobara dekhe to view +1 ----------
const VIEW_GAP_MS = 20 * 60 * 1000;
const viewStampKey = (uid) => `view_ts_v1_${uid || 'guest'}`;
let viewStampCache = null; // { [videoId]: lastCountedTimestamp }
let viewStampUid = null;

const loadViewStamps = async (uid) => {
  const key = uid || 'guest';
  if (viewStampCache && viewStampUid === key) return viewStampCache;
  viewStampUid = key;
  try {
    const raw = await AsyncStorage.getItem(viewStampKey(key));
    const parsed = raw ? JSON.parse(raw) : {};
    const now = Date.now();
    const out = {};
    // 20 min se purani entry ki zaroorat nahi -> map chhota rehta hai
    Object.keys(parsed).forEach((id) => {
      if (typeof parsed[id] === 'number' && now - parsed[id] < VIEW_GAP_MS) out[id] = parsed[id];
    });
    viewStampCache = out;
  } catch (e) {
    viewStampCache = {};
  }
  return viewStampCache;
};

// true = view gino (pehli baar ya pichle count se 20 min ho gaye), false = abhi nahi
const shouldCountView = async (videoId, uid) => {
  if (!videoId) return false;
  const key = uid || 'guest';
  const map = await loadViewStamps(key);
  const now = Date.now();
  const last = map[videoId];
  if (typeof last === 'number' && now - last < VIEW_GAP_MS) return false;
  map[videoId] = now;
  AsyncStorage.setItem(viewStampKey(key), JSON.stringify(map)).catch(() => {});
  return true;
};

// ======================================================
// CONSTANTS (module level = ek baar bante hain, re-render me nahi)
// ======================================================
const { height, width } = Dimensions.get('screen');

// Ek hi jagah se item height: videoContainer, getItemLayout aur
// snapToInterval teeno same value use karte hain (pehle 77.2 vs 81.2
// ka mismatch tha, isse scroll/snap me jitter aata tha).
const ITEM_HEIGHT = height - 77.2;

// auth: firebaseConfig se (initializeApp ke baad bana hua). Top par getAuth() "No Firebase App" crash deta tha.

// ======================================================
// LIVE NAAM + DP
// Video / comment / reply docs me username aur dp ki COPY save hoti hai,
// isliye profile edit ke baad purane docs me purana naam/dp reh jata tha.
// Yahan hum `users` collection se asli (latest) naam + dp laate hain
// (30 ids per query) aur screen par wahi dikhate hain.
// ======================================================
// BAJAT: pehle har focus / har "load more" par SAB authors dobara padhte the
// (READMETER: /allvideo get users). Ab 15 min tak yaad -> sirf naye users padhe jaate hain.
const liveUserMem = new Map(); // uid -> { at, v }
const LIVE_USER_TTL = 15 * 60 * 1000;
const fetchLiveUsers = async (ids) => {
  const now = Date.now();
  const out = {};
  const unique = [];
  [...new Set((ids || []).filter(Boolean))].forEach((id) => {
    const c = liveUserMem.get(id);
    if (c && now - c.at < LIVE_USER_TTL) out[id] = c.v;
    else unique.push(id);
  });
  if (!unique.length) return out;
  if (liveUserMem.size > 3000) liveUserMem.clear();
  const parts = [];

  for (let i = 0; i < unique.length; i += 30) {
    parts.push(unique.slice(i, i + 30));
  }

  const put = (id, data) => {
    out[id] = { username: data.username, profile: data.profileImg };
    // apna naam/DP yaad nahi (profile edit karke lautne par turant naya dikhe)
    if (id !== auth?.currentUser?.uid) liveUserMem.set(id, { at: Date.now(), v: out[id] });
  };

  await Promise.all(
    parts.map(async (part) => {
      try {
        const snap = await getDocs(
          query(collection(db, 'users'), where(documentId(), 'in', part))
        );
        snap.forEach((d) => put(d.id, d.data()));
      } catch (e) {
        const snaps = await Promise.all(
          part.map((id) => getDoc(doc(db, 'users', id)).catch(() => null))
        );
        snaps.forEach((d) => d && d.exists() && put(d.id, d.data()));
      }
    })
  );

  return out;
};

// Naam/dp same ho to wahi object wapas (memo re-render na ho)
const withLiveIdentity = (item, live, photoKey) => {
  const u = live[item.userId];
  if (!u) return item;

  const username = u.username || item.username;
  const photo = u.profile || item[photoKey];

  if (username === item.username && photo === item[photoKey]) return item;

  return { ...item, username, [photoKey]: photo };
};

const DEFAULT_AVATAR = 'https://cdn-icons-png.flaticon.com/512/3135/3135715.png';

// Count ko short form me dikhao (index.tsx jaisa): 813 -> 813, 76000 -> 76K, 1200000 -> 1.2M
const formatCount = (n) => {
  const num = Number(n) || 0;
  if (num >= 1000000) return (num / 1000000).toFixed(num >= 10000000 ? 0 : 1).replace(/\.0$/, '') + 'M';
  if (num >= 1000) return (num / 1000).toFixed(num >= 100000 ? 0 : 1).replace(/\.0$/, '') + 'K';
  return String(num);
};
const STAR_LOGO = require('../../assets/star-logo.webp');
const APP_LOGO = require('../../assets/logo.webp');

const STAR_OPTIONS = [1, 3, 10];

// Ek baar me kitne comments live load honge (zyada = slow).
const COMMENTS_LIMIT = 50;

const DOUBLE_TAP_MS = 350;

// Share sheet ke apps (row 1)
const SHARE_APPS = [
  { key: 'friends',   label: 'TopKing\nFriends', icon: 'people',             lib: 'ion', bg: '#FFD700', color: '#000' },
  { key: 'whatsapp',  label: 'WhatsApp',  icon: 'whatsapp',           lib: 'mci', bg: '#25D366', color: '#fff' },
  { key: 'telegram',  label: 'Telegram',  icon: 'telegram',           lib: 'mci', bg: '#229ED9', color: '#fff' },
  { key: 'facebook',  label: 'Facebook',  icon: 'facebook',           lib: 'mci', bg: '#1877F2', color: '#fff' },
  { key: 'messenger', label: 'Messenger', icon: 'facebook-messenger', lib: 'mci', bg: '#A033FF', color: '#fff' },
  { key: 'instagram', label: 'Instagram', icon: 'instagram',          lib: 'mci', bg: '#E1306C', color: '#fff' },
  { key: 'twitter',   label: 'X',         icon: 'twitter',            lib: 'mci', bg: '#000',    color: '#fff' },
  { key: 'sms',       label: 'SMS',       icon: 'message-text',       lib: 'mci', bg: '#34C759', color: '#fff' },
  { key: 'more',      label: 'More',      icon: 'ellipsis-horizontal', lib: 'ion', bg: '#333',   color: '#fff' },
];

// Kitne aage ke videos ke thumbnails prefetch honge
const PREFETCH_AHEAD = 3;

const VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 50, minimumViewTime: 0 };

const keyExtractor = (item) => item.id;

const getItemLayout = (_, i) => ({
  length: ITEM_HEIGHT,
  offset: ITEM_HEIGHT * i,
  index: i,
});

const createAnims = () => {
  const rotate = new Animated.Value(0);
  const starRotate = new Animated.Value(0);
  const starTilt = new Animated.Value(0);

  return {
    rotate,
    rotateDeg: rotate.interpolate({
      inputRange: [0, 1],
      outputRange: ['0deg', '360deg'],
    }),
    text: new Animated.Value(0),

    starScale: new Animated.Value(0),
    starOpacity: new Animated.Value(0),
    starJump: new Animated.Value(0),
    starRotate,
    starTilt,
    starRotateZ: starRotate.interpolate({
      inputRange: [0, 1],
      outputRange: ['0deg', '720deg'],
    }),
    starRotateY: starTilt.interpolate({
      inputRange: [0, 0.5, 1],
      outputRange: ['0deg', '180deg', '360deg'],
    }),
    starRotateX: starTilt.interpolate({
      inputRange: [0, 0.5, 1],
      outputRange: ['0deg', '25deg', '0deg'],
    }),
  };
};

// ======================================================
// VERIFIED BADGE
// ======================================================
const VerifiedBadge = React.memo(
  ({ color, verified = true, face = false, uid, box = 18, icon = 18, tick = 10, top = 4.6, left = 4.2 }) =>
    !verified ? (
      <UserTick uid={uid} faceVerified={face || undefined} size={icon} />
    ) : color === 'yellow' ? (
      <UserTick verified verifiedColor="yellow" size={icon} style={{ marginLeft: 1 }} />
    ) : (
    <View
      style={{
        marginLeft: 5,
        width: box,
        height: box,
        justifyContent: 'center',
        alignItems: 'center',
        position: 'relative',
      }}
    >
      <MaterialCommunityIcons
        name="check-decagram"
        size={icon}
        color="#ffffff"
      />
      <Ionicons
        name="checkmark"
        size={tick}
        color="#131212"
        style={{ position: 'absolute', top, left }}
      />
    </View>
  )
);

// ======================================================
// VIDEO PLAYER
// - Native player SIRF active + next video ke liye banta hai
//   (baaki items me sirf poster image => scroll me hitch / memory nahi)
// - useCaching: true => video disk pe cache hota hai, loop / dobara play
//   pe network nahi lagta => rukna band
// - Thumbnail poster pehle frame tak dikhta hai => black flash nahi
// ======================================================
const PlayerView = React.memo(
  ({ uri, thumbnail, active, paused, focused }) => {
    const [isLoading, setIsLoading] = useState(false);
    const [hasError, setHasError] = useState(false);
    const [ready, setReady] = useState(false);

    // Same object => player dobara nahi banta
    const source = useMemo(() => ({ uri, useCaching: !isHlsUri(uri) }), [uri]);

    const player = useVideoPlayer(source, (p) => {
      p.loop = true;
      p.muted = true;

      try {
        p.bufferOptions = PERF.cfg().buffers.near;
      } catch (error) {
        __DEV__ && console.log('BUFFER OPTIONS ERROR =', error);
      }
    });

    // Active / paused / inactive control
    useEffect(() => {
      if (!player) return;

      try {
        if (active && focused && !paused) {
          setHasError(false);
          // Preloaded video already ready hai to loader dikhane ki zarurat nahi
          setIsLoading(player.status !== 'readyToPlay');
          player.muted = false;
          player.play();
        } else {
          setIsLoading(false);
          if (!active) setHasError(false);
          player.pause();
          // Tap-pause pe unmuted rehta hai; inactive / screen se bahar => mute
          if (!active || !focused) player.muted = true;
        }
      } catch (error) {
        __DEV__ && console.log('VIDEO CONTROL ERROR =', error);
        if (active) {
          setIsLoading(false);
          setHasError(true);
        }
      }
    }, [active, focused, paused, player]);

    // Loading / playing status
    useEffect(() => {
      if (!player) return;

      const statusSub = player.addListener('statusChange', ({ status, error }) => {
        if (!active) {
          setIsLoading(false);
          return;
        }

        if (status === 'loading') {
          setIsLoading(true);
        } else if (status === 'readyToPlay') {
          setIsLoading(false);
          setHasError(false);
        } else if (status === 'error') {
          __DEV__ && console.log('VIDEO ERROR =', error);
          setIsLoading(false);
          setHasError(true);
        }
      });

      const playingSub = player.addListener('playingChange', ({ isPlaying }) => {
        if (isPlaying) {
          setReady(true);
          if (active) {
            setIsLoading(false);
            setHasError(false);
          }
        }
      });

      return () => {
        statusSub.remove();
        playingSub.remove();
      };
    }, [player, active]);

    // BUFFER FIX: pehle chalti (active) video ko bhi chhota 'near' (preload) buffer milta tha ->
    // thoda sa net girte hi video ruk jaati thi. Ab active = bada buffer, baaki = chhota.
    useEffect(() => {
      if (!player) return;
      try {
        const B = PERF.cfg().buffers;
        player.bufferOptions = active ? B.active : B.near;
      } catch (e) {}
    }, [active, player]);

    // Chalte-chalte ruki (pehla frame aa chuka tha) = net kamzor -> agli videos halki quality
    const wasStalledRef = useRef(false);
    useEffect(() => {
      const stalled = active && ready && isLoading && !hasError;
      if (stalled && !wasStalledRef.current) {
        try { PERF.reportStall(); } catch (e) {}
      }
      wasStalledRef.current = stalled;
    }, [active, ready, isLoading, hasError]);

    // NET GAYA / AAYA: pehle error ke baad video hamesha ke liye ruki rehti thi.
    // Ab khud dobara try: 1.5s, 3s, 6s, phir har 8s (sirf chalti video ke liye).
    const retryRef = useRef(0);
    useEffect(() => {
      if (!hasError) { retryRef.current = 0; return; }
      if (!active || !focused || !player) return;
      const n = retryRef.current++;
      const delay = Math.min(8000, 1500 * Math.pow(2, n));
      const t = setTimeout(() => {
        try {
          const r = typeof player.replaceAsync === 'function'
            ? player.replaceAsync(source)
            : player.replace(source);
          Promise.resolve(r)
            .then(() => {
              setHasError(false);
              setIsLoading(true);
              if (!paused) { try { player.muted = false; player.play(); } catch (e) {} }
            })
            .catch(() => {});
        } catch (e) {}
      }, delay);
      return () => clearTimeout(t);
    }, [hasError, active, focused, paused, player, source]);

    const onFirstFrameRender = useCallback(() => setReady(true), []);

    return (
      <View style={styles.playerWrap}>
        <VideoView
          player={player}
          style={styles.video}
          contentFit="cover"
          nativeControls={false}
          allowsFullscreen={false}
          allowsPictureInPicture={false}
          showsTimecodes={false}
          onFirstFrameRender={onFirstFrameRender}
        />

        {!ready && !!thumbnail && (
          <Image
            source={{ uri: fixCdn(thumbnail) }}
            style={[styles.video, styles.poster]}
            resizeMode="cover"
          />
        )}

        {active && isLoading && !hasError && (
          <View style={styles.videoLoading} pointerEvents="none">
            <ActivityIndicator size="large" color="#FFD700" />
          </View>
        )}

        {active && hasError && (
          <View style={styles.videoError} pointerEvents="none">
            <Ionicons name="cloud-offline-outline" size={42} color="#fff" />
            <Text style={styles.loadingText}>Video could not be loaded</Text>
          </View>
        )}
      </View>
    );
  }
);

const VideoPlayerItem = React.memo(
  ({ uri, thumbnail, active, preload, paused, focused }) => {
    // Door ke items: koi native player nahi, sirf poster
    if (!active && !preload) {
      return (
        <View style={styles.playerWrap}>
          {!!thumbnail && (
            <Image
              source={{ uri: fixCdn(thumbnail) }}
              style={[styles.video, styles.poster]}
              resizeMode="cover"
            />
          )}
        </View>
      );
    }

    return (
      <PlayerView
        uri={uri}
        thumbnail={thumbnail}
        active={active}
        paused={paused}
        focused={focused}
      />
    );
  }
);

// ======================================================
// STAR BURST ANIMATION
// ======================================================
const StarBurst = React.memo(({ anims, count }) => (
  <View style={styles.starBurst} pointerEvents="none">
    {/* Background transparent -- sirf star + uske upar count */}
    <Animated.View
      style={{
        width: 150,
        height: 150,
        justifyContent: 'center',
        alignItems: 'center',
        opacity: anims.starOpacity,
        transform: [{ scale: anims.starScale }],
      }}
    >
      <Animated.Image
        source={STAR_LOGO}
        style={{ width: 150, height: 150, resizeMode: 'contain' }}
      />

      {/* Chamak (shine): safed flash, starRotate yahan shine value hai */}
      <Animated.Image
        source={STAR_LOGO}
        style={{
          position: 'absolute',
          width: 150,
          height: 150,
          resizeMode: 'contain',
          tintColor: '#ffffff',
          opacity: anims.starRotate.interpolate({
            inputRange: [0, 1],
            outputRange: [0, 0.65],
          }),
        }}
      />

      {/* Star ke upar count: 1 / 3 / 10 */}
      <Text
        style={{
          position: 'absolute',
          fontSize: 44,
          fontWeight: '900',
          color: '#ffffff',
          textShadowColor: 'rgba(0,0,0,0.55)',
          textShadowOffset: { width: 0, height: 2 },
          textShadowRadius: 6,
        }}
      >
        {count}
      </Text>
    </Animated.View>
  </View>
));

// ======================================================
// ONE VIDEO ITEM (memo => sirf wahi item re-render hota hai jo badla)
// ======================================================
const VideoItem = React.memo(
  ({ item, isActive, isNext, isPaused, isFocused, isLiked, showHeart, showStar, starCount, actions, anims }) => (
    <View style={styles.videoContainer}>
      <TouchableOpacity
        activeOpacity={1}
        style={StyleSheet.absoluteFill}
        onPress={(e) => actions.onPress(item.id, e?.nativeEvent)}
      >
        <VideoPlayerItem
          uri={pickVideoUri(item, PERF.quality())}
          thumbnail={item.thumbnail}
          active={isActive}
          preload={isNext}
          paused={isPaused}
          focused={isFocused}
        />
      </TouchableOpacity>

      {/* Double-tap dil ab tap ki jagah par (For You jaisa, components/TapHearts) */}

      {showStar && <StarBurst anims={anims} count={starCount} />}

      {/* Side buttons (index.tsx jaisa design + size) */}
      <View style={styles.sideBar}>
        <View style={[styles.iconBox, { marginBottom: 20 }]}>
          <TouchableOpacity onPress={() => actions.onProfile(item.userId)}>
            <Image
              source={{ uri: item.profile || DEFAULT_AVATAR }}
              style={styles.profileImage}
            />
            {/* FRAME: video banane wale ka frame */}
            <AvatarFrame uid={item.userId} size={50} animated={false} />
          </TouchableOpacity>
        </View>

        <TouchableOpacity style={styles.iconBox} onPress={() => actions.onLike(item.id)}>
          <Ionicons
            name="heart"
            size={44}
            color={isLiked ? '#ff2d55' : '#ffffff'}
            style={styles.iconShadow}
          />
          <Text style={styles.iconText}>{formatCount(item.likes)}</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.iconBox} onPress={() => actions.onComments(item)}>
          <Ionicons
            name="chatbubble-ellipses"
            size={40}
            color="#ffffff"
            style={styles.iconShadow}
          />
          <Text style={styles.iconText}>{formatCount(item.commentsCount)}</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.iconBox} onPress={() => actions.onShare(item)}>
          <Ionicons
            name="arrow-redo"
            size={42}
            color="#ffffff"
            style={styles.iconShadow}
          />
          <Text style={styles.iconText}>{formatCount(item.shares)}</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.iconBox} onPress={() => actions.onStar(item.id)}>
          <Image source={STAR_LOGO} style={styles.starImage} />
          <Text style={styles.starText}>StarUp</Text>
        </TouchableOpacity>
      </View>

      {/* Bottom info */}
      <View style={styles.bottomInfo}>
        <View style={styles.userRow}>
          <Text style={styles.userName}>{item.username || '@user'}</Text>
          <VerifiedBadge uid={item.userId} verified={!!item.verified} face={isFaceVerified(item)} color={item.verifiedColor} />
        </View>

        <Text style={styles.caption}>{item.caption}</Text>

        <TouchableOpacity
          style={styles.musicRow}
          activeOpacity={0.8}
          onPress={() => actions.onMusic(item)}
        >
          <Animated.View
            style={[
              styles.musicDiscOuter,
              { transform: [{ rotate: anims.rotateDeg }] },
            ]}
          >
            <View style={styles.vinylDisc}>
              <Image
                source={{ uri: item.profile || DEFAULT_AVATAR }}
                style={styles.musicCenterImage}
              />
              <View style={styles.musicDot} />
            </View>
          </Animated.View>

          <View style={styles.musicTextContainer}>
            <Animated.Text
              numberOfLines={1}
              style={[styles.musicText, { transform: [{ translateX: anims.text }] }]}
            >
              🎵 Music • {item.username} • Original Audio
            </Animated.Text>
          </View>
        </TouchableOpacity>
      </View>
    </View>
  )
);

// ======================================================
// ONE COMMENT (memo)
// ======================================================
const CommentItem = React.memo(
  ({
    item,
    replies,
    expanded,
    isOwner,
    myUid,
    videoId,
    onProfile,
    onToggleReplies,
    onDeleteComment,
    onDeleteReply,
    onReply,
  }) => (
    <View style={styles.commentRow}>
      <TouchableOpacity onPress={() => onProfile(item.userId)}>
        <Image
          source={{ uri: item.profilePic || DEFAULT_AVATAR }}
          style={styles.commentAvatar}
        />
      </TouchableOpacity>

      <View style={styles.commentBody}>
        <View style={styles.rowCenter}>
          <Text style={styles.commentUser}>{item.username}</Text>
          <VerifiedBadge uid={item.userId} verified={!!item.verified} face={isFaceVerified(item)} color={item.verifiedColor}
              box={16}
              icon={16}
              tick={9}
              top={4}
              left={3.8}
            />
        </View>

        <Text style={styles.commentContent}>{item.text}</Text>

        <TouchableOpacity onPress={() => onToggleReplies(item.id)}>
          <Text style={styles.commentMeta}>
            {expanded
              ? 'Hides'
              : replies
              ? `View ${replies.length} Replies`
              : 'View Replies'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={() => onReply && onReply(item)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
          <Text style={styles.commentMeta}>Reply</Text>
        </TouchableOpacity>

        {expanded &&
          replies?.map((reply) => (
            <View key={reply.id} style={styles.replyRow}>
              <Image
                source={{ uri: reply.profilePic || DEFAULT_AVATAR }}
                style={styles.replyAvatar}
              />

              <View style={styles.replyBody}>
                <Text style={styles.replyUser}>{reply.username}</Text>
                <Text style={styles.replyText}>{reply.text}</Text>

                {myUid === reply.userId && (
                  <TouchableOpacity
                    style={styles.replyMenu}
                    onPress={() =>
                      Alert.alert('Delete Reply', 'Do you want to delete this reply?', [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Delete',
                          style: 'destructive',
                          onPress: () => onDeleteReply(item.id, reply.id),
                        },
                      ])
                    }
                  >
                    <Ionicons name="ellipsis-vertical" size={20} color="#fff" />
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ))}
      </View>

      <CommentLike videoId={videoId} commentId={item.id} count={item.likesCount} />

      {isOwner && (
        <TouchableOpacity
          onPress={() => onDeleteComment(item.id)}
          style={styles.commentMenu}
        >
          <Ionicons name="ellipsis-vertical" size={20} color="#fff" />
        </TouchableOpacity>
      )}
    </View>
  )
);

// ======================================================
// COMMENT INPUT — alag chhota component (SMOOTH TYPING)
// Pehle text poori video screen ke state me tha => har akshar par poori screen
// re-render => kuch phones me "oo", "ll" jaise double akshar gir jaate the aur typing atakti thi.
// Ab input UNCONTROLLED hai: text sirf ref me, screen re-render nahi hoti.
// ======================================================
const CommentInputBar = React.memo(function CommentInputBar({ inputRef, photo, placeholder, keyboardHeight, onSend, onBlurEmpty }) {
  const textRef = useRef('');
  const [hasText, setHasText] = useState(false);

  const onChange = useCallback((t) => {
    textRef.current = t;
    const has = t.trim().length > 0;
    setHasText((h) => (h === has ? h : has)); // sirf khaali <-> bhara badle tab render
  }, []);

  const send = useCallback(() => {
    const t = textRef.current.trim();
    if (!t) return;
    if (onSend(t) !== false) {
      textRef.current = '';
      setHasText(false);
      inputRef.current?.clear();
      Keyboard.dismiss();
    }
  }, [onSend, inputRef]);

  return (
    <Animated.View
      style={[styles.commentInputBar, { transform: [{ translateY: Animated.multiply(keyboardHeight, -1) }] }]}
    >
      <Image source={{ uri: photo }} style={styles.commentInputAvatar} />
      <TextInput
        ref={inputRef}
        defaultValue=""
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor="#999"
        style={styles.commentInputField}
        maxLength={500}
        returnKeyType="send"
        onSubmitEditing={send}
        blurOnSubmit={false}
        onBlur={() => { if (!textRef.current.trim() && onBlurEmpty) onBlurEmpty(); }}
      />
      <TouchableOpacity onPress={send} disabled={!hasText} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
        <Ionicons name="send" size={24} color={hasText ? '#FFD700' : '#6b6b6b'} />
      </TouchableOpacity>
    </Animated.View>
  );
});

// ======================================================
// SCREEN
// ======================================================
export default function App() {
  const router = useRouter();

  const insets = useSafeAreaInsets();
  const statusBarH = insets.top || StatusBar.currentHeight || 0;

  const {
    videos,
    index,
    userId,
    from,
    username: chatUsername,
    profileImg: chatProfileImg,
    listKey,
    videoId: openVideoId,
  } = useLocalSearchParams();

  const profileUserId = userId;

  // ---------------- STATE ----------------
  // Poori list memory cache se (route params me sirf 40 ka window tha => 40+ scroll nahi hota tha)
  const cachedList = useRef(listKey ? takeVideoListCache(String(listKey)) : null).current;

  const [allVideos, setAllVideos] = useState(() => {
    if (cachedList && cachedList.length) return cachedList;
    try {
      return videos ? JSON.parse(videos) : [];
    } catch (e) {
      return [];
    }
  });

  const startIndex = useRef(
    cachedList && cachedList.length && openVideoId
      ? Math.max(cachedList.findIndex((v) => v.id === String(openVideoId)), 0)
      : Math.max(Number(index) || 0, 0)
  ).current;

  const [uid, setUid] = useState(auth.currentUser?.uid ?? null);
  const [currentUserData, setCurrentUserData] = useState({
    name: 'User',
    photo: DEFAULT_AVATAR,
  });

  const [activeVideo, setActiveVideo] = useState(startIndex);
  const [screenFocused, setScreenFocused] = useState(true);
  const [pausedVideoId, setPausedVideoId] = useState(null);
  const [heartVideoId, setHeartVideoId] = useState(null);
  // Pehle se liked video -> RED heart pehle frame se (phone me yaad list se)
  const [localLikes, setLocalLikes] = useState(() => {
    const me = auth.currentUser?.uid;
    const out = {};
    if (me) allVideos.forEach((v) => { if (v && v.id && getLikedHint(me, v.id)) out[v.id] = true; });
    return out;
  });

  const [showComments, setShowComments] = useState(false);
  const [selectedVideoId, setSelectedVideoId] = useState(null);
  const [selectedVideoData, setSelectedVideoData] = useState(null);
  // Turant dikhne wale comments/replies (server confirm hone tak). Snapshot me aate hi hat jaate hain.
  const [pendingComments, setPendingComments] = useState([]);
  const [pendingReplies, setPendingReplies] = useState({});
  const [comments, setComments] = useState([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [replyCommentId, setReplyCommentId] = useState(null);
  const [replies, setReplies] = useState({});
  const [showReplies, setShowReplies] = useState({});

  const [showStarPopup, setShowStarPopup] = useState(false);
  const [selectedStar, setSelectedStar] = useState(null);
  const [myStars, setMyStars] = useState(0);
  const [myLevelStars, setMyLevelStars] = useState(undefined);
  const [myTotalSpent, setMyTotalSpent] = useState(0);   // StarUp popup level bar
  const [myWalletLevel, setMyWalletLevel] = useState(0);
  const [starAnimationVideoId, setStarAnimationVideoId] = useState(null);
  const [starAnimationCount, setStarAnimationCount] = useState(0);

  const [showSharePopup, setShowSharePopup] = useState(false);
  const [selectedShareVideo, setSelectedShareVideo] = useState(null);

  const [blockedUsers, setBlockedUsers] = useState([]);
  const [liveUsers, setLiveUsers] = useState({});

  // ---------------- REFS ----------------
  const [anims] = useState(createAnims);
  const keyboardHeight = useRef(new Animated.Value(0)).current;

  const flatListRef = useRef(null);
  const replyInputRef = useRef(null);
  const replyUnsubs = useRef({});

  const localLikesRef = useRef(localLikes);
  localLikesRef.current = localLikes;
  const allVideosRef = useRef(allVideos);
  allVideosRef.current = allVideos;
  const currentUserRef = useRef(currentUserData);
  currentUserRef.current = currentUserData;

  const likeFetching = useRef(new Set());
  const likeChecked = useRef(new Set()); // server se status confirm ho chuka
  const likeTouched = useRef(new Set()); // user ne khud like/unlike dabaya (server status overwrite na kare)
  const starSending = useRef(false);

  const lastTap = useRef(null);
  const tapTimeout = useRef(null);
  const heartTimeout = useRef(null);
  const isGoingBackRef = useRef(false);

  // Blocked users hata kar list (memo => har render pe naya array nahi)
  // + har video ka username/profile `users` se aaya latest naam/dp se badal diya jata hai
  const videoData = useMemo(() => {
    const base = blockedUsers.length
      ? allVideos.filter((item) => !blockedUsers.includes(item.userId))
      : allVideos;

    return base.map((item) => withLiveIdentity(item, liveUsers, 'profile'));
  }, [allVideos, blockedUsers, liveUsers]);

  // ---------------- LIST: ACTIVE VIDEO ----------------
  const onViewRef = useRef(({ viewableItems }) => {
    if (viewableItems.length > 0 && viewableItems[0].index != null) {
      setActiveVideo(viewableItems[0].index);
      // Naye video par aate hi pause hata do
      setPausedVideoId(null);
    }
  });

  // ---------------- VIEWS: video dekhte hi +1 (20 min me ek hi bar) ----------------
  const activeVideoId = videoData[activeVideo]?.id;
  useEffect(() => {
    if (!screenFocused || !activeVideoId) return;
    // thoda ruko taaki fast scroll me beech ke videos ka view na gine
    const t = setTimeout(async () => {
      try {
        const myUid = uid || auth.currentUser?.uid || null;
        if (!(await shouldCountView(activeVideoId, myUid))) return;
        // UI me bhi turant badhao
        setAllVideos((prev) =>
          prev.map((v) =>
            v.id === activeVideoId ? { ...v, views: (Number(v.views) || 0) + 1 } : v
          )
        );
        queueView(activeVideoId); // WRITES SAVER: server pe jama hokar 1 write/video
      } catch (e) {}
    }, 800);
    return () => {
      clearTimeout(t);
    };
  }, [activeVideoId, screenFocused, uid]);

  // ---------------- ANIMATIONS (screen focus me hi chalen) ----------------
  useEffect(() => {
    if (!screenFocused) return;

    const spin = Animated.loop(
      Animated.timing(anims.rotate, {
        toValue: 1,
        duration: 2200,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );

    const marquee = Animated.loop(
      Animated.sequence([
        Animated.timing(anims.text, {
          toValue: -180,
          duration: 5000,
          useNativeDriver: true,
        }),
        Animated.timing(anims.text, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ])
    );

    spin.start();
    marquee.start();

    return () => {
      spin.stop();
      marquee.stop();
    };
  }, [screenFocused, anims]);

  // ---------------- KEYBOARD (native driver => smooth) ----------------
  useEffect(() => {
    const isIos = Platform.OS === 'ios';

    const show = Keyboard.addListener(
      isIos ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => {
        Animated.timing(keyboardHeight, {
          toValue: e.endCoordinates.height,
          duration: isIos ? e.duration || 250 : 200,
          useNativeDriver: true,
        }).start();
      }
    );

    const hide = Keyboard.addListener(
      isIos ? 'keyboardWillHide' : 'keyboardDidHide',
      (e) => {
        Animated.timing(keyboardHeight, {
          toValue: 0,
          duration: isIos ? (e && e.duration) || 250 : 200,
          useNativeDriver: true,
        }).start();
      }
    );

    return () => {
      show.remove();
      hide.remove();
    };
  }, [keyboardHeight]);

  // ---------------- FOCUS ----------------
  // NOTE: yahan activeVideo reset nahi karte. Pehle profile se wapas aate hi
  // video original index pe jump kar deta tha, jabki list kisi aur video par hoti thi.
  useFocusEffect(
    useCallback(() => {
      setScreenFocused(true);
      return () => setScreenFocused(false);
    }, [])
  );

  // ---------------- AUTH + USER DATA ----------------
  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
      setUid(user ? user.uid : null);

      if (!user) return;

      try {
        const userSnap = await getDoc(doc(db, 'users', user.uid));

        if (userSnap.exists()) {
          const data = userSnap.data();

          setCurrentUserData({
            name: data.username || 'User',
            photo: data.profileImg || DEFAULT_AVATAR,
            verified: data.verified || false,
            verifiedColor: data.verifiedColor || 'white',
            faceVerified: isFaceVerified(data),
          });
        }
      } catch (e) {
        __DEV__ && console.log(e);
      }
    });

    return () => unsubscribeAuth();
  }, []);

  // ---------------- LIKES: sirf visible window ke videos ka status ----------------
  // Pehle har video ke liye ek-ek karke (sequential) read hota tha, aur har like
  // pe dobara. Ab sirf current ke aas-paas wale videos, parallel me, ek baar.
  useEffect(() => {
    if (!uid) return;

    const start = Math.max(activeVideo - 1, 0);

    const ids = videoData
      .slice(start, activeVideo + 4)
      .map((v) => v.id)
      .filter(
        (id) =>
          id && !likeChecked.current.has(id) && !likeTouched.current.has(id) && !likeFetching.current.has(id)
      );

    if (ids.length === 0) return;

    ids.forEach((id) => likeFetching.current.add(id));

    Promise.all(
      ids.map((id) =>
        getDoc(doc(db, 'all_videos', id, 'likes', uid))
          .then((snap) => [id, snap.exists()])
          .catch(() => null)
      )
    ).then((entries) => {
      ids.forEach((id) => likeFetching.current.delete(id));

      const good = entries.filter((e) => e && !likeTouched.current.has(e[0]));
      entries.forEach((e) => e && likeChecked.current.add(e[0]));
      if (!good.length) return;
      good.forEach(([id, liked]) => setLikedId(uid, id, liked));
      // user ne beech me dabaya ho to uska value rakho
      const changed = good.filter(([id, liked]) => localLikesRef.current[id] !== liked);
      if (!changed.length) return;
      changed.forEach(([id, liked]) => { localLikesRef.current = { ...localLikesRef.current, [id]: liked }; });
      setLocalLikes((prev) => {
        const next = { ...prev };
        changed.forEach(([id, liked]) => { if (!likeTouched.current.has(id)) next[id] = liked; });
        return next;
      });
    });
  }, [uid, activeVideo, videoData]);

  // Phone me yaad liked list (+ server ki userLikes list) -> red heart turant
  useEffect(() => {
    if (!uid) return;
    let dead = false;
    const apply = (ids) => {
      if (dead) return;
      const want = new Set(ids);
      const add = (allVideosRef.current || [])
        .map((v) => v && v.id)
        .filter((id) => id && want.has(id) && !(id in localLikesRef.current));
      if (!add.length) return;
      add.forEach((id) => { localLikesRef.current = { ...localLikesRef.current, [id]: true }; });
      setLocalLikes((prev) => {
        const next = { ...prev };
        add.forEach((id) => { if (!(id in next)) next[id] = true; });
        return next;
      });
    };
    loadLikedIds(uid).then((set) => apply(Array.from(set)));
    syncLikedIdsFromServer(uid).then(apply);
    return () => { dead = true; };
  }, [uid]);

  // ---------------- THUMBNAIL PREFETCH ----------------
  // Aane wale videos ke posters pehle se cache me => swipe pe poster instant.
  useEffect(() => {
    for (let i = activeVideo + 1; i <= activeVideo + PREFETCH_AHEAD; i++) {
      const thumb = fixCdn(videoData[i]?.thumbnail);
      if (thumb) Image.prefetch(thumb).catch(() => {});
    }
  }, [activeVideo, videoData]);

  // ---------------- WALLET (realtime; extra getDoc hata diya) ----------------
  useEffect(() => {
    if (!uid) return;

    const unsubscribe = onSnapshot(doc(db, 'wallets', uid), (snap) => {
      if (snap.exists()) {
        setMyStars(snap.data().stars || 0);
        setMyTotalSpent(snap.data().totalSpent || 0);
        setMyLevelStars(snap.data().levelStars);
        setMyWalletLevel(walletLevelOf(snap.data()));
      }
    });

    return () => unsubscribe();
  }, [uid]);

  // ---------------- BLOCKED USERS ----------------
  useEffect(() => {
    if (!uid) return;

    const q = query(collection(db, 'blockedUsers'), where('blockerId', '==', uid));

    const unsubscribe = onSnapshot(q, (snapshot) => {
      setBlockedUsers(snapshot.docs.map((d) => d.data().blockedUserId));
    });

    return () => unsubscribe();
  }, [uid]);

  // ---------------- COMMENTS (sirf jab sheet khuli ho) ----------------
  useEffect(() => {
    if (!showComments || !selectedVideoId) return;

    const q = query(
      collection(db, 'all_videos', selectedVideoId, 'comments'),
      orderBy('createdAt', 'desc'),
      limit(COMMENTS_LIMIT)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        setComments(list);
        setCommentsLoading(false);
        const ids = new Set(list.map((c) => c.id));
        setPendingComments((p) => (p.length && p.some((x) => ids.has(x.id)) ? p.filter((x) => !ids.has(x.id)) : p));
      },
      (e) => {
        __DEV__ && console.log('COMMENTS ERROR =', e);
        setCommentsLoading(false);
      }
    );

    return () => unsubscribe();
  }, [selectedVideoId, showComments]);

  // ---------------- REPLIES ----------------
  // Pehle: cleanup galat jagah tha => listeners kabhi band nahi hote the (leak),
  // aur har comments update pe sab dobara lagte the.
  // Ab: har comment ka listener ek hi baar lagta hai, aur sheet band / video
  // badalne par sab proper unsubscribe hote hain.
  useEffect(() => {
    if (!showComments || !selectedVideoId) return;

    const map = replyUnsubs.current;

    // Sirf wahi comments jinke replies khule hain (ya reply likhne ke liye chune gaye)
    const wanted = new Set(
      comments
        .filter((c) => showReplies[c.id] || c.id === replyCommentId)
        .map((c) => c.id)
    );

    Object.keys(map).forEach((id) => {
      if (!wanted.has(id)) {
        map[id]();
        delete map[id];
      }
    });

    wanted.forEach((id) => {
      if (map[id]) return;

      const q = query(
        collection(db, 'all_videos', selectedVideoId, 'comments', id, 'replies'),
        orderBy('createdAt', 'asc')
      );

      map[id] = onSnapshot(
        q,
        (snap) => {
          const arr = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          setReplies((prev) => ({ ...prev, [id]: arr }));
          const ids = new Set(arr.map((r) => r.id));
          setPendingReplies((prev) =>
            prev[id] && prev[id].some((x) => ids.has(x.id))
              ? { ...prev, [id]: prev[id].filter((x) => !ids.has(x.id)) }
              : prev
          );
        },
        (e) => __DEV__ && console.log('REPLIES ERROR =', e)
      );
    });
  }, [comments, showReplies, replyCommentId, selectedVideoId, showComments]);

  useEffect(() => {
    return () => {
      Object.values(replyUnsubs.current).forEach((unsub) => unsub());
      replyUnsubs.current = {};
    };
  }, [selectedVideoId, showComments]);

  // ---------------- LIVE NAAM + DP: VIDEOS ----------------
  // Screen khulte hi aur har baar focus pe wapas aane par (jaise profile edit
  // karke lautne par) users se latest naam/dp dobara laate hain.
  const videoUserKey = useMemo(
    () => [...new Set(allVideos.map((v) => v.userId).filter(Boolean))].join(','),
    [allVideos]
  );

  useEffect(() => {
    if (!screenFocused || !videoUserKey) return;

    let cancelled = false;

    fetchLiveUsers(videoUserKey.split(','))
      .then((res) => {
        if (!cancelled) setLiveUsers((prev) => ({ ...prev, ...res }));
      })
      .catch((e) => __DEV__ && console.log('LIVE USERS ERROR =', e));

    return () => {
      cancelled = true;
    };
  }, [videoUserKey, screenFocused]);

  // ---------------- LIVE NAAM + DP: COMMENTS / REPLIES ----------------
  const commentUserKey = useMemo(() => {
    const ids = new Set();
    comments.forEach((c) => c.userId && ids.add(c.userId));
    Object.values(replies).forEach((arr) =>
      (arr || []).forEach((r) => r.userId && ids.add(r.userId))
    );
    return [...ids].sort().join(',');
  }, [comments, replies]);

  useEffect(() => {
    if (!showComments || !commentUserKey) return;

    const missing = commentUserKey.split(',').filter((id) => !(id in liveUsers));
    if (missing.length === 0) return;

    let cancelled = false;

    fetchLiveUsers(missing)
      .then((res) => {
        if (!cancelled) setLiveUsers((prev) => ({ ...prev, ...res }));
      })
      .catch((e) => __DEV__ && console.log('LIVE COMMENT USERS ERROR =', e));

    return () => {
      cancelled = true;
    };
  }, [commentUserKey, showComments, liveUsers]);

  const liveComments = useMemo(() => {
    let list = comments;
    if (pendingComments.length) {
      const ids = new Set(comments.map((c) => c.id));
      const extra = pendingComments.filter((c) => !ids.has(c.id));
      if (extra.length) list = [...extra, ...comments];
    }
    return list.map((c) => withLiveIdentity(c, liveUsers, 'profilePic'));
  }, [comments, pendingComments, liveUsers]
  );

  const liveReplies = useMemo(() => {
    const out = {};
    const keys = new Set([...Object.keys(replies), ...Object.keys(pendingReplies)]);
    keys.forEach((k) => {
      let arr = replies[k] || [];
      const pend = pendingReplies[k];
      if (pend && pend.length) {
        const ids = new Set(arr.map((r) => r.id));
        const extra = pend.filter((r) => !ids.has(r.id));
        if (extra.length) arr = [...arr, ...extra]; // replies purane -> naye (asc)
      }
      out[k] = arr.map((r) => withLiveIdentity(r, liveUsers, 'profilePic'));
    });
    return out;
  }, [replies, pendingReplies, liveUsers]);

  // ---------------- TIMERS CLEANUP ----------------
  useEffect(() => {
    return () => {
      if (tapTimeout.current) clearTimeout(tapTimeout.current);
      if (heartTimeout.current) clearTimeout(heartTimeout.current);
    };
  }, []);

  // ======================================================
  // ACTIONS
  // ======================================================
  // LIKE FIX: feed (index.tsx) jaisa hi likha jata hai, warna yahan ka like fail / adhoora tha:
  //  - pehle sirf `likes` badhta tha (feed `likes` + `engagementScore` dono badhata hai) -> write
  //    reject hota aur catch me like WAPAS hat jata tha (double-tap / heart dabane par "like nahi hua")
  //  - userLikes/{uid}/likedVideos nahi banta tha -> feed + profile "Likes" tab me like dikhta hi nahi tha
  // Ab: like doc + count + userLikes + notification, ek video ke taps line se (queue) chalte hain.
  const likeQueueRef = useRef({});
  const likeResolving = useRef(new Set());

  const bumpLikes = useCallback((videoId, delta) => {
    setAllVideos((prev) =>
      prev.map((item) =>
        item.id === videoId ? { ...item, likes: Math.max(0, (Number(item.likes) || 0) + delta) } : item
      )
    );
  }, []);

  const setLikedState = useCallback((videoId, liked) => {
    localLikesRef.current = { ...localLikesRef.current, [videoId]: liked };
    setLocalLikes((prev) => (prev[videoId] === liked ? prev : { ...prev, [videoId]: liked }));
  }, []);

  const handleLike = useCallback((videoId) => {
    const user = auth.currentUser;
    if (!user || !videoId) return;

    // 1-TAP FIX: pehle status pata na ho to server ke jawab (slow net par 2-5 sec) tak tap par
    // kuch nahi hota tha -> user 4-5 baar dabata tha. Ab phone me rakhi liked-list (hint) se
    // TURANT toggle. Galti ka dar nahi: neeche wali transaction server ka asli haal dekh kar hi
    // +1 / -1 karti hai (ek user ka like kabhi 2 baar nahi ginta).
    if (!(videoId in localLikesRef.current)) {
      localLikesRef.current = { ...localLikesRef.current, [videoId]: !!getLikedHint(user.uid, videoId) };
    }

    const liked = !!localLikesRef.current[videoId];
    const nextLiked = !liked;
    likeTouched.current.add(videoId);

    // UI turant (optimistic): liked tha -> ghatega, nahi tha -> badhega
    setLikedState(videoId, nextLiked);
    bumpLikes(videoId, nextLiked ? 1 : -1);
    setLikedId(user.uid, videoId, nextLiked);

    const likeRef = doc(db, 'all_videos', videoId, 'likes', user.uid);
    const videoRef = doc(db, 'all_videos', videoId);
    const userLikeRef = doc(db, 'userLikes', user.uid, 'likedVideos', videoId);
    const meta = (allVideosRef.current || []).find((v) => v.id === videoId) || {};

    const prevOp = likeQueueRef.current[videoId] || Promise.resolve();
    const op = prevOp
      .catch(() => {})
      .then(() =>
        // TRANSACTION: like doc pehle se hai to dobara +1 nahi, nahi hai to -1 nahi.
        // => ek user ka like kabhi 2 baar nahi ginta, count kabhi galat nahi.
        runTransaction(db, async (tx) => {
          const sn = await tx.get(likeRef);
          const exists = sn.exists();
          if (exists === nextLiked) return false; // server pe pehle se yahi haal
          if (nextLiked) {
            tx.set(likeRef, { userId: user.uid, createdAt: serverTimestamp() });
            tx.update(videoRef, { likes: increment(1), engagementScore: increment(5) });
          } else {
            tx.delete(likeRef);
            tx.update(videoRef, { likes: increment(-1), engagementScore: increment(-5) });
          }
          return true;
        })
      )
      .then((changed) => {
        if (!changed) {
          // server pe pehle se wahi tha -> count ka optimistic +1/-1 wapas (state sahi hai)
          bumpLikes(videoId, nextLiked ? -1 : 1);
          if (nextLiked) setDoc(userLikeRef, { videoId, ownerId: meta.userId || '', createdAt: serverTimestamp() }, { merge: true }).catch(() => {});
          else deleteDoc(userLikeRef).catch(() => {});
          return;
        }
        if (nextLiked) {
          // baaki sab peeche (UI ko wait nahi)
          setDoc(userLikeRef, { videoId, ownerId: meta.userId || '', createdAt: serverTimestamp() }).catch(() => {});
          getDoc(videoRef)
            .then((sn) => {
              if (!sn.exists()) return;
              const v = sn.data();
              notifyVideoLike(videoId, v.likes);
              if (v.userId && v.userId !== user.uid) {
                const me = currentUserRef.current || {};
                // fixed id -> duplicate nahi
                notifyLike({ videoId, video: v, me: { uid: user.uid, name: me.name || user.displayName || 'User', photo: me.photo || DEFAULT_AVATAR } });
              }
            })
            .catch(() => {});
        } else {
          deleteDoc(userLikeRef).catch(() => {});
        }
      })
      .catch((e) => {
        // sach me fail (jaise internet nahi) -> UI wapas
        __DEV__ && console.log('LIKE ERROR =', e?.code, e?.message);
        setLikedState(videoId, liked);
        bumpLikes(videoId, nextLiked ? -1 : 1);
        setLikedId(user.uid, videoId, liked);
      })
      .finally(() => {
        if (likeQueueRef.current[videoId] === op) delete likeQueueRef.current[videoId];
      });
    likeQueueRef.current[videoId] = op;
  }, []);

  // ---- SHARE: count + star reward (ek hi jagah) ----
  const countShare = useCallback((videoId) => {
    setAllVideos((prev) =>
      prev.map((v) =>
        v.id === videoId ? { ...v, shares: (v.shares || 0) + 1 } : v
      )
    );
    // Star reward alag se: shares count fail ho to bhi star mile
    try { rewardShare(videoId); } catch (e) {}
    updateDoc(doc(db, 'all_videos', videoId), { shares: increment(1) })
      .catch((e) => __DEV__ && console.log('Share count error', e));
  }, []);

  // Star sirf tab jab user sach me share karke wapas aaye.
  // Android share sheet cancel ho ya app khulte hi "shared" bata deta he, isliye
  // app ke bahar kam se kam 4 sec raha ho tabhi count.
  const pendingShareRef = useRef(null);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      const p = pendingShareRef.current;
      if (!p) return;
      if (st === 'background' || st === 'inactive') {
        if (!p.leftAt) p.leftAt = Date.now();
      } else if (st === 'active') {
        if (p.leftAt) {
          const away = Date.now() - p.leftAt;
          pendingShareRef.current = null;
          if (away >= 4000) countShare(p.videoId);
        }
      }
    });
    return () => sub.remove();
  }, [countShare]);

  const armShare = useCallback((videoId) => {
    const p = { videoId, leftAt: null };
    pendingShareRef.current = p;
    setTimeout(() => {
      if (pendingShareRef.current === p) pendingShareRef.current = null;
    }, 10 * 60 * 1000);
  }, []);

  // Phone ka normal share sheet (More / Instagram / fallback)
  const handleShare = useCallback(async (videoUrl, videoId) => {
    try {
      armShare(videoId);
      const result = await Share.share({
        message: `Check out this video on TopKing 👑\n${videoLink(videoId)}`,
      });
      if (result.action === Share.dismissedAction) {
        pendingShareRef.current = null; // cancel -> koi star nahi
      } else if (Platform.OS === 'ios' && result.action === Share.sharedAction) {
        pendingShareRef.current = null;
        countShare(videoId); // iOS me sahi pata chalta he
      }
      // Android: AppState wala check decide karega
    } catch (e) {
      pendingShareRef.current = null;
      __DEV__ && console.log(e);
    }
  }, [armShare, countShare]);

  // Kisi bhi app me seedha share; app na mile to system share sheet
  const shareToApp = useCallback(async (appKey, videoId) => {
    const link = videoLink(videoId);
    const text = `Check out this video on TopKing 👑\n${link}`;
    const enc = encodeURIComponent(text);
    const encLink = encodeURIComponent(link);
    const urls = {
      whatsapp: `whatsapp://send?text=${enc}`,
      telegram: `tg://msg?text=${enc}`,
      facebook: `https://www.facebook.com/sharer/sharer.php?u=${encLink}`,
      messenger: `fb-messenger://share?link=${encLink}`,
      twitter: `twitter://post?message=${enc}`,
      sms: Platform.OS === 'ios' ? `sms:&body=${enc}` : `sms:?body=${enc}`,
    };
    const url = urls[appKey];
    try {
      if (!url) throw new Error('no-url');
      armShare(videoId); // star abhi nahi, wapas aane par
      await Linking.openURL(url);
    } catch (e) {
      pendingShareRef.current = null;
      handleShare(null, videoId);
    }
  }, [armShare, handleShare]);

  const copyVideoLink = useCallback(async (videoId) => {
    const link = videoLink(videoId);
    try {
      const Clipboard = require('expo-clipboard');
      await Clipboard.setStringAsync(link);
      Alert.alert('Link copied', 'Video link copied');
    } catch (e) {
      Share.share({ message: link }).catch(() => {});
    }
  }, []);

  const onSharePick = useCallback((appKey) => {
    const v = selectedShareVideo;
    if (!v) return;
    setShowSharePopup(false);
    if (appKey === 'friends') {
      router.push({
        pathname: '../ShareVideo',
        params: {
          videoId: v.id,
          videoUrl: v.videoUrl || v.video,
          thumbnail: v.thumbnail,
        },
      });
    } else if (appKey === 'more' || appKey === 'instagram') {
      // Instagram link-text share support nahi karta -> system sheet
      handleShare(v.videoUrl, v.id);
    } else {
      shareToApp(appKey, v.id);
    }
  }, [selectedShareVideo, router, handleShare, shareToApp]);

  // 1 tap = pause/play, 2 tap = like (heart)
  // Double tap ab pakka pakadta he: 350ms window, aur single-tap ka pause
  // pehle ho chuka ho to wapas play kar deta he (pehle 260ms me chhoot jata tha)
  const tapFiredRef = useRef(false);

  const tapHeartsRef = useRef(null);
  const heartModeRef = useRef(0); // dil ke baad jaldi-jaldi tap = aur dil (pause nahi)
  const handleItemPress = useCallback(
    (videoId, ev) => {
      const now = Date.now();
      const pos = ev && ev.pageX != null ? { x: ev.pageX, y: ev.pageY } : null;

      // INSTAGRAM JAISA: dil ke turant baad aur tap -> har tap par naya dil
      if (now < heartModeRef.current) {
        heartModeRef.current = now + 450;
        if (pos) tapHeartsRef.current?.burst(pos.x, pos.y);
        return;
      }

      // Double tap
      if (lastTap.current && now - lastTap.current.t < DOUBLE_TAP_MS && lastTap.current.id === videoId) {
        const timerPending = !!tapTimeout.current;
        if (tapTimeout.current) {
          clearTimeout(tapTimeout.current);
          tapTimeout.current = null;
        }
        // Single-tap ka pause lag chuka tha to wapas hata do
        if (!timerPending && tapFiredRef.current) {
          setPausedVideoId((prev) => (prev === videoId ? null : videoId));
        }
        tapFiredRef.current = false;
        lastTap.current = null;

        // peela-gulabi dil tap ki jagah (For You jaisa)
        heartModeRef.current = now + 450;
        if (pos) tapHeartsRef.current?.burst(pos.x, pos.y);

        // Pehle se like nahi hai tabhi like karo.
        // Status abhi load nahi hua ho to pehle check (warna pehle se liked video dobara ginti).
        const known = videoId in localLikesRef.current;
        if (known) {
          if (!localLikesRef.current[videoId]) handleLike(videoId);
        } else if (auth.currentUser) {
          getDoc(doc(db, 'all_videos', videoId, 'likes', auth.currentUser.uid))
            .then((sn) => {
              if (videoId in localLikesRef.current) {
                if (!localLikesRef.current[videoId]) handleLike(videoId);
                return;
              }
              if (sn.exists()) {
                localLikesRef.current = { ...localLikesRef.current, [videoId]: true };
                setLocalLikes((prev) => ({ ...prev, [videoId]: true }));
              } else {
                handleLike(videoId);
              }
            })
            .catch(() => handleLike(videoId));
        }

        return;
      }

      // Single tap (thoda wait taaki double tap pehchana ja sake)
      lastTap.current = { t: now, id: videoId };
      tapFiredRef.current = false;

      if (tapTimeout.current) clearTimeout(tapTimeout.current);
      tapTimeout.current = setTimeout(() => {
        tapTimeout.current = null;
        tapFiredRef.current = true;
        setPausedVideoId((prev) => (prev === videoId ? null : videoId));
      }, DOUBLE_TAP_MS - 60);
    },
    [handleLike]
  );

  const openProfile = useCallback(
    (targetUserId) => {
      router.push({
        pathname: '/userProfile',
        params: { userId: targetUserId },
      });
    },
    [router]
  );

  const openComments = useCallback((item) => {
    // 1-TAP FIX: pehle owner ka "comments lock" net se aane tak panel nahi khulta tha (slow net =
    // kai baar tap). Ab panel TURANT, lock peeche se check - band ho to panel band + message.
    Promise.resolve(checkVideoAction(item.userId, 'comments'))
      .then((chk) => {
        if (chk && !chk.ok) { setShowComments(false); Alert.alert('Comments Off', chk.message); }
      })
      .catch(() => {});
    // Purana data hata do, loader dikhao
    setComments([]);
    setReplyCommentId(null);
    setPendingComments([]);
    setPendingReplies({});
    setReplies({});
    setShowReplies({});
    setCommentsLoading(true);

    setSelectedVideoId(item.id);
    setSelectedVideoData(item);
    setShowComments(true);
  }, []);

  const openShare = useCallback((item) => {
    // share hamesha khula (lock sirf comments par) -> turant popup
    setSelectedShareVideo(item);
    setShowSharePopup(true);
  }, []);

  const openStar = useCallback((videoId) => {
    setSelectedVideoId(videoId);
    setShowStarPopup(true);
  }, []);

  const openMusic = useCallback(
    (item) => {
      router.push({
        pathname: '/musicDetails',
        params: {
          musicId: item.musicId || item.id,
          musicName: item.songName || 'Original Audio',
          username: item.username,
          profile: item.profile,
          audioUrl: item.audioUrl || item.songUrl || item.musicUrl,
        },
      });
    },
    [router]
  );

  // Sab handlers stable hain => actions object kabhi change nahi hota
  const actions = useMemo(
    () => ({
      onPress: handleItemPress,
      onLike: handleLike,
      onProfile: openProfile,
      onComments: openComments,
      onShare: openShare,
      onStar: openStar,
      onMusic: openMusic,
    }),
    [handleItemPress, handleLike, openProfile, openComments, openShare, openStar, openMusic]
  );

  const playStarAnimation = useCallback(() => {
    const { starScale, starOpacity, starRotate } = anims;

    // Total ~3 second: chhota -> bara, beech me chamak, last me fade out
    // (starRotate yahan shine value ki tarah use hota hai)
    starScale.setValue(0.5);
    starOpacity.setValue(0);
    starRotate.setValue(0);

    const shinePulse = Animated.sequence([
      Animated.timing(starRotate, { toValue: 1, duration: 300, useNativeDriver: true }),
      Animated.timing(starRotate, { toValue: 0, duration: 300, useNativeDriver: true }),
    ]);

    Animated.sequence([
      Animated.parallel([
        // chhota se bara (2.6 sec)
        Animated.timing(starScale, {
          toValue: 1.25,
          duration: 2600,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),

        Animated.timing(starOpacity, {
          toValue: 1,
          duration: 250,
          useNativeDriver: true,
        }),

        // chamak 4 baar
        Animated.sequence([shinePulse, shinePulse, shinePulse, shinePulse]),
      ]),

      // last me fade out (0.4 sec)
      Animated.parallel([
        Animated.timing(starOpacity, {
          toValue: 0,
          duration: 400,
          useNativeDriver: true,
        }),
        Animated.timing(starScale, {
          toValue: 1.4,
          duration: 400,
          useNativeDriver: true,
        }),
      ]),
    ]).start(() => {
      setStarAnimationVideoId(null);
    });
  }, [anims]);

  const handleStarSubmit = async () => {
    const user = auth.currentUser;

    if (!user) return;

    if (!selectedStar) {
      Alert.alert('Select Star');
      return;
    }

    if (myStars < selectedStar) {
      Alert.alert('Not enough Stars');
      return;
    }

    // Double-tap se 2 baar star na jaye
    if (starSending.current) return;
    starSending.current = true;

    try {
      setShowStarPopup(false);

      setStarAnimationCount(selectedStar);

      setStarAnimationVideoId(selectedVideoId);

      playStarAnimation();

      await callApi('/gift/video-star', {
        videoId: selectedVideoId,
        stars: selectedStar,
      });

      // myStars wallet snapshot se khud update hota hai
      // (pehle yahan manual minus hota tha => double minus ho jata tha)
    } catch (e) {
      __DEV__ && console.log(e);
      Alert.alert('Star', (e && e.message) || 'Could not send star');
    } finally {
      starSending.current = false;
    }
  };

  // Apni identity (comment/reply doc me copy)
  const myIdentity = useCallback(
    (uid2) => ({
      username: currentUserData.name,
      profilePic: currentUserData.photo,
      userId: uid2,
      verified: currentUserData.verified || false,
      verifiedColor: currentUserData.verifiedColor || 'white',
      faceVerified: isFaceVerified(currentUserData),
    }),
    [currentUserData]
  );

  // TURANT comment: list me usi pal dikhta hai, Firestore me save background me.
  // Return true = input saaf karo.
  const postComment = useCallback(
    (raw) => {
      const user = auth.currentUser;
      if (!user) {
        Alert.alert('Login Required');
        return false;
      }
      const text = String(raw || '').trim();
      if (!text || !selectedVideoId) return false;
      if (blockIfLiveText(text)) return false;

      const videoId = selectedVideoId;
      const ref = doc(collection(db, 'all_videos', videoId, 'comments')); // id pehle se pata
      const data = { text, ...myIdentity(user.uid), createdAt: serverTimestamp() };

      setPendingComments((p) => [{ ...data, id: ref.id, createdAt: null, likesCount: 0, _pending: true }, ...p]);
      setAllVideos((prev) =>
        prev.map((v) => (v.id === videoId ? { ...v, commentsCount: (Number(v.commentsCount) || 0) + 1 } : v))
      );

      Promise.all([
        setDoc(ref, data),
        updateDoc(doc(db, 'all_videos', videoId), { commentsCount: increment(1) }),
      ]).then(() => {
        // video wale ko Messages > Comments me dikhe
        notifyComment({ videoId, commentId: ref.id, text, me: { uid: user.uid, name: currentUserData.name, photo: currentUserData.photo } });
      }).catch((e) => {
        __DEV__ && console.log('COMMENT POST ERROR', e);
        setPendingComments((p) => p.filter((x) => x.id !== ref.id));
        setAllVideos((prev) =>
          prev.map((v) => (v.id === videoId ? { ...v, commentsCount: Math.max(0, (Number(v.commentsCount) || 1) - 1) } : v))
        );
        Alert.alert('Comment', 'Comment post nahi hua. Internet check karke dobara try karo.');
      });
      return true;
    },
    [selectedVideoId, myIdentity]
  );

  const postReply = useCallback(
    (raw) => {
      const user = auth.currentUser;
      if (!user) return false;
      const text = String(raw || '').trim();
      const targetCommentId = replyCommentId;
      if (!text || !selectedVideoId || !targetCommentId) return false;
      if (blockIfLiveText(text)) return false;

      const ref = doc(collection(db, 'all_videos', selectedVideoId, 'comments', targetCommentId, 'replies'));
      const data = { text, ...myIdentity(user.uid), createdAt: serverTimestamp() };

      setPendingReplies((p) => ({
        ...p,
        [targetCommentId]: [...(p[targetCommentId] || []), { ...data, id: ref.id, createdAt: null, _pending: true }],
      }));
      // reply turant dikhe -> us comment ke replies khol do
      setShowReplies((p) => (p[targetCommentId] ? p : { ...p, [targetCommentId]: true }));
      setReplyCommentId(null);

      setDoc(ref, data).catch((e) => {
        __DEV__ && console.log('REPLY POST ERROR', e);
        setPendingReplies((p) => ({
          ...p,
          [targetCommentId]: (p[targetCommentId] || []).filter((x) => x.id !== ref.id),
        }));
        Alert.alert('Reply', 'Reply post nahi hua. Internet check karke dobara try karo.');
      });
      return true;
    },
    [selectedVideoId, replyCommentId, myIdentity]
  );

  const cancelReply = useCallback(() => setReplyCommentId(null), []);

  const sendInput = useCallback(
    (text) => (replyCommentId ? postReply(text) : postComment(text)),
    [replyCommentId, postReply, postComment]
  );

  const deleteComment = useCallback(
    (commentId) => {
      Alert.alert('Delete Comment', 'Do you want to delete this comment?', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteDoc(
                doc(db, 'all_videos', selectedVideoId, 'comments', commentId)
              );

              setComments((prev) => prev.filter((item) => item.id !== commentId));

              await updateDoc(doc(db, 'all_videos', selectedVideoId), {
                commentsCount: increment(-1),
              });
            } catch (e) {
              __DEV__ && console.log(e);
            }
          },
        },
      ]);
    },
    [selectedVideoId]
  );

  const deleteReply = useCallback(
    async (commentId, replyId) => {
      try {
        await deleteDoc(
          doc(
            db,
            'all_videos',
            selectedVideoId,
            'comments',
            commentId,
            'replies',
            replyId
          )
        );

        setReplies((prev) => ({
          ...prev,
          [commentId]: prev[commentId]?.filter((item) => item.id !== replyId),
        }));
      } catch (e) {
        __DEV__ && console.log('Delete Reply Error', e);
      }
    },
    [selectedVideoId]
  );

  // "Reply" dabao -> input reply mode me + keyboard khule. Pending (abhi save ho raha) comment par nahi.
  const startReply = useCallback((item) => {
    if (!item || item._pending) return;
    setReplyCommentId(item.id);
    setTimeout(() => replyInputRef.current?.focus(), 50);
  }, []);

  const toggleReplies = useCallback((commentId) => {
    setShowReplies((prev) => ({ ...prev, [commentId]: !prev[commentId] }));
  }, []);

  const openCommentProfile = useCallback(
    (targetUserId) => {
      setShowComments(false);
      openProfile(targetUserId);
    },
    [openProfile]
  );

  // ======================================================
  // BACK (hardware + on-screen arrow same function)
  // ======================================================
  const targetForFrom = () => {
    if (from === 'userProfile') {
      return { pathname: '/userProfile', params: { userId: profileUserId } };
    }

    if (from === 'index') {
      return { pathname: '/index', params: { userId } };
    }

    if (from === 'messages') return '/messages';

    if (from === 'explore') return '/explore';

    if (from === 'chat') {
      return {
        pathname: '/chat',
        params: {
          userId,
          username: chatUsername,
          profileImg: chatProfileImg,
        },
      };
    }

    return null;
  };

  const goBack = () => {
    if (isGoingBackRef.current) return true;

    if (showSharePopup) {
      setShowSharePopup(false);
      return true;
    }

    if (showStarPopup) {
      setShowStarPopup(false);
      return true;
    }

    if (showComments) {
      setShowComments(false);
      return true;
    }

    isGoingBackRef.current = true;

    const target = targetForFrom();

    if (target) {
      // "explore" alag tab-navigator me hai, isliye navigate; baaki dismissTo
      if (from === 'explore') {
        router.navigate(target);
      } else {
        router.dismissTo(target);
      }

      isGoingBackRef.current = false;
      return true;
    }

    // Unknown "from" - plain stack pop
    if (router.canGoBack()) {
      router.back();
      setTimeout(() => {
        isGoingBackRef.current = false;
      }, 400);
      return true;
    }

    isGoingBackRef.current = false;
    return false;
  };

  useEffect(() => {
    const backHandler = scopedBackHandler('/allvideo', 'hardwareBackPress', goBack);

    return () => backHandler.remove();
  }, [
    showComments,
    showStarPopup,
    showSharePopup,
    from,
    userId,
    chatUsername,
    chatProfileImg,
  ]);

  // ======================================================
  // RENDER HELPERS
  // ======================================================
  const renderVideo = useCallback(
    ({ item, index: i }) => (
      <VideoItem
        item={item}
        isActive={i === activeVideo}
        isNext={screenFocused && i === activeVideo + 1}
        isFocused={screenFocused}
        isPaused={pausedVideoId === item.id}
        isLiked={!!localLikes[item.id]}
        showHeart={heartVideoId === item.id}
        showStar={starAnimationVideoId === item.id}
        starCount={starAnimationCount}
        actions={actions}
        anims={anims}
      />
    ),
    [
      screenFocused,
      activeVideo,
      pausedVideoId,
      localLikes,
      heartVideoId,
      starAnimationVideoId,
      starAnimationCount,
      actions,
      anims,
    ]
  );

  const renderComment = useCallback(
    ({ item }) => (
      <CommentItem
        item={item}
        replies={liveReplies[item.id]}
        expanded={!!showReplies[item.id]}
        isOwner={uid === item.userId}
        myUid={uid}
        videoId={selectedVideoId}
        onProfile={openCommentProfile}
        onToggleReplies={toggleReplies}
        onDeleteComment={deleteComment}
        onDeleteReply={deleteReply}
        onReply={startReply}
      />
    ),
    [liveReplies, showReplies, uid, selectedVideoId, openCommentProfile, toggleReplies, deleteComment, deleteReply, startReply]
  );


  return (
    <View style={styles.container}>
      <StatusBar translucent backgroundColor="transparent" barStyle="light-content" />
      <StarToastView />

      {/* TOP BLACK STATUS BAR AREA */}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: statusBarH,
          backgroundColor: '#000',
          zIndex: 2000,
          elevation: 30,
        }}
      />

      {/* Top Black Header */}
      <View style={styles.header} />

      {/* Video list */}
      <FlatList
        ref={flatListRef}
        data={videoData}
        renderItem={renderVideo}
        keyExtractor={keyExtractor}
        getItemLayout={getItemLayout}
        initialScrollIndex={startIndex}
        snapToInterval={ITEM_HEIGHT}
        snapToAlignment="start"
        decelerationRate="fast"
        disableIntervalMomentum
        viewabilityConfig={VIEWABILITY_CONFIG}
        onViewableItemsChanged={onViewRef.current}
        initialNumToRender={2}
        maxToRenderPerBatch={2}
        // SMOOTH: har cell me ek player hai -> windowSize = kitne player/decoder ek saath.
        // Phone ke hisaab se (weak phone par kam); pehle fixed 5 tha.
        windowSize={PERF.cfg().listWindow}
        removeClippedSubviews={false}
        updateCellsBatchingPeriod={50}
        showsVerticalScrollIndicator={false}
        bounces={false}
        overScrollMode="never"
      />

      {/* DOUBLE-TAP DIL (Instagram jaisa, peela -> gulabi) */}
      <TapHearts ref={tapHeartsRef} />

      {/* COMMENTS */}
      {showComments && (
        <View style={styles.commentsPanel}>
          {selectedVideoData && (
            <View style={styles.commentsHeader}>
              <Image
                source={{ uri: selectedVideoData.profile || DEFAULT_AVATAR }}
                style={styles.commentsHeaderAvatar}
              />

              <View style={styles.commentsHeaderBody}>
                <View style={styles.rowCenter}>
                  <Text style={styles.commentsHeaderUser}>
                    @{selectedVideoData.username}
                  </Text>

                  <VerifiedBadge uid={selectedVideoData.userId} verified={!!selectedVideoData.verified} face={isFaceVerified(selectedVideoData)} color={selectedVideoData.verifiedColor}
                      box={18}
                      icon={16}
                      tick={10}
                      top={4.6}
                      left={4.2}
                    />
                </View>

                <Text style={styles.commentsHeaderCaption} numberOfLines={2}>
                  {selectedVideoData.caption}
                </Text>
              </View>
            </View>
          )}

          {commentsLoading ? (
            <View style={styles.commentsLoadingBox}>
              <ActivityIndicator size="large" color="#FFD700" />
            </View>
          ) : (
            <FlatList
              data={liveComments}
              style={styles.commentsList}
              contentContainerStyle={styles.commentsListContent}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              showsVerticalScrollIndicator={false}
              keyExtractor={keyExtractor}
              renderItem={renderComment}
              initialNumToRender={8}
              maxToRenderPerBatch={8}
              windowSize={7}
              removeClippedSubviews={false}
            />
          )}

          <CommentInputBar
            inputRef={replyInputRef}
            photo={currentUserData.photo}
            placeholder={replyCommentId ? 'Write reply...' : 'Comment...'}
            keyboardHeight={keyboardHeight}
            onSend={sendInput}
            onBlurEmpty={cancelReply}
          />
        </View>
      )}

      {/* SHARE POPUP */}
      {showSharePopup && (
        <View style={styles.sharePopupContainer}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setShowSharePopup(false)}
          />

          <View style={styles.sharePopup}>
            <View style={styles.shareHeader}>
              <Text style={styles.shareTitle}>Share to</Text>
              <TouchableOpacity
                onPress={() => setShowSharePopup(false)}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              >
                <Ionicons name="chevron-down" size={24} color="#fff" />
              </TouchableOpacity>
            </View>

            {/* Row 1: apps */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.shareAppsRow}
              keyboardShouldPersistTaps="handled"
            >
              {SHARE_APPS.map((a) => (
                <TouchableOpacity
                  key={a.key}
                  style={styles.shareItem}
                  activeOpacity={0.7}
                  onPress={() => onSharePick(a.key)}
                >
                  <View style={[styles.shareCircle, { backgroundColor: a.bg }]}>
                    {a.lib === 'ion' ? (
                      <Ionicons name={a.icon} size={28} color={a.color} />
                    ) : (
                      <MaterialCommunityIcons name={a.icon} size={28} color={a.color} />
                    )}
                  </View>
                  <Text style={styles.shareItemText} numberOfLines={2}>{a.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {/* Row 2: actions */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.shareAppsRow}
              keyboardShouldPersistTaps="handled"
            >
              <TouchableOpacity
                style={styles.shareItem}
                activeOpacity={0.7}
                onPress={() => {
                  setShowSharePopup(false);
                  // Save Logic
                }}
              >
                <View style={styles.shareCircleDark}>
                  <Ionicons name="download" size={24} color="#fff" />
                </View>
                <Text style={styles.shareItemText}>Save</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.shareItem}
                activeOpacity={0.7}
                onPress={() => {
                  const id = selectedShareVideo?.id;
                  setShowSharePopup(false);
                  if (id) copyVideoLink(id);
                }}
              >
                <View style={styles.shareCircleDark}>
                  <Ionicons name="link" size={24} color="#fff" />
                </View>
                <Text style={styles.shareItemText}>Copy link</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.shareItem}
                activeOpacity={0.7}
                onPress={() => {
                  setShowSharePopup(false);
                  router.push({
                    pathname: '/report',
                    params: { videoId: selectedShareVideo?.id },
                  });
                }}
              >
                <View style={styles.shareCircleDark}>
                  <Ionicons name="warning" size={24} color="#fff" />
                </View>
                <Text style={styles.shareItemText}>Report</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      )}

      {/* STAR POPUP */}
      {showStarPopup && (
        <View style={styles.starPopupContainer}>
          <View style={styles.starPopup}>
            {/* LEVEL BAR */}
            <LevelBar
              totalSpent={myTotalSpent}
              levelStars={myLevelStars}
              walletLevel={myWalletLevel}
              onUpgrade={() => { setShowStarPopup(false); try { router.push('/wallet'); } catch (e) {} }}
            />

            {/* MY STARS */}
            <View style={styles.myStarBox}>
              <Image source={STAR_LOGO} style={styles.myStarImage} />
              <Text style={styles.myStarText}>{myStars}</Text>
            </View>

            {/* STAR CARDS */}
            <View style={styles.starRow}>
              {STAR_OPTIONS.map((n) => (
                <TouchableOpacity
                  key={n}
                  style={[styles.starCard, selectedStar === n && styles.activeStar]}
                  onPress={() => setSelectedStar(n)}
                >
                  <Image source={STAR_LOGO} style={styles.popupStarImage} />
                  <Text style={styles.starValue}>x{n}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity style={styles.starSubmitBtn} onPress={handleStarSubmit}>
              <Text style={styles.starSubmitText}>StarUp</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      <TouchableOpacity
        style={styles.backButton}
        onPress={() => {
          const handled = goBack();

          // Absolute last resort so the user is never stuck on this screen.
          if (!handled) {
            router.replace('/');
          }
        }}
      >
        <Ionicons name="arrow-back" size={30} color="#fff" />
      </TouchableOpacity>

      {/* Bottom Comment Box */}
      <View style={styles.commentBox}>
        <View style={styles.yellowCircle} />
        <Text style={styles.commentText}>Add comment...</Text>
      </View>
    </View>
  );
}

// ======================================================
// STYLES (duplicate keys hata diye - jo last wale the wahi rakhe,
// isliye look bilkul same hai)
// ======================================================
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'black' },
  header: {
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000',
    paddingTop: 10,
  },
  videoContainer: { height: ITEM_HEIGHT, width },

  playerWrap: { width: '100%', height: '100%', backgroundColor: '#000' },
  video: { width: '100%', height: '93%' },
  poster: { position: 'absolute', top: 0, left: 0 },

  sideBar: {
    position: 'absolute',
    right: 3,
    bottom: 70,
    alignItems: 'center',
    zIndex: 999,
  },

  bottomInfo: {
    position: 'absolute',
    left: 12,
    bottom: 75,
    width: width * 0.7,
    zIndex: 999,
  },

  userName: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 3,
  },

  caption: { color: 'white' },

  commentBox: {
    height: 95.2,
    backgroundColor: '#111',
    justifyContent: 'center',
    paddingLeft: 20,
  },

  commentText: { color: '#888', marginBottom: 45, paddingLeft: 20 },

  profileImage: {
    width: 50,
    height: 50,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#ffffff',
  },

  iconBox: { marginBottom: 14, alignItems: 'center' },

  iconShadow: {
    textShadowColor: 'rgba(0,0,0,0.35)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },

  videoLoading: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
    zIndex: 9999,
  },

  videoError: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000',
    zIndex: 9999,
  },

  loadingText: {
    color: '#fff',
    fontSize: 14,
    marginTop: 12,
    fontWeight: '500',
  },

  iconText: {
    color: '#ffffff',
    fontWeight: '700',
    marginTop: 2,
    fontSize: 14,
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },

  starImage: { width: 65, height: 65, resizeMode: 'contain' },

  starText: {
    color: '#fffef7',
    fontSize: 13,
    fontWeight: 'bold',
    marginTop: 0,
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },

  backButton: { position: 'absolute', top: 50, left: 15, zIndex: 999 },

  yellowCircle: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#FFD700',
    position: 'absolute',
    top: 15,
    left: 20,
  },

  heartPopup: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 9999,
  },

  starBurst: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 99999,
    elevation: 99999,
  },

  // ----- comments -----
  commentsPanel: {
    position: 'absolute',
    bottom: 32,
    left: 0,
    right: 0,
    height: height * 0.6,
    backgroundColor: '#000',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    zIndex: 999,
  },

  commentsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 15,
    paddingTop: 15,
    paddingBottom: 12,
    borderBottomWidth: 0.5,
    borderBottomColor: '#333',
  },

  commentsHeaderAvatar: { width: 45, height: 45, borderRadius: 22 },
  commentsHeaderBody: { marginLeft: 10, flex: 1 },
  commentsHeaderUser: { color: '#fff', fontWeight: 'bold', fontSize: 15 },
  commentsHeaderCaption: { color: '#ccc', marginTop: 3 },

  commentsLoadingBox: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  commentsList: { marginTop: 10, flex: 1 },
  commentsListContent: { paddingBottom: 90 },

  commentRow: {
    flexDirection: 'row',
    padding: 12,
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },

  commentAvatar: { width: 40, height: 40, borderRadius: 20 },
  commentBody: { marginLeft: 10, flex: 1 },
  commentUser: { color: '#fff', fontWeight: 'bold' },
  commentContent: { color: '#fff' },
  commentMeta: { color: '#c3c2be', fontSize: 13, marginTop: 5 },
  commentMenu: { paddingLeft: 10, paddingTop: 5 },

  replyRow: { flexDirection: 'row', marginTop: 10, marginLeft: 35 },
  replyAvatar: { width: 30, height: 30, borderRadius: 15 },
  replyBody: { marginLeft: 8 },
  replyUser: { color: '#fff', fontWeight: 'bold', fontSize: 13 },
  replyText: { color: '#ddd' },
  replyMenu: { position: 'absolute', right: -190, top: 5, padding: 5 },

  rowCenter: { flexDirection: 'row', alignItems: 'center' },

  commentInputBar: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 15,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#111',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 30,
    zIndex: 99999,
    elevation: 99999,
  },

  commentInputAvatar: { width: 35, height: 35, borderRadius: 18, marginRight: 10 },
  commentInputField: { flex: 1, color: '#fff' },

  // ----- star popup -----
  starPopupContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
    zIndex: 9999,
  },

  starPopup: {
    width: '100%',
    height: 340,
    backgroundColor: '#111',
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
    paddingTop: 20,
    paddingHorizontal: 20,
  },

  myStarBox: {
    flexDirection: 'row',
    alignItems: 'center',
    top: -10,
    left: 0,
    marginBottom: 20,
  },

  myStarImage: { width: 45, height: 45, resizeMode: 'contain' },

  myStarText: {
    color: '#FFD700',
    fontSize: 24,
    fontWeight: 'bold',
    marginLeft: -5,
  },

  starRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: -23,
  },

  starCard: {
  width: 90,
  height: 100,
  backgroundColor: 'transparent',
  borderRadius: 20,
  justifyContent: 'center',
  alignItems: 'center',
},

  activeStar: {
    borderWidth: 3,
    borderColor: '#FFD700',
    shadowColor: '#FFD700',
    shadowOpacity: 1,
    shadowRadius: 15,
    elevation: 15,
  },

  popupStarImage: {
    width: 90,
    height: 90,
    resizeMode: 'contain',
    marginTop: -15,
  },

  starValue: {
    color: '#131313',
    fontWeight: 'bold',
    fontSize: 15,
    marginTop: -45,
  },

  starSubmitBtn: {
    backgroundColor: '#FFD700',
    paddingVertical: 14,
    borderRadius: 30,
    marginTop: 30,
    alignSelf: 'center',
    width: 180,
  },

  starSubmitText: { color: '#000', fontWeight: 'bold', textAlign: 'center' },

  // ----- share popup -----
  sharePopupContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 25,
    height,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
    zIndex: 9999,
  },

  sharePopup: {
    backgroundColor: '#1c1c1e',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 16,
    paddingBottom: 24,
  },

  shareHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginBottom: 14,
  },
  shareTitle: { color: '#fff', fontSize: 16, fontWeight: 'bold' },
  shareAppsRow: { paddingHorizontal: 10, paddingVertical: 10 },
  shareItem: { width: 74, alignItems: 'center', marginHorizontal: 2 },
  shareCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
  },
  shareCircleDark: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#3a3a3c',
    justifyContent: 'center',
    alignItems: 'center',
  },
  shareItemText: { color: '#ddd', fontSize: 11, marginTop: 6, textAlign: 'center' },

  actionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 15,
  },

  reportBtn: {
    backgroundColor: '#ff3333',
    width: '48%',
    paddingVertical: 10,
    borderRadius: 12,
  },

  saveBtn: {
    backgroundColor: '#3498db',
    width: '48%',
    paddingVertical: 10,
    borderRadius: 12,
  },

  reportText: {
    color: '#fff',
    fontWeight: 'bold',
    textAlign: 'center',
    fontSize: 14,
  },

  saveText: {
    color: '#fff',
    fontWeight: 'bold',
    textAlign: 'center',
    fontSize: 14,
  },

  shareBtn: {
    backgroundColor: '#FFD700',
    width: 230,
    height: 45,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 5,
    marginRight: 0,
    marginTop: 0,
    marginBottom: 0,
  },

  shareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },

  logoBtn: {
    width: 60,
    height: 60,
    borderRadius: 45,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000',
  },

  shareLogo: { width: 100, height: 100, borderRadius: 25, resizeMode: 'cover' },

  shareText: {
    color: '#000',
    fontWeight: 'bold',
    fontSize: 18,
    textAlign: 'center',
  },

  // ----- bottom info / music -----
  userRow: { flexDirection: 'row', alignItems: 'center' },

  musicRow: { flexDirection: 'row', alignItems: 'center', marginTop: 10 },

  musicDiscOuter: { marginRight: 10 },

  vinylDisc: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#000',
    justifyContent: 'center',
    alignItems: 'center',
  },

  musicCenterImage: { width: 22, height: 22, borderRadius: 11 },

  musicDot: {
    position: 'absolute',
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#fff',
  },

  musicTextContainer: { width: 180, overflow: 'hidden' },

  musicText: { color: '#fff', fontSize: 13 },
});
