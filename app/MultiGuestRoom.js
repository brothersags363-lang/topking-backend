import { maybeDpMagic } from '../utils/dpMagic';
import { walletLevelOf } from '../utils/levelProgress';
import { getMyGhost, ghostNotice, peekGhost, setHideId } from "../utils/ghostMode";
import HideIdButton from "../components/live/HideIdButton";
import { guardNotOfficial } from "../utils/officialGuard";
import useIsOfficial from "./useIsOfficial";
import LevelBadge from '../components/LevelBadge';
import TCoin from '../components/TCoin';
import { LiveChatItem } from '../components/live/ChatLine';
import { ChatMenuSheet, ReplyChip, replyFrom } from '../components/live/ChatMenu';
import { UserLabel } from '../components/live/UserLabel';
import { reportVoiceAbuse } from "../utils/voiceReport";
import OfficialLiveTools from "../components/live/OfficialLiveTools";
import { blockIfProfane, blockIfLiveText } from "../utils/guardText";
// MultiGuestRoom.js  -> route: /MultiGuestRoom   (params: id)
// VIDEO multi-guest room: host + 8 guests, sab video par baat kar sakte hain.
// VideoLive.tsx ke saare features yahan bhi hain:
//  • Real Agora video/audio (seat par baithte hi camera + mic publish)
//  • Gift box (stars wallet, animation, combo banner, gift chat line, top gifters, agency stars)
//  • Chat + join line + join banner, emoji, bad-word filter, anti-spam
//  • Share, Sound mute, Like hearts, Beauty filters, Flip camera
//  • Guest: apna mic mute / camera off (face na dikhe) / seat chhodo
//  • Host / Mod: kisi guest ko mute, seat se hatana, live se kick, moderator banana
//  • Viewers list, Top gifters, profile card + follow, report, host setup (title / pin / chat lock)
//  • Host exit par live summary
import React, {
  forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState,
} from 'react';
import {
  ActivityIndicator, Alert, Animated, AppState, BackHandler, Dimensions, Easing, FlatList,
  Keyboard, KeyboardAvoidingView, Modal, PermissionsAndroid, Platform,  ScrollView,
  Share, StatusBar, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View, Pressable,
} from 'react-native';
import Image from '../components/FastImage'; // MEMORY/CRASH FIX: expo-image (downsample + cache) instead of RN Image
import SafeAreaView from '../components/SafeView';
import { scopedBackHandler } from '../utils/scopedBack';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { withSingleLive, useSingleLiveHost } from '../utils/singleLive';
import { useLive } from '../context/LiveContext';
import { useRouter } from '../utils/safeRouter';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as ScreenCapture from 'expo-screen-capture';
import {
  addDoc, collection, deleteDoc, deleteField, doc, getDoc, getDocs, increment, limit, onSnapshot,
  orderBy, query, runTransaction, setDoc, updateDoc, writeBatch, serverTimestamp,
} from '@react-native-firebase/firestore';
import {
  createAgoraRtcEngine, ChannelProfileType, ClientRoleType, RtcTextureView,
} from 'react-native-agora';

import { notifyNewFollower } from '../utils/pushNotify';
import { callApi } from '../utils/api';
import { getAgoraToken } from '../utils/agoraToken';
import { warmBackend } from '../utils/warmBackend';
import { chargeLiveGift, isGiftRefused, confirmGiftLater } from '../utils/liveGiftApi';
import { useLiveBanGuard } from '../utils/liveBan';
import { useBlockedIds } from '../utils/useBlockedIds';
import { gifts } from '../assets/giftsData';
import GiftSheet from '../components/live/GiftSheet';
import LevelFrame from '../components/LevelFrame';
import JoinEntry from '../components/live/JoinEntry';
import { useJoinDelay } from '../components/live/useJoinDelay';
import UserTick from '../components/UserTick';
import useLiveSwipe from '../utils/useLiveSwipe';
import { sortViewers } from '../utils/viewerSort';
import LiveSwipeShell from '../components/live/LiveSwipeShell';
import ProfileSheet, { SheetChip } from '../components/live/ProfileSheet';
import { confirmBlockFromLive } from '../components/live/LiveBlockReport';
import { Image as ExpoImage } from 'expo-image';
import { loadMyLiveIdentity, peekMyLiveIdentity, saveMyLiveIdentity } from '../utils/liveFx';
import { peekLivePreview } from '../utils/livePreview';
import { prefetchLiveRoom, peekLiveRoom, apiLiveTopViewers } from '../utils/serverFirst';
import GiftIcon from '../components/live/GiftIcon'; // gift icon ek baar decode -> hamesha turant
import LiveSharePopup from '../components/live/LiveSharePopup'; // feed jaisa "Share to" popup + dosto ko invite
import FamilyRoomCard from '../components/live/FamilyRoomCard';
import GuestPanel from '../components/live/GuestPanel';          // Tiki jaisa: Waiting | Viewers | Friends | Family
import JoinInviteCard from '../components/live/JoinInviteCard';  // "Invitation to connect"
import ViewerJoinSheet from '../components/live/ViewerJoinSheet'; // viewer: Voice call / Video call
import { useRoomMusic, MusicSheet } from '../components/live/RoomMusic'; // Live Room jaisa song
import { exitToAllLive } from '../utils/liveExit'; // live band -> All Live
import { GiftFlyLayer, giftFly, useGiftSpot } from '../components/live/GiftFly'; // gift jisko bheja usi tile par
import SpeakMic from '../components/live/SpeakMic'; // bolne par peela mic
import { AwayStripes, LiveAwaySync } from '../components/live/LiveAway'; // live chhoda -> seat par pattiyan

let db = null;
let auth = null;
try {
  const fb = require('./firebaseConfig');
  db = fb.db;
  auth = fb.auth;
} catch (e) {
  try {
    const fb2 = require('../firebaseConfig');
    db = fb2.db;
    auth = fb2.auth;
  } catch (err) {
    __DEV__ && console.log('Firebase config not found (MultiGuestRoom).');
  }
}

const { width, height } = Dimensions.get('window');
const TILE_W = width / 3;
const TILE_H = Math.round(TILE_W * 1.02);
// Tiki jaisa grid: pehle 4 seat (2x2). 4 bhar gayi to 6 (3x2), 6 bhar gayi to 9 (3x3).
const TILE2_W = width / 2;
const TILE2_H = Math.round(TILE2_W * 0.98);
const SIZE_2COL = { width: TILE2_W, height: TILE2_H };
const SIZE_3COL = { width: TILE_W, height: TILE_H };
function visibleSeatCount(seats) {
  let used = 0;
  let last = 0;
  SEAT_KEYS.forEach((k, i) => { if (seats[k]?.userId) { used += 1; last = i + 1; } });
  if (used >= 6 || last > 6) return 9;
  if (used >= 4 || last > 4) return 6;
  return 4;
}
const SEAT_INVITE_TTL_MS = 60 * 1000; // host ka invite 60 sec tak
const DEFAULT_AVATAR = 'https://cdn.topkingapp.com/static/default-avatar.png';
const YELLOW = '#fff200';
const SEAT_KEYS = Array.from({ length: 9 }, (_, i) => `seat_${i + 1}`);
const EMPTY_SEAT = {
  userId: null, userName: null, userImg: null, isMuted: false, isCamOff: false, hostMuted: false,
  agoraUid: null, roleTag: null, score: 0, gifters: {}, verified: false, level: 1, at: 0,
};

const AGORA_APP_ID = 'f75d0020d44345edb12bbf6847ef3d38';
const TOKEN_ENDPOINT = 'https://topking-backend.onrender.com/token';
const HEARTBEAT_INTERVAL = 60000; // COST FIX: pehle 8s (har viewer/home user ko read banta tha)
const SEAT_JOIN_GRACE_MS = 25000; // host: seat par baitha banda channel me nahi aaya to seat khali
const WEEKLY_TARGET_MIN = 30;
const JOIN_ANIM_VARIANT = 'auto';
const RECHARGE_ROUTE = '/wallet';
const GIFT_QTY = [1, 10, 66, 99];
const QUICK_EMOJIS = ['😂', '😍', '🔥', '👏', '🥰', '😮', '🎉', '💯'];
const BAD_WORDS = ['fuck', 'bitch', 'sex', 'porn', 'madarchod', 'bhosdi', 'chutiya', 'randi', 'gaand', 'lund'];
const VOICE_ABUSE_REASON = 'Gali / abuse (voice)';
const REPORT_REASONS = ['Nudity / sexual content', VOICE_ABUSE_REASON, 'Abuse / harassment', 'Spam / scam', 'Underage user', 'Other'];
const WELCOME_TEXT =
  'Welcome to TopKing Live, where you can interact with hosts and other viewers in real time. '
  + 'Please abide by our community guidelines to help us maintain a good community environment';

// Har tile chhoti hai -> chhota stream (sab ke liye data bachat)
const SEAT_VIDEO_PROFILE = {
  dimensions: { width: 360, height: 480 },
  frameRate: 15,
  bitrate: 450,
  minBitrate: 150,
  orientationMode: 2,
  degradationPreference: 1,
};

const FILTERS = [
  { id: 'off', label: 'Original', icon: '🚫', beauty: null, color: null },
  { id: 'natural', label: 'Natural', icon: '🌿', beauty: { lighteningContrastLevel: 1, lighteningLevel: 0.4, smoothnessLevel: 0.4, rednessLevel: 0.2, sharpnessLevel: 0.2 }, color: null },
  { id: 'smooth', label: 'Smooth', icon: '✨', beauty: { lighteningContrastLevel: 1, lighteningLevel: 0.3, smoothnessLevel: 0.85, rednessLevel: 0.15, sharpnessLevel: 0.1 }, color: null },
  { id: 'bright', label: 'Bright', icon: '☀️', beauty: { lighteningContrastLevel: 2, lighteningLevel: 0.75, smoothnessLevel: 0.35, rednessLevel: 0.1, sharpnessLevel: 0.2 }, color: { strengthLevel: 0.4, skinProtectLevel: 1 } },
  { id: 'rosy', label: 'Rosy', icon: '🌸', beauty: { lighteningContrastLevel: 1, lighteningLevel: 0.45, smoothnessLevel: 0.5, rednessLevel: 0.75, sharpnessLevel: 0.1 }, color: null },
  { id: 'vivid', label: 'Vivid', icon: '🎨', beauty: null, color: { strengthLevel: 0.85, skinProtectLevel: 0.8 } },
];

// ---- helpers ----
const fmt = (n = 0) => {
  n = Number(n) || 0;
  return n >= 1000000 ? (n / 1000000).toFixed(1).replace('.0', '') + 'M'
    : n >= 100000 ? Math.round(n / 1000) + 'K' : String(n);
};
const isVerified = (v) => v === true || v === 'true';
const normTickColor = (c) => (c === 'yellow' ? 'yellow' : 'white');
const cleanVerified = (o) => {
  if (!o) return o;
  const ok = isVerified(o.verified);
  const out = { ...o, verified: ok };
  if (ok) out.verifiedColor = o.verifiedColor === 'yellow' ? 'yellow' : 'white';
  else delete out.verifiedColor;
  return out;
};
const cleanText = (t) => {
  let out = t;
  BAD_WORDS.forEach((w) => { out = out.replace(new RegExp(w, 'gi'), '*'.repeat(w.length)); });
  return out;
};
const fmtDur = (ms) => {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};
const getLevelTheme = (level = 1) => {
  if (level >= 50) return { bg: '#7B1FFF', border: '#FFD700', text: '#fff', icon: '#FFD700' };
  if (level >= 40) return { bg: '#00BFFF', border: '#9EF8FF', text: '#fff', icon: '#fff' };
  if (level >= 30) return { bg: '#FF0066', border: '#FFB6C1', text: '#fff', icon: '#fff' };
  if (level >= 20) return { bg: '#FFC107', border: '#FFE082', text: '#000', icon: '#fff' };
  if (level >= 10) return { bg: '#BDBDBD', border: '#fff', text: '#fff', icon: '#fff' };
  return { bg: '#222', border: '#555', text: '#FFD700', icon: '#00E5FF' };
};
const topGifterImgs = (g) =>
  Object.values(g || {})
    .filter((x) => x && Number(x.stars) > 0)
    .sort((a, b) => Number(b.stars) - Number(a.stars))
    .slice(0, 3)
    .map((x) => x.img);
const uidToAgora = (uid) => {
  if (!uid) return 1;
  let h = 7;
  for (let i = 0; i < uid.length; i++) h = (h * 31 + uid.charCodeAt(i)) % 1000000007;
  return (h % 900000000) + 1000;
};

// ---------- Agora token: shared helper (utils/agoraToken.js) ----------
// cache + prefetch + parallel (hedged) retry + 60s budget. Kabhi throw nahi karta.
const warmUpBackend = () => { warmBackend(false); };
const fetchAgoraToken = (channel, uid, isCancelled = () => false, onSlow, force = false) =>
  getAgoraToken(channel, uid, { isCancelled, onSlow, force });

// ------------------------------------------------------------------
// AGORA ENGINE HOOK
//  - sab log channel me audience ki tarah aate hain (sab ka video/audio subscribe)
//  - seat par baithte hi broadcaster ban kar camera + mic publish
// ------------------------------------------------------------------
const useAgoraRoom = ({ roomId, myUid, publishing, micOn, camOn, soundMuted, onPublishError, onCamDenied }) => {
  const engineRef = useRef(null);
  const detachedRef = useRef(false); // CHHOTA BOX: engine box ko de diya -> unmount par release nahi
  const baseUid = useMemo(() => uidToAgora(myUid), [myUid]);
  const [activeUid, setActiveUid] = useState(null);
  const myAgoraUid = activeUid || baseUid;
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState('Connecting...');
  const [retryKey, setRetryKey] = useState(0);
  const [remoteVideoOn, setRemoteVideoOn] = useState({});
  const [netQuality, setNetQuality] = useState(0);
  const remoteUsersRef = useRef([]);
  const publishingRef = useRef(false);
  const speakSigRef = useRef('');
  const errRef = useRef(onPublishError);
  errRef.current = onPublishError;
  const camDenyRef = useRef(onCamDenied);
  camDenyRef.current = onCamDenied;
  const camPubRef = useRef(false);   // camera track publish ho raha hai?
  const camPermRef = useRef(Platform.OS !== 'android'); // camera permission mil chuki?

  useEffect(() => {
    if (!roomId || !myUid) return undefined;
    let mounted = true;
    let engine = null;
    let mainLive = false;
    let rejoinCount = 0;
    let forceFresh = false; // token reject => cache wala dobara mat lo
    let joinTimer = null;
    let numericUid = baseUid;

    const isCancelled = () => !mounted;
    const setSt = (v) => { if (mounted) setStatus(v); };
    const clearJoinTimer = () => { if (joinTimer) { clearTimeout(joinTimer); joinTimer = null; } };

    const getTokenAndJoin = async () => {
      if (!mounted || !engine) return;
      setSt('Connecting...');
      const res = await fetchAgoraToken(roomId, numericUid, isCancelled, () => setSt('Waking up server...'), forceFresh);
      forceFresh = false;
      if (!mounted || !engine) return;
      // Ban / login problem: khali token se join karke 110 error mat lo, wajah dikhao
      if (!res.token && res.error && (res.error.status === 403 || res.error.status === 401)) {
        clearJoinTimer();
        setSt('Failed: ' + (res.error.message || 'Live access denied'));
        return;
      }
      numericUid = res.uid || numericUid;
      if (mounted) setActiveUid(numericUid);
      clearJoinTimer();
      joinTimer = setTimeout(() => {
        if (!mounted) return;
        netRetry(); // 20 sec me join nahi -> "Failed" par rukna nahi, khud dobara
      }, 20000);
      const ret = engine.joinChannel(res.token || '', roomId, numericUid, {
        channelProfile: ChannelProfileType.ChannelProfileLiveBroadcasting,
        clientRoleType: ClientRoleType.ClientRoleAudience,
        audienceLatencyLevel: 1, // AWAAZ RUK-RUK FIX: ultra-low (default) ki jagah low -> chhota buffer, smooth
        publishCameraTrack: false,
        publishMicrophoneTrack: false,
        autoSubscribeAudio: true,
        autoSubscribeVideo: true,
      });
      if (typeof ret === 'number' && ret < 0) __DEV__ && console.log('AGORA joinChannel returned', ret);
    };

    const renewToken = async () => {
      const res = await fetchAgoraToken(roomId, numericUid, isCancelled, undefined, true); // renew => taaza token
      if (res.token && mounted && engine) {
        try { engine.renewToken(res.token); } catch (e) { __DEV__ && console.log('RENEW TOKEN ERROR:', e); }
      }
    };

    // NET GAYA / JOIN NAHI HUA -> khud dobara judo (pehle "Failed" likh kar ruk jaata tha,
    // user ko bahar jaakar dobara aana padta tha). 2s, 4s, 6s ... max 15s; screen khuli rahe tab tak.
    let netRetryN = 0;
    let netRetryTimer = null;
    const netRetry = () => {
      if (!mounted || !engine || netRetryTimer) return;
      const wait = Math.min(2000 * (netRetryN + 1), 15000);
      netRetryN++;
      setSt("Reconnecting...");
      netRetryTimer = setTimeout(() => {
        netRetryTimer = null;
        if (!mounted || !engine) return;
        try { engine.leaveChannel(); } catch (_) {}
        getTokenAndJoin();
      }, wait);
    };

    const rejoin = () => {
      if (!mounted || !engine || rejoinCount >= 2) return false;
      rejoinCount++;
      forceFresh = true;
      setSt('Reconnecting...');
      try { engine.leaveChannel(); } catch (_) {}
      getTokenAndJoin();
      return true;
    };

    (async () => {
      try {
        warmUpBackend();
        engine = createAgoraRtcEngine();
        engine.initialize({ appId: AGORA_APP_ID, channelProfile: ChannelProfileType.ChannelProfileLiveBroadcasting });
        engineRef.current = engine;

        engine.registerEventHandler({
          onJoinChannelSuccess: (connection) => {
            if (connection?.channelId && connection.channelId !== roomId) return;
            mainLive = true;
            clearJoinTimer();
            netRetryN = 0;
            rejoinCount = 0;
            setSt('Live');
          },
          onUserJoined: (_c, uid) => {
            if (!mounted) return;
            if (!remoteUsersRef.current.includes(uid)) remoteUsersRef.current = [...remoteUsersRef.current, uid];
          },
          onRemoteVideoStateChanged: (_c, uid, state) => {
            if (!mounted) return;
            if (state === 1 || state === 2) setRemoteVideoOn((p) => (p[uid] ? p : { ...p, [uid]: true }));
            else if (state === 0 || state === 4) setRemoteVideoOn((p) => (p[uid] === false ? p : { ...p, [uid]: false }));
          },
          onUserOffline: (_c, uid) => {
            if (!mounted) return;
            remoteUsersRef.current = remoteUsersRef.current.filter((x) => x !== uid);
            setRemoteVideoOn((p) => {
              if (!(uid in p)) return p;
              const n = { ...p };
              delete n[uid];
              return n;
            });
          },
          onAudioVolumeIndication: (_c, speakers) => {
            if (!mounted) return;
            const ids = (speakers || [])
              .filter((s) => Number(s.volume) > 25)
              .map((s) => (s.uid === 0 ? numericUid : s.uid))
              .sort();
            const sig = ids.join(',');
            if (sig === speakSigRef.current) return;
            speakSigRef.current = sig;
            speakStore.set(ids); // sirf bolne wali seat re-render (poori screen nahi)
          },
          onConnectionStateChanged: (_c, _state, reason) => {
            if (!mounted) return;
            if (reason === 8 || reason === 9) { if (mainLive) renewToken(); else rejoin(); return; }
            if (_state === 5) netRetry(); // FAILED (net gaya) -> khud dobara
            if (_state === 3 && mainLive) setSt('Live');
          },
          onTokenPrivilegeWillExpire: () => renewToken(),
          onRequestToken: () => renewToken(),
          onError: (err, msg) => {
            __DEV__ && console.log('Agora Error:', err, msg);
            if (!mounted) return;
            if (err === 109 || err === 110) {
              if (mainLive) { renewToken(); return; }
              if (rejoin()) return;
            }
            clearJoinTimer();
            setSt(`Failed: Agora error ${err}`);
          },
          onNetworkQuality: (_c, remoteUid, tx, rx) => {
            if (!mounted || remoteUid !== 0) return;
            const q = Math.max(Number(tx) || 0, Number(rx) || 0);
            if (q > 0) setNetQuality(q >= 4 ? 4 : q === 3 ? 3 : 1); // SMOOTH: 1<->2 jhoolne par poori screen re-render nahi
          },
        });

        await engine.enableVideo();
        await engine.enableAudio();
        if (!mounted) return;
        try { engine.setRemoteSubscribeFallbackOption(1); } catch (_) {}
        try { engine.enableDualStreamMode(true); } catch (_) {}
        try { engine.setVideoEncoderConfiguration(SEAT_VIDEO_PROFILE); } catch (_) {}
        try { engine.enableAudioVolumeIndication(400, 3, true); } catch (_) {}
        await engine.setClientRole(ClientRoleType.ClientRoleAudience, { audienceLatencyLevel: 1 });
        if (!mounted) return;
        await getTokenAndJoin();
        if (mounted) setReady(true);
      } catch (e) {
        __DEV__ && console.log('MULTI ROOM AGORA INIT ERROR:', e?.message || e);
        setSt(`Failed: ${e?.message || e}`);
      }
    })();

    return () => {
      mounted = false;
      if (netRetryTimer) { clearTimeout(netRetryTimer); netRetryTimer = null; }
      clearJoinTimer();
      const eng = detachedRef.current ? null : (engineRef.current || engine);
      if (eng) {
        try { eng.stopPreview(); } catch (_) {}
        try { eng.leaveChannel(); } catch (_) {}
        try { eng.release(); } catch (_) {}
      }
      engineRef.current = null;
      publishingRef.current = false;
      remoteUsersRef.current = [];
      setReady(false);
      setRemoteVideoOn({});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, myUid, retryKey]);

  // seat par baitha -> publish; utra -> audience; mic/camera switches yahin lagte hain
  useEffect(() => {
    const engine = engineRef.current;
    if (!ready || !engine) return;
    let cancelled = false;
    (async () => {
      try {
        if (publishing) {
          if (!publishingRef.current) {
            // SEAT PAR BAITHTE HI SIRF AWAAZ: camera nahi khulta. 3-line menu -> "Camera on" se khulta hai.
            if (Platform.OS === 'android') {
              const g = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
              if (cancelled) return;
              if (g !== PermissionsAndroid.RESULTS.GRANTED) {
                publishingRef.current = false;
                throw new Error('Mic permission denied');
              }
            }
            engine.enableAudio();
            try { engine.setVideoEncoderConfiguration(SEAT_VIDEO_PROFILE); } catch (_) {}
            engine.setClientRole(ClientRoleType.ClientRoleBroadcaster);
            engine.updateChannelMediaOptions({
              clientRoleType: ClientRoleType.ClientRoleBroadcaster,
              publishCameraTrack: false,
              publishMicrophoneTrack: true,
              autoSubscribeAudio: true,
              autoSubscribeVideo: true,
            });
            publishingRef.current = true;
            camPubRef.current = false;
          }
          engine.muteLocalAudioStream(!micOn);
          if (camOn) {
            if (Platform.OS === 'android' && !camPermRef.current) {
              const g = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
              if (cancelled) return;
              if (g !== PermissionsAndroid.RESULTS.GRANTED) {
                camDenyRef.current && camDenyRef.current();
                return;
              }
              camPermRef.current = true;
            }
            try { engine.enableLocalVideo(true); } catch (_) {}
            try { engine.startPreview(); } catch (_) {}
            if (!camPubRef.current) {
              engine.updateChannelMediaOptions({ publishCameraTrack: true });
              camPubRef.current = true;
            }
            engine.muteLocalVideoStream(false);
          } else {
            try { engine.muteLocalVideoStream(true); } catch (_) {}
            try { engine.stopPreview(); } catch (_) {}
            try { engine.enableLocalVideo(false); } catch (_) {}
          }
        } else if (publishingRef.current) {
          publishingRef.current = false;
          camPubRef.current = false;
          try { engine.stopPreview(); } catch (_) {}
          try {
            engine.updateChannelMediaOptions({
              clientRoleType: ClientRoleType.ClientRoleAudience,
              publishCameraTrack: false,
              publishMicrophoneTrack: false,
            });
          } catch (_) {}
          try { engine.setClientRole(ClientRoleType.ClientRoleAudience, { audienceLatencyLevel: 1 }); } catch (_) {}
        }
      } catch (e) {
        __DEV__ && console.log('PUBLISH ERROR:', e?.message || e);
        errRef.current && errRef.current(e?.message || 'Camera / mic could not start.');
      }
    })();
    return () => { cancelled = true; };
  }, [ready, publishing, micOn, camOn]);

  // room ki awaaz mute (sirf apne phone par)
  useEffect(() => {
    const engine = engineRef.current;
    if (!ready || !engine) return;
    try { engine.muteAllRemoteAudioStreams(!!soundMuted); } catch (_) {}
  }, [ready, soundMuted]);

  const flip = useCallback(() => {
    try { engineRef.current?.switchCamera(); } catch (e) { __DEV__ && console.log('FLIP ERROR:', e); }
  }, []);

  const applyBeauty = useCallback((f) => {
    const engine = engineRef.current;
    if (!engine) return;
    try {
      if (f.beauty) engine.setBeautyEffectOptions(true, f.beauty);
      else engine.setBeautyEffectOptions(false, { lighteningContrastLevel: 1, lighteningLevel: 0, smoothnessLevel: 0, rednessLevel: 0, sharpnessLevel: 0 });
    } catch (e) { __DEV__ && console.log('BEAUTY ERROR:', e); }
    try {
      if (engine.setColorEnhanceOptions) {
        if (f.color) engine.setColorEnhanceOptions(true, f.color);
        else engine.setColorEnhanceOptions(false, { strengthLevel: 0, skinProtectLevel: 1 });
      }
    } catch (e) { __DEV__ && console.log('COLOR ENHANCE ERROR:', e); }
  }, []);

  const retry = useCallback(() => { setStatus('Connecting...'); setRetryKey((k) => k + 1); }, []);

  // CHHOTA BOX: engine bahar do (mic/camera band, sirf sunna/dekhna)
  const detach = () => {
    const engine = engineRef.current;
    if (!engine || !ready) return null;
    detachedRef.current = true;
    engineRef.current = null;
    publishingRef.current = false;
    try { engine.muteLocalAudioStream(true); } catch (_) {}
    try { engine.muteLocalVideoStream(true); } catch (_) {}
    try { engine.stopPreview(); } catch (_) {}
    try { engine.setClientRole(ClientRoleType.ClientRoleAudience, { audienceLatencyLevel: 1 }); } catch (_) {}
    try { engine.muteAllRemoteAudioStreams(false); } catch (_) {}
    return engine;
  };

  return { ready, status, retry, remoteVideoOn, netQuality, myAgoraUid, flip, applyBeauty, remoteUsersRef, detach, engineRef };
};

// ------------------------------------------------------------------
// SMALL COMPONENTS
// ------------------------------------------------------------------
const WeeklyMinutesPill = memo(({ startTime }) => {
  const [mins, setMins] = useState(0);
  useEffect(() => {
    if (!startTime) return undefined;
    const tick = () => setMins(Math.max(0, Math.floor((Date.now() - startTime) / 60000)));
    tick();
    const i = setInterval(tick, 15000);
    return () => clearInterval(i);
  }, [startTime]);
  const shown = Math.min(mins, WEEKLY_TARGET_MIN);
  return (
    <View style={styles.minPill}>
      <View style={[styles.minFill, { width: `${(shown / WEEKLY_TARGET_MIN) * 100}%` }]} />
      <Text style={styles.minTxt}>{shown}/{WEEKLY_TARGET_MIN} min</Text>
    </View>
  );
});

const HEART_COLORS = ['#FF3D71', '#FF6B9D', '#FFB300', '#00E5FF', '#B388FF', '#69F0AE'];
const FloatingHeart = memo(({ id, x, emoji, color, onDone }) => {
  const prog = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(prog, { toValue: 1, duration: 2200 + Math.random() * 600, useNativeDriver: true }).start(() => onDone(id));
  }, []);
  return (
    <Animated.Text
      pointerEvents="none"
      style={{
        position: 'absolute', bottom: 0, right: x, fontSize: 26, color,
        opacity: prog.interpolate({ inputRange: [0, 0.1, 0.8, 1], outputRange: [0, 1, 0.9, 0] }),
        transform: [
          { translateY: prog.interpolate({ inputRange: [0, 1], outputRange: [0, -260] }) },
          { translateX: prog.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, x % 2 ? 22 : -22, x % 2 ? -12 : 12] }) },
          { scale: prog.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0.4, 1.15, 0.9] }) },
        ],
      }}
    >
      {emoji}
    </Animated.Text>
  );
});

const HeartsLayer = memo(forwardRef(({ bottom }, ref) => {
  const [hearts, setHearts] = useState([]);
  const idRef = useRef(0);
  const remove = useCallback((id) => setHearts((prev) => prev.filter((h) => h.id !== id)), []);
  useImperativeHandle(ref, () => ({
    spawn: (n) => {
      const faces = ['❤️', '💖', '💗', '💜', '🧡', '😍'];
      setHearts((prev) => {
        if (prev.length >= 16) return prev;
        const next = prev.slice();
        for (let i = 0; i < n && next.length < 16; i++) {
          idRef.current += 1;
          next.push({
            id: idRef.current,
            x: Math.floor(Math.random() * 60) + 6,
            emoji: faces[Math.floor(Math.random() * faces.length)],
            color: HEART_COLORS[Math.floor(Math.random() * HEART_COLORS.length)],
          });
        }
        return next;
      });
    },
  }), []);
  return (
    <View pointerEvents="none" style={[styles.heartsLayer, { bottom }]}>
      {hearts.map((h) => <FloatingHeart key={h.id} id={h.id} x={h.x} emoji={h.emoji} color={h.color} onDone={remove} />)}
    </View>
  );
}));

// Tiki jaisa: [Level/SVIP badge] naam ✓ : message  (join / gift / message) - sab live rooms me same
const ChatItem = memo(({ chat, onUser, onMenu }) => {
  const openUser = (c) =>
    onUser && c.senderId && onUser({
      uid: c.senderId, name: c.senderName, username: c.username, img: c.userImg,
      level: c.level, verified: c.verified, verifiedColor: c.verifiedColor,
    });
  // message par tap -> Reply / Delete (Video Live jaisa)
  return <LiveChatItem chat={chat} onUser={openUser} onMenu={!chat.type && onMenu ? onMenu : undefined} />;
}, (prev, next) => prev.chat.id === next.chat.id && prev.onUser === next.onUser && prev.onMenu === next.onMenu);

const chatKeyExtractor = (item, index) => item.id || String(index);

// ------------------------------------------------------------------
// SPEAKING STORE (SMOOTH): kaun bol raha hai - React state nahi, chhota store.
// Pehle har 400ms poori screen (3000+ lines) dobara banti thi; ab sirf wahi Tile jiska glow badla.
// ------------------------------------------------------------------
const speakStore = {
  ids: new Set(),
  subs: new Set(),
  set(list) { this.ids = new Set(list || []); this.subs.forEach((f) => f()); },
  has(aid) { return this.ids.has(aid); },
  sub(f) { this.subs.add(f); return () => this.subs.delete(f); },
};
function useSpeaking(aid) {
  const [on, setOn] = useState(() => !!aid && speakStore.has(aid));
  useEffect(() => {
    if (!aid) { setOn(false); return undefined; }
    const check = () => setOn((p) => { const n = speakStore.has(aid); return p === n ? p : n; });
    check();
    return speakStore.sub(check);
  }, [aid]);
  return on;
}

// ------------------------------------------------------------------
// TILE
// ------------------------------------------------------------------
const Tile = memo(function Tile({ index, seatKey, seat, score, extraGifters, mine, speakAid, showVideo, canvasUid, onPressKey, size }) {
  const taken = !!seat?.userId;
  const speakingRaw = useSpeaking(speakAid);
  const isHostTile = index === 0;
  const micOff = !!(seat?.isMuted || seat?.hostMuted);
  const speaking = speakingRaw && !micOff;
  const gifters = index === 0 ? (extraGifters || []) : topGifterImgs(seat?.gifters);
  const spot = useGiftSpot(taken ? seat.userId : '');

  return (
    <TouchableOpacity ref={spot} collapsable={false} activeOpacity={0.9} style={[styles.tile, size]} onPress={() => onPressKey(seatKey)}>
      {taken && !showVideo ? (
        <>
          <Image source={{ uri: seat.userImg || DEFAULT_AVATAR }} style={styles.tileBlur} blurRadius={18} />
          <View style={styles.tileDim} />
        </>
      ) : null}

      {showVideo ? (
        <RtcTextureView style={StyleSheet.absoluteFill} canvas={{ uid: canvasUid }} />
      ) : taken ? (
        <View style={[styles.avatarWrap, speaking && styles.avatarSpeaking]}>
          <ExpoImage source={{ uri: seat.userImg || DEFAULT_AVATAR }} style={styles.avatarImg} cachePolicy="memory-disk" transition={0} />
        </View>
      ) : (
        <View style={styles.emptyWrap}>
          <Ionicons name="add" size={26} color="rgba(255,255,255,0.35)" />
        </View>
      )}

      {taken ? <AwayStripes uid={seat.userId} /> : null}
      {taken && speaking && showVideo ? <View style={styles.speakBorder} pointerEvents="none" /> : null}
      {mine ? <View style={styles.mineBorder} pointerEvents="none" /> : null}

      {isHostTile ? (
        <View style={styles.hostTag}><Text style={styles.hostTagText}>Host</Text></View>
      ) : (
        <Text style={styles.seatNo}>{index}</Text>
      )}

      {/* Tiki jaisa: bolne par kone me peela mic + lehrein, mute par kata mic */}
      {taken ? (
        <SpeakMic speaking={speaking} muted={micOff} hostMuted={!!seat.hostMuted} size={20} style={styles.micCorner} />
      ) : null}
      {taken && seat.isCamOff ? (
        <View style={[styles.micBadge, { right: (micOff || speaking) ? 28 : 5, backgroundColor: 'rgba(0,0,0,0.6)' }]}>
          <Ionicons name="videocam-off" size={11} color="#fff" />
        </View>
      ) : null}

      {taken ? (
        <>
          <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.65)']} style={styles.nameShade} pointerEvents="none" />
          <View style={styles.bottomInfo} pointerEvents="none">
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={[styles.nameText, { flexShrink: 1 }]} numberOfLines={1}>{seat.userName || 'User'}</Text>
                <UserTick uid={seat.userId || seat.uid} verified={!!(isVerified(seat.verified))} verifiedColor={seat.verifiedColor} size={11} />
              </View>
              <View style={styles.scoreRow}>
                <View style={styles.coinDot} />
                <Text style={styles.scoreText}>{fmt(score || 0)}</Text>
              </View>
            </View>
            <View style={styles.gifterRow}>
              {gifters.map((g, i) => (
                <Image key={i} source={{ uri: g || DEFAULT_AVATAR }} style={[styles.gifterImg, { marginLeft: i ? -6 : 0 }]} />
              ))}
            </View>
          </View>
        </>
      ) : null}
    </TouchableOpacity>
  );
});

const MenuItem = ({ icon, label, onPress, active, danger }) => (
  <TouchableOpacity style={styles.menuItem} activeOpacity={0.8} onPress={onPress}>
    <View style={[styles.menuIcon, active && styles.menuIconOn]}>{icon}</View>
    <Text style={[styles.menuLbl, danger && { color: '#ff4d6d' }]} numberOfLines={1}>{label}</Text>
  </TouchableOpacity>
);

// ------------------------------------------------------------------
// SCREEN
// ------------------------------------------------------------------
function MultiGuestRoom() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const bottomPad = Math.max(insets.bottom, 0) + (Platform.OS === 'android' ? 10 : 8);
  const params = useLocalSearchParams();
  const roomId = Array.isArray(params?.id) ? params.id[0] : params?.id;

  const me = auth?.currentUser || null;
  const myUid = me?.uid || null;

  // ---------- room ----------
  // TURANT ENTRY: room ka data pehle se aa chuka ho (card / tap) to pehle frame me room
  const warmRoom = useMemo(() => {
    const r = peekLiveRoom(roomId, 6000);
    if (myUid && (roomId === myUid || (r && r.hostId === myUid))) return null; // host apni live: listener se hi
    if (!r || r.status === 'ended' || (myUid && r.kicked && r.kicked[myUid] && r.hostId !== myUid)) return null;
    return r;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);
  const [room, setRoom] = useState(warmRoom);
  // FAMILY MULTI-GUEST ab normal room jaisa (seat sabke liye) -> apni family padhne ka extra read hataya
  const roomRef = useRef(warmRoom);
  const [loading, setLoading] = useState(!warmRoom);
  // PURANA DATA FIX: taaza room dikh raha ho to phone cache ka purana snapshot skip
  const seededAtRef = useRef(warmRoom ? Date.now() : 0);
  const gotServerRoomRef = useRef(false);
  const leftRef = useRef(false);
  const lastRoomSigRef = useRef('');
  const giftBaselineSetRef = useRef(false);
  const lastSeenGiftKeyRef = useRef('');

  // ---------- my profile ----------
  // FAST ENTRY: apna naam / DP / level phone ki cache se pehle render me (net ka wait nahi)
  const myIdC = peekMyLiveIdentity(myUid);
  const [currentName, setCurrentName] = useState(myIdC?.username || me?.displayName || 'User');
  const [currentRealName, setCurrentRealName] = useState(myIdC?.name || me?.displayName || 'User');
  const [currentAvatar, setCurrentAvatar] = useState(myIdC?.img || me?.photoURL || DEFAULT_AVATAR);
  const [myLevel, setMyLevel] = useState(myIdC?.level || 1);
  const [myVerified, setMyVerified] = useState(!!myIdC?.verified);
  const [myVerifiedColor, setMyVerifiedColor] = useState(myIdC?.verifiedColor ? normTickColor(myIdC.verifiedColor) : 'white');
  const [profileReady, setProfileReady] = useState(!!myIdC);
  // TURANT dikhe: all-live card ka cover + host DP (room ka data aane tak)
  const livePreview = useMemo(() => peekLivePreview(roomId), [roomId]);
  const [stars, setStars] = useState(0);
  const [myLevelStars, setMyLevelStars] = useState(undefined);
  const [myTotalSpent, setMyTotalSpent] = useState(0);   // level bar ke liye
  const [myWalletLevel, setMyWalletLevel] = useState(0);

  // ---------- chat / audience ----------
  const { blocked: blockedIds, ref: blockedRef } = useBlockedIds();
  const [rawChats, setRawChats] = useState([]);
  const [rawAudience, setRawAudience] = useState([]);
  const chats = useMemo(() => rawChats.filter((m) => !(m && m.senderId && blockedIds.has(m.senderId))), [rawChats, blockedIds]);
  const audienceArray = useMemo(() => rawAudience.filter((u) => u && u.uid && !blockedIds.has(u.uid)), [rawAudience, blockedIds]);
  const [text, setText] = useState('');
  const [chatOpen, setChatOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const chatsReadyRef = useRef(false);
  const lastChatAtRef = useRef(0);
  const [joinBanner, setJoinBanner] = useState(null);

  // ---------- ui ----------
  const [menuOpen, setMenuOpen] = useState(false);
  const [sharePopupVisible, setSharePopupVisible] = useState(false); // feed jaisa share popup
  const [exitVisible, setExitVisible] = useState(false);
  const [seatMenuKey, setSeatMenuKey] = useState(null);
  const [viewerListVisible, setViewerListVisible] = useState(false);
  const [inviteMode, setInviteMode] = useState(false);
  const [chatMenu, setChatMenu] = useState(null); // message par tap -> Reply / Delete
  const [replyTo, setReplyTo] = useState(null);
  const chatInputRef = useRef(null); // viewers list "Invite to seat" ke liye khuli
  const [rankVisible, setRankVisible] = useState(false);
  const [profileCard, setProfileCard] = useState(null);

  // SEAT / VIEWER ka card khulte hi uski profile peeche se (View Profile dabate hi TURANT khule)
  useEffect(() => {
    const u = profileCard?.uid;
    if (!u || u === auth?.currentUser?.uid) return undefined;
    const t = setTimeout(() => { try { require('../utils/profilePrefetch').prefetchProfile(String(u), 'both'); } catch (_) {} }, 250);
    return () => clearTimeout(t);
  }, [profileCard?.uid]);
  const [profileFollowing, setProfileFollowing] = useState(false);
  const [reportTarget, setReportTarget] = useState(null);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [pinDraft, setPinDraft] = useState('');
  const [lockDraft, setLockDraft] = useState(false);
  const [filterVisible, setFilterVisible] = useState(false);
  const [filterId, setFilterId] = useState('off');
  const [soundMuted, setSoundMuted] = useState(false);
  const [summary, setSummary] = useState(null);
  const [busySeat, setBusySeat] = useState(false);
  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const peakViewersRef = useRef(0);
  const kickedHandledRef = useRef(false);
  const meOfficial = useIsOfficial(); // official ko koi kick nahi kar sakta
  // HIDE ID: official + Settings me Hide ID ON -> ghost (null = abhi pata nahi)
  const [ghost, setGhost] = useState(() => {
    const g = peekGhost();
    return g ? g.ghost : null;
  });
  const ghostRef = useRef(false);
  const mySeatRef = useRef(null);
  useEffect(() => {
    let alive = true;
    getMyGhost().then((g) => alive && setGhost(g.ghost));
    return () => { alive = false; };
  }, []);
  const prevSeatKeyRef = useRef(null);

  // ---------- seat requests ----------
  const [seatRequests, setSeatRequests] = useState([]);
  const [requestsVisible, setRequestsVisible] = useState(false);
  const [myReqPending, setMyReqPending] = useState(false);
  const [guestPanel, setGuestPanel] = useState(null);   // null | 'waiting' | 'viewers' | ...
  const [joinSheet, setJoinSheet] = useState(false);    // viewer ka Voice / Video sheet
  const myReqModeRef = useRef('voice');
  const myReqPendingRef = useRef(false);
  const reqSendingRef = useRef(false);
  const takeSeatRef = useRef(null);

  // ---------- hearts ----------
  const heartsRef = useRef(null);
  const pendingLikesRef = useRef(0);
  const likeTimerRef = useRef(null);
  const lastLikesSeenRef = useRef(null);

  // ---------- gifts ----------
  const giftSheetRef = useRef(null);
  const [giftModalVisible, setGiftModalVisible] = useState(false);
  const [selectedGiftUser, setSelectedGiftUser] = useState(null);
  const [giftQty, setGiftQty] = useState(1);
  const [giftPageIdx, setGiftPageIdx] = useState(0);
  const [activeGift, setActiveGift] = useState(null);
  const [giftPlayKey, setGiftPlayKey] = useState(0);
  const [giftCombo, setGiftCombo] = useState(null);
  const lastGiftRef = useRef(null);
  const giftTimeoutRef = useRef(null);
  const comboTimeoutRef = useRef(null);
  const comboCountRef = useRef(0);
  const giftModalAnim = useRef(new Animated.Value(400)).current;
  const giftTranslateX = useRef(new Animated.Value(-80)).current;
  const giftScale = useRef(new Animated.Value(1)).current;
  const giftShake = useRef(new Animated.Value(0)).current;
  const giftOpacity = useRef(new Animated.Value(0)).current;

  // ---------- derived ----------
  const seats = room?.seatsData || {};
  const hostId = room?.hostId || null;
  const isHost = !!myUid && hostId === myUid;
  const ghostOn = ghost === true && !isHost;
  ghostRef.current = ghostOn;
  // OFFICIAL: live ke andar Hide / Show (join effect khud ghost state par chalta hai)
  const [hideBusy, setHideBusy] = useState(false);
  const toggleHideId = async () => {
    if (hideBusy) return;
    const goHidden = !ghostOn;
    if (goHidden && mySeatRef.current) {
      Alert.alert('Leave the seat first', 'You are on a seat. Leave the seat, then hide.');
      return;
    }
    setHideBusy(true);
    try {
      await setHideId(goHidden);
      setGhost(goHidden);
    } catch (e) {
      Alert.alert('Error', 'Could not change Hide ID, please try again');
    } finally {
      setHideBusy(false);
    }
  };
  useSingleLiveHost(isHost); // EK ID = EK LIVE
  const { handOffLive } = useLive();
  const handedOffRef = useRef(false);
  useLiveBanGuard(isHost);

  // Screenshot / screen recording: Multi-Guest me ab SABKE liye allowed (pehle viewers ke liye block tha).
  // Pichhli screen ne block lagaya ho to bhi yahan khul jaaye.
  useEffect(() => {
    ScreenCapture.allowScreenCaptureAsync().catch(() => {});
  }, []);

  const mods = room?.mods || {};
  const mutedUsers = room?.mutedUsers || {};
  // OFFICIAL: live me kahin bhi ho, moderator jaisa — kisi ko bhi kick / mute kar sake
  const isMod = isHost || !!(myUid && mods[myUid]) || meOfficial === true;
  const amMuted = !!(myUid && mutedUsers[myUid]);
  const chatLocked = !!room?.chatLocked;
  const roomTitle = room?.title || '';
  const pinnedText = room?.pinned?.text || '';

  const mySeatKey = useMemo(
    () => SEAT_KEYS.find((k) => seats[k]?.userId && seats[k].userId === myUid) || null,
    [seats, myUid]
  );
  const mySeat = mySeatKey ? seats[mySeatKey] : null;
  mySeatRef.current = mySeat;
  // CRASH FIX: engineRef is component me nahi tha (useAgoraRoom ke andar hai) -> background jaate hi crash.
  // Ab agora hook ka engineRef is ref ke through (agora neeche banta hai, isliye ref).
  const agoraRef = useRef(null);
  const engineRef = useMemo(() => ({ get current() { return agoraRef.current?.engineRef?.current || null; } }), []);
  // AGORA MINUTES BACHAO: seat par nahi (sirf dekh raha) aur app background -> remote VIDEO band
  // (video minute ~3x mehnga), awaaz chalti rahe. Wapas aate hi video turant.
  useEffect(() => {
    if (isHost) return undefined;
    let off = false;
    const sub = AppState.addEventListener('change', (st) => {
      const eng = engineRef.current;
      if (!eng || mySeatRef.current) return;
      try {
        if (st === 'background' && !off) { off = true; eng.muteAllRemoteVideoStreams(true); }
        else if (st === 'active' && off) { off = false; eng.muteAllRemoteVideoStreams(false); }
      } catch (_) {}
    });
    return () => {
      sub.remove();
      if (off) { try { engineRef.current?.muteAllRemoteVideoStreams(false); } catch (_) {} }
    };
  }, [isHost]);
  const myMicOn = !!mySeat && !mySeat.isMuted && !mySeat.hostMuted;
  const myCamOn = !!mySeat && !mySeat.isCamOff;

  // ↕ Swipe up/down = dusre live me jao (sirf bina seat wala viewer)
  const liveSwipe = useLiveSwipe({
    db, roomId, router, blockedRef, mode: 'audio',
    enabled: !isHost && !mySeatKey,
  });

  const rankedGifters = Object.values(room?.roomGifters || {})
    .filter((g) => g && g.uid && Number(g.stars) > 0)
    .sort((a, b) => Number(b.stars) - Number(a.stars));
  // ORDER: SVIP5 > ... > SVIP1 sabse upar, phir jisne is room me sabse zyada gift bheje (utils/viewerSort.js)
  const sortedViewers = useMemo(
    () => sortViewers(audienceArray.filter((u) => u.uid !== hostId), room?.roomGifters),
    [audienceArray, hostId, room?.roomGifters]
  );
  const topViewers = useMemo(() => sortedViewers.slice(0, 3), [sortedViewers]);
  const viewerCount = audienceArray.filter((u) => u.uid !== hostId).length;
  if (viewerCount > peakViewersRef.current) peakViewersRef.current = viewerCount;

  const roomStartTime = useMemo(() => {
    const c = room?.createdAt;
    if (c?.toMillis) return c.toMillis();
    if (c?.seconds) return c.seconds * 1000;
    if (typeof c === 'number') return c;
    return null;
  }, [room?.createdAt]);
  const startFallbackRef = useRef(Date.now());

  const showToast = useCallback((msg) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2600);
  }, []);

  // ---------- agora ----------
  const publishErrRef = useRef(null);
  const camDeniedRef = useRef(null);
  const agora = agoraRef.current = useAgoraRoom({
    roomId, myUid,
    publishing: !!mySeat,
    micOn: myMicOn,
    camOn: myCamOn,
    soundMuted,
    onPublishError: (msg) => publishErrRef.current && publishErrRef.current(msg),
    onCamDenied: () => camDeniedRef.current && camDeniedRef.current(),
  });

  // ===== ROOM MUSIC (Live Room jaisa: seat par baitha banda song baja sakta hai) =====
  const music = useRoomMusic(engineRef);
  const [musicSheetVisible, setMusicSheetVisible] = useState(false);
  useEffect(() => {
    if (!mySeatKey) { if (music.current) music.stop(); }
    else music.fetchSongs(); // list pehle se cache me -> sheet turant khule
  }, [mySeatKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const goBack = useCallback(() => {
    try { if (router.canGoBack()) router.back(); else router.replace('/'); }
    catch (e) { router.replace('/'); }
  }, [router]);

  // ---------- wallet ----------
  useEffect(() => {
    if (!db || !myUid) return undefined;
    const unsub = onSnapshot(doc(db, 'wallets', myUid), (snap) => {
      if (snap.exists()) {
        const w = snap.data() || {};
        setStars(w.stars || 0);
        setMyTotalSpent(w.totalSpent || 0);
        setMyLevelStars(w.levelStars);
        setMyWalletLevel(walletLevelOf(w));
      }
    });
    return () => unsub();
  }, [myUid]);

  // ---------- my profile ----------
  useEffect(() => {
    if (!db || !myUid) { setProfileReady(true); return undefined; }
    let alive = true;
    (async () => {
      // memory me nahi tha -> phone (AsyncStorage) se, phir bhi net se pehle
      if (!myIdC) {
        const c = await loadMyLiveIdentity(myUid).catch(() => null);
        if (alive && c && c.name) {
          setCurrentName(c.username || c.name);
          setCurrentRealName(c.name);
          setCurrentAvatar(c.img || DEFAULT_AVATAR);
          setMyVerified(!!c.verified);
          setMyVerifiedColor(normTickColor(c.verifiedColor));
          if (c.level) setMyLevel(c.level);
          setProfileReady(true);
        }
      }
      try {
        const [snap, walletSnap] = await Promise.all([getDoc(doc(db, 'users', myUid)), getDoc(doc(db, 'wallets', myUid))]);
        if (!alive) return;
        if (snap.exists()) {
          const d = snap.data();
          const un = d.username || d.name || me?.displayName || 'User';
          const nm = d.name || me?.displayName || 'User';
          const im = d.profileImg || d.photoURL || me?.photoURL || DEFAULT_AVATAR;
          const lv = walletSnap.exists() ? walletSnap.data()?.level || 1 : 1;
          setCurrentName(un);
          setCurrentRealName(nm);
          setCurrentAvatar(im);
          setMyVerified(isVerified(d.verified));
          setMyVerifiedColor(normTickColor(d.verifiedColor));
          // agli baar turant (LiveRoom / Video live bhi yahi cache)
          saveMyLiveIdentity(myUid, { name: nm, username: un, img: im, verified: isVerified(d.verified), verifiedColor: d.verifiedColor || null, level: lv });
        }
        if (walletSnap.exists()) setMyLevel(walletSnap.data()?.level || 1);
      } catch (e) { __DEV__ && console.log('MY PROFILE LOAD ERROR:', e); }
      if (alive) setProfileReady(true);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myUid]);

  // TURANT ENTRY: room doc server se bhi (phone ka listener kabhi 5-10 sec leta tha). Listener baad me taaza rakhta hai.
  useEffect(() => {
    if (!roomId) return undefined;
    let alive = true;
    if (roomRef.current) return undefined;
    if (auth?.currentUser?.uid && roomId === auth.currentUser.uid) return undefined; // host apni live
    prefetchLiveRoom(String(roomId)).then((r) => {
      if (!alive || roomRef.current || leftRef.current) return;
      const me = auth?.currentUser?.uid;
      if (r && r.room && me && r.room.hostId === me) return; // apni live
      if (r && r.exists && r.room && r.room.status !== 'ended' && !(me && r.room.kicked && r.room.kicked[me] && r.room.hostId !== me)) {
        seededAtRef.current = Date.now();
        roomRef.current = r.room;
        setRoom(r.room);
        setLoading(false);
      }
    }).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  // ---------- room doc ----------
  useEffect(() => {
    if (!db || !roomId) { setLoading(false); return undefined; }
    const unsub = onSnapshot(doc(db, 'rooms', roomId), { includeMetadataChanges: true }, (snap) => {
      if (!snap.metadata?.fromCache) gotServerRoomRef.current = true;
      else if (seededAtRef.current && !gotServerRoomRef.current && Date.now() - seededAtRef.current < 20000) return;
      if (!snap.exists()) {
        roomRef.current = null;
        lastRoomSigRef.current = '';
        setLoading(false);
        if (leftRef.current) return; // hum khud nikle / host summary dekh raha hai
        setRoom(null);
        leftRef.current = true;
        Alert.alert('Live ended', 'The host has closed the room.');
        exitToAllLive(router); // For You nahi, All Live
        return;
      }
      const data = snap.data();
      if (!giftBaselineSetRef.current) {
        giftBaselineSetRef.current = true;
        lastSeenGiftKeyRef.current = data?.liveGift ? `${data.liveGift.senderId}_${data.liveGift.timestamp}` : '';
      }
      roomRef.current = data;

      const likesNow = Number(data.likes || 0);
      if (lastLikesSeenRef.current === null) lastLikesSeenRef.current = likesNow;
      else {
        const delta = likesNow - lastLikesSeenRef.current;
        lastLikesSeenRef.current = likesNow;
        if (delta > 0) heartsRef.current?.spawn(Math.min(delta, 4));
      }

      // heartbeat / likes / viewerCount badalne par poori screen re-render na ho
      const { lastHeartbeat: _h, hostHeartbeat: _h2, likes: _l, viewerCount: _v, ...rest } = data;
      let sig = '';
      try { sig = JSON.stringify(rest); } catch (_) {}
      if (sig && sig === lastRoomSigRef.current) { setLoading(false); return; }
      lastRoomSigRef.current = sig;

      setRoom(data);
      setLoading(false);
      if (data.status === 'ended' && !leftRef.current) {
        leftRef.current = true;
        Alert.alert('Live ended', 'The host has closed the room.');
        exitToAllLive(router); // For You nahi, All Live
      }
    }, () => setLoading(false));
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  // BLOCK: host se block-relation ho to room me rehne mat do
  useEffect(() => {
    if (hostId && hostId !== myUid && blockedIds.has(hostId) && !leftRef.current) {
      leftRef.current = true;
      try { Alert.alert('Live', 'This live is not available for you'); } catch (_) {}
      goBack();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostId, blockedIds]);

  // host ki seat_1 hamesha bhari honi chahiye (video publish ke liye)
  useEffect(() => {
    if (!db || !roomId || !isHost || !room) return;
    if (seats.seat_1?.userId === myUid && Number(seats.seat_1?.agoraUid) === agora.myAgoraUid) return;
    updateDoc(doc(db, 'rooms', roomId), {
      'seatsData.seat_1': {
        ...(seats.seat_1 || {}), ...(seats.seat_1?.userId === myUid ? {} : EMPTY_SEAT),
        userId: myUid, userName: currentRealName, userImg: currentAvatar,
        agoraUid: agora.myAgoraUid, roleTag: 'HOST', verified: myVerified,
        verifiedColor: normTickColor(myVerifiedColor), level: myLevel, at: Date.now(),
      },
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, !!room, profileReady, agora.myAgoraUid, seats.seat_1?.userId, seats.seat_1?.agoraUid]);

  // ---------- host heartbeat + reward ping ----------
  useEffect(() => {
    if (!db || !roomId || !isHost) return undefined;
    const ref = doc(db, 'rooms', roomId);
    const beat = () => updateDoc(ref, { lastHeartbeat: serverTimestamp(), hostHeartbeat: Date.now() }).catch(() => {});
    beat();
    const t = setInterval(beat, HEARTBEAT_INTERVAL);
    const ping = () => {
      if (AppState.currentState !== 'active') return;
      /* live reward sirf videolive me */
    };
    ping();
    const t2 = setInterval(ping, 30000);
    return () => { clearInterval(t); clearInterval(t2); };
  }, [roomId, isHost]);

  // ---------- audience presence + join line ----------
  useEffect(() => {
    if (!db || !roomId || !myUid || !profileReady || !hostId || hostId === myUid) return undefined;
    if (ghost === null || ghost) return undefined; // GHOST: na audience doc, na "joined" msg
    const audRef = doc(db, 'rooms', roomId, 'audience', myUid);
    (async () => {
      try {
        const existing = await getDoc(audRef);
        const first = !existing.exists();
        const jobs = [setDoc(audRef, {
          uid: myUid, userId: myUid, name: currentRealName, username: currentName,
          img: currentAvatar || DEFAULT_AVATAR, level: myLevel,
          verified: myVerified, verifiedColor: normTickColor(myVerifiedColor), joinedAt: Date.now(), online: true,
        })];
        if (first) {
          jobs.push(addDoc(collection(db, 'rooms', roomId, 'chats'), {
            type: 'join', senderId: myUid, senderName: currentRealName, username: currentName,
            userImg: currentAvatar || DEFAULT_AVATAR, verified: myVerified,
            verifiedColor: normTickColor(myVerifiedColor), level: myLevel, createdAt: Date.now(),
          }));
        }
        await Promise.all(jobs);
      } catch (e) { __DEV__ && console.log('JOIN ERROR:', e); }
    })();
    return () => {
      if (handedOffRef.current) return; // chhote box me live chal raha hai -> naam rehne do
      deleteDoc(audRef).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, myUid, profileReady, hostId, ghost]);

  // VIEWERS TURANT: server se upar ke viewers (Firestore listener ka pehla jawab aane tak)
  useEffect(() => {
    if (!roomId) return undefined;
    let alive = true;
    apiLiveTopViewers(roomId).then((r) => {
      if (!alive || !r || !Array.isArray(r.aud) || !r.aud.length) return;
      setRawAudience((prev) => (prev && prev.length ? prev : r.aud.filter((a) => a && a.uid)));
    }).catch(() => {});
    return () => { alive = false; };
  }, [roomId]);

  // ---------- audience list (+ host writes viewerCount) ----------
  useEffect(() => {
    if (!db || !roomId) return undefined;
    let first = true;
    let latest = [];
    let timer = null;
    // BUDGET: viewer ko 50 kaafi (har room entry par 200 reads lagte the); host ko poori 200
    const audSubAt = Date.now();
    let audGotServer = false;
    let skipped = null;
    let skipTimer = null;
    const onAud = (snap, force) => {
      // PURANA DATA FIX: cache ki purani (ja chuke logon wali) list pehle mat dikhao (max 4 sec)
      if (!snap.metadata?.fromCache) { audGotServer = true; skipped = null; }
      else if (!force && !audGotServer && Date.now() - audSubAt < 4000) {
        // KHAALI LIST FIX: server 4 sec me na aaye to cache wali list dikha do (pehle khaali hi rehti thi)
        skipped = snap;
        if (!skipTimer) {
          skipTimer = setTimeout(() => {
            skipTimer = null;
            if (!audGotServer && skipped && !skipped.empty) { const sn = skipped; skipped = null; onAud(sn, true); }
          }, Math.max(0, 4000 - (Date.now() - audSubAt)));
        }
        return;
      }
      const list = [];
      snap.forEach((d) => list.push({ uid: d.id, ...d.data() }));
      latest = list;
      if (first) { first = false; setRawAudience(list); return; }
      if (!timer) timer = setTimeout(() => { timer = null; setRawAudience(latest); }, 600);
    };
    const unsub = onSnapshot(query(collection(db, 'rooms', roomId, 'audience'), orderBy('joinedAt', 'desc'), limit(isHost ? 200 : 50)), { includeMetadataChanges: true }, (snap) => onAud(snap, false), () => {});
    return () => { unsub(); if (timer) clearTimeout(timer); if (skipTimer) clearTimeout(skipTimer); };
  }, [roomId, isHost]);

  useEffect(() => {
    if (!db || !roomId || !isHost) return undefined;
    const t = setTimeout(() => updateDoc(doc(db, 'rooms', roomId), { viewerCount }).catch(() => {}), 3000);
    return () => clearTimeout(t);
  }, [viewerCount, roomId, isHost]);

  // ---------- chat listener + join banner ----------
  const showJoinBanner = (data) => {
    if (data?.senderId && blockedRef.current.has(data.senderId)) return;
    setJoinBanner({ ...cleanVerified(data), _k: Date.now() + Math.random() });
  };
  const handleJoinDone = useCallback(() => setJoinBanner(null), []);

  useEffect(() => {
    if (!db || !roomId) return undefined;
    const q = query(collection(db, 'rooms', roomId, 'chats'), orderBy('createdAt', 'desc'), limit(50));
    chatsReadyRef.current = false;
    // SMOOTH: sirf naye/badle messages ke naye objects (baaki reuse) + 120ms me ek render
    let chatCache = new Map();
    let chatPending = null;
    let chatTimer = null;
    let chatLastFlush = 0;
    const CHAT_BATCH_MS = 250; // SMOOTH: busy chat me 250ms ke messages ek render me (apna turant)
    const flushChats = () => {
      if (chatTimer) clearTimeout(chatTimer);
      chatTimer = null;
      chatLastFlush = Date.now();
      if (chatPending) setRawChats(chatPending);
    };
    const unsub = onSnapshot(q, (snap) => {
      const changed = new Set();
      snap.docChanges().forEach((ch) => { if (ch.type !== 'removed') changed.add(ch.doc.id); });
      const nextCache = new Map();
      chatPending = snap.docs.map((d) => {
        const prev = chatCache.get(d.id);
        const obj = prev && !changed.has(d.id) ? prev : { id: d.id, ...d.data() };
        nextCache.set(d.id, obj);
        return obj;
      });
      chatCache = nextCache;
      const since = Date.now() - chatLastFlush;
      const instant = snap.docChanges().some((ch) => ch.type === 'removed' || ch.doc.metadata.hasPendingWrites);
      if (chatLastFlush === 0 || since >= CHAT_BATCH_MS || instant) flushChats();
      else if (!chatTimer) chatTimer = setTimeout(flushChats, CHAT_BATCH_MS - since);
      if (chatsReadyRef.current) {
        snap.docChanges().forEach((ch) => {
          if (ch.type !== 'added') return;
          const d = ch.doc.data();
          if (d?.type === 'join' && Date.now() - (d.createdAt || 0) < 15000) showJoinBanner(d);
        });
      }
      chatsReadyRef.current = true;
    }, (e) => __DEV__ && console.log('Chat listener error:', e));
    return () => { unsub(); if (chatTimer) clearTimeout(chatTimer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  // ---------- remote gift animation ----------
  const playGift = useCallback(() => {}, []); // animation band: sirf PNG combo row dikhti hai
  const handleGiftFinish = useCallback(() => {
    if (giftTimeoutRef.current) clearTimeout(giftTimeoutRef.current);
    setActiveGift(null);
  }, []);

  useEffect(() => {
    const gift = room?.liveGift;
    if (!gift) return;
    const key = `${gift.senderId}_${gift.timestamp}`;
    if (key === lastSeenGiftKeyRef.current) return;
    lastSeenGiftKeyRef.current = key;
    if (gift.senderId === myUid) return;
    if (blockedRef.current.has(gift.senderId)) return;

    setGiftCombo({
      senderName: gift.senderName, senderImg: gift.senderImg, receiverName: gift.receiverName,
      giftId: gift.giftId, giftName: gift.giftName, count: gift.comboCount || 1,
    });
    giftFly({ giftId: gift.giftId, toUid: gift.receiverId, fromUid: gift.senderId });
    maybeDpMagic({ giftId: gift.giftId, senderId: gift.senderId, senderName: gift.senderName, senderImg: gift.senderImg, receiverId: gift.receiverId, receiverName: gift.receiverName });
    lastGiftRef.current = { senderId: gift.senderId, giftId: gift.giftId, time: Date.now() };
    if (comboTimeoutRef.current) clearTimeout(comboTimeoutRef.current);
    comboTimeoutRef.current = setTimeout(() => {
      setGiftCombo(null); lastGiftRef.current = null; comboCountRef.current = 0;
    }, 2200);

    const gd = gifts.find((g) => String(g.id) === String(gift.giftId));
    if (gd && gd.animation) playGift(gd.animation, gd.duration);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.liveGift?.timestamp]);


  // ---------- keyboard ----------
  useEffect(() => {
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => { setChatOpen(false); setEmojiOpen(false); }
    );
    return () => hideSub.remove();
  }, []);

  // ---------- screen on ----------
  const keepAwakeOn = useCallback(() => {
    activateKeepAwakeAsync('multi-room').catch(() => {
      setTimeout(() => { activateKeepAwakeAsync('multi-room').catch(() => {}); }, 1500);
    });
  }, []);
  useFocusEffect(useCallback(() => {
    keepAwakeOn();
    const t = setInterval(keepAwakeOn, 15000);
    return () => { clearInterval(t); try { deactivateKeepAwake('multi-room'); } catch (_) {} };
  }, [keepAwakeOn]));
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') keepAwakeOn(); });
    return () => sub.remove();
  }, [keepAwakeOn]);

  // ============================================================
  // SEATS
  // ============================================================
  const freeMySeat = useCallback(async () => {
    if (!db || !roomId || !myUid) return;
    try {
      await runTransaction(db, async (tx) => {
        const ref = doc(db, 'rooms', roomId);
        const snap = await tx.get(ref);
        if (!snap.exists()) return;
        const data = snap.data().seatsData || {};
        const key = SEAT_KEYS.find((k) => data[k]?.userId === myUid);
        if (!key || key === 'seat_1') return;
        tx.update(ref, { [`seatsData.${key}`]: { ...data[key], ...EMPTY_SEAT } });
      });
    } catch (e) { __DEV__ && console.log('freeMySeat', e); }
  }, [roomId, myUid]);

  const freeSeatRef = useRef(null);
  freeSeatRef.current = freeMySeat;
  useEffect(() => () => { freeSeatRef.current && freeSeatRef.current(); }, []);

  publishErrRef.current = (msg) => {
    Alert.alert('Could not join', msg || 'Camera / mic could not start.');
    freeMySeat();
  };

  // seat se hata diye gaye (host ne remove kiya)
  useEffect(() => {
    if (prevSeatKeyRef.current && !mySeatKey && !leftRef.current && !kickedHandledRef.current) {
      showToast('You are no longer on the seat');
    }
    prevSeatKeyRef.current = mySeatKey;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mySeatKey]);

  // ---------- SEAT REQUESTS: user request bheje, host/mod accept kare tabhi seat ----------
  // host / mod: aane wali requests sunte hain
  useEffect(() => {
    if (!db || !roomId || !isMod) { setSeatRequests([]); return undefined; }
    let first = true;
    const unsub = onSnapshot(collection(db, 'rooms', roomId, 'seatRequests'), (snap) => {
      const list = [];
      snap.forEach((d) => {
        const x = d.data();
        if (x?.status !== 'accepted' && !blockedRef.current.has(d.id)) list.push({ uid: d.id, ...x });
      });
      list.sort((a, b) => Number(a.at || 0) - Number(b.at || 0));
      setSeatRequests(list);
      if (!first) {
        snap.docChanges().forEach((ch) => {
          if (ch.type === 'added' && ch.doc.data()?.status !== 'accepted') {
            showToast(`${ch.doc.data()?.name || 'Someone'} requested a seat 🙋`);
          }
        });
      }
      first = false;
    }, () => {});
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, isMod]);

  // user: apni request ka status sunta hai (accept -> seat le leta hai)
  useEffect(() => {
    if (!db || !roomId || !myUid || isHost) return undefined;
    const ref = doc(db, 'rooms', roomId, 'seatRequests', myUid);
    const unsub = onSnapshot(ref, (snap) => {
      if (!snap.exists()) {
        if (myReqPendingRef.current && !leftRef.current) showToast('Host ne request reject kar di ❌');
        myReqPendingRef.current = false;
        setMyReqPending(false);
        return;
      }
      const d = snap.data();
      if (d?.status === 'accepted' && d.seatKey) {
        myReqPendingRef.current = false;
        setMyReqPending(false);
        deleteDoc(ref).catch(() => {});
        showToast('Request accepted 🎉');
        takeSeatRef.current && takeSeatRef.current(d.seatKey, { anyFree: true, video: (d.mode || myReqModeRef.current) === 'video' });
        return;
      }
      myReqPendingRef.current = true;
      setMyReqPending(true);
    }, () => {});
    return () => {
      unsub();
      myReqPendingRef.current = false;
      deleteDoc(ref).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, myUid, isHost]);

  const requestSeat = async (mode = 'voice') => {
    if (ghostRef.current) { ghostNotice(); return; } // Hidden ID: ye kaam band
    if (!db || !myUid || isHost || !profileReady) return;
    if (mySeatKey) return;
    myReqModeRef.current = mode === 'video' ? 'video' : 'voice';
    // AUTOMATIC (host ne on kiya): request nahi, seedha pehli khali seat
    if (roomRef.current?.autoAccept === true) {
      const sd = roomRef.current?.seatsData || {};
      const free = SEAT_KEYS.find((k, i) => i > 0 && !sd[k]?.userId);
      if (!free) { Alert.alert('Room full', 'All seats are full.'); return; }
      setJoinSheet(false);
      await takeSeat(free, { anyFree: true, video: mode === 'video' });
      return;
    }
    if (myReqPending || reqSendingRef.current) { showToast('Request already sent ⏳'); return; }
    if (!SEAT_KEYS.some((k, i) => i > 0 && !seats[k]?.userId)) {
      Alert.alert('Room full', 'All seats are full.');
      return;
    }
    reqSendingRef.current = true;
    try {
      await setDoc(doc(db, 'rooms', roomId, 'seatRequests', myUid), {
        uid: myUid, name: currentRealName, username: currentName, img: currentAvatar || DEFAULT_AVATAR,
        level: myLevel, verified: myVerified, verifiedColor: normTickColor(myVerifiedColor),
        mode: myReqModeRef.current, status: 'pending', at: Date.now(),
      });
      myReqPendingRef.current = true;
      setMyReqPending(true);
      showToast('Request sent ✅ You\'ll get a seat when the host accepts');
    } catch (e) {
      Alert.alert('Request', 'Could not send the request, please try again.');
    }
    reqSendingRef.current = false;
  };

  const cancelSeatRequest = () => {
    if (!db || !myUid) return;
    myReqPendingRef.current = false;
    setMyReqPending(false);
    deleteDoc(doc(db, 'rooms', roomId, 'seatRequests', myUid)).catch(() => {});
    showToast('Request cancel kar di');
  };

  const acceptRequest = async (req) => {
    if (!db || !isMod) return;
    const sd = roomRef.current?.seatsData || {};
    const free = SEAT_KEYS.find((k, i) => i > 0 && !sd[k]?.userId);
    if (!free) { Alert.alert('Room full', 'All seats are full.'); return; }
    try {
      await updateDoc(doc(db, 'rooms', roomId, 'seatRequests', req.uid), { status: 'accepted', seatKey: free });
    } catch (e) { __DEV__ && console.log('ACCEPT ERROR:', e); }
  };

  const rejectRequest = (req) => {
    if (!db || !isMod) return;
    deleteDoc(doc(db, 'rooms', roomId, 'seatRequests', req.uid)).catch(() => {});
  };

  const takeSeat = async (key, opts) => {
    if (ghostRef.current) { ghostNotice(); return; } // Hidden ID: ye kaam band
    if (!db || !myUid || busySeat) return;
    // FAMILY ROOM: ab normal room jaisa - koi bhi seat le sakta hai (family logo + gift se family points)
    setBusySeat(true);
    try {
      await runTransaction(db, async (tx) => {
        const ref = doc(db, 'rooms', roomId);
        const snap = await tx.get(ref);
        const data = snap.data()?.seatsData || {};
        let target = key;
        if (data[target]?.userId) {
          // invite / accept: wo seat bhar gayi to pehli khali seat
          if (!(opts && opts.anyFree)) throw new Error('taken');
          target = SEAT_KEYS.find((k, i) => i > 0 && !data[k]?.userId);
          if (!target) throw new Error('taken');
        }
        key = target;
        const prev = SEAT_KEYS.find((k) => data[k]?.userId === myUid);
        const updates = {};
        if (prev && prev !== 'seat_1') updates[`seatsData.${prev}`] = { ...data[prev], ...EMPTY_SEAT };
        updates[`seatsData.${key}`] = {
          ...(data[key] || {}), ...EMPTY_SEAT,
          userId: myUid, userName: currentRealName, userImg: currentAvatar, roleTag: 'GUEST',
          isCamOff: !(opts && opts.video), // Voice join = sirf awaaz | Video join = camera bhi on
          agoraUid: agora.myAgoraUid, verified: myVerified, verifiedColor: normTickColor(myVerifiedColor),
          level: myLevel, at: Date.now(),
        };
        tx.update(ref, updates);
      });
    } catch (e) {
      Alert.alert('Seat', 'Someone just took this seat, please try another one.');
    }
    setBusySeat(false);
  };

  takeSeatRef.current = takeSeat;

  const patchMySeat = (patch) => {
    if (!mySeatKey || !db) return;
    const upd = {};
    Object.keys(patch).forEach((k) => { upd[`seatsData.${mySeatKey}.${k}`] = patch[k]; });
    updateDoc(doc(db, 'rooms', roomId), upd).catch(() => {});
  };

  const toggleMyMic = () => {
    if (!mySeat) return;
    if (mySeat.hostMuted) { showToast('The host has turned off your mic'); return; }
    patchMySeat({ isMuted: !mySeat.isMuted });
  };
  const toggleMyCam = () => { if (mySeat) patchMySeat({ isCamOff: !mySeat.isCamOff }); };
  camDeniedRef.current = () => {
    patchMySeat({ isCamOff: true });
    Alert.alert('Camera', 'Camera permission nahi mili. Settings me allow karke dobara "Camera on" dabao. Awaaz chalti rahegi.');
  };

  // ===== HOST INVITE: host / mod kisi viewer ko seat par bulaye (viewer Accept / Decline kare) =====
  const inviteToSeat = useCallback(async (user) => {
    if (!db || !roomId || !isMod || !user?.uid) return false;
    // SERVER se: room ke andar popup + room me na ho (Friends / Family) to app me popup + notification
    try {
      await callApi('/live/guest-invite', { roomId, toUid: user.uid }, { timeoutMs: 10000 });
      showToast(`Invite sent to ${user.name || user.username || 'user'} ✅`);
      return true;
    } catch (e) {
      const msg = String((e && e.message) || '');
      if (e && e.status && e.status !== 404 && e.status !== 405) {
        showToast(/full/i.test(msg) ? 'All seats are full' : /seat/i.test(msg) ? 'Already on a seat' : 'Could not send invite');
        return false;
      }
    }
    // purana server -> pehle wala tareeka (sirf room me baithe logon ke liye)
    const sd = roomRef.current?.seatsData || {};
    if (SEAT_KEYS.some((k) => sd[k]?.userId === user.uid)) { showToast('Already on a seat'); return; }
    const free = SEAT_KEYS.find((k, i) => i > 0 && !sd[k]?.userId);
    if (!free) { Alert.alert('Room full', 'All seats are full.'); return; }
    const old = roomRef.current?.seatInvites?.[user.uid];
    if (old && Date.now() - (old.at || 0) < SEAT_INVITE_TTL_MS) { showToast('Invite already sent ⏳'); return; }
    try {
      await updateDoc(doc(db, 'rooms', roomId), {
        [`seatInvites.${user.uid}`]: { uid: user.uid, seatKey: free, from: currentRealName || currentName || 'Host', at: Date.now() },
      });
      showToast(`Invite sent to ${user.name || user.username || 'user'} ✅`);
      return true;
    } catch (e) { showToast('Could not send invite'); return false; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, isMod, currentRealName, currentName]);

  const myInvite = !isHost && !mySeatKey ? room?.seatInvites?.[myUid] : null;
  const [inviteSeenAt, setInviteSeenAt] = useState(0);
  const inviteTtl = Number(myInvite?.ttl) || SEAT_INVITE_TTL_MS;
  const inviteOpen = !!myInvite && Date.now() - (myInvite.at || 0) < inviteTtl && inviteSeenAt !== myInvite.at;
  // 60 sec baad apne aap band
  useEffect(() => {
    if (!inviteOpen) return undefined;
    const left = inviteTtl - (Date.now() - (myInvite.at || 0));
    const t = setTimeout(() => setInviteSeenAt(myInvite.at), Math.max(0, left));
    return () => clearTimeout(t);
  }, [inviteOpen, myInvite?.at]); // eslint-disable-line react-hooks/exhaustive-deps
  const clearMyInvite = () => {
    if (!db || !roomId || !myUid) return;
    updateDoc(doc(db, 'rooms', roomId), { [`seatInvites.${myUid}`]: deleteField() }).catch(() => {});
  };
  const clearMyCall = () => { callApi('/live/guest-call-clear', {}).catch(() => {}); };
  const declineInvite = () => { if (myInvite) setInviteSeenAt(myInvite.at); clearMyInvite(); clearMyCall(); };
  const acceptInvite = async (mode = 'voice') => {
    if (!myInvite) return;
    setInviteSeenAt(myInvite.at);
    clearMyInvite();
    clearMyCall();
    if (myReqPendingRef.current) cancelSeatRequest();
    await takeSeat(myInvite.seatKey || 'seat_2', { invited: true, anyFree: true, video: mode === 'video' });
  };

  // App me kahin aur "Video join / Voice join" dabaya tha (params.join) -> room khulte hi seat (dobara popup nahi)
  const joinParam = Array.isArray(params?.join) ? params.join[0] : params?.join;
  const joinDoneRef = useRef(false);
  useEffect(() => {
    if (joinDoneRef.current || !joinParam || isHost || mySeatKey || !room || !profileReady || !agora.myAgoraUid) return;
    const inv = room?.seatInvites?.[myUid];
    const fresh = inv && Date.now() - (inv.at || 0) < (Number(inv.ttl) || SEAT_INVITE_TTL_MS);
    if (!fresh && room?.autoAccept !== true) return;
    joinDoneRef.current = true;
    const mode = String(joinParam) === 'video' ? 'video' : 'voice';
    if (fresh) acceptInvite(mode);
    else requestSeat(mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joinParam, isHost, mySeatKey, !!room, profileReady, agora.myAgoraUid, room?.seatInvites?.[myUid]?.at, room?.autoAccept]);

  // host: Automatic on / off (on karte hi line me khade sab ko seat)
  const toggleAutoAccept = (v) => {
    if (!db || !roomId || !isMod) return;
    updateDoc(doc(db, 'rooms', roomId), { autoAccept: !!v }).catch(() => showToast('Could not change'));
    if (v) seatRequests.slice(0, 8).forEach((r) => acceptRequest(r));
  };

  // ab seedha seat nahi milti -> request jaati hai
  const joinFirstFree = () => { requestSeat(); };

  // host / mod controls
  const canManageSeat = (key) => isMod && key !== 'seat_1' && !!seats[key]?.userId && seats[key].userId !== myUid;
  const hostMuteSeat = (key) => {
    const s = seats[key];
    if (!s || !db) return;
    updateDoc(doc(db, 'rooms', roomId), { [`seatsData.${key}.hostMuted`]: !s.hostMuted }).catch(() => {});
  };
  const removeFromSeat = (key) => {
    const s = seats[key];
    if (!s || !db) return;
    updateDoc(doc(db, 'rooms', roomId), { [`seatsData.${key}`]: { ...s, ...EMPTY_SEAT } }).catch(() => {});
  };

  // host: seat par baitha banda channel me aaya hi nahi / crash ho gaya -> seat khali
  useEffect(() => {
    if (!isHost || !db || !roomId) return undefined;
    const t = setInterval(() => {
      if (!agora.ready) return;
      const sd = roomRef.current?.seatsData || {};
      SEAT_KEYS.forEach((k) => {
        if (k === 'seat_1') return;
        const s = sd[k];
        if (!s?.userId) return;
        if (Date.now() - Number(s.at || 0) < SEAT_JOIN_GRACE_MS) return;
        const aid = Number(s.agoraUid || 0);
        if (aid && !agora.remoteUsersRef.current.includes(aid)) {
          updateDoc(doc(db, 'rooms', roomId), { [`seatsData.${k}`]: { ...s, ...EMPTY_SEAT } }).catch(() => {});
        }
      });
    }, 6000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, roomId, agora.ready]);

  // ============================================================
  // EXIT
  // ============================================================
  const clearSub = async (name) => {
    try {
      const snap = await getDocs(collection(db, 'rooms', roomId, name));
      if (snap.empty) return;
      const all = snap.docs;
      for (let i = 0; i < all.length; i += 400) {
        const batch = writeBatch(db);
        all.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    } catch (e) { __DEV__ && console.log(`Clear ${name} error:`, e); }
  };

  const doLeaveNow = () => {
    setSummary(null);
    goBack();
    if (isHost && db && roomId) { clearSub('chats'); clearSub('audience'); }
  };

  const confirmExit = async () => {
    setExitVisible(false);
    leftRef.current = true;
    if (isHost && db && roomId) {
      const rd = roomRef.current || room || {};
      const gifters = Object.values(rd.roomGifters || {})
        .filter((g) => g && Number(g.stars) > 0)
        .sort((a, b) => Number(b.stars) - Number(a.stars))
        .slice(0, 3);
      setSummary({
        durationMs: Date.now() - (roomStartTime || startFallbackRef.current),
        peak: Math.max(peakViewersRef.current, viewerCount),
        likes: Number(rd.likes || 0),
        stars: Number(rd.seatStars?.[hostId] || rd.coins || 0),
        followers: Number(rd.newFollowers || 0),
        gifters,
      });
      try { await deleteDoc(doc(db, 'rooms', roomId)); } catch (e) {}
      return;
    }
    await freeMySeat();
    if (minimizeToBox()) return;
    goBack();
  };

  // CHHOTA BOX: viewer bahar nikle -> live band nahi, chhota box peeche chalta rahe
  function minimizeToBox() {
    if (isHost || !roomId || !agora.ready) return false;
    const rd = roomRef.current || room || {};
    const s1 = (rd.seatsData || seats || {}).seat_1 || seats.seat_1 || {};
    const aid = Number(s1.agoraUid || 0);
    const hostVideo = !!aid && !s1.isCamOff && agora.remoteVideoOn[aid] === true;
    const engine = agora.detach();
    if (!engine) return false;
    const ok = handOffLive({
      roomId,
      kind: hostVideo ? 'video' : 'audio',
      engine,
      videoUid: hostVideo ? aid : null,
      hostId,
      hostName: rd.hostName || 'Live',
      hostImage: rd.hostImg || null,
      roomName: rd.title || rd.roomName || 'Live',
      reopen: { pathname: '/MultiGuestRoom', params: { id: roomId } },
    });
    if (!ok) {
      try { engine.leaveChannel(); engine.release(); } catch (_) {}
      return false;
    }
    handedOffRef.current = true;
    goBack();
    return true;
  }

  useEffect(() => {
    const sub = scopedBackHandler('/MultiGuestRoom', 'hardwareBackPress', () => {
      if (chatOpen) { setChatOpen(false); Keyboard.dismiss(); return true; }
      setExitVisible(true);
      return true;
    });
    return () => sub.remove();
  }, [chatOpen]);

  // ============================================================
  // CHAT / SHARE / LIKES
  // ============================================================
  const openChat = () => {
    if (amMuted && !isMod) { Alert.alert('Muted', 'The host has muted you in this live.'); return; }
    if (chatLocked && !isMod) { Alert.alert('Chat is off', 'The host has turned chat off for viewers.'); return; }
    setChatOpen(true);
  };

  const sendChat = async () => {
    if (ghostRef.current) { ghostNotice(); return; } // Hidden ID: ye kaam band
    const t = text.trim();
    if (!t || !db || !myUid || !roomId) return;
    if (amMuted && !isMod) { Alert.alert('Muted', 'The host has muted you in this live.'); return; }
    if (chatLocked && !isMod) { Alert.alert('Chat is off', 'The host has turned chat off for viewers.'); return; }
    const now = Date.now();
    if (now - lastChatAtRef.current < 1200) return;
    lastChatAtRef.current = now;
    if (blockIfLiveText(t)) return;
    const messageText = cleanText(t).slice(0, 200);
    const rp = replyTo;
    Keyboard.dismiss();
    setEmojiOpen(false);
    setText('');
    setReplyTo(null);
    try {
      await addDoc(collection(db, 'rooms', roomId, 'chats'), {
        senderName: currentRealName, username: currentName, message: messageText, senderId: myUid,
        ...(rp ? { replyTo: rp } : null),
        role: isHost ? 'host' : mods[myUid] ? 'mod' : 'user', userImg: currentAvatar || DEFAULT_AVATAR,
        verified: myVerified, verifiedColor: normTickColor(myVerifiedColor),
        level: myLevel, createdAt: Date.now(),
      });
    } catch (e) {}
  };

  // SHARE: For You feed jaisa popup (TopKing Friends + WhatsApp + ...)
  const shareRoom = () => setSharePopupVisible(true);

  const flushLikes = () => {
    likeTimerRef.current = null;
    const n = pendingLikesRef.current;
    pendingLikesRef.current = 0;
    if (!n || !db || !roomId) return;
    lastLikesSeenRef.current = (lastLikesSeenRef.current || 0) + n;
    updateDoc(doc(db, 'rooms', roomId), { likes: increment(n) }).catch(() => {});
  };
  const sendLike = () => {
    if (ghostRef.current) return; // Hidden ID: like nahi
    heartsRef.current?.spawn(1);
    pendingLikesRef.current += 1;
    if (!likeTimerRef.current) likeTimerRef.current = setTimeout(flushLikes, 1500);
  };
  useEffect(() => () => { if (likeTimerRef.current) { clearTimeout(likeTimerRef.current); flushLikes(); } }, []);

  // ============================================================
  // FOLLOW / PROFILE / MODERATION / REPORT / SETTINGS
  // ============================================================
  const setFollow = async (targetId, follow) => {
    if (ghostRef.current) { ghostNotice(); return; } // Hidden ID: ye kaam band
    if (!db || !myUid || !targetId || targetId === myUid) return false;
    const a = doc(db, 'users', targetId, 'followers', myUid);
    const b = doc(db, 'users', myUid, 'following', targetId);
    try {
      if (follow) {
        await Promise.all([
          setDoc(a, { uid: myUid, name: currentRealName, img: currentAvatar || DEFAULT_AVATAR, at: Date.now() }),
          setDoc(b, { uid: targetId, at: Date.now() }),
        ]);
        updateDoc(doc(db, 'users', targetId), { followersCount: increment(1) }).catch(() => {});
        updateDoc(doc(db, 'users', myUid), { followingCount: increment(1) }).catch(() => {});
        notifyNewFollower(targetId);
        if (targetId === hostId && roomId) updateDoc(doc(db, 'rooms', roomId), { newFollowers: increment(1) }).catch(() => {});
      } else {
        await Promise.all([deleteDoc(a), deleteDoc(b)]);
        updateDoc(doc(db, 'users', targetId), { followersCount: increment(-1) }).catch(() => {});
        updateDoc(doc(db, 'users', myUid), { followingCount: increment(-1) }).catch(() => {});
      }
      return true;
    } catch (e) { __DEV__ && console.log('FOLLOW ERROR:', e); return false; }
  };

  useEffect(() => {
    if (!db || !hostId || !myUid || hostId === myUid) return undefined;
    let alive = true;
    getDoc(doc(db, 'users', hostId, 'followers', myUid)).then((sn) => alive && setIsFollowing(sn.exists())).catch(() => {});
    return () => { alive = false; };
  }, [hostId, myUid]);

  const toggleFollowHost = async () => {
    if (followBusy || !hostId) return;
    setFollowBusy(true);
    const next = !isFollowing;
    setIsFollowing(next);
    const ok = await setFollow(hostId, next);
    if (!ok) setIsFollowing(!next);
    setFollowBusy(false);
  };

  useEffect(() => {
    setProfileFollowing(false);
    if (!db || !profileCard?.uid || !myUid || profileCard.uid === myUid) return undefined;
    let alive = true;
    getDoc(doc(db, 'users', profileCard.uid, 'followers', myUid)).then((sn) => alive && setProfileFollowing(sn.exists())).catch(() => {});
    return () => { alive = false; };
  }, [profileCard?.uid]);

  const toggleProfileFollow = async () => {
    const t = profileCard;
    if (!t) return;
    const next = !profileFollowing;
    setProfileFollowing(next);
    const ok = await setFollow(t.uid, next);
    if (!ok) setProfileFollowing(!next);
    else if (t.uid === hostId) setIsFollowing(next);
  };

  const openProfile = useCallback((u) => setProfileCard(u), []);
  const openHostCard = () => {
    if (!hostId) return;
    setProfileCard({ uid: hostId, name: room?.hostName, img: room?.hostImg, level: seats.seat_1?.level || 1, verified: seats.seat_1?.verified, verifiedColor: seats.seat_1?.verifiedColor });
  };
  // ---- chat: Reply / Delete (apna koi bhi; host / mod / official kisi ka bhi) ----
  const openChatMenu = useCallback((c) => { if (c && !c.type && c.id) setChatMenu(c); }, []);
  const renderChat = useCallback(({ item }) => <ChatItem chat={item} onUser={openProfile} onMenu={openChatMenu} />, [openProfile, openChatMenu]);
  const canDeleteChat = (c) => !!c && !c.type && !!c.id && (isMod || (!!myUid && c.senderId === myUid));
  const deleteChatMsg = async (c) => {
    setChatMenu(null);
    if (!db || !roomId || !canDeleteChat(c)) return;
    setRawChats((prev) => prev.filter((m) => m.id !== c.id)); // turant gayab
    try { await deleteDoc(doc(db, 'rooms', roomId, 'chats', c.id)); } catch (e) { showToast('Could not delete the comment'); }
  };
  const startReply = (c) => {
    setChatMenu(null);
    if (!c || c.type) return;
    if (amMuted && !isMod) { Alert.alert('Muted', 'The host has muted you in this live.'); return; }
    if (chatLocked && !isMod) { Alert.alert('Chat is off', 'The host has turned chat off for viewers.'); return; }
    setReplyTo(replyFrom(c));
    setChatOpen(true);
    // chat bar pehle se khula ho to bhi keyboard khule
    setTimeout(() => { try { chatInputRef.current?.focus(); } catch (_) {} }, 250);
  };

  // kicked by host / mod
  useEffect(() => {
    if (isHost || !myUid || kickedHandledRef.current) return;
    if (meOfficial !== false) return; // official ko kick ka asar nahi (null = abhi check ho raha)
    if (room?.kicked?.[myUid]) {
      kickedHandledRef.current = true;
      leftRef.current = true;
      freeMySeat();
      Alert.alert('Removed', 'You were removed from this live.');
      goBack();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.kicked, myUid, meOfficial]);

  const canModerate = (t) => isMod && !!t?.uid && t.uid !== myUid && t.uid !== hostId && (isHost || !mods[t.uid]);

  const muteUserChat = async (t, mute) => {
    if (!db || !roomId) return;
    try { await updateDoc(doc(db, 'rooms', roomId), { [`mutedUsers.${t.uid}`]: mute ? true : deleteField() }); }
    catch (e) { __DEV__ && console.log('MUTE ERROR:', e); }
    setProfileCard(null);
  };

  const kickUser = (t) => {
    Alert.alert('Remove user', `Remove ${t.name || 'this user'} from the live? They can't rejoin this live.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove', style: 'destructive',
        onPress: async () => {
          if (!db || !roomId) return;
          if (!(await guardNotOfficial(t.uid, 'kick'))) return; // official ko koi remove nahi kar sakta
          try {
            const sd = roomRef.current?.seatsData || {};
            const key = SEAT_KEYS.find((k) => sd[k]?.userId === t.uid);
            await updateDoc(doc(db, 'rooms', roomId), { [`kicked.${t.uid}`]: true });
            if (key && key !== 'seat_1') {
              updateDoc(doc(db, 'rooms', roomId), { [`seatsData.${key}`]: { ...sd[key], ...EMPTY_SEAT } }).catch(() => {});
            }
            deleteDoc(doc(db, 'rooms', roomId, 'audience', t.uid)).catch(() => {});
          } catch (e) { __DEV__ && console.log('KICK ERROR:', e); }
          setProfileCard(null);
          setSeatMenuKey(null);
        },
      },
    ]);
  };

  const toggleMod = async (t) => {
    if (!isHost || !db || !roomId) return;
    try { await updateDoc(doc(db, 'rooms', roomId), { [`mods.${t.uid}`]: mods[t.uid] ? deleteField() : true }); }
    catch (e) { __DEV__ && console.log('MOD ERROR:', e); }
    setProfileCard(null);
    setSeatMenuKey(null);
  };

  const toggleChatLock = async () => {
    if (!isMod || !db || !roomId) return;
    try { await updateDoc(doc(db, 'rooms', roomId), { chatLocked: !chatLocked }); } catch (e) {}
  };

  const deleteAllChats = () => {
    if (!isMod || !db || !roomId) return;
    Alert.alert('Delete all chats', 'Remove every message from this live chat for everyone?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete all', style: 'destructive', onPress: async () => { await clearSub('chats'); setRawChats([]); } },
    ]);
  };

  const submitReport = async (reason) => {
    const t = reportTarget;
    setReportTarget(null);
    if (!t || !db) return;
    try {
      await addDoc(collection(db, 'reports'), {
        roomId, hostId: hostId || null, reporterId: myUid, targetId: t.uid, targetName: t.name || '', reason, createdAt: Date.now(),
      });
      if (reason === VOICE_ABUSE_REASON) { reportVoiceAbuse(roomId, t.uid); return; }
      Alert.alert('Thanks', 'Your report was sent. Our team will review it.');
    } catch (e) { Alert.alert('Report', 'Could not send the report. Try again.'); }
  };

  const openSettings = () => {
    setTitleDraft(roomTitle);
    setPinDraft(pinnedText);
    setLockDraft(chatLocked);
    setSettingsVisible(true);
  };
  const saveSettings = async () => {
    if (!db || !roomId) return;
    try {
      await updateDoc(doc(db, 'rooms', roomId), {
        title: titleDraft.trim().slice(0, 60),
        chatLocked: lockDraft,
        pinned: pinDraft.trim() ? { text: pinDraft.trim().slice(0, 140), by: currentName, at: Date.now() } : deleteField(),
      });
    } catch (e) { __DEV__ && console.log('SETTINGS ERROR:', e); }
    setSettingsVisible(false);
  };

  // ============================================================
  // GIFTING
  // ============================================================
  const goRecharge = () => {
    if (giftSheetRef.current) giftSheetRef.current.close();
    try { router.push(RECHARGE_ROUTE); }
    catch (e) { Alert.alert('Recharge', 'Recharge screen is not linked yet (set RECHARGE_ROUTE).'); }
  };

  // gift sirf seat par baithe logon ko (host + guests), apne ko nahi
  const giftUsers = SEAT_KEYS
    .filter((k) => seats[k]?.userId && seats[k].userId !== myUid)
    .map((k) => ({ uid: seats[k].userId, name: seats[k].userName || 'User', img: seats[k].userImg, seatKey: k }));

  const openGiftModal = (preselectUid) => {
    if (ghostRef.current) { ghostNotice(); return; } // Hidden ID: ye kaam band
    if (!giftUsers.length) { Alert.alert('Gift', 'No one is on a seat right now to send a gift to.'); return; }
    const want = typeof preselectUid === 'string' && giftUsers.some((u) => u.uid === preselectUid) ? preselectUid : null;
    if (want) setSelectedGiftUser(want);
    else if (!giftUsers.some((u) => u.uid === selectedGiftUser)) {
      setSelectedGiftUser((giftUsers.find((u) => u.uid === hostId) || giftUsers[0]).uid);
    }
    if (giftSheetRef.current) giftSheetRef.current.open();
  };

  const handleSendGift = (item, qtyArg) => {
    if (ghostRef.current) { ghostNotice(); return; } // Hidden ID: ye kaam band
    if (!selectedGiftUser || typeof selectedGiftUser !== 'string') { Alert.alert('Gift', 'Please select a user'); return false; }
    const qty = Math.max(1, Number(qtyArg) || 1);
    if (stars < Number(item.price || 0) * qty) {
      Alert.alert('Gift', 'Not enough stars', [{ text: 'Cancel', style: 'cancel' }, { text: 'Recharge', onPress: goRecharge }]);
      return false;
    }
    const receiverId = selectedGiftUser;
    if (receiverId === myUid || !giftUsers.some((u) => u.uid === receiverId)) {
      Alert.alert('Gift', 'Please select another user');
      return false;
    }
    if (item.animation) playGift(item.animation, item.duration);

    const isComboContinue = lastGiftRef.current && lastGiftRef.current.senderId === myUid
      && lastGiftRef.current.giftId === item.id && Date.now() - lastGiftRef.current.time < 3000;
    if (!comboCountRef.current || !isComboContinue) comboCountRef.current = 1;
    else comboCountRef.current++;
    if (qty > 1) comboCountRef.current += qty - 1;
    const comboCount = comboCountRef.current;
    lastGiftRef.current = { senderId: myUid, giftId: item.id, time: Date.now() };
    if (comboTimeoutRef.current) clearTimeout(comboTimeoutRef.current);

    const receiver = giftUsers.find((u) => u.uid === receiverId);
    const receiverName = receiver?.name || 'user';
    const senderDisplay = currentRealName && currentRealName !== 'User' ? currentRealName : currentName;

    setGiftCombo({
      senderName: senderDisplay, senderImg: currentAvatar || DEFAULT_AVATAR, receiverName,
      giftId: item.id, giftName: item.name, count: comboCount,
    });
    giftFly({ giftId: item.id, toUid: receiverId, fromUid: myUid });
    maybeDpMagic({ giftId: item.id, senderId: myUid, senderName: senderDisplay, senderImg: currentAvatar, receiverId, receiverName, receiverImg: receiver?.img });
    comboTimeoutRef.current = setTimeout(() => {
      setGiftCombo(null); lastGiftRef.current = null; comboCountRef.current = 0;
    }, 2200);

    const giftTimestamp = Date.now();
    lastSeenGiftKeyRef.current = `${myUid}_${giftTimestamp}`;
    sendGiftInBackground({ item, receiverId, receiverName, senderDisplay, comboCount, giftTimestamp, qty });
    return true;
  };
  const handleSendGiftRef = useRef(null);
  handleSendGiftRef.current = handleSendGift;
  const stableSendGift = useCallback((item, qty) => (handleSendGiftRef.current ? handleSendGiftRef.current(item, qty) : false), []);

  const sendGiftInBackground = async ({ item, receiverId, receiverName, senderDisplay, comboCount, giftTimestamp, qty = 1 }) => {
    if (!db || !roomId || !myUid) return;
    const price = Number(item.price || 0) * qty;
    const sd = roomRef.current?.seatsData || {};
    const rKey = SEAT_KEYS.find((k) => sd[k]?.userId === receiverId);

    const roomUpdate = {
      [`seatStars.${receiverId}`]: increment(price),
      [`roomGifters.${myUid}.uid`]: myUid,
      [`roomGifters.${myUid}.name`]: senderDisplay,
      [`roomGifters.${myUid}.img`]: currentAvatar || DEFAULT_AVATAR,
      [`roomGifters.${myUid}.level`]: myLevel,
      [`roomGifters.${myUid}.verified`]: myVerified,
      [`roomGifters.${myUid}.stars`]: increment(price),
      liveGift: {
        giftId: item.id, giftName: item.name, senderId: myUid, senderName: senderDisplay,
        senderImg: currentAvatar || DEFAULT_AVATAR, receiverId, receiverName, timestamp: giftTimestamp, comboCount,
      },
    };
    if (rKey && rKey !== 'seat_1') {
      // guest tile par top-3 gifter avatars (seat_1 par rules non-host ko write nahi dete)
      roomUpdate[`seatsData.${rKey}.gifters.${myUid}.uid`] = myUid;
      roomUpdate[`seatsData.${rKey}.gifters.${myUid}.img`] = currentAvatar || DEFAULT_AVATAR;
      roomUpdate[`seatsData.${rKey}.gifters.${myUid}.stars`] = increment(price);
    }

    // PAISA SERVER PAR: stars server transaction me kat-te hain (phone wallet nahi chhoota).
    try {
      await chargeLiveGift({ roomId, giftId: item.id, taps: qty, receiverIds: [receiverId] });
    } catch (e) {
      console.warn("GIFT CHARGE FAILED:", e?.code, e?.status, e?.message);
      if (isGiftRefused(e)) {
        showToast(e?.code === 'NO_STARS' ? 'Not enough stars' : '⚠️ Gift failed (server), please try again');
        return;
      }
      // jawab pakka nahi (net / server dheema): server par shayad ho gaya -> stars dikhao,
      // peeche se pakka karo; baad me saaf mana ho tabhi wapas ghatao
      confirmGiftLater(e, (e2) => {
        showToast(e2?.code === 'NO_STARS' ? 'Not enough stars' : '⚠️ Gift failed (server), please try again');
        updateDoc(doc(db, 'rooms', roomId), {
          [`seatStars.${receiverId}`]: increment(-price),
          [`roomGifters.${myUid}.stars`]: increment(-price),
        }).catch(() => {});
      });
    }

    const jobs = [
      updateDoc(doc(db, 'rooms', roomId), roomUpdate),
    ];
    if (comboCount <= qty) {
      jobs.push(addDoc(collection(db, 'rooms', roomId, 'chats'), {
        type: 'gift', senderId: myUid, qty, senderName: senderDisplay, username: currentName,
        userImg: currentAvatar || DEFAULT_AVATAR, level: myLevel, verified: myVerified,
        verifiedColor: normTickColor(myVerifiedColor), receiverName, giftId: item.id, giftName: item.name, createdAt: Date.now(),
      }));
    }
    const results = await Promise.allSettled(jobs);
    results.forEach((r, idx) => { if (r.status === 'rejected' && __DEV__) console.log('GIFT WRITE FAILED #' + idx, r.reason); });

  };

  // ============================================================
  // TILE PRESS
  // ============================================================
  const onTilePress = (key) => {
    const s = seats[key];
    if (!s?.userId) {
      // host / mod khali seat dabaye -> viewers list khule, wahan se "Invite"
      if (isMod && (isHost || !mySeatKey)) { setGuestPanel('viewers'); return; }
      if (mySeatKey === 'seat_1' || isHost || mySeatKey) return;
      setJoinSheet(true);
      return;
    }
    if (s.userId === myUid) { setMenuOpen(true); return; }
    // Tiki jaisa: seat par tap = profile card (host ke liye neeche mic | camera | seat se hatao)
    setProfileCard({
      uid: s.userId, name: s.userName, img: s.userImg, level: s.level, verified: s.verified, verifiedColor: s.verifiedColor,
      seatKey: canManageSeat(key) ? key : null,
    });
  };

  // SMOOTH: Tile memo tabhi kaam kare jab props same rahein (pehle har render naya array / naya function)
  const tilePressRef = useRef(null);
  tilePressRef.current = onTilePress;
  const onTilePressKey = useCallback((k) => tilePressRef.current && tilePressRef.current(k), []);
  const hostGifterImgs = useMemo(
    () => rankedGifters.slice(0, 3).map((g) => g.img),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rankedGifters.slice(0, 3).map((g) => g.img).join('|')]
  );
  const seatsShown = visibleSeatCount(seats);
  const tileSize = seatsShown === 4 ? SIZE_2COL : SIZE_3COL;

  // ============================================================
  // RENDER
  // ============================================================
  if (loading) {
    // TikTok jaisa: kaali screen + spinner ki jagah turant host ka cover + DP + naam
    const pv = livePreview || {};
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        {(pv.cover || pv.hostImg) ? (
          <>
            <ExpoImage source={{ uri: pv.cover || pv.hostImg }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={18} cachePolicy="memory-disk" transition={0} />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.4)' }]} />
            <ExpoImage source={{ uri: pv.hostImg || pv.cover }} style={{ width: 84, height: 84, borderRadius: 42, borderWidth: 2, borderColor: 'rgba(255,255,255,0.85)', marginBottom: 14 }} cachePolicy="memory-disk" transition={0} />
            {!!pv.hostName && <Text style={{ color: '#fff', fontSize: 17, fontWeight: 'bold', marginBottom: 12 }} numberOfLines={1}>{pv.hostName}</Text>}
          </>
        ) : null}
        <ActivityIndicator color={YELLOW} />
      </View>
    );
  }
  if (!room && !summary) return <View style={styles.container} />;

  const hostSeat = seats.seat_1 || {};
  const onSeatUids = new Set(SEAT_KEYS.map((k) => seats[k]?.userId).filter(Boolean));
  const agoraFailed = /^Failed/.test(agora.status);
  const seatMenuSeat = seatMenuKey ? seats[seatMenuKey] : null;

  const menuItems = [
    ...(mySeatKey ? [
      {
        key: 'mic', label: mySeat?.hostMuted ? 'Muted by host' : mySeat?.isMuted ? 'Unmute' : 'Mute',
        active: !myMicOn, onPress: toggleMyMic,
        icon: <Ionicons name={myMicOn ? 'mic' : 'mic-off'} size={24} color="#fff" />,
      },
      {
        key: 'cam', label: mySeat?.isCamOff ? 'Camera on' : 'Camera off', active: !!mySeat?.isCamOff, onPress: toggleMyCam,
        icon: <Ionicons name={mySeat?.isCamOff ? 'videocam-off' : 'videocam'} size={24} color="#fff" />,
      },
      { key: 'flip', label: 'Flip', onPress: agora.flip, icon: <Ionicons name="camera-reverse-outline" size={24} color="#fff" /> },
      {
        key: 'beauty', label: 'Beauty', active: filterId !== 'off', onPress: () => setFilterVisible(true),
        icon: <MaterialCommunityIcons name="face-woman-shimmer-outline" size={24} color="#fff" />,
      },
      {
        key: 'music', label: 'Music', active: !!music.playing, onPress: () => setMusicSheetVisible(true),
        icon: <Ionicons name="musical-notes" size={24} color={music.playing ? '#2ee6a6' : '#fff'} />,
      },
      ...(!isHost ? [{
        key: 'leaveSeat', label: 'Leave seat', onPress: freeMySeat,
        icon: <MaterialCommunityIcons name="phone-hangup" size={24} color="#fff" />,
      }] : []),
    ] : [{
      key: 'take', label: myReqPending ? 'Cancel request' : 'Request seat', active: myReqPending,
      onPress: myReqPending ? cancelSeatRequest : joinFirstFree,
      icon: <MaterialCommunityIcons name="link-variant" size={24} color="#FFC107" />,
    }]),
    {
      key: 'sound', label: soundMuted ? 'Sound off' : 'Sound', active: soundMuted, onPress: () => setSoundMuted((v) => !v),
      icon: <Ionicons name={soundMuted ? 'volume-mute' : 'volume-high'} size={24} color="#fff" />,
    },
    // TIKI JAISA: ☰ me sirf apne kaam (mic / camera / beauty / music / sound ...).
    // Invite + Requests = neeche 🔗 button | Viewers = upar wali photos.
    ...(!isHost ? [{
      key: 'report', label: 'Report', onPress: () => hostId && setReportTarget({ uid: hostId, name: room?.hostName }),
      icon: <Ionicons name="flag-outline" size={24} color="#fff" />,
    }] : []),
  ];

  return (
    <LiveSwipeShell swipe={liveSwipe}>
    <View style={styles.container}>
      <StatusBar translucent backgroundColor="transparent" barStyle="light-content" />
      <LinearGradient colors={['#1a0b2e', '#2a0f3d', '#4a1747', '#6b2438']} style={StyleSheet.absoluteFill} />

      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {/* ===== top bar ===== */}
          <View style={styles.topBar}>
            <View style={styles.hostPill}>
              <TouchableOpacity activeOpacity={0.85} onPress={openHostCard}>
                <ExpoImage source={{ uri: room?.hostImg || DEFAULT_AVATAR }} style={styles.hostPillImg} cachePolicy="memory-disk" transition={0} />
              </TouchableOpacity>
              <View style={{ marginLeft: 7, maxWidth: width * 0.28 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={styles.hostPillName} numberOfLines={1}>{room?.hostName || 'Host'}</Text>
                  <UserTick uid={hostSeat.userId || hostSeat.uid} verified={!!(isVerified(hostSeat.verified))} verifiedColor={hostSeat.verifiedColor} size={13} />
                </View>
                {/* Tiki jaisa: coin par tap = Top gifters */}
                <TouchableOpacity style={styles.coinRow} activeOpacity={0.7} onPress={() => setRankVisible(true)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                  <View style={styles.coinDotSm} />
                  <Text style={styles.coinText}>{fmt(room?.seatStars?.[hostId] || 0)}</Text>
                </TouchableOpacity>
              </View>
              {!isHost && !!hostId && !isFollowing && (
                <TouchableOpacity onPress={toggleFollowHost} disabled={followBusy} style={styles.followPlus}>
                  <Ionicons name="add" size={16} color="#fff" />
                </TouchableOpacity>
              )}
              {/* HOST MANAGE: ⚙️ = title, pinned message, chat on/off (☰ se hata kar yahan) */}
              {isHost && (
                <TouchableOpacity onPress={openSettings} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={HOST_GEAR}>
                  <Ionicons name={chatLocked ? 'lock-closed' : 'settings-sharp'} size={14} color={chatLocked ? '#f1c40f' : '#fff'} />
                </TouchableOpacity>
              )}
            </View>

            <TouchableOpacity style={styles.viewerStrip} activeOpacity={0.8} onPress={() => setViewerListVisible(true)}>
              {topViewers.map((v) => (
                <View key={v.uid} style={styles.viewerChip}>
                  <Image source={{ uri: v.img || DEFAULT_AVATAR }} style={styles.viewerImg} />
                  {/* FRAME: listener ka frame (level / SVIP / admin) */}
                  <LevelFrame square uid={v.uid} level={v.level} photo={28} style={styles.viewerFrame} />
                </View>
              ))}
            </TouchableOpacity>

            <View style={styles.countPill}><Text style={styles.countText}>{viewerCount}</Text></View>
            <TouchableOpacity onPress={() => setExitVisible(true)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close" size={26} color="#fff" />
            </TouchableOpacity>
          </View>

          {/* ===== weekly host + family card ===== */}
          <View style={styles.subRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={styles.weeklyChip}>
                <Ionicons name="stats-chart" size={13} color={YELLOW} />
                <Text style={styles.weeklyText}>Monthly Host</Text>
              </View>
              {isHost && <WeeklyMinutesPill startTime={roomStartTime || startFallbackRef.current} />}
              {agora.netQuality > 0 && (
                <Ionicons name="cellular" size={13} style={{ marginLeft: 8 }}
                  color={agora.netQuality >= 4 ? '#FF5252' : agora.netQuality === 3 ? '#FFC107' : '#69F0AE'} />
              )}
            </View>
            {room?.roomType === 'family' && room?.familyId ? (
              <FamilyRoomCard
                familyId={room.familyId}
                familyName={room.familyName}
                familyLogo={room.familyLogo}
                livePoints={room.famPts || 0}
                onPress={() => router.push({ pathname: '/familyDetail', params: { id: room.familyId } })}
              />
            ) : null}
          </View>

          {/* ===== title / pinned / status ===== */}
          {(!!roomTitle || !!pinnedText || agora.netQuality >= 4 || agoraFailed) && (
            <View style={styles.infoRow}>
              {!!roomTitle && <View style={styles.titlePill}><Text numberOfLines={1} style={styles.titleTxt}>{roomTitle}</Text></View>}
              {!!pinnedText && (
                <View style={styles.pinPill}>
                  <Text style={{ fontSize: 11 }}>📌</Text>
                  <Text numberOfLines={1} style={styles.pinTxt}>{pinnedText}</Text>
                </View>
              )}
              {agoraFailed ? (
                <TouchableOpacity style={styles.netPill} onPress={agora.retry}>
                  <Text style={styles.netTxt}>⚠ Connection failed · Retry</Text>
                </TouchableOpacity>
              ) : agora.netQuality >= 4 ? (
                <View style={styles.netPill}><Text style={styles.netTxt}>⚠ Weak connection</Text></View>
              ) : null}
            </View>
          )}

          {/* ===== video grid: 4 -> 6 -> 9 seat ===== */}
          <View style={styles.grid} {...liveSwipe.panHandlers}>
            {SEAT_KEYS.slice(0, seatsShown).map((k, i) => {
              const s = seats[k] || {};
              const mine = !!s.userId && s.userId === myUid;
              const aid = Number(s.agoraUid || 0);
              const showVideo = !!s.userId && !s.isCamOff && (mine ? agora.ready : !!aid && agora.remoteVideoOn[aid] === true);
              return (
                <Tile
                  key={k}
                  index={i}
                  seatKey={k}
                  seat={s}
                  score={Number(room?.seatStars?.[s.userId] || 0)}
                  extraGifters={i === 0 ? hostGifterImgs : undefined}
                  mine={mine}
                  speakAid={aid}
                  showVideo={showVideo}
                  canvasUid={mine ? 0 : aid}
                  onPressKey={onTilePressKey}
                  size={tileSize}
                />
              );
            })}
          </View>

          {/* ===== chat ===== */}
          {/* Tiki jaisa: chat ke peeche halki sunehri trophy */}
          <View pointerEvents="none" style={styles.trophyMark}>
            <Ionicons name="trophy" size={118} color="rgba(255,190,60,0.13)" />
          </View>
          <FlatList
            style={styles.chatList}
            data={chats}
            inverted
            keyExtractor={chatKeyExtractor}
            renderItem={renderChat}
            maxToRenderPerBatch={8}
            updateCellsBatchingPeriod={50}
            initialNumToRender={12}
            windowSize={7}
            removeClippedSubviews={false}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            ListFooterComponent={<View style={styles.welcomeBox}><Text style={styles.welcomeTxt}>{WELCOME_TEXT}</Text></View>}
          />

          {/* ===== emoji strip ===== */}
          {emojiOpen && chatOpen && (
            <View style={styles.emojiStrip}>
              {QUICK_EMOJIS.map((e) => (
                <TouchableOpacity key={e} onPress={() => setText((m) => (m + e).slice(0, 200))}>
                  <Text style={{ fontSize: 24, marginHorizontal: 6 }}>{e}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* ===== bottom bar ===== */}
          {chatOpen ? (
            <View style={[styles.bottomBar, { paddingBottom: bottomPad }]}>
              <View style={styles.inputWrap}>
                <ReplyChip reply={replyTo} onClear={() => setReplyTo(null)} />
                <TextInput
                  ref={chatInputRef}
                  autoFocus
                  style={styles.input}
                  placeholder="Say hi..."
                  placeholderTextColor="rgba(255,255,255,0.6)"
                  value={text}
                  onChangeText={setText}
                  onSubmitEditing={sendChat}
                  returnKeyType="send"
                  maxLength={200}
                />
                <TouchableOpacity onPress={() => setEmojiOpen((v) => !v)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Text style={{ fontSize: 20 }}>😊</Text>
                </TouchableOpacity>
              </View>
              <TouchableOpacity style={[styles.circleBtn, { backgroundColor: YELLOW }]} onPress={sendChat}>
                <Ionicons name="send" size={18} color="#000" />
              </TouchableOpacity>
              <TouchableOpacity style={styles.circleBtn} onPress={() => { setChatOpen(false); Keyboard.dismiss(); }}>
                <Ionicons name="chevron-down" size={20} color="#fff" />
              </TouchableOpacity>
            </View>
          ) : (
            <View style={[styles.bottomBar, { paddingBottom: bottomPad }]}>
              <TouchableOpacity style={styles.chatPill} activeOpacity={0.85} onPress={openChat}>
                <Ionicons name="chatbubble-outline" size={20} color="#fff" />
                <Text style={styles.chatPillText}>Chat</Text>
              </TouchableOpacity>

              {/* Tiki order: Chat -> Share -> 3 line -> Link (seat / requests) -> (khali jagah) -> Gift */}
              <TouchableOpacity style={styles.tikiIcon} onPress={shareRoom} activeOpacity={0.7}>
                <Ionicons name="arrow-redo-outline" size={22} color="#fff" />
              </TouchableOpacity>

              <TouchableOpacity style={styles.tikiIcon} onPress={() => setMenuOpen(true)} activeOpacity={0.7}>
                <Ionicons name="menu" size={24} color="#fff" />
              </TouchableOpacity>
              {/* host/mod: seat requests (badge) | guest: seat lo / mic on-off */}
              <TouchableOpacity
                style={styles.tikiIcon}
                activeOpacity={0.7}
                onPress={() => (isMod ? setGuestPanel('waiting') : (mySeatKey ? toggleMyMic() : setJoinSheet(true)))}
              >
                {!isMod && mySeatKey ? (
                  <Ionicons name={myMicOn ? 'mic' : 'mic-off'} size={20} color="#f5c518" />
                ) : (
                  <Ionicons name="link" size={24} color="#f5c518" style={{ transform: [{ rotate: '-45deg' }] }} />
                )}
                {isMod && seatRequests.length > 0 && (
                  <View style={{ position: 'absolute', top: -4, right: -4, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: '#ff0000', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 4, borderWidth: 2, borderColor: '#1a0b2e' }}>
                    <Text style={{ color: '#fff', fontSize: 10, fontWeight: '800' }}>{seatRequests.length}</Text>
                  </View>
                )}
              </TouchableOpacity>


              <View style={{ flex: 1 }} />

              <TouchableOpacity style={styles.giftCircle} onPress={() => openGiftModal()}>
                <Image source={require('../assets/giftLogo.webp')} style={{ width: 30, height: 30 }} resizeMode="contain" />
              </TouchableOpacity>
            </View>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>

      <HeartsLayer ref={heartsRef} bottom={bottomPad + 52} />
      <GiftFlyLayer />
      <LiveAwaySync roomId={roomId} room={room} myUid={myUid} onSeat={!!mySeatKey} />

      {giftCombo && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute', top: height * 0.55, left: 10, zIndex: 99998, elevation: 99998,
            flexDirection: 'row', alignItems: 'center',
          }}
        >
          <View style={styles.comboPill}>
            <Image
              source={{ uri: giftCombo.senderImg || DEFAULT_AVATAR }}
              style={{ width: 44, height: 44, borderRadius: 22, marginRight: 8, backgroundColor: '#2a2b38' }}
            />
            <View style={{ flexShrink: 1 }}>
              <Text numberOfLines={1} style={{ color: '#fff', fontWeight: 'bold', fontSize: 14 }}>{giftCombo.senderName}</Text>
              <Text numberOfLines={1} style={{ color: '#fff', fontSize: 13, marginTop: 1 }}>
                send <Text style={{ color: '#FFE600', fontWeight: 'bold' }}>@{giftCombo.receiverName || 'user'}</Text>
              </Text>
            </View>
          </View>
          {(() => {
            const gd = gifts.find((g) => String(g.id) === String(giftCombo.giftId));
            return gd?.icon ? <GiftIcon source={gd.icon} style={{ width: 58, height: 58, marginLeft: 6 }} /> : null;
          })()}
          <Text style={styles.comboX}>x{giftCombo.count || 1}</Text>
        </View>
      )}

      {joinBanner && <JoinEntry key={joinBanner._k} data={joinBanner} variant={JOIN_ANIM_VARIANT} onDone={handleJoinDone} />}

      {!!toast && (
        <View pointerEvents="none" style={[styles.toastWrap, { bottom: bottomPad + 56 }]}>
          <View style={styles.toastPill}>
            <View style={styles.toastIcon}><Ionicons name="checkmark" size={14} color="#111" /></View>
            <Text style={styles.toastTxt}>{toast}</Text>
          </View>
        </View>
      )}

      {/* ===== exit confirm ===== */}
      <Modal transparent visible={exitVisible} animationType="fade" onRequestClose={() => setExitVisible(false)}>
        <View style={styles.overlay}>
          <View style={styles.exitBox}>
            <Text style={styles.exitTitle}>{isHost ? 'End Live?' : 'Leave Live?'}</Text>
            <Text style={styles.exitSub}>
              {isHost ? 'Your live stream will end for everyone watching.' : 'You can rejoin anytime while the host is still live.'}
            </Text>
            <View style={styles.btnRow}>
              <TouchableOpacity style={styles.noBtn} onPress={() => setExitVisible(false)}>
                <Text style={styles.btnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.yesBtn} onPress={confirmExit}>
                <Text style={styles.btnText}>{isHost ? 'End Live' : 'Leave'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ===== menu (hamburger) ===== */}
      <Modal visible={menuOpen} transparent animationType="slide" onRequestClose={() => setMenuOpen(false)}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={() => setMenuOpen(false)}>
          <View style={[styles.sheet, { paddingBottom: bottomPad + 6 }]} onStartShouldSetResponder={() => true}>
            <View style={styles.menuGrid}>
              {menuItems.map((it) => (
                <MenuItem
                  key={it.key}
                  icon={it.icon}
                  label={it.label}
                  active={it.active}
                  onPress={() => { setMenuOpen(false); setTimeout(() => it.onPress && it.onPress(), 250); }}
                />
              ))}
              <MenuItem
                icon={<Ionicons name={isHost ? 'power' : 'log-out-outline'} size={24} color="#ff4d6d" />}
                label={isHost ? 'End live' : 'Leave room'}
                danger
                onPress={() => { setMenuOpen(false); setTimeout(() => setExitVisible(true), 250); }}
              />
            </View>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ===== seat controls (host / mod) ===== */}
      <Modal visible={!!seatMenuKey} transparent animationType="slide" onRequestClose={() => setSeatMenuKey(null)}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={() => setSeatMenuKey(null)}>
          <View style={[styles.sheet, { paddingBottom: bottomPad + 6 }]} onStartShouldSetResponder={() => true}>
            {seatMenuSeat?.userId ? (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10, paddingHorizontal: 6 }}>
                  <ExpoImage source={{ uri: seatMenuSeat.userImg || DEFAULT_AVATAR }} style={styles.pkRowAva} cachePolicy="memory-disk" transition={0} />
                  <Text style={[styles.sheetTitle, { marginLeft: 12, flex: 1 }]} numberOfLines={1}>{seatMenuSeat.userName || 'Guest'}</Text>
                </View>
                <TouchableOpacity style={styles.actionRow} onPress={() => {
                  const s = seatMenuSeat;
                  setSeatMenuKey(null);
                  setProfileCard({ uid: s.userId, name: s.userName, img: s.userImg, level: s.level, verified: s.verified, verifiedColor: s.verifiedColor });
                }}>
                  <Ionicons name="person-circle-outline" size={22} color="#fff" />
                  <Text style={styles.actionTxt}>View profile</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.actionRow} onPress={() => { openGiftModal(seatMenuSeat.userId); setSeatMenuKey(null); }}>
                  <Ionicons name="gift-outline" size={22} color="#fff" />
                  <Text style={styles.actionTxt}>Send gift</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.actionRow} onPress={() => { hostMuteSeat(seatMenuKey); setSeatMenuKey(null); }}>
                  <Ionicons name={seatMenuSeat.hostMuted ? 'mic' : 'mic-off'} size={22} color="#fff" />
                  <Text style={styles.actionTxt}>{seatMenuSeat.hostMuted ? 'Unmute mic' : 'Mute mic'}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.actionRow} onPress={() => { removeFromSeat(seatMenuKey); setSeatMenuKey(null); }}>
                  <Ionicons name="arrow-down-circle-outline" size={22} color="#fff" />
                  <Text style={styles.actionTxt}>Remove from seat</Text>
                </TouchableOpacity>
                {isHost && (
                  <TouchableOpacity style={styles.actionRow} onPress={() => toggleMod({ uid: seatMenuSeat.userId })}>
                    <Ionicons name="shield-checkmark-outline" size={22} color="#fff" />
                    <Text style={styles.actionTxt}>{mods[seatMenuSeat.userId] ? 'Remove moderator' : 'Make moderator'}</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity style={styles.actionRow} onPress={() => kickUser({ uid: seatMenuSeat.userId, name: seatMenuSeat.userName })}>
                  <Ionicons name="ban-outline" size={22} color="#ff4d6d" />
                  <Text style={[styles.actionTxt, { color: '#ff4d6d' }]}>Kick from live</Text>
                </TouchableOpacity>
              </>
            ) : null}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ===== seat requests (host / mod) ===== */}
      <Modal transparent visible={requestsVisible} animationType="slide" onRequestClose={() => setRequestsVisible(false)}>
        <View style={styles.sheetOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setRequestsVisible(false)} />
          <View style={[styles.sheet, { height: height * 0.5 }]}>
            <Text style={styles.sheetTitle}>🙋 Seat Requests ({seatRequests.length})</Text>
            <Text style={styles.sheetSub}>If you accept, the user will join the video.</Text>
            {seatRequests.length === 0 ? (
              <Text style={styles.emptyTxt}>No requests yet.</Text>
            ) : (
              <FlatList initialNumToRender={8} maxToRenderPerBatch={8} windowSize={7}
                data={seatRequests}
                keyExtractor={(i) => i.uid}
                renderItem={({ item }) => {
                  const th = getLevelTheme(item.level || 1);
                  return (
                    <View style={styles.pkRow}>
                      <ExpoImage source={{ uri: item.img || DEFAULT_AVATAR }} style={styles.pkRowAva} cachePolicy="memory-disk" transition={0} />
                      <View style={{ flex: 1, marginLeft: 12 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                          <UserLabel level={item.level} name={item.name || item.username || 'User'} uid={item.uid} verified={item.verified} verifiedColor={item.verifiedColor} nameStyle={styles.pkRowName} tickSize={14} />
                        </View>
                      </View>
                      <TouchableOpacity style={[styles.kickBtn, { backgroundColor: '#374151', marginRight: 8 }]} onPress={() => rejectRequest(item)}>
                        <Ionicons name="close" size={16} color="#fff" />
                      </TouchableOpacity>
                      <TouchableOpacity style={[styles.kickBtn, { backgroundColor: '#22C55E' }]} onPress={() => acceptRequest(item)}>
                        <Text style={styles.kickBtnTxt}>Accept ✅</Text>
                      </TouchableOpacity>
                    </View>
                  );
                }}
              />
            )}
          </View>
        </View>
      </Modal>

      {/* ===== gift sheet ===== */}
      <GiftSheet
        ref={giftSheetRef}
        stars={stars}
        giftUsers={giftUsers}
        selectedGiftUser={selectedGiftUser}
        onSelectUser={setSelectedGiftUser}
        onSendGift={stableSendGift}
        sendWithQty
        closeOnSend
        showAll={false}
        hostId={hostId}
        fallbackAvatar={DEFAULT_AVATAR}
        onRecharge={goRecharge}
        totalSpent={myTotalSpent}
        levelStars={myLevelStars}
        walletLevel={myWalletLevel}
      />

      {/* ===== host ka seat invite: "Invitation to connect" (Tiki jaisa) ===== */}
      <JoinInviteCard
        visible={inviteOpen}
        img={myInvite?.fromImg || room?.hostImg}
        fromName={myInvite?.from || room?.hostName || 'Host'}
        onVideo={() => acceptInvite('video')}
        onVoice={() => acceptInvite('voice')}
        onRefuse={declineInvite}
      />

      {/* ===== host / mod: Waiting | Viewers | Friends | Family ===== */}
      {isMod ? (
        <GuestPanel
          visible={!!guestPanel}
          initialTab={guestPanel || 'waiting'}
          onClose={() => setGuestPanel(null)}
          roomId={roomId}
          height={height}
          bottomInset={insets.bottom}
          requests={seatRequests}
          viewers={sortedViewers.filter((u) => u.uid !== hostId)}
          onSeatUids={onSeatUids}
          invites={room?.seatInvites || {}}
          inviteTtl={SEAT_INVITE_TTL_MS}
          autoAccept={room?.autoAccept === true}
          onToggleAuto={toggleAutoAccept}
          onAccept={acceptRequest}
          onReject={rejectRequest}
          onInvite={inviteToSeat}
        />
      ) : null}

      {/* ===== viewer: Voice call / Video call ===== */}
      {!isHost ? (
        <ViewerJoinSheet
          visible={joinSheet && !mySeatKey}
          onClose={() => setJoinSheet(false)}
          roomId={roomId}
          me={{ uid: myUid, name: currentRealName || currentName, img: currentAvatar }}
          pending={myReqPending}
          autoAccept={room?.autoAccept === true}
          onRequest={(mode) => { requestSeat(mode); if (room?.autoAccept !== true) setTimeout(() => setJoinSheet(false), 600); }}
          onCancel={() => { cancelSeatRequest(); setJoinSheet(false); }}
          bottomInset={insets.bottom}
        />
      ) : null}

      {/* ===== chat: Reply / Delete ===== */}
      <ChatMenuSheet
        chat={chatMenu}
        canDelete={canDeleteChat(chatMenu)}
        onClose={() => setChatMenu(null)}
        onReply={startReply}
        onDelete={deleteChatMsg}
        onProfile={(c) => { setChatMenu(null); openProfile({ uid: c.senderId, name: c.senderName, username: c.username, img: c.userImg, level: c.level, verified: c.verified, verifiedColor: c.verifiedColor }); }}
        bottomInset={insets.bottom}
      />

      {/* ===== music (Live Room jaisa) ===== */}
      {!!mySeatKey && (
        <MusicSheet
          visible={musicSheetVisible}
          onClose={() => setMusicSheetVisible(false)}
          onReopen={() => setMusicSheetVisible(true)}
          music={music}
          micMuted={!myMicOn}
          onToggleMic={toggleMyMic}
        />
      )}

      {/* ===== viewers ===== */}
      <Modal transparent visible={viewerListVisible} animationType="slide" onRequestClose={() => { setViewerListVisible(false); setInviteMode(false); }}>
        <View style={styles.sheetOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => { setViewerListVisible(false); setInviteMode(false); }} />
          <View style={[styles.sheet, { height: height * 0.6 }]}>
            <Text style={styles.sheetTitle}>{inviteMode ? '➕ Invite to seat' : `👥 Viewers (${viewerCount})`}</Text>
            <Text style={styles.sheetSub}>{inviteMode ? 'Tap "Invite" — the user gets a request to join the seat.' : 'Tap a person to see their profile.'}</Text>
            {isMod && (
              <View style={styles.modBar}>
                <TouchableOpacity style={[styles.modBarBtn, chatLocked && { backgroundColor: '#F71084' }]} onPress={toggleChatLock}>
                  <Ionicons name={chatLocked ? 'lock-closed' : 'lock-open-outline'} size={15} color="#fff" />
                  <Text style={styles.modBarTxt}>{chatLocked ? 'Chat locked' : 'Lock chat'}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.modBarBtn, { backgroundColor: '#DC2626' }]} onPress={deleteAllChats}>
                  <Ionicons name="trash-outline" size={15} color="#fff" />
                  <Text style={styles.modBarTxt}>Delete all chats</Text>
                </TouchableOpacity>
              </View>
            )}
            {audienceArray.filter((u) => u.uid !== hostId).length === 0 ? (
              <Text style={styles.emptyTxt}>No viewers yet. Share the live to get people in!</Text>
            ) : (
              <FlatList initialNumToRender={8} maxToRenderPerBatch={8} windowSize={7}
                data={sortedViewers}
                keyExtractor={(i) => i.uid}
                renderItem={({ item }) => {
                  const th = getLevelTheme(item.level || 1);
                  return (
                    <TouchableOpacity
                      style={styles.pkRow}
                      onPress={() => {
                        if (inviteMode) { inviteToSeat({ uid: item.uid, name: item.name, username: item.username }); return; }
                        setViewerListVisible(false);
                        setProfileCard({
                          uid: item.uid, name: item.name || item.username, username: item.username, img: item.img,
                          level: item.level, verified: item.verified, verifiedColor: item.verifiedColor,
                        });
                      }}
                    >
                      <ExpoImage source={{ uri: item.img || DEFAULT_AVATAR }} style={styles.pkRowAva} cachePolicy="memory-disk" transition={0} />
                      <View style={{ flex: 1, marginLeft: 12 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                          <UserLabel level={item.level} name={item.name || item.username || 'User'} uid={item.uid || item.userId || item.senderId || item.id} verified={item.verified} verifiedColor={item.verifiedColor} nameStyle={styles.pkRowName} tickSize={14} />
                        </View>
                        {(mods[item.uid] || mutedUsers[item.uid]) && (
                          <Text style={styles.pkRowSub}>
                            {mods[item.uid] ? 'Moderator' : ''}{mods[item.uid] && mutedUsers[item.uid] ? ' · ' : ''}{mutedUsers[item.uid] ? 'Muted' : ''}
                          </Text>
                        )}
                      </View>
                      {isMod && !onSeatUids.has(item.uid) ? (
                        <TouchableOpacity
                          style={[styles.kickBtn, { backgroundColor: room?.seatInvites?.[item.uid] && Date.now() - (room.seatInvites[item.uid].at || 0) < SEAT_INVITE_TTL_MS ? '#4B5563' : '#22C55E', marginRight: canModerate(item) && !inviteMode ? 8 : 0 }]}
                          onPress={() => inviteToSeat({ uid: item.uid, name: item.name, username: item.username })}
                        >
                          <Text style={styles.kickBtnTxt}>{room?.seatInvites?.[item.uid] && Date.now() - (room.seatInvites[item.uid].at || 0) < SEAT_INVITE_TTL_MS ? 'Invited' : 'Invite'}</Text>
                        </TouchableOpacity>
                      ) : null}
                      {canModerate(item) && !inviteMode ? (
                        <TouchableOpacity style={styles.kickBtn} onPress={() => kickUser({ uid: item.uid, name: item.name || item.username })}>
                          <Text style={styles.kickBtnTxt}>Kick</Text>
                        </TouchableOpacity>
                      ) : isMod ? null : (
                        <Ionicons name="chevron-forward" size={18} color="#6b7280" />
                      )}
                    </TouchableOpacity>
                  );
                }}
              />
            )}
          </View>
        </View>
      </Modal>

      {/* ===== top gifters ===== */}
      <Modal transparent visible={rankVisible} animationType="slide" onRequestClose={() => setRankVisible(false)}>
        <View style={styles.sheetOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setRankVisible(false)} />
          <View style={[styles.sheet, { height: height * 0.55 }]}>
            <Text style={styles.sheetTitle}>🏆 Top Gifters</Text>
            <Text style={styles.sheetSub}>Ranked by stars sent in this live.</Text>
            {rankedGifters.length === 0 ? (
              <Text style={styles.emptyTxt}>No gifts yet. Be the first to send one! 🎁</Text>
            ) : (
              <FlatList initialNumToRender={8} maxToRenderPerBatch={8} windowSize={7}
                data={rankedGifters}
                keyExtractor={(i) => i.uid}
                renderItem={({ item, index }) => (
                  <TouchableOpacity
                    style={styles.pkRow}
                    onPress={() => {
                      setRankVisible(false);
                      setProfileCard({ uid: item.uid, name: item.name, img: item.img, level: item.level, verified: item.verified });
                    }}
                  >
                    <Text style={[styles.rankNum, index < 3 && { color: ['#FFD700', '#C0C0C0', '#CD7F32'][index] }]}>{index + 1}</Text>
                    <ExpoImage source={{ uri: item.img || DEFAULT_AVATAR }} style={styles.pkRowAva} cachePolicy="memory-disk" transition={0} />
                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text style={styles.pkRowName} numberOfLines={1}>{item.name || 'User'}</Text>
                      <Text style={styles.pkRowSub}>LV {item.level || 1}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}><TCoin size={13} /><Text style={[styles.rankStars, { marginLeft: 4 }]}>{item.stars}</Text></View>
                  </TouchableOpacity>
                )}
              />
            )}
          </View>
        </View>
      </Modal>

      {/* ===== profile card (same popup as every live room) ===== */}
      <ProfileSheet
        db={db}
        visible={!!profileCard}
        onClose={() => setProfileCard(null)}
        bottomInset={insets.bottom}
        user={profileCard ? {
          uid: profileCard.uid,
          name: profileCard.name || profileCard.username,
          img: profileCard.img,
          level: profileCard.level,
          verified: !!profileCard.verified,
          verifiedColor: profileCard.verifiedColor,
        } : null}
        levelTheme={getLevelTheme(Number(profileCard?.level) || 1)}
        seatControls={profileCard?.seatKey && seats[profileCard.seatKey]?.userId === profileCard.uid ? {
          micOff: !!(seats[profileCard.seatKey]?.hostMuted || seats[profileCard.seatKey]?.isMuted),
          onMic: () => hostMuteSeat(profileCard.seatKey),
          camOff: !!seats[profileCard.seatKey]?.isCamOff,
          onCam: () => {
            const k = profileCard.seatKey;
            if (seats[k]?.isCamOff) { showToast('Camera guest khud on karta hai'); return; }
            updateDoc(doc(db, 'rooms', roomId), { [`seatsData.${k}.isCamOff`]: true }).catch(() => {});
          },
          onHangup: () => { const k = profileCard.seatKey; setProfileCard(null); removeFromSeat(k); },
        } : null}
        isMe={!profileCard || profileCard.uid === myUid}
        following={profileFollowing}
        onFollow={toggleProfileFollow}
        onProfile={() => {
          const u = profileCard?.uid;
          setProfileCard(null);
          if (u) router.push({ pathname: '/userProfile', params: { userId: u, roomId } });
        }}
        tags={profileCard ? (
          <>
            {profileCard.uid === hostId && <View style={[styles.roleTag, { backgroundColor: '#F71084', marginLeft: 6 }]}><Text style={styles.roleTagTxt}>HOST</Text></View>}
            {!!mods[profileCard.uid] && <View style={[styles.roleTag, { backgroundColor: '#2D9CFF', marginLeft: 6 }]}><Text style={styles.roleTagTxt}>MOD</Text></View>}
            {!!mutedUsers[profileCard.uid] && <View style={[styles.roleTag, { backgroundColor: '#6b7280', marginLeft: 6 }]}><Text style={styles.roleTagTxt}>MUTED</Text></View>}
          </>
        ) : null}
      >
        {!!profileCard && profileCard.uid !== myUid && (
          <>
            {giftUsers.some((u) => u.uid === profileCard.uid) && (
              <SheetChip label="🎁 Send Gift" color="#F59E0B" onPress={() => { const u = profileCard.uid; setProfileCard(null); openGiftModal(u); }} />
            )}
            {canModerate(profileCard) && (
              <>
                <SheetChip label={mutedUsers[profileCard.uid] ? '🔊 Unmute chat' : '🔇 Mute chat'} color="#374151" onPress={() => muteUserChat(profileCard, !mutedUsers[profileCard.uid])} />
                <SheetChip label="🚫 Remove" color="#DC2626" onPress={() => kickUser(profileCard)} />
              </>
            )}
            {isHost && profileCard.uid !== hostId && (
              <SheetChip label={mods[profileCard.uid] ? 'Remove mod' : '🛡 Make mod'} color="#2D9CFF" onPress={() => toggleMod(profileCard)} />
            )}
            <SheetChip label="🚫 Block" icon="ban" color="#777" onPress={() => { const t = { uid: profileCard.uid, name: profileCard.name || profileCard.username, img: profileCard.img }; setProfileCard(null); confirmBlockFromLive(t); }} />
            <SheetChip label="⚑ Report" color="#4b5563" textColor="#f87171" outline onPress={() => { setReportTarget(profileCard); setProfileCard(null); }} />
          </>
        )}
      </ProfileSheet>

      {/* ===== report ===== */}
      <Modal transparent visible={!!reportTarget} animationType="slide" onRequestClose={() => setReportTarget(null)}>
        <TouchableOpacity style={styles.sheetOverlay} activeOpacity={1} onPress={() => setReportTarget(null)}>
          <TouchableOpacity activeOpacity={1} style={styles.sheet}>
            <Text style={styles.sheetTitle}>Report {reportTarget?.name || 'user'}</Text>
            <Text style={styles.sheetSub}>Why are you reporting?</Text>
            {REPORT_REASONS.map((r) => (
              <TouchableOpacity key={r} style={styles.reasonRow} onPress={() => submitReport(r)}>
                <Text style={styles.reasonTxt}>{r}</Text>
                <Ionicons name="chevron-forward" size={16} color="#6b7280" />
              </TouchableOpacity>
            ))}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* ===== host setup ===== */}
      <Modal transparent visible={settingsVisible} animationType="slide" onRequestClose={() => setSettingsVisible(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <TouchableOpacity style={styles.sheetOverlay} activeOpacity={1} onPress={() => setSettingsVisible(false)}>
            <TouchableOpacity activeOpacity={1} style={styles.sheet}>
              <Text style={styles.sheetTitle}>Live Setup</Text>
              <Text style={styles.fieldLbl}>Live title</Text>
              <TextInput style={styles.fieldInput} value={titleDraft} onChangeText={setTitleDraft}
                placeholder="e.g. Singing tonight 🎤" placeholderTextColor="#6b7280" maxLength={60} />
              <Text style={styles.fieldLbl}>Pinned message (shown to everyone)</Text>
              <TextInput style={[styles.fieldInput, { height: 70, textAlignVertical: 'top' }]} value={pinDraft} onChangeText={setPinDraft}
                placeholder="Welcome! Follow & send gifts 💖" placeholderTextColor="#6b7280" multiline maxLength={140} />
              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLblDark}>Turn off chat for viewers</Text>
                  <Text style={styles.pkRowSub}>You and moderators can still chat.</Text>
                </View>
                <Switch value={lockDraft} onValueChange={setLockDraft} trackColor={{ true: '#F71084', false: '#374151' }} />
              </View>
              <TouchableOpacity style={[styles.modBarBtn, { backgroundColor: '#DC2626', marginTop: 16, justifyContent: 'center', paddingVertical: 11 }]} onPress={deleteAllChats}>
                <Ionicons name="trash-outline" size={16} color="#fff" />
                <Text style={styles.modBarTxt}>Delete all chats</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.saveBtn} onPress={saveSettings}>
                <Text style={styles.saveBtnTxt}>Save</Text>
              </TouchableOpacity>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>

      {/* ===== beauty filters ===== */}
      <Modal transparent visible={filterVisible} animationType="slide" onRequestClose={() => setFilterVisible(false)}>
        <View style={styles.sheetOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setFilterVisible(false)} />
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Beauty & Filters</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingVertical: 6 }}>
              {FILTERS.map((f) => (
                <TouchableOpacity key={f.id} style={styles.filterItem} onPress={() => { agora.applyBeauty(f); setFilterId(f.id); }}>
                  <View style={[styles.filterCircle, filterId === f.id && styles.filterCircleActive]}>
                    <Text style={{ fontSize: 24 }}>{f.icon}</Text>
                  </View>
                  <Text style={[styles.filterLabel, filterId === f.id && { color: '#F71084' }]}>{f.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ===== host: live ended summary ===== */}
      <Modal transparent visible={!!summary} animationType="fade" onRequestClose={doLeaveNow}>
        <View style={styles.endBg}>
          <View style={styles.endHeader}>
            <TouchableOpacity onPress={doLeaveNow} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="chevron-back" size={26} color="#fff" />
            </TouchableOpacity>
            <Text style={styles.endHeaderTxt}>LIVE has ended</Text>
            <View style={{ width: 26 }} />
          </View>
          <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 40 }}>
            <View style={styles.endCard}>
              <Text style={styles.endCardTitle}>Live Data</Text>
              <View style={styles.endGrid}>
                {[
                  { k: 'Total Viewers', v: String(summary?.peak || 0) },
                  { k: 'Stars earned', v: String(summary?.stars || 0) },
                  { k: 'New Fans', v: String(summary?.followers || 0) },
                  { k: 'LIVE Time', v: fmtDur(summary?.durationMs || 0) },
                ].map((c) => (
                  <View key={c.k} style={styles.endCell}>
                    <Text style={styles.endVal}>{c.v}</Text>
                    <Text style={styles.endLbl}>{c.k}</Text>
                  </View>
                ))}
              </View>
            </View>
            {!!summary?.gifters?.length && (
              <View style={styles.endCard}>
                <Text style={styles.endCardTitle}>Top gifters</Text>
                {summary.gifters.map((g, i) => (
                  <View key={g.uid} style={styles.sumGifter}>
                    <Text style={{ color: ['#FFD700', '#C0C0C0', '#CD7F32'][i], fontWeight: '800', width: 20 }}>{i + 1}</Text>
                    <Image source={{ uri: g.img || DEFAULT_AVATAR }} style={{ width: 34, height: 34, borderRadius: 17 }} />
                    <Text style={styles.sumGifterName} numberOfLines={1}>{g.name}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}><TCoin size={13} /><Text style={[styles.rankStars, { marginLeft: 4 }]}>{g.stars}</Text></View>
                  </View>
                ))}
              </View>
            )}
            <TouchableOpacity style={styles.endCentre} onPress={doLeaveNow} activeOpacity={0.85}>
              <View style={{ flex: 1 }}>
                <Text style={styles.endCentreTitle}>Done</Text>
                <Text style={styles.endCentreSub}>Back to home</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color="#111" />
            </TouchableOpacity>
          </ScrollView>
        </View>
      </Modal>
      {/* Official / Admin: live ke andar hi search + ID/device ban + live band */}
      {meOfficial === true && !isHost && (
        <HideIdButton hidden={ghostOn} busy={hideBusy} onToggle={toggleHideId} top={120} />
      )}
      {ghostOn && (
        <View pointerEvents='none' style={{ position: 'absolute', top: 90, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.65)', borderWidth: 1, borderColor: 'rgba(255,215,0,0.6)', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5, zIndex: 999, elevation: 30 }}>
          <Ionicons name='eye-off' size={14} color='#FFD700' />
          <Text allowFontScaling={false} style={{ color: '#fff', fontSize: 11.5, fontWeight: '700', marginLeft: 6 }}>Hidden ID — no one can see you</Text>
        </View>
      )}
      <OfficialLiveTools roomId={roomId} hostId={hostId} />

      <LiveSharePopup
        visible={sharePopupVisible}
        onClose={() => setSharePopupVisible(false)}
        roomId={roomId}
        hostName={room?.hostName || 'Host'}
        kind="video"
      />

    </View>
    </LiveSwipeShell>
  );
}

// PERF: live chat ki har row me animated frame (40-80 rows) bahut load deta tha.
// false = chat me frame static (smooth). Seat/profile/host ke frames animated hi rehte hain.
const CHAT_FRAME_ANIM = false;

const styles = StyleSheet.create({
  trophyMark: { position: 'absolute', right: 18, bottom: 120, zIndex: 0 },
  container: { flex: 1, backgroundColor: '#1a0b2e' },

  // top
  topBar: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 6 : 8, paddingBottom: 6,
  },
  hostPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.4)', borderRadius: 22, padding: 3, paddingRight: 10, flexShrink: 1 },
  // Tiki jaisa header DP: gol kono wali chaukor (0.3 x size), safed ghera nahi
  hostPillImg: { width: 34, height: 34, borderRadius: 10 },
  hostPillName: { color: '#fff', fontSize: 12, fontWeight: '800' },
  followPlus: { marginLeft: 8, width: 24, height: 24, borderRadius: 12, backgroundColor: '#F71084', justifyContent: 'center', alignItems: 'center' },
  coinRow: { flexDirection: 'row', alignItems: 'center', marginTop: 1 },
  coinDotSm: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#ffc107', marginRight: 4 },
  coinText: { color: 'rgba(255,255,255,0.85)', fontSize: 10, fontWeight: '700' },
  viewerStrip: { flex: 1, flexDirection: 'row', justifyContent: 'flex-end', marginRight: 6 },
  viewerChip: { width: 28, height: 28, marginLeft: 10 },
  viewerImg: { width: 28, height: 28, borderRadius: 8 },
  viewerFrame: { position: 'absolute', width: 38, height: 38, top: -5, left: -5 },
  countPill: { minWidth: 28, height: 28, borderRadius: 14, paddingHorizontal: 7, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', marginRight: 8 },
  countText: { color: '#fff', fontSize: 12, fontWeight: '800' },

  // weekly + family
  subRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, minHeight: 34, marginBottom: 6 },
  weeklyChip: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.35)', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 },
  weeklyText: { color: '#fff', fontSize: 12, fontWeight: '700', marginLeft: 5 },
  minPill: { marginLeft: 8, minWidth: 90, height: 24, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.35)', overflow: 'hidden', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 10 },
  minFill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: 'rgba(255,200,0,0.55)' },
  minTxt: { color: '#fff', fontSize: 11, fontWeight: '700' },
  familyCard: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 5, maxWidth: width * 0.4 },
  familyName: { color: '#fff', fontSize: 12, fontWeight: '800' },
  familySub: { color: '#fff', fontSize: 10, fontWeight: '700', marginTop: 1 },

  // info
  infoRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', paddingHorizontal: 12, marginBottom: 6 },
  titlePill: { backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3, marginRight: 6, marginBottom: 2, maxWidth: width * 0.45 },
  titleTxt: { color: '#fff', fontSize: 11, fontWeight: '700' },
  pinPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,193,7,0.22)', borderColor: 'rgba(255,193,7,0.7)', borderWidth: 1, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, marginRight: 6, marginBottom: 2, maxWidth: width * 0.5 },
  pinTxt: { color: '#FFE9A6', fontSize: 11, fontWeight: '600', marginLeft: 5, flexShrink: 1 },
  netPill: { backgroundColor: 'rgba(220,38,38,0.85)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3, marginBottom: 2 },
  netTxt: { color: '#fff', fontSize: 11, fontWeight: '700' },

  // grid
  grid: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: 'rgba(0,0,0,0.25)' },
  tile: {
    width: TILE_W, height: TILE_H, overflow: 'hidden', justifyContent: 'center', alignItems: 'center',
    backgroundColor: 'rgba(20,8,32,0.55)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)',
  },
  tileBlur: { ...StyleSheet.absoluteFillObject },
  tileDim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.35)' },
  avatarWrap: { width: TILE_W * 0.42, height: TILE_W * 0.42, borderRadius: TILE_W * 0.21, borderWidth: 2, borderColor: 'rgba(255,255,255,0.5)', overflow: 'hidden' },
  avatarSpeaking: { borderColor: '#3cff7a', borderWidth: 3 },
  avatarImg: { width: '100%', height: '100%' },
  emptyWrap: { justifyContent: 'center', alignItems: 'center' },
  speakBorder: { ...StyleSheet.absoluteFillObject, borderWidth: 2, borderColor: '#3cff7a' },
  mineBorder: { ...StyleSheet.absoluteFillObject, borderWidth: 2, borderColor: YELLOW },
  hostTag: { position: 'absolute', top: 0, left: 0, backgroundColor: '#ff7a1a', paddingHorizontal: 7, paddingVertical: 2, borderBottomRightRadius: 8 },
  hostTagText: { color: '#fff', fontSize: 11, fontWeight: '900' },
  seatNo: { position: 'absolute', top: 4, left: 6, color: 'rgba(255,255,255,0.9)', fontSize: 12, fontWeight: '700' },
  micCorner: { position: 'absolute', top: 5, right: 5 },
  micBadge: { position: 'absolute', top: 5, right: 5, width: 20, height: 20, borderRadius: 10, backgroundColor: YELLOW, justifyContent: 'center', alignItems: 'center' },
  nameShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 46 },
  bottomInfo: { position: 'absolute', left: 6, right: 6, bottom: 4, flexDirection: 'row', alignItems: 'flex-end' },
  nameText: { color: '#fff', fontSize: 11, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 3 },
  scoreRow: { flexDirection: 'row', alignItems: 'center', marginTop: 1 },
  coinDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#ffc107', marginRight: 4 },
  scoreText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  gifterRow: { flexDirection: 'row', alignItems: 'center' },
  gifterImg: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: '#fff' },

  // chat
  chatList: { flex: 1, paddingHorizontal: 12, marginTop: 8 },
  chatRow: { flexDirection: 'row', marginBottom: 10, alignItems: 'flex-start' },
  chatAva: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#2a2b38' },
  chatFrame: { position: 'absolute', width: 42, height: 42, resizeMode: 'contain' },
  chatContent: { flex: 1, marginLeft: 8 },
  chatUser: { color: '#fff', fontWeight: 'bold', fontSize: 11 },
  bubble: { backgroundColor: 'rgba(0,0,0,0.45)', padding: 8, borderRadius: 10, alignSelf: 'flex-start', marginTop: 3 },
  chatMsg: { color: '#fff', fontSize: 12 },
  sysRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4, paddingHorizontal: 8, marginBottom: 4, backgroundColor: 'rgba(0,0,0,0.35)', borderRadius: 16, alignSelf: 'flex-start' },
  sysAva: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#2a2b38' },
  sysFrame: { position: 'absolute', width: 30, height: 30, top: -4, left: -4 },
  sysText: { color: '#e0e0e0', fontSize: 13, fontWeight: '600' },
  welcomeBox: { backgroundColor: 'rgba(40,60,80,0.55)', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 10, alignSelf: 'flex-start', maxWidth: '92%' },
  welcomeTxt: { color: '#fff', fontSize: 14, lineHeight: 20, fontWeight: '500' },
  levelBadge: { marginLeft: 6, flexDirection: 'row', alignItems: 'center', borderWidth: 1, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 20 },
  levelText: { fontSize: 8, fontWeight: 'bold', marginLeft: 2 },
  roleTag: { borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1, marginLeft: 5 },
  roleTagTxt: { color: '#fff', fontSize: 8, fontWeight: '800' },
  emojiStrip: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', marginHorizontal: 12, backgroundColor: 'rgba(17,24,39,0.92)', borderRadius: 22, paddingVertical: 6 },
  heartsLayer: { position: 'absolute', right: 0, width: 90, height: 280 },

  // bottom
  bottomBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingTop: 70 },
  chatPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 19, paddingHorizontal: 12, height: 38, width: 98 },
  chatPillText: { color: '#fff', fontSize: 14, fontWeight: '600', marginLeft: 6 },
  plainBtn: { width: 38, height: 38, justifyContent: 'center', alignItems: 'center' },
  circleBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.18)', justifyContent: 'center', alignItems: 'center' },
  giftCircle: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', marginLeft: 8, overflow: 'hidden' },
  tikiIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', marginLeft: 8 },
  inputWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.15)', paddingHorizontal: 14, marginRight: 8 },
  input: { flex: 1, color: '#fff', fontSize: 14 },

  // sheets
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheetOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { backgroundColor: '#111827', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 18, paddingHorizontal: 16, paddingBottom: 30 },
  sheetTitle: { color: '#fff', fontSize: 18, fontWeight: 'bold' },
  sheetSub: { color: '#9aa0b4', fontSize: 12, marginTop: 4, marginBottom: 12 },
  emptyTxt: { color: '#9aa0b4', textAlign: 'center', marginTop: 40, fontSize: 13 },
  menuGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingBottom: 6 },
  menuItem: { width: '25%', alignItems: 'center', marginBottom: 18 },
  menuIcon: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#1C1E2E', justifyContent: 'center', alignItems: 'center' },
  menuIconOn: { backgroundColor: '#F71084' },
  menuLbl: { color: '#fff', fontSize: 11, fontWeight: '600', marginTop: 6, maxWidth: 76, textAlign: 'center' },
  actionRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 13, paddingHorizontal: 8 },
  actionTxt: { color: '#fff', fontSize: 15, fontWeight: '700', marginLeft: 14 },

  pkRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  pkRowAva: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#2a2b38' },
  pkRowName: { color: '#fff', fontSize: 14, fontWeight: '700' },
  pkRowSub: { color: '#9aa0b4', fontSize: 11, marginTop: 2 },
  modBar: { flexDirection: 'row', marginTop: 4, marginBottom: 6 },
  modBarBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#374151', borderRadius: 18, paddingHorizontal: 12, paddingVertical: 7, marginRight: 8 },
  modBarTxt: { color: '#fff', fontSize: 12, fontWeight: '700', marginLeft: 6 },
  kickBtn: { backgroundColor: '#DC2626', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
  kickBtnTxt: { color: '#fff', fontSize: 12, fontWeight: '800' },
  inviteOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', alignItems: 'center' },
  inviteCard: { width: width * 0.8, backgroundColor: '#1f1530', borderRadius: 18, padding: 20, alignItems: 'center' },
  inviteAva: { width: 64, height: 64, borderRadius: 32, borderWidth: 2, borderColor: YELLOW },
  inviteTitle: { color: '#fff', fontSize: 16, fontWeight: '900', marginTop: 10, textAlign: 'center' },
  inviteSub: { color: '#bbb', fontSize: 12, marginTop: 6, textAlign: 'center' },
  inviteBtn: { flex: 1, borderRadius: 22, paddingVertical: 11, alignItems: 'center' },
  inviteBtnTxt: { color: '#fff', fontSize: 14, fontWeight: '900' },
  rankNum: { color: '#9aa0b4', width: 26, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  rankStars: { color: '#FFE600', fontWeight: '800', fontSize: 13 },

  // gifts
  giftAnimWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'center', alignItems: 'center', zIndex: 99999, elevation: 99999 },
  giftOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  giftSheet: { backgroundColor: '#111827', maxHeight: height * 0.52, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 16, paddingHorizontal: 12, paddingBottom: 14 },
  giftTitle: { color: '#fff', fontSize: 17, fontWeight: 'bold' },
  giftCard: { width: '22.5%', marginRight: '2%', backgroundColor: '#1C1E2E', borderRadius: 10, padding: 5, marginBottom: 10, alignItems: 'center' },
  giftName: { color: '#fff', fontSize: 10 },
  giftCoin: { color: '#999', fontSize: 12, marginTop: 2 },
  rechargeBtn: { marginLeft: 10, backgroundColor: '#22C55E', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 },
  rechargeTxt: { color: '#fff', fontSize: 11, fontWeight: '800' },
  qtyRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6 },
  qtyLbl: { color: '#9aa0b4', fontSize: 12, marginRight: 10, fontWeight: '600' },
  qtyChip: { borderWidth: 1, borderColor: '#4b5563', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 4, marginRight: 8 },
  qtyChipOn: { backgroundColor: '#F71084', borderColor: '#F71084' },
  qtyChipTxt: { color: '#cbd5e1', fontSize: 12, fontWeight: '700' },
  comboPill: { flexDirection: 'row', alignItems: 'center', paddingLeft: 6, paddingRight: 14, paddingVertical: 6, borderRadius: 30, backgroundColor: 'rgba(0,0,0,0.55)', borderWidth: 1.5, borderColor: 'rgba(255,105,180,0.8)', maxWidth: width * 0.62 },
  comboX: { color: '#FF69B4', fontSize: 34, fontWeight: '900', fontStyle: 'italic', marginLeft: 4, textShadowColor: 'rgba(0,0,0,0.6)', textShadowOffset: { width: 1, height: 1 }, textShadowRadius: 3 },

  // exit / profile / report / settings
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', justifyContent: 'center', alignItems: 'center' },
  exitBox: { width: '80%', backgroundColor: '#1C1E2E', padding: 25, borderRadius: 20, alignItems: 'center' },
  exitTitle: { color: '#fff', fontSize: 18, fontWeight: 'bold' },
  exitSub: { color: '#9aa0b4', textAlign: 'center', marginTop: 10, fontSize: 12 },
  btnRow: { flexDirection: 'row', marginTop: 22 },
  noBtn: { backgroundColor: '#34495e', paddingVertical: 10, paddingHorizontal: 22, borderRadius: 10, marginRight: 15 },
  yesBtn: { backgroundColor: '#e74c3c', paddingVertical: 10, paddingHorizontal: 22, borderRadius: 10 },
  btnText: { color: '#fff', fontWeight: 'bold' },
  pcBox: { width: '82%', backgroundColor: '#1C1E2E', borderRadius: 22, padding: 22, alignItems: 'center' },
  pcAva: { width: 84, height: 84, borderRadius: 42, borderWidth: 2, borderColor: '#fff', backgroundColor: '#2a2b38' },
  pcName: { color: '#fff', fontSize: 18, fontWeight: '800', maxWidth: 200 },
  pcBtns: { width: '100%', marginTop: 16 },
  pcBtn: { borderRadius: 14, paddingVertical: 11, alignItems: 'center', marginBottom: 8 },
  pcBtnTxt: { color: '#fff', fontWeight: '800', fontSize: 13 },
  reasonRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#374151' },
  reasonTxt: { color: '#fff', fontSize: 14, fontWeight: '600' },
  fieldLbl: { color: '#9aa0b4', fontSize: 12, marginTop: 14, marginBottom: 6, fontWeight: '600' },
  fieldLblDark: { color: '#fff', fontSize: 14, fontWeight: '700' },
  fieldInput: { backgroundColor: '#1C1E2E', color: '#fff', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14 },
  switchRow: { flexDirection: 'row', alignItems: 'center', marginTop: 16 },
  saveBtn: { backgroundColor: '#F71084', borderRadius: 16, paddingVertical: 13, alignItems: 'center', marginTop: 20 },
  saveBtnTxt: { color: '#fff', fontWeight: '800', fontSize: 15 },
  filterItem: { alignItems: 'center', marginRight: 16, marginTop: 14 },
  filterCircle: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#1C1E2E', justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: 'transparent' },
  filterCircleActive: { borderColor: '#F71084' },
  filterLabel: { color: '#fff', fontSize: 11, marginTop: 6, fontWeight: '600' },

  // toast
  toastWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 60, elevation: 60 },
  toastPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(30,28,36,0.95)', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, maxWidth: width * 0.92 },
  toastIcon: { width: 22, height: 22, borderRadius: 6, backgroundColor: '#FFD600', justifyContent: 'center', alignItems: 'center' },
  toastTxt: { color: '#fff', fontSize: 13, marginLeft: 10, flexShrink: 1 },

  // summary
  endBg: { flex: 1, backgroundColor: '#2A0E3D' },
  endHeader: { marginTop: 44, height: 46, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  endHeaderTxt: { color: '#fff', fontSize: 16, fontWeight: '700' },
  endCard: { backgroundColor: 'rgba(255,255,255,0.07)', borderRadius: 14, padding: 16, marginBottom: 14 },
  endCardTitle: { color: '#D9C9E6', fontSize: 13, fontWeight: '600', marginBottom: 14 },
  endGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  endCell: { width: '50%', alignItems: 'center', marginBottom: 16 },
  endVal: { color: '#fff', fontSize: 18, fontWeight: '800' },
  endLbl: { color: '#BBA8CC', fontSize: 11, marginTop: 4 },
  sumGifter: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1C1E2E', borderRadius: 14, padding: 10, marginBottom: 8 },
  sumGifterName: { color: '#fff', flex: 1, marginLeft: 10, fontWeight: '700', fontSize: 13 },
  endCentre: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFE600', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 14, marginTop: 4 },
  endCentreTitle: { color: '#111', fontSize: 14, fontWeight: '800' },
  endCentreSub: { color: '#333', fontSize: 11, marginTop: 2 },
});

const HOST_GEAR = { width: 24, height: 24, borderRadius: 12, marginLeft: 6, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' };

export default withSingleLive(MultiGuestRoom, '/MultiGuestRoom');
