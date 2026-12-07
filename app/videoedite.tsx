import { notifyComment } from '../utils/activityNotify';
import { blockIfProfane } from "../utils/guardText";
import { notifyVideoLike } from "../utils/pushNotify";
import StarToastView from "../utils/StarToastView";
import { rewardShare } from "../utils/shareReward";
import React, { useEffect, useMemo, useRef, useState } from 'react';
import PERF from '../utils/devicePerf';
import { pickVideoUri, isHlsUri, fixCdn } from '../utils/videoSource';
import { Image as ExpoImage } from 'expo-image';

import {
  ActivityIndicator,
  Alert,
  Animated,
  BackHandler,
  Dimensions,
  Easing,
  FlatList,
  Keyboard,
  Modal,
  Pressable,
  Platform,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Image from '../components/FastImage'; // MEMORY/CRASH FIX: expo-image (downsample + cache) instead of RN Image
import { scopedBackHandler } from '../utils/scopedBack';

import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { VideoView, useVideoPlayer } from 'expo-video';

import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from '@react-native-firebase/firestore';

import { db, auth } from './firebaseConfig';
import { takeVideoListCache } from '../utils/videoListCache';
import { callApi } from '../utils/api';
import { clearUserVideosCache } from '../utils/userVideos';
import { MAX_PINNED, setVideoPinned } from '../utils/pinnedVideos';
import { CommentLike } from '../components/home/CommentLike';
import { getAuth, onAuthStateChanged } from '@react-native-firebase/auth';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useRouter } from '../utils/safeRouter';
import UserTick from '../components/UserTick';

const { height, width } = Dimensions.get('screen');

// Ek video item ki asli height. getItemLayout aur videoContainer dono yahi use karte hain.
const ITEM_HEIGHT = height - 77.2;

// Stable (module-level) taaki FlatList har render par naye function na paaye
const COMMENTS_LIMIT = 50;
const VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 70 };
const videoKeyExtractor = (item) => String(item.id);
const videoGetItemLayout = (_, i) => ({ length: ITEM_HEIGHT, offset: ITEM_HEIGHT * i, index: i });
const idKeyExtractor = (item) => item.id;

const DEFAULT_AVATAR = 'https://cdn-icons-png.flaticon.com/512/3135/3135715.png';

// auth: firebaseConfig se (initializeApp ke baad bana hua). Top par getAuth() "No Firebase App" crash deta tha.

// Count short form me: 813 -> 813, 19200 -> 19.2K, 1200000 -> 1.2M (index.tsx jaisa)
const formatCount = (n) => {
  const num = Number(n) || 0;
  if (num >= 1000000) return (num / 1000000).toFixed(num >= 10000000 ? 0 : 1).replace(/\.0$/, '') + 'M';
  if (num >= 1000) return (num / 1000).toFixed(num >= 100000 ? 0 : 1).replace(/\.0$/, '') + 'K';
  return String(num);
};

/* ---------------- Verified badge ---------------- */

const VerifiedBadge = ({ color, size = 18, verified = true, uid }: any) =>
  !verified ? (
    <UserTick uid={uid} size={size} />
  ) : color === 'yellow' ? (
    <UserTick verified verifiedColor="yellow" size={size} style={{ marginLeft: 1 }} />
  ) : (
  <View
    style={{
      marginLeft: 5,
      width: size,
      height: size,
      justifyContent: 'center',
      alignItems: 'center',
    }}
  >
    <MaterialCommunityIcons
      name="check-decagram"
      size={size}
      color="#ffffff"
    />
    <Ionicons
      name="checkmark"
      size={size * 0.55}
      color="#131212"
      style={{ position: 'absolute', top: size * 0.26, left: size * 0.23 }}
    />
  </View>
  );

/* ---------------- Single video player ---------------- */

// SPEED FIX (pehle): har item ka poora player original (full quality) video ek saath load
// karta tha, bina cache / buffer setting ke -> 3-5 bhaari videos ek saath download = sab atakti thin.
// Ab feed jaisa:
//   - quality net ke hisaab se (720 / 480 / 360, HLS ho to wahi)  -> pickVideoUri + PERF
//   - video phone me cache (dobara dekhne / loop par net nahi)
//   - chalti video = bada buffer, agli = chhota
//   - pehla frame aane tak poster (kaala screen nahi)
//   - net jaane par khud dobara try
const VideoPlayerItem = React.memo(
  ({ uri, thumbnail, active }) => {
    const [isLoading, setIsLoading] = useState(false);
    const [hasError, setHasError] = useState(false);
    const [ready, setReady] = useState(false);

    const source = useMemo(() => ({ uri, useCaching: !isHlsUri(uri) }), [uri]);

    const player = useVideoPlayer(source, (p) => {
      p.loop = true;
      p.muted = true;
      try { p.bufferOptions = PERF.cfg().buffers.near; } catch (e) {}
    });

    useEffect(() => {
      if (!player) return;
      try {
        const B = PERF.cfg().buffers;
        player.bufferOptions = active ? B.active : B.near;
      } catch (e) {}
    }, [active, player]);

    useEffect(() => {
      if (!player) return;

      if (active) {
        setHasError(false);
        setIsLoading(player.status !== 'readyToPlay');
        try {
          player.muted = false;
          player.play();
        } catch (error) {
          setIsLoading(false);
          setHasError(true);
        }
      } else {
        setIsLoading(false);
        setHasError(false);
        // Player pehle release ho sakta hai (unmount / back), isliye safe.
        try {
          player.pause();
          player.muted = true;
        } catch (error) {}
      }
    }, [active, player]);

    useEffect(() => {
      if (!player) return;

      const statusSubscription = player.addListener(
        'statusChange',
        ({ status }) => {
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
            setIsLoading(false);
            setHasError(true);
          }
        }
      );

      const playingSubscription = player.addListener(
        'playingChange',
        ({ isPlaying }) => {
          if (isPlaying) setReady(true);
          if (!active) {
            setIsLoading(false);
            return;
          }
          if (isPlaying) {
            setIsLoading(false);
            setHasError(false);
          }
        }
      );

      return () => {
        try { statusSubscription.remove(); } catch (e) {}
        try { playingSubscription.remove(); } catch (e) {}
      };
    }, [player, active]);

    // Chalte-chalte ruki = net kamzor -> agli videos halki quality
    const wasStalledRef = useRef(false);
    useEffect(() => {
      const stalled = active && ready && isLoading && !hasError;
      if (stalled && !wasStalledRef.current) {
        try { PERF.reportStall(); } catch (e) {}
      }
      wasStalledRef.current = stalled;
    }, [active, ready, isLoading, hasError]);

    // Net gaya / aaya: khud dobara try (1.5s, 3s, 6s, phir har 8s)
    const retryRef = useRef(0);
    useEffect(() => {
      if (!hasError) { retryRef.current = 0; return; }
      if (!active || !player) return;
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
              try { player.muted = false; player.play(); } catch (e) {}
            })
            .catch(() => {});
        } catch (e) {}
      }, delay);
      return () => clearTimeout(t);
    }, [hasError, active, player, source]);

    return (
      <View style={{ width: '100%', height: '100%', backgroundColor: '#000' }}>
        <VideoView
          player={player}
          style={styles.video}
          contentFit="cover"
          nativeControls={false}
          allowsFullscreen={false}
          allowsPictureInPicture={false}
          showsTimecodes={false}
          onFirstFrameRender={() => setReady(true)}
        />

        {!ready && !!thumbnail && (
          <ExpoImage
            source={fixCdn(thumbnail)}
            style={[styles.video, { position: 'absolute', top: 0, left: 0 }]}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={0}
            pointerEvents="none"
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
            <Text style={styles.loadingText}>Looking for network...</Text>
          </View>
        )}
      </View>
    );
  },
  (prev, next) =>
    prev.uri === next.uri && prev.active === next.active && prev.thumbnail === next.thumbnail
);

/* ---------------- Main screen ---------------- */

export default function App() {
  const router = useRouter();

  const { videos, index, userId, videoId: openVideoId } = useLocalSearchParams();
  const profileUserId = userId ? String(userId) : undefined;

  /* animated values */
  const rotateAnim = useRef(new Animated.Value(0)).current;
  const textAnim = useRef(new Animated.Value(0)).current;
  const keyboardHeight = useRef(new Animated.Value(0)).current;

  const starScale = useRef(new Animated.Value(0)).current;
  const starRotate = useRef(new Animated.Value(0)).current;
  const starOpacity = useRef(new Animated.Value(0)).current;
  const starJump = useRef(new Animated.Value(0)).current;
  const starTilt = useRef(new Animated.Value(0)).current;

  /* state */
  // Poori list memory cache se (40+ video bhi scroll honge)
  const cachedList = useRef(userId ? takeVideoListCache(`own:${String(userId)}`) : null).current;
  const initialIndex = useRef(
    cachedList && cachedList.length && openVideoId
      ? Math.max(cachedList.findIndex((v) => v.id === String(openVideoId)), 0)
      : Number(index) || 0
  ).current;

  const [allVideos, setAllVideos] = useState(() => {
    if (cachedList && cachedList.length) return cachedList;
    try {
      return videos ? JSON.parse(String(videos)) : [];
    } catch (e) {
      console.log('VIDEOS PARSE ERROR =', e);
      return [];
    }
  });

  const [activeVideo, setActiveVideo] = useState(initialIndex);
  const [screenFocused, setScreenFocused] = useState(true);

  const [localLikes, setLocalLikes] = useState({});
  const [blockedUsers, setBlockedUsers] = useState([]);
  const [myStars, setMyStars] = useState(0);
  const [starAnimationVideoId, setStarAnimationVideoId] = useState(null);

  const [menuVideo, setMenuVideo] = useState(null); // 3-dot menu (Pin / Delete)
  const [showComments, setShowComments] = useState(false);
  const [selectedVideoId, setSelectedVideoId] = useState(null);
  const [selectedVideoData, setSelectedVideoData] = useState(null);
  const [commentText, setCommentText] = useState('');
  const [comments, setComments] = useState([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [replyCommentId, setReplyCommentId] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [replies, setReplies] = useState({});
  const [showReplies, setShowReplies] = useState({});

  // Likes list (kis kis ne like kiya)
  const [showLikes, setShowLikes] = useState(false);
  const [likesVideoId, setLikesVideoId] = useState(null);
  const [likesList, setLikesList] = useState([]);
  const [likesLoading, setLikesLoading] = useState(false);

  const [showSharePopup, setShowSharePopup] = useState(false);
  const [selectedShareVideo, setSelectedShareVideo] = useState(null);

  const [currentUserData, setCurrentUserData] = useState({
    name: 'User',
    photo: DEFAULT_AVATAR,
    verified: false,
    verifiedColor: 'white',
  });

  /* refs */
  const flatListRef = useRef(null);
  const replyInputRef = useRef(null);
  const deletingRef = useRef(false);
  const isLeavingRef = useRef(false);
  const focusedRef = useRef(true);
  const loadedLikeIdsRef = useRef(new Set());
  const likeUserCacheRef = useRef({});

  const viewabilityConfig = VIEWABILITY_CONFIG;
  const replyUnsubsRef = useRef({});

  const onViewRef = useRef(({ viewableItems }) => {
    if (viewableItems.length > 0 && viewableItems[0].index != null) {
      setActiveVideo(viewableItems[0].index);
    }
  });

  const videoData = React.useMemo(
    () => allVideos.filter((item) => !blockedUsers.includes(item.userId)),
    [allVideos, blockedUsers]
  );

  const videoDataRef = useRef(videoData);
  videoDataRef.current = videoData;

  /* ============ BACK NAVIGATION (main fix) ============ */

  const goBack = React.useCallback(() => {
    // Double tap / double back guard
    if (isLeavingRef.current) return;
    isLeavingRef.current = true;

    Keyboard.dismiss();
    setShowComments(false);
    setShowLikes(false);
    setShowSharePopup(false);

    // Sab videos turant pause + mute
    setScreenFocused(false);

    // Ek frame ruko taaki pause apply ho jaye, phir navigate
    requestAnimationFrame(() => {
      try {
        if (router.canGoBack()) {
          router.back();
        } else {
          router.replace({
            pathname: '../Profile',
            params: profileUserId ? { userId: profileUserId } : {},
          });
        }
      } catch (e) {
        console.log('BACK ERROR =', e);
      }
    });

    // Agar kisi wajah se screen par hi reh gaye to sab wapas normal
    setTimeout(() => {
      isLeavingRef.current = false;
      if (focusedRef.current) {
        setScreenFocused(true);
      }
    }, 1000);
  }, [router, profileUserId]);

  // Hardware back button
  useEffect(() => {
    const backAction = () => {
      if (showSharePopup) {
        setShowSharePopup(false);
        return true;
      }
      if (showLikes) {
        setShowLikes(false);
        return true;
      }
      if (showComments) {
        setShowComments(false);
        return true;
      }
      goBack();
      return true;
    };

    const backHandler = scopedBackHandler('/videoedite', 'hardwareBackPress', backAction);
    return () => backHandler.remove();
  }, [showComments, showSharePopup, showLikes, goBack]);

  // Focus aane par videos chalao, jaane par pause. activeVideo reset nahi hota.
  useFocusEffect(
    React.useCallback(() => {
      focusedRef.current = true;
      isLeavingRef.current = false;
      setScreenFocused(true);

      return () => {
        focusedRef.current = false;
        setScreenFocused(false);
      };
    }, [])
  );

  /* ============ Animations ============ */

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(rotateAnim, {
        toValue: 1,
        duration: 2200,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, []);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(textAnim, { toValue: -180, duration: 5000, useNativeDriver: true }),
        Animated.timing(textAnim, { toValue: 0, duration: 0, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, []);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      Animated.timing(keyboardHeight, {
        toValue: e.endCoordinates.height,
        duration: 250,
        useNativeDriver: false,
      }).start();
    });

    const hide = Keyboard.addListener('keyboardDidHide', () => {
      Animated.timing(keyboardHeight, {
        toValue: 0,
        duration: 250,
        useNativeDriver: false,
      }).start();
    });

    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const playStarAnimation = () => {
    starScale.setValue(0.2);
    starOpacity.setValue(0);
    starRotate.setValue(0);
    starJump.setValue(40);
    starTilt.setValue(0);

    Animated.parallel([
      Animated.spring(starScale, { toValue: 1.3, friction: 3, tension: 120, useNativeDriver: true }),
      Animated.timing(starOpacity, { toValue: 1, duration: 150, useNativeDriver: true }),
      Animated.timing(starRotate, {
        toValue: 1,
        duration: 1200,
        easing: Easing.out(Easing.exp),
        useNativeDriver: true,
      }),
      Animated.timing(starTilt, { toValue: 1, duration: 1200, useNativeDriver: true }),
      Animated.spring(starJump, { toValue: -50, friction: 4, useNativeDriver: true }),
    ]).start(() => {
      Animated.sequence([
        Animated.spring(starScale, { toValue: 1.6, friction: 3, useNativeDriver: true }),
        Animated.delay(700),
        Animated.parallel([
          Animated.timing(starOpacity, { toValue: 0, duration: 500, useNativeDriver: true }),
          Animated.timing(starScale, { toValue: 2, duration: 500, useNativeDriver: true }),
        ]),
      ]).start(() => {
        setStarAnimationVideoId(null);
      });
    });
  };

  /* ============ Firebase: user / wallet / blocked / likes ============ */

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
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
          });
        }
      } catch (e) {
        console.log('USER LOAD ERROR =', e);
      }
    });
    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    const user = auth.currentUser;
    if (!user) return;

    const unsubscribe = onSnapshot(
      doc(db, 'wallets', user.uid),
      (snap) => {
        if (snap.exists()) setMyStars(snap.data().stars || 0);
      },
      (e) => console.log('WALLET ERROR =', e)
    );
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const user = auth.currentUser;
    if (!user) return;

    const q = query(collection(db, 'blockedUsers'), where('blockerId', '==', user.uid));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const arr = [];
        snapshot.forEach((d) => {
          const data = d.data();
          if (data.blockedUserId) arr.push(data.blockedUserId);
        });
        setBlockedUsers(arr);
      },
      (e) => console.log('BLOCKED ERROR =', e)
    );
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const user = auth.currentUser;
    if (!user) return;

    const newVideos = allVideos.filter((video) => !loadedLikeIdsRef.current.has(video.id));
    if (newVideos.length === 0) return;

    let cancelled = false;

    const loadLikes = async () => {
      const results = await Promise.all(
        newVideos.map(async (video) => {
          loadedLikeIdsRef.current.add(video.id);
          try {
            const snap = await getDoc(doc(db, 'all_videos', video.id, 'likes', user.uid));
            return [video.id, snap.exists()];
          } catch (e) {
            return [video.id, false];
          }
        })
      );

      if (cancelled) return;

      setLocalLikes((prev) => {
        const next = { ...prev };
        results.forEach(([id, liked]) => {
          next[id] = liked;
        });
        return next;
      });
    };

    loadLikes();
    return () => {
      cancelled = true;
    };
  }, [allVideos]);

  /* ============ Comments + replies listeners ============ */

  useEffect(() => {
    if (!selectedVideoId || !showComments) return;

    const q = query(
      collection(db, 'all_videos', selectedVideoId, 'comments'),
      orderBy('createdAt', 'desc'),
      limit(COMMENTS_LIMIT)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        setComments(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
        setCommentsLoading(false);
      },
      (e) => {
        console.log('COMMENTS ERROR =', e);
        setCommentsLoading(false);
      }
    );
    return () => unsubscribe();
  }, [selectedVideoId, showComments]);

  // Replies: har comment ka listener sirf EK baar lagta hai. Pehle comments badalte hi
  // saare listeners band hokar dobara lagte the (lag + extra Firestore reads).
  useEffect(() => {
    if (!selectedVideoId || !showComments) return;

    const map = replyUnsubsRef.current;
    const wanted = new Set(comments.map((c) => c.id));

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
        },
        (e) => console.log('REPLIES ERROR =', e)
      );
    });
  }, [comments, selectedVideoId, showComments]);

  // Sheet band / video badalne par saare reply listeners band
  useEffect(() => {
    return () => {
      Object.values(replyUnsubsRef.current).forEach((unsub: any) => unsub());
      replyUnsubsRef.current = {};
    };
  }, [selectedVideoId, showComments]);

  /* ============ Likes list listener ============ */

  useEffect(() => {
    if (!showLikes || !likesVideoId) return;

    let cancelled = false;

    const q = query(
      collection(db, 'all_videos', likesVideoId, 'likes'),
      limit(200)
    );

    const unsubscribe = onSnapshot(
      q,
      async (snap) => {
        const entries = snap.docs.map((d) => {
          const data = d.data();
          return {
            uid: data.userId || d.id,
            time: data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now(),
          };
        });

        // Jin users ka data cache me nahi hai sirf unhe fetch karo
        const missing = entries
          .map((e) => e.uid)
          .filter((uid) => !likeUserCacheRef.current[uid]);

        await Promise.all(
          missing.map(async (uid) => {
            try {
              const u = await getDoc(doc(db, 'users', uid));
              const data = u.exists() ? u.data() : {};
              likeUserCacheRef.current[uid] = {
                username: data.username || 'User',
                photo: data.profileImg || DEFAULT_AVATAR,
                verified: !!data.verified,
                verifiedColor: data.verifiedColor || 'white',
              };
            } catch (e) {
              likeUserCacheRef.current[uid] = {
                username: 'User',
                photo: DEFAULT_AVATAR,
                verified: false,
                verifiedColor: 'white',
              };
            }
          })
        );

        if (cancelled) return;

        setLikesList(
          entries
            .sort((a, b) => b.time - a.time)
            .map((e) => ({ id: e.uid, ...likeUserCacheRef.current[e.uid] }))
        );
        setLikesLoading(false);
      },
      (e) => {
        console.log('LIKES LIST ERROR =', e);
        if (!cancelled) setLikesLoading(false);
      }
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [showLikes, likesVideoId]);

  const visibleLikes = React.useMemo(
    () => likesList.filter((u) => !blockedUsers.includes(u.id)),
    [likesList, blockedUsers]
  );

  /* ============ Actions ============ */

  const handleLike = async (videoId) => {
    const user = auth.currentUser;
    if (!user) return;

    const liked = !!localLikes[videoId];
    const likeRef = doc(db, 'all_videos', videoId, 'likes', user.uid);
    const videoRef = doc(db, 'all_videos', videoId);

    setLocalLikes((prev) => ({ ...prev, [videoId]: !liked }));

    setAllVideos((prev) =>
      prev.map((item) =>
        item.id === videoId
          ? {
              ...item,
              likes: liked ? Math.max((item.likes || 0) - 1, 0) : (item.likes || 0) + 1,
            }
          : item
      )
    );

    try {
      if (liked) {
        await deleteDoc(likeRef);
        await updateDoc(videoRef, { likes: increment(-1) });
      } else {
        await setDoc(likeRef, { userId: user.uid, createdAt: serverTimestamp() });
        await updateDoc(videoRef, { likes: increment(1) });
      }
      if (!liked) {
        getDoc(videoRef)
          .then((sn) => sn.exists() && notifyVideoLike(videoId, sn.data().likes))
          .catch(() => {});
      }
    } catch (e) {
      // Error aaye to UI rollback
      setLocalLikes((prev) => ({ ...prev, [videoId]: liked }));
      setAllVideos((prev) =>
        prev.map((item) =>
          item.id === videoId
            ? {
                ...item,
                likes: liked ? (item.likes || 0) + 1 : Math.max((item.likes || 0) - 1, 0),
              }
            : item
        )
      );
      console.log('LIKE ERROR =', e);
    }
  };

  const handleShare = async (videoUrl, videoId) => {
    if (!videoUrl) {
      Alert.alert('Share', 'Could not find this video\'s link.');
      return;
    }

    try {
      const result = await Share.share(
        Platform.OS === 'ios'
          ? { url: videoUrl, message: videoUrl }
          : { message: videoUrl }
      );

      if (result.action === Share.sharedAction) {
        rewardShare(videoId);
        setAllVideos((prev) =>
          prev.map((v) => (v.id === videoId ? { ...v, shares: (v.shares || 0) + 1 } : v))
        );

        try {
          await updateDoc(doc(db, 'all_videos', videoId), { shares: increment(1) });
        } catch (e) {
          console.log('SHARE COUNT ERROR =', e);
        }
      }
    } catch (e) {
      console.log('SHARE ERROR =', e);
      Alert.alert('Share', 'Could not share, please try again.');
    }
  };

  const togglePin = async (item) => {
    const user = auth.currentUser;
    if (!user || item.userId !== user.uid) return;
    const pin = !item.pinned;
    try {
      const r = await setVideoPinned(item.id, user.uid, pin);
      if (!r.ok) {
        Alert.alert('Pin limit', `You can pin up to ${MAX_PINNED} videos. Unpin a video first.`);
        return;
      }
      setAllVideos((prev) =>
        prev.map((v) => (v.id === item.id ? { ...v, pinned: r.pinned, pinnedAt: r.pinnedAt } : v))
      );
    } catch (e) {
      Alert.alert('Error', 'Could not pin, please try again.');
    }
  };

  const deleteVideo = (videoId, ownerId) => {
    const user = auth.currentUser;

    if (!user) {
      Alert.alert('Login Required');
      return;
    }

    if (ownerId && ownerId !== user.uid) {
      Alert.alert('Not allowed', 'You can only delete your own videos.');
      return;
    }

    if (deletingRef.current) return;

    Alert.alert('Delete Video', 'Do you want to delete this video?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          if (deletingRef.current) return;
          deletingRef.current = true;

          try {
            await deleteDoc(doc(db, 'all_videos', videoId));
            // Creator tick: ye video White/Grey V wali (locked) thi to tick hatna chahiye -> server check
            clearUserVideosCache(user.uid);
            callApi('/creator/tick-check', {}).catch(() => {});

            const list = videoDataRef.current || [];
            const deletedIndex = list.findIndex((v) => v.id === videoId);
            const remaining = list.length - 1;

            setShowComments(false);
            setShowSharePopup(false);
            setSelectedShareVideo(null);

            if (remaining <= 0) {
              // Aakhri video thi -> safe back navigation
              goBack();
              return;
            }

            const nextIndex = Math.min(Math.max(deletedIndex, 0), remaining - 1);

            setActiveVideo(nextIndex);
            setAllVideos((prev) => prev.filter((v) => v.id !== videoId));

            setTimeout(() => {
              try {
                flatListRef.current?.scrollToIndex({ index: nextIndex, animated: false });
              } catch (e) {}
            }, 80);
          } catch (e) {
            console.log('DELETE VIDEO ERROR =', e);
            Alert.alert('Error', 'Could not delete the video.');
          } finally {
            deletingRef.current = false;
          }
        },
      },
    ]);
  };

  const closeComments = () => {
    Keyboard.dismiss();
    setShowComments(false);
    setReplyCommentId(null);
    setReplyText('');
  };

  // Kisi bhi user ka profile kholo (comment, reply, like list, sidebar sab yahi use karte hain)
  const openProfile = (targetUserId) => {
    if (!targetUserId) return;

    Keyboard.dismiss();
    setShowComments(false);
    setShowLikes(false);
    setReplyCommentId(null);
    setReplyText('');

    router.push({
      pathname: '/userProfile',
      params: { userId: String(targetUserId) },
    });
  };

  const openLikes = (videoId) => {
    setLikesList([]);
    setLikesLoading(true);
    setLikesVideoId(videoId);
    setShowComments(false);
    setShowLikes(true);
  };

  const closeLikes = () => {
    setShowLikes(false);
  };

  const postComment = async () => {
    const user = auth.currentUser;

    if (!user) {
      Alert.alert('Login Required');
      return;
    }

    if (!commentText.trim() || !selectedVideoId) return;

    const text = commentText.trim();

    if (blockIfProfane(text)) return;
    setCommentText('');
    Keyboard.dismiss();

    try {
      const cRef = await addDoc(collection(db, 'all_videos', selectedVideoId, 'comments'), {
        text,
        username: currentUserData.name,
        profilePic: currentUserData.photo,
        userId: user.uid,
        verified: currentUserData.verified || false,
        verifiedColor: currentUserData.verifiedColor || 'white',
        createdAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'all_videos', selectedVideoId), {
        commentsCount: increment(1),
      });
      notifyComment({ videoId: selectedVideoId, commentId: cRef.id, text, me: { uid: user.uid, name: currentUserData.name, photo: currentUserData.photo } });
    } catch (e) {
      console.log('POST COMMENT ERROR =', e);
      setCommentText(text);
      Alert.alert('Error', 'Could not post the comment.');
    }
  };

  const postReply = async () => {
    const user = auth.currentUser;

    if (!user || !replyText.trim() || !selectedVideoId || !replyCommentId) return;

    const text = replyText.trim();

    if (blockIfProfane(text)) return;
    setReplyText('');
    setReplyCommentId(null);
    Keyboard.dismiss();
    replyInputRef.current?.blur();

    try {
      await addDoc(
        collection(db, 'all_videos', selectedVideoId, 'comments', replyCommentId, 'replies'),
        {
          text,
          username: currentUserData.name,
          profilePic: currentUserData.photo,
          userId: user.uid,
          verified: currentUserData.verified || false,
          verifiedColor: currentUserData.verifiedColor || 'white',
          createdAt: serverTimestamp(),
        }
      );
    } catch (e) {
      console.log('POST REPLY ERROR =', e);
      Alert.alert('Error', 'Could not post the reply.');
    }
  };

  const deleteComment = (commentId) => {
    Alert.alert('Delete Comment', 'Do you want to delete this comment?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteDoc(doc(db, 'all_videos', selectedVideoId, 'comments', commentId));
            setComments((prev) => prev.filter((item) => item.id !== commentId));
            await updateDoc(doc(db, 'all_videos', selectedVideoId), {
              commentsCount: increment(-1),
            });
          } catch (e) {
            console.log('DELETE COMMENT ERROR =', e);
          }
        },
      },
    ]);
  };

  const deleteReply = async (videoId, commentId, replyId) => {
    try {
      await deleteDoc(
        doc(db, 'all_videos', videoId, 'comments', commentId, 'replies', replyId)
      );

      setReplies((prev) => ({
        ...prev,
        [commentId]: (prev[commentId] || []).filter((item) => item.id !== replyId),
      }));
    } catch (e) {
      console.log('DELETE REPLY ERROR =', e);
    }
  };

  /* ============ Render a single video page ============ */

  const listExtra = React.useMemo(
    () => ({ activeVideo, screenFocused, starAnimationVideoId, localLikes }),
    [activeVideo, screenFocused, starAnimationVideoId, localLikes]
  );

  const renderVideo = React.useCallback(
    ({ item, index: itemIndex }) => (
      <View style={styles.videoContainer}>
        {/* Sirf chalti + agli video ka asli player; baaki par sirf poster (kam download, kam garmi) */}
        {itemIndex === activeVideo || itemIndex === activeVideo + 1 ? (
          <VideoPlayerItem
            key={item.id}
            uri={pickVideoUri(item, PERF.quality())}
            thumbnail={item.thumbnail}
            active={screenFocused && itemIndex === activeVideo}
          />
        ) : item.thumbnail ? (
          <ExpoImage
            source={fixCdn(item.thumbnail)}
            style={styles.video}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={0}
          />
        ) : (
          <View style={[styles.video, { backgroundColor: '#000' }]} />
        )}

        {starAnimationVideoId === item.id && (
          <View style={styles.starOverlay} pointerEvents="none">
            <Animated.Image
              source={require('../assets/star-logo.webp')}
              style={{
                width: 170,
                height: 170,
                opacity: starOpacity,
                transform: [
                  { translateY: starJump },
                  { scale: starScale },
                  {
                    rotateZ: starRotate.interpolate({
                      inputRange: [0, 1],
                      outputRange: ['0deg', '720deg'],
                    }),
                  },
                  {
                    rotateY: starTilt.interpolate({
                      inputRange: [0, 0.5, 1],
                      outputRange: ['0deg', '180deg', '360deg'],
                    }),
                  },
                  {
                    rotateX: starTilt.interpolate({
                      inputRange: [0, 0.5, 1],
                      outputRange: ['0deg', '25deg', '0deg'],
                    }),
                  },
                ],
                shadowColor: '#FFD700',
                shadowOpacity: 1,
                shadowRadius: 35,
                elevation: 35,
                resizeMode: 'contain',
              }}
            />
          </View>
        )}

        {/* Side bar (index.tsx jaisa design) */}
        <View style={styles.sideBar}>
          <View style={[styles.iconBox, { marginBottom: 20 }]}>
            <TouchableOpacity
              onPress={() => openProfile(item.userId)}
            >
              <Image
                source={{ uri: item.profile || DEFAULT_AVATAR }}
                style={styles.profileImage}
              />
            </TouchableOpacity>
          </View>

          <View style={styles.iconBox}>
            {/* Heart: like / unlike */}
            <TouchableOpacity onPress={() => handleLike(item.id)}>
              <Ionicons
                name="heart"
                size={44}
                color={localLikes[item.id] ? '#ff2d55' : '#ffffff'}
                style={styles.iconShadow}
              />
            </TouchableOpacity>

            {/* Count: kis kis ne like kiya uski list */}
            <TouchableOpacity
              onPress={() => openLikes(item.id)}
              hitSlop={{ top: 6, bottom: 10, left: 16, right: 16 }}
            >
              <Text style={styles.iconText}>{formatCount(item.likes)}</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.iconBox}
            onPress={() => {
              setComments([]);
              setCommentsLoading(true);
              setReplyCommentId(null);
              setReplyText('');
              setSelectedVideoId(item.id);
              setSelectedVideoData(item);
              setShowComments(true);
            }}
          >
            <Ionicons
              name="chatbubble-ellipses"
              size={40}
              color="#ffffff"
              style={styles.iconShadow}
            />
            <Text style={styles.iconText}>{formatCount(item.commentsCount)}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.iconBox}
            onPress={() => {
              setSelectedShareVideo(item);
              setShowSharePopup(true);
            }}
          >
            <Ionicons name="arrow-redo" size={42} color="#ffffff" style={styles.iconShadow} />
            <Text style={styles.iconText}>{formatCount(item.shares)}</Text>
          </TouchableOpacity>

          {/* 3-dot menu: Pin/Unpin + Delete (sirf apni video) */}
          {auth.currentUser?.uid === item.userId && (
            <TouchableOpacity
              style={styles.iconBox}
              onPress={() => setMenuVideo(item)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons
                name="ellipsis-vertical"
                size={34}
                color="#ffffff"
                style={styles.iconShadow}
              />
            </TouchableOpacity>
          )}
        </View>

        {/* Bottom info */}
        <View style={styles.bottomInfo}>
          <View style={styles.userRow}>
            <Text style={styles.userName}>{item.username || '@user'}</Text>
            <VerifiedBadge verified={!!item.verified} uid={item.userId} color={item.verifiedColor} size={18} />
          </View>

          <Text style={styles.caption}>{item.caption}</Text>

          <TouchableOpacity
            style={styles.musicRow}
            activeOpacity={0.8}
            onPress={() => {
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
            }}
          >
            <Animated.View
              style={[
                styles.musicDiscOuter,
                {
                  transform: [
                    {
                      rotate: rotateAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: ['0deg', '360deg'],
                      }),
                    },
                  ],
                },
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
                style={[styles.musicText, { transform: [{ translateX: textAnim }] }]}
              >
                🎵 Music • {item.username} • Original Audio
              </Animated.Text>
            </View>
          </TouchableOpacity>
        </View>
      </View>
    ),
    [activeVideo, screenFocused, localLikes, starAnimationVideoId, goBack]
  );

  /* ============ UI ============ */

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      <StarToastView />

      {/* Video menu: Pin/Unpin + Delete */}
      <Modal
        visible={!!menuVideo}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuVideo(null)}
      >
        <Pressable style={styles.menuBackdrop} onPress={() => setMenuVideo(null)}>
          <Pressable style={styles.menuSheet} onPress={() => {}}>
            <TouchableOpacity
              style={styles.menuRow}
              onPress={() => {
                const v = menuVideo;
                setMenuVideo(null);
                if (v) togglePin(v);
              }}
            >
              <Ionicons
                name={menuVideo?.pinned ? 'pin' : 'pin-outline'}
                size={24}
                color="#FFD700"
              />
              <Text style={styles.menuText}>
                {menuVideo?.pinned ? 'Unpin video' : 'Pin video'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.menuRow}
              onPress={() => {
                const v = menuVideo;
                setMenuVideo(null);
                if (v) deleteVideo(v.id, v.userId);
              }}
            >
              <Ionicons name="trash-outline" size={24} color="#FF4D4D" />
              <Text style={[styles.menuText, { color: '#FF4D4D' }]}>Delete video</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.menuCancel} onPress={() => setMenuVideo(null)}>
              <Text style={styles.menuCancelText}>Cancel</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Top black header */}
      <View style={styles.header} />

      {/* Video list */}
      <FlatList
        ref={flatListRef}
        data={videoData}
        renderItem={renderVideo}
        extraData={listExtra}
        keyExtractor={videoKeyExtractor}
        pagingEnabled
        getItemLayout={videoGetItemLayout}
        initialScrollIndex={
          initialIndex > 0 && initialIndex < (videoData?.length || 0)
            ? initialIndex
            : 0
        }
        onScrollToIndexFailed={(info) => {
          setTimeout(() => {
            flatListRef.current?.scrollToOffset({
              offset: info.averageItemLength * info.index,
              animated: false,
            });
          }, 100);
        }}
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={onViewRef.current}
        initialNumToRender={2}
        maxToRenderPerBatch={2}
        windowSize={3}
        removeClippedSubviews={false}
        updateCellsBatchingPeriod={50}
        decelerationRate="fast"
        snapToAlignment="start"
        disableIntervalMomentum={true}
        showsVerticalScrollIndicator={false}
        bounces={false}
        overScrollMode="never"
      />

      {/* Comments sheet */}
      {showComments && (
        <View style={styles.commentsSheet}>
          {selectedVideoData && (
            <View style={styles.commentsHeader}>
              <TouchableOpacity onPress={() => openProfile(selectedVideoData.userId)}>
                <Image
                  source={{ uri: selectedVideoData.profile || DEFAULT_AVATAR }}
                  style={{ width: 45, height: 45, borderRadius: 22 }}
                />
              </TouchableOpacity>

              <View style={{ marginLeft: 10, flex: 1 }}>
                <View style={styles.userRow}>
                  <TouchableOpacity onPress={() => openProfile(selectedVideoData.userId)}>
                    <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 15 }}>
                      @{selectedVideoData.username}
                    </Text>
                  </TouchableOpacity>
                  {selectedVideoData?.verified && (
                    <VerifiedBadge verified={!!selectedVideoData.verified} uid={selectedVideoData.userId} color={selectedVideoData.verifiedColor} size={16} />
                  )}
                </View>

                <Text style={{ color: '#ccc', marginTop: 3 }} numberOfLines={2}>
                  {selectedVideoData.caption}
                </Text>
              </View>

              <TouchableOpacity
                onPress={closeComments}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close" size={26} color="#fff" />
              </TouchableOpacity>
            </View>
          )}

          {commentsLoading ? (
            <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
              <ActivityIndicator size="large" color="#FFD700" />
            </View>
          ) : (
            <FlatList
              data={comments}
              style={{ marginTop: 10, flex: 1 }}
              contentContainerStyle={{ paddingBottom: 90 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              removeClippedSubviews={false}
              keyExtractor={idKeyExtractor}
              initialNumToRender={10}
              maxToRenderPerBatch={8}
              windowSize={7}
              keyboardDismissMode="interactive"
              renderItem={({ item }) => (
                <View style={styles.commentRow}>
                  <TouchableOpacity onPress={() => openProfile(item.userId)}>
                    <ExpoImage cachePolicy="memory-disk" transition={0}
                      source={{ uri: item.profilePic || DEFAULT_AVATAR }}
                      style={{ width: 40, height: 40, borderRadius: 20 }}
                    />
                  </TouchableOpacity>

                  <View style={{ marginLeft: 10, flex: 1 }}>
                    <View style={styles.userRow}>
                      <TouchableOpacity onPress={() => openProfile(item.userId)}>
                        <Text style={{ color: '#fff', fontWeight: 'bold' }}>
                          {item.username}
                        </Text>
                      </TouchableOpacity>
                      {item.verified && (
                        <VerifiedBadge verified={!!item.verified} uid={item.userId} color={item.verifiedColor} size={16} />
                      )}
                    </View>

                    <Text style={{ color: '#fff' }}>{item.text}</Text>

                    <View style={{ flexDirection: 'row', marginTop: 5 }}>
                      <TouchableOpacity
                        onPress={() =>
                          setShowReplies((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                        }
                      >
                        <Text style={styles.commentMeta}>
                          {showReplies[item.id]
                            ? 'Hide'
                            : `View ${replies[item.id]?.length || 0} Replies`}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={{ marginLeft: 18 }}
                        onPress={() => {
                          setReplyCommentId((prev) => (prev === item.id ? null : item.id));
                          setShowReplies((prev) => ({ ...prev, [item.id]: true }));
                          setTimeout(() => replyInputRef.current?.focus(), 100);
                        }}
                      >
                        <Text style={styles.commentMeta}>
                          {replyCommentId === item.id ? 'Cancel reply' : 'Reply'}
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {showReplies[item.id] &&
                      replies[item.id]?.map((reply) => (
                        <View key={reply.id} style={styles.replyRow}>
                          <TouchableOpacity onPress={() => openProfile(reply.userId)}>
                            <ExpoImage cachePolicy="memory-disk" transition={0}
                              source={{ uri: reply.profilePic || DEFAULT_AVATAR }}
                              style={{ width: 30, height: 30, borderRadius: 15 }}
                            />
                          </TouchableOpacity>

                          <View style={{ marginLeft: 8, flex: 1 }}>
                            <TouchableOpacity onPress={() => openProfile(reply.userId)}>
                              <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 13 }}>
                                {reply.username}
                              </Text>
                            </TouchableOpacity>
                            <Text style={{ color: '#ddd' }}>{reply.text}</Text>
                          </View>

                          {auth.currentUser?.uid === reply.userId && (
                            <TouchableOpacity
                              style={{ padding: 5 }}
                              onPress={() =>
                                Alert.alert('Delete Reply', 'Do you want to delete this reply?', [
                                  { text: 'Cancel', style: 'cancel' },
                                  {
                                    text: 'Delete',
                                    style: 'destructive',
                                    onPress: () =>
                                      deleteReply(selectedVideoId, item.id, reply.id),
                                  },
                                ])
                              }
                            >
                              <Ionicons name="ellipsis-vertical" size={20} color="#fff" />
                            </TouchableOpacity>
                          )}
                        </View>
                      ))}
                  </View>

                  <CommentLike videoId={selectedVideoId} commentId={item.id} count={item.likesCount} />

                  {auth.currentUser?.uid === item.userId && (
                    <TouchableOpacity
                      onPress={() => deleteComment(item.id)}
                      style={{ paddingLeft: 10, paddingTop: 5 }}
                    >
                      <Ionicons name="ellipsis-vertical" size={20} color="#fff" />
                    </TouchableOpacity>
                  )}
                </View>
              )}
            />
          )}

          {/* Comment / reply input */}
          <Animated.View
            style={[
              styles.commentInputBar,
              { transform: [{ translateY: Animated.multiply(keyboardHeight, -1) }] },
            ]}
          >
            <Image
              source={{ uri: currentUserData.photo }}
              style={{ width: 35, height: 35, borderRadius: 18, marginRight: 10 }}
            />

            <TextInput
              ref={replyInputRef}
              value={replyCommentId ? replyText : commentText}
              onChangeText={replyCommentId ? setReplyText : setCommentText}
              placeholder={replyCommentId ? 'Write reply...' : 'Comment...'}
              placeholderTextColor="#999"
              style={{ flex: 1, color: '#fff' }}
            />

            <TouchableOpacity onPress={() => (replyCommentId ? postReply() : postComment())}>
              <Ionicons name="send" size={24} color="#FFD700" />
            </TouchableOpacity>
          </Animated.View>
        </View>
      )}

      {/* Likes sheet: kis kis ne like kiya */}
      {showLikes && (
        <View style={styles.commentsSheet}>
          <View style={styles.likesHeader}>
            <Text style={styles.likesTitle}>
              Likes{visibleLikes.length > 0 ? ` • ${formatCount(visibleLikes.length)}` : ''}
            </Text>

            <TouchableOpacity
              onPress={closeLikes}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Ionicons name="close" size={26} color="#fff" />
            </TouchableOpacity>
          </View>

          {likesLoading ? (
            <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
              <ActivityIndicator size="large" color="#FFD700" />
            </View>
          ) : visibleLikes.length === 0 ? (
            <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
              <Ionicons name="heart-outline" size={42} color="#666" />
              <Text style={styles.likesEmpty}>No likes yet</Text>
            </View>
          ) : (
            <FlatList initialNumToRender={8} maxToRenderPerBatch={8} windowSize={7}
              data={visibleLikes}
              keyExtractor={idKeyExtractor}
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingBottom: 30 }}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item: u }) => (
                <TouchableOpacity
                  style={styles.likeRow}
                  activeOpacity={0.7}
                  onPress={() => openProfile(u.id)}
                >
                  <ExpoImage cachePolicy="memory-disk" transition={0} source={{ uri: u.photo }} style={styles.likeAvatar} />

                  <View style={[styles.userRow, { flex: 1, marginLeft: 12 }]}>
                    <Text style={styles.likeName} numberOfLines={1}>
                      {u.username}
                    </Text>
                    {u.verified && (
                      <VerifiedBadge
                        verified={!!u.verified}
                        uid={u.id}
                        color={u.verifiedColor}
                        size={16}
                      />
                    )}
                  </View>

                  <Ionicons name="heart" size={20} color="#ff2d55" />
                </TouchableOpacity>
              )}
            />
          )}
        </View>
      )}

      {/* Share popup */}
      {showSharePopup && (
        <View style={styles.sharePopupContainer}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setShowSharePopup(false)}
          />

          <View style={styles.sharePopup}>
            <View style={styles.actionRow}>
              <TouchableOpacity
                style={styles.reportBtn}
                onPress={() => {
                  setShowSharePopup(false);
                  router.push({
                    pathname: '/report',
                    params: { videoId: selectedShareVideo?.id },
                  });
                }}
              >
                <Text style={styles.reportText}>Report Video</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.saveBtn}
                onPress={() => {
                  setShowSharePopup(false);
                  // Save Logic
                }}
              >
                <Text style={styles.saveText}>Video Save</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.shareRow}>
              <TouchableOpacity
                style={styles.shareBtn}
                onPress={() => {
                  setShowSharePopup(false);
                  handleShare(
                    selectedShareVideo?.videoUrl || selectedShareVideo?.video,
                    selectedShareVideo?.id
                  );
                }}
              >
                <Text style={styles.shareText}>Share Video</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.logoBtn}
                onPress={() => {
                  setShowSharePopup(false);
                  router.push({
                    pathname: '../ShareVideo',
                    params: {
                      videoId: selectedShareVideo?.id,
                      videoUrl: selectedShareVideo?.videoUrl || selectedShareVideo?.video,
                      thumbnail: selectedShareVideo?.thumbnail,
                    },
                  });
                }}
              >
                <Image source={require('../assets/logo.webp')} style={styles.shareLogo} />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* Back button */}
      <TouchableOpacity
        style={styles.backButton}
        onPress={goBack}
        hitSlop={{ top: 15, bottom: 15, left: 15, right: 15 }}
      >
        <Ionicons name="arrow-back" size={30} color="#fff" />
      </TouchableOpacity>

      {/* Bottom comment box */}
      <View style={styles.commentBox}>
        <View style={styles.yellowCircle} />
        <Text style={styles.commentText}>Add comment...</Text>
      </View>
    </View>
  );
}

/* ---------------- Styles ---------------- */

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'black' },

  header: {
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000',
    paddingTop: 10,
  },

  videoContainer: { height: ITEM_HEIGHT, width: width },

  video: { width: '100%', height: '93%' },

  sideBar: {
    position: 'absolute',
    right: 3,
    bottom: 65,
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

  iconBox: { alignItems: 'center', marginBottom: 14 },

  iconShadow: {
    textShadowColor: 'rgba(0,0,0,0.35)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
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

  videoLoading: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
    zIndex: 9999,
  },

  videoError: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000',
    zIndex: 9999,
  },

  loadingText: { color: '#fff', fontSize: 14, marginTop: 12, fontWeight: '500' },

  starOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 99999,
    elevation: 99999,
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

  /* video 3-dot menu */
  menuBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  menuSheet: {
    backgroundColor: '#1c1c1e',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingTop: 8,
    paddingBottom: 24,
  },
  menuRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, paddingHorizontal: 22 },
  menuText: { color: '#fff', fontSize: 16, fontWeight: '600', marginLeft: 16 },
  menuCancel: { alignItems: 'center', paddingVertical: 14, marginTop: 4 },
  menuCancelText: { color: '#aaa', fontSize: 15 },

  /* comments */

  commentsSheet: {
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

  commentRow: {
    flexDirection: 'row',
    padding: 12,
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },

  commentMeta: { color: '#c3c2be', fontSize: 13 },

  /* likes list */

  likesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 12,
    borderBottomWidth: 0.5,
    borderBottomColor: '#333',
  },

  likesTitle: { color: '#fff', fontSize: 17, fontWeight: 'bold' },

  likesEmpty: { color: '#888', marginTop: 10, fontSize: 14 },

  likeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
  },

  likeAvatar: { width: 46, height: 46, borderRadius: 23 },

  likeName: { color: '#fff', fontWeight: '600', fontSize: 15, flexShrink: 1 },

  replyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 10,
    marginLeft: 20,
  },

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

  /* share popup */

  sharePopupContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 25,
    height: height,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
    zIndex: 9999,
  },

  sharePopup: {
    backgroundColor: '#111',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 30,
  },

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

  reportText: { color: '#fff', fontWeight: 'bold', textAlign: 'center', fontSize: 14 },

  saveText: { color: '#fff', fontWeight: 'bold', textAlign: 'center', fontSize: 14 },

  shareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },

  shareBtn: {
    backgroundColor: '#fffef6',
    width: 230,
    height: 45,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 5,
  },

  shareText: { color: '#000', fontWeight: 'bold', fontSize: 18, textAlign: 'center' },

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

  /* bottom info */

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