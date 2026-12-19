import { getProfileStats, peekProfileStats, bumpProfileFollowers } from '../utils/profileStats';
import { eventVisible } from '../utils/eventFlag';
import { walletLevelOf } from '../utils/levelProgress';
import { cleanIdentity, loadMyLiveIdentity, makeRecent, makeSeen, saveMyLiveIdentity } from '../utils/liveFx';
import { getMyGhost, ghostNotice, peekGhost, setHideId } from '../utils/ghostMode';
import HideIdButton from '../components/live/HideIdButton';
import { guardNotOfficial } from '../utils/officialGuard';
import useIsOfficial from './useIsOfficial';
import { DelayedSpinner } from "../components/videolive/PkSeats";
// @ts-nocheck
// @ts-nocheck
// VideoLive.tsx
//
// One screen, two roles:
//  - role === "host"   → the broadcaster (own camera, tools, PK).
//  - role === "viewer" (default) → watches the HOST's camera.
//
// Features (same data model as LiveRoom.js where it applies):
//  • Gifting   → same flow as LiveRoom.js (wallet stars, liveGift animation,
//                combo banner, gift chat line, topGifters, agency stars).
//  • Join      → rooms/{id}/audience/{uid} presence + "X joined" chat line
//                + join banner. Viewer count comes from the audience list.
//  • Chat      → rooms/{id}/chats subcollection (join / gift / chat rows).
//  • PK battle → host invites another live host; split screen, live score
//                bar from gifts, countdown, win / lose / draw result.
//  • Filters   → Agora beauty + colour-enhance presets (viewers see it too).
//  • Mute      → host mic mute, viewer sound mute.

import { withDeferredMount } from '../components/DeferredScreen';
import LivePlaceholder from '../components/live/LivePlaceholder';
import TCoin from '../components/TCoin';
import { withSingleLive, useSingleLiveHost } from '../utils/singleLive';
// @ts-ignore (JS file)
import { useLive } from '../context/LiveContext';
import { createLiveSocket } from '../utils/liveSocket';
import { reportVoiceAbuse } from '../utils/voiceReport';
import _OfficialLiveTools from '../components/live/OfficialLiveTools';
import LiveSwipeShell from '../components/live/LiveSwipeShell';
import { blockIfProfane, blockIfLiveText } from '../utils/guardText';
import { notifyNewFollower } from '../utils/pushNotify';
import React, { useEffect, useRef, useState, useCallback, memo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image, Platform, StatusBar, FlatList, Keyboard, Animated, Easing, PermissionsAndroid, ActivityIndicator, Share, AppState, Alert, Switch, TouchableWithoutFeedback, Linking } from 'react-native';
import { runAfterInteractions } from '../utils/afterInteractions';
import { scopedBackHandler } from '../utils/scopedBack';
import { peekLivePreview } from "../utils/livePreview";
import { prefetchLiveRoom, peekLiveRoom, apiLiveTopViewers } from "../utils/serverFirst";
import { useMiniHeal, healAud, fixJoinLine, getUserMini, mergeLine, isPlaceholder } from "../utils/userMini";
import { useLocalSearchParams, useFocusEffect } from 'expo-router';
import { useRouter } from '../utils/safeRouter';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as ScreenCapture from 'expo-screen-capture';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { gifts } from '../assets/giftsData';
import { callApi } from '../utils/api';
// @ts-ignore (JS files)
import GuestPanel from '../components/live/GuestPanel';
import TapHearts from '../components/TapHearts';
import FastImage from '../components/FastImage';                    // tap ki jagah peela-gulabi dil
// @ts-ignore
import JoinInviteCard from '../components/live/JoinInviteCard';
import ViewerJoinSheet from '../components/live/ViewerJoinSheet'; // viewer: Voice call / Video call // "Invitation to connect"
import { chargeLiveGift, isGiftRefused, confirmGiftLater } from '../utils/liveGiftApi';
import { useLiveBanGuard } from '../utils/liveBan';
import { checkUsername } from '../utils/usernameGate';
import { useBlockedIds } from '../utils/useBlockedIds';
import { sortViewers } from '../utils/viewerSort';
import JoinEntry from '../components/live/JoinEntry';
import { markJoinPending } from '../components/live/useJoinDelay';
import { useRoomMusic, MusicSheet } from '../components/live/RoomMusic';
import { doc, getDoc, getDocs, onSnapshot, setDoc, updateDoc, addDoc, deleteDoc, deleteField, increment, collection, query, where, orderBy, limit, writeBatch, runTransaction, serverTimestamp } from '@react-native-firebase/firestore';
import { createAgoraRtcEngine, ChannelProfileType, ClientRoleType, RtcSurfaceView } from 'react-native-agora';
import useLiveSwipe from '../utils/useLiveSwipe';
// @ts-ignore (JS file)
import { getServerRoomsOnly } from '../utils/recentRooms';
import { LinearGradient } from 'expo-linear-gradient';
import { Image as ExpoImage } from 'expo-image';
import { AGORA_APP_ID, STABLE_AVATAR, isVerified, normTickColor, cleanVerified, JOIN_ANIM_VARIANT, HEARTBEAT_INTERVAL, PK_DURATION_SEC, PK_RESULT_SHOW_MS, PK_INVITE_TTL, PK_UID_OFFSET, PK_FRIEND_MODE, PK_FRIEND_LIMIT, VIDEO_PROFILE, VIDEO_PROFILE_LOW, MAX_GUESTS, GUEST_REQUEST_TTL, GUEST_JOIN_GRACE_MS, GUEST_TILE_W, pkPanelHFixed, PK_BAR_H, MATCH_TIMEOUT_SEC, WELCOME_TEXT, uidToNum, fmtK, FILTERS, RECHARGE_ROUTE, GIFT_WRITE_GAP, width, height } from '../components/videolive/constants';
import { QUICK_EMOJIS, cleanText, VOICE_ABUSE_REASON, getLevelTheme, warmUpBackend, fetchAgoraToken } from '../components/videolive/helpers';
import { GiftLayer, giftPendingStore, ChatBoxInput } from '../components/videolive/LiveWidgets';
import { talkStore } from '../components/live/SpeakMic';
import { LiveAwaySync } from '../components/live/LiveAway';
import { HostGiftSpot } from '../components/videolive/LiveOverlays';
import { ComboButton, HeartsLayer, ChatItem, chatKeyExtractor } from '../components/videolive/ComboHearts';
import { PkTimerPill } from '../components/videolive/PkWidgets';
import { styles } from '../components/videolive/styles';
import { db, auth } from '../components/videolive/vlFirebase';
import { registerTick } from '../components/videolive/tickScheduler';
import { BackgroundStage as _BackgroundStage, PkPills as _PkPills, GuestTiles as _GuestTiles, TopHeader as _TopHeader, BottomControls as _BottomControls } from '../components/videolive/LiveOverlays';
import { ExitModal as _ExitModal, GiftModal as _GiftModal, ViewerListModal as _ViewerListModal, RankModal as _RankModal, ProfileCardModal as _ProfileCardModal, ChatMenuModal as _ChatMenuModal, ReportModal as _ReportModal, SettingsModal as _SettingsModal, SummaryModal as _SummaryModal, GuestsMenuModals as _GuestsMenuModals, FilterModal as _FilterModal } from '../components/videolive/LiveModals';
import { PkSheetModal as _PkSheetModal, PkMatchingModal as _PkMatchingModal, PkInviteModal as _PkInviteModal } from '../components/videolive/PkModals';
import { peekHostInfo } from '../components/videolive/hostStats';
// @ts-ignore (JS file)
import _LiveSharePopup from '../components/live/LiveSharePopup'; // feed jaisa "Share to" popup + dosto ko invite
import stableMemo from "../utils/stableMemo";
import { exitToAllLive } from '../utils/liveExit'; // live band -> All Live
// SMOOTH (TikTok jaisa): har chhote badlav (viewer / like / gift / PK score) par ye sab dobara NA bane,
// sirf tab jab inka apna data badle. Handlers hamesha latest chalte hain (stableMemo dekho).
const OfficialLiveTools = stableMemo(_OfficialLiveTools);
const BackgroundStage = stableMemo(_BackgroundStage);
const PkPills = stableMemo(_PkPills);
const GuestTiles = stableMemo(_GuestTiles);
const TopHeader = stableMemo(_TopHeader);
const BottomControls = stableMemo(_BottomControls);
const ExitModal = stableMemo(_ExitModal);
const GiftModal = stableMemo(_GiftModal);
const ViewerListModal = stableMemo(_ViewerListModal);
const RankModal = stableMemo(_RankModal);
const ProfileCardModal = stableMemo(_ProfileCardModal);
const ChatMenuModal = stableMemo(_ChatMenuModal);
const ReportModal = stableMemo(_ReportModal);
const SettingsModal = stableMemo(_SettingsModal);
const SummaryModal = stableMemo(_SummaryModal);
const GuestsMenuModals = stableMemo(_GuestsMenuModals);
const FilterModal = stableMemo(_FilterModal);
const PkSheetModal = stableMemo(_PkSheetModal);
const PkMatchingModal = stableMemo(_PkMatchingModal);
const PkInviteModal = stableMemo(_PkInviteModal);
const LiveSharePopup = stableMemo(_LiveSharePopup);

function VideoLive() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams();

  const currentUid = auth?.currentUser?.uid || null;

  // roomId always comes from the list / from livevideostart.tsx.
  const roomId = params?.id ? String(params.id) : null;
  // TURANT ENTRY: list / For You se aaye to host ka naam, DP, cover pehle se (room doc ka intezar nahi)
  const preview = React.useMemo(() => peekLivePreview(roomId), [roomId]);
  const isHost = String(params?.role || "viewer") === "host";
  useSingleLiveHost(isHost); // EK ID = EK LIVE
  const { handOffLive } = useLive();
  // CHHOTA BOX: engine box ko de diya -> screen band hone par engine / presence mat todo
  const handedOffRef = useRef(false);
  // Official ne ban lagaya to turant bahar (host = live ban, viewer = entry ban)
  useLiveBanGuard(isHost);

  // ---------- Screenshot / screen-recording block (host ke alawa sab) ----------
  // Android: FLAG_SECURE (screenshot fail, recording me black screen).
  // iOS: screenshot / recording me content black.
  const capOfficial = useIsOfficial() === true; // OFFICIAL: screen recording chalu (testing / report ke liye)
  useEffect(() => {
    if (isHost || capOfficial) return;
    const TAG = "videolive-secure";
    ScreenCapture.preventScreenCaptureAsync(TAG)
      .then(() => __DEV__ && console.log("SECURE: screen capture BLOCKED for viewer"))
      .catch((e) => __DEV__ && console.log("SECURE: block FAILED", e?.message || e));
    return () => {
      ScreenCapture.allowScreenCaptureAsync(TAG).catch(() => {});
    };
  }, [isHost, capOfficial]);

  // ---------- room doc ----------
  // TURANT PK (TikTok jaisa): room ka taaza data tap ke waqt aa chuka ho to PEHLE frame se wahi
  // (PK chal raha ho to seedha PK screen). Pehle: pehle single, fir PK, fir score/gifts.
  const warmRoom = React.useMemo(() => {
    const r: any = peekLiveRoom(roomId, 15000);
    const me = auth?.currentUser?.uid;
    if (isHost || (me && r && r.hostId === me)) return null; // host apni live: listener se hi (live start safe)
    if (!r || r.status === "ended" || (me && r.kicked && r.kicked[me] && r.hostId !== me)) return null;
    return r;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);
  const [roomData, setRoomData] = useState<any>(warmRoom);
  const roomDataRef = useRef<any>(warmRoom);
  const seededAtRef = useRef(warmRoom ? Date.now() : 0);
  const gotServerRoomRef = useRef(false);
  const [hostLevel, setHostLevel] = useState(1);
  const [hostVerified, setHostVerified] = useState(false);
  const [hostVerifiedColor, setHostVerifiedColor] = useState("white");

  const [roomStartTime, setRoomStartTime] = useState<number | null>(null);
  const chatInputRef = useRef<any>(null); // SMOOTH FIX: typed text ab ChatBoxInput ke andar (poori screen re-render nahi)

  const [exitModalVisible, setExitModalVisible] = useState(false);
  const [giftModalVisible, setGiftModalVisible] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  // ---------- MY profile (used for chat / join / gifts) ----------
  const [currentName, setCurrentName] = useState("User");
  const [currentRealName, setCurrentRealName] = useState("User");
  const [currentAvatar, setCurrentAvatar] = useState(STABLE_AVATAR);
  const [myLevel, setMyLevel] = useState(1);
  const [myVerified, setMyVerified] = useState(false);
  const [myVerifiedColor, setMyVerifiedColor] = useState("white");
  const [profileReady, setProfileReady] = useState(false);
  const [stars, setStars] = useState(0);
  const [myTotalSpent, setMyTotalSpent] = useState(0);   // gift popup level bar
  const [myWalletLevel, setMyWalletLevel] = useState(0);

  // ---------- chat + audience (subcollections, like LiveRoom.js) ----------
  const { blocked: blockedIds, ref: blockedRef } = useBlockedIds();
  const [rawChatMessages, setChatMessages] = useState<any[]>([]);
  const [rawAudienceMap, setAudienceMap] = useState<any>({});
  // BLOCK: blocked (dono taraf) users ke msgs / viewers hide
  // DP/NAAM FIX (receiver side): kisi ki entry / viewer row me "User" + default (kaali) DP aaye
  // (uske phone par net slow tha, profile load hone se pehle entry likh gayi) -> yahan se uska asli
  // naam / DP users doc se laake dikhao. Sirf placeholder wale (baaki ko koi extra read nahi).
  const healItems = React.useMemo(() => {
    const out: any[] = [];
    for (const k in rawAudienceMap) {
      const a = rawAudienceMap[k];
      if (a) out.push({ uid: a.uid || k, name: a.username || a.name, img: a.img });
    }
    for (const m of rawChatMessages) {
      if (m && m.senderId) out.push({ uid: m.senderId, name: m.senderName || m.username, img: m.userImg === undefined ? "-" : m.userImg });
    }
    return out;
  }, [rawAudienceMap, rawChatMessages]);
  const miniTick = useMiniHeal(healItems, STABLE_AVATAR);
  const chatMessages = React.useMemo(
    () => rawChatMessages
      .filter((m: any) => !(m && m.senderId && blockedIds.has(m.senderId)))
      .map((m: any) => fixJoinLine(m, STABLE_AVATAR)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rawChatMessages, blockedIds, miniTick]
  );
  const audienceMap = React.useMemo(() => {
    const o: any = {};
    for (const k in rawAudienceMap) { if (!blockedIds.has(k)) o[k] = healAud(rawAudienceMap[k], STABLE_AVATAR); }
    return o;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawAudienceMap, blockedIds, miniTick]);
  
  // BLOCK: host se block-relation ho to room me rehne hi mat do
  useEffect(() => {
    const hid = roomData?.hostId;
    if (hid && hid !== currentUid && blockedIds.has(hid)) {
      try { alert("This live is not available for you"); } catch (_) {}
      router.back();
    }
  }, [roomData?.hostId, blockedIds]);
  

  // ---------- gifting ----------
  // Gift animation + combo banner state <GiftLayer/> ke andar hai (LiveRoom jaisa) -> ref se bulate hain.
  const giftLayerRef = useRef<any>(null);
  const giftComboCountRef = useRef(0);
  const pendingSpendRef = useRef(0);   // taps jo abhi write nahi hue
  const inflightSpendRef = useRef(0);  // write ho gaye, wallet snapshot abhi nahi aaya
  const giftBatchRef = useRef<any>(null);
  const giftFlushTimerRef = useRef<any>(null);
  const flushGiftBatchRef = useRef<any>(null);
  const lastGiftWriteAtRef = useRef(0); // last gift write ka time (fast send + unique timestamp)
  const remoteGiftHandlerRef = useRef<any>(null); // dusron ka gift turant dikhane ke liye
  const onComboEnd = useCallback(() => {
    lastGiftRef.current = null;
    giftComboCountRef.current = 0;
  }, []);
  const [selectedGiftUser, setSelectedGiftUser] = useState<string | null>(null);
  const lastSeenGiftKeyRef = useRef("");
  const giftBaselineSetRef = useRef(false);
  const lastGiftRef = useRef<any>(null);

  const giftModalAnim = useRef(new Animated.Value(400)).current;
  // PK side: viewer kis host ki side me hai ("me" = left, "opp" = right). Gift sirf isi side ke host ko jata hai.
  const [pkSide, setPkSide] = useState<"me" | "opp">("me");
  const pkSideAnim = useRef(new Animated.Value(0)).current; // 0 = left, 1 = right (native driver, smooth)
  const pkSideRef = useRef<"me" | "opp">("me");
  const [followedByIds, setFollowedByIds] = useState<Set<string>>(new Set()); // jo mujhe follow karte hain (PK hosts)

  // ---------- join banner ----------
  const [joinBanner, setJoinBanner] = useState<any>(null);
  const chatsReadyRef = useRef(false);

  // ---------- agora ----------
  const agoraEngineRef = useRef<any>(null);
  const myAgoraUidRef = useRef<number>(0);
  const [agoraReady, setAgoraReady] = useState(false);
  const [localReady, setLocalReady] = useState(false);
  const [remoteUsers, setRemoteUsers] = useState<number[]>([]); // main channel (host camera)
  const [oppRemoteUid, setOppRemoteUid] = useState<number | null>(null); // opponent channel (PK)
  const [oppVideoOn, setOppVideoOn] = useState(false); // opponent ki video sach me chal rahi (kaala dabba nahi)
  const [pkConn, setPkConn] = useState<any>(null);
  const [agoraStatus, setAgoraStatus] = useState(isHost ? "Starting camera..." : "Connecting to live...");
  const [agoraRetry, setAgoraRetry] = useState(0); // bump = tear down + start Agora again
  const lastRoomSigRef = useRef(""); // used to ignore heartbeat-only room snapshots

  // ---------- tools (mute / video / filter) ----------
  const [micMuted, setMicMuted] = useState(false);
  // ===== ROOM MUSIC (LiveRoom.js jaisa hi - Agora audio mixing) =====
  const music = useRoomMusic(agoraEngineRef);
  const [musicSheetVisible, setMusicSheetVisible] = useState(false);
  useEffect(() => {
    // sirf host song chala sakta hai (host hi mic publish karta hai); list pehle se cache -> sheet instant khule
    if (isHost) music.fetchSongs();
    else if (music.current) music.stop();
  }, [isHost]); // eslint-disable-line react-hooks/exhaustive-deps
  const [videoOff, setVideoOff] = useState(false);
  const [soundMuted, setSoundMuted] = useState(false);
  const soundMutedRef = useRef(false);
  const [filterId, setFilterId] = useState("off");
  const [filterModalVisible, setFilterModalVisible] = useState(false);

  // ---------- PK ----------
  const [pkListVisible, setPkListVisible] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);
  const [sharePopupVisible, setSharePopupVisible] = useState(false); // feed jaisa share popup
  const [chatOpen, setChatOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<any>(null);
  const [pkSettingsOpen, setPkSettingsOpen] = useState(false);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [matching, setMatching] = useState(false);
  const [matchMini, setMatchMini] = useState(false);
  const matchTriedRef = useRef<Set<string>>(new Set());
  const matchStartRef = useRef(0);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2600);
  }, []);
  const [pkCandidates, setPkCandidates] = useState<any[]>([]);
  const [pkLoading, setPkLoading] = useState(false);
  const [friendsList, setFriendsList] = useState<any[]>([]); // PK sheet: my OFFLINE-capable friend profiles (first PK_FRIEND_LIMIT)
  const [friendIdSet, setFriendIdSet] = useState<Set<string>>(new Set()); // ALL my friend uids (so a live friend is never dropped)
  const friendProfilesRef = useRef<Record<string, any>>({});
  const [pkBusy, setPkBusy] = useState(false);
  const [oppRoom, setOppRoom] = useState<any>(null);
  const [oppLoaded, setOppLoaded] = useState(false);
  const [pkDuration, setPkDuration] = useState(PK_DURATION_SEC); // length the host picks before inviting
  const [oppMuted, setOppMuted] = useState(false); // mute the opponent's sound only
  const [inviteHiddenId, setInviteHiddenId] = useState<string | null>(null);
  const myScoreRef = useRef(0);
  // FAST FX (socket): gift / entry turant; Firestore echo dobara na chale
  const seenGiftsRef = useRef(makeSeen());
  const joinOnceRef = useRef(makeRecent(60000));
  const pendingJoinFxRef = useRef<any>(null);
  const fxHandlerRef = useRef<any>(null);
  // PK TURANT: socket se aaye gift ka score display me turant jodo; Firestore ka score badalte hi ye hat jata hai
  // (sirf dikhane ke liye — PK ka faisla hamesha asli Firestore score se)
  const [pkBoost, setPkBoost] = useState<any>({ pkId: null, my: 0, opp: 0, baseMy: -1, baseOpp: -1 });
  const rawMyRef = useRef(0);
  const rawOppRef = useRef(0);
  const pkIdRef = useRef<any>(null);
  const pkAccRef = useRef<any>({ my: 0, opp: 0 });
  const pkAccTimerRef = useRef<any>(null);
  useEffect(() => () => { if (pkAccTimerRef.current) clearTimeout(pkAccTimerRef.current); }, []);
  const oppScoreRef = useRef(0);
  const pkEndingRef = useRef<string | null>(null);
  const pkBarAnim = useRef(new Animated.Value(50)).current; // smooth score bar (0-100)
  const pkFallbackTimerRef = useRef<any>(null);
  const lastOppSigRef = useRef("");
  const oppTokenRef = useRef<any>(null); // prefetched token for the opponent channel

  const chatListRef = useRef<FlatList>(null);
  const heartbeatRef = useRef<any>(null);
  // ---------- NO-FACE / BLACK SCREEN AUTO BAN (host) ----------
  const lastFaceAtRef = useRef<number>(Date.now());   // aakhri baar kab face dikha
  const faceCheckOnRef = useRef(false);                // device par face detection chalu hua?
  const faceRectRef = useRef<any>(null);               // latest tracked face (0..1 fractions) -> loser punishment follows it
  const camFrontRef = useRef(true);                    // front camera? (local preview is mirrored on front cam)
  const faceWarnedRef = useRef(false);                 // 4 min par warning ek hi baar
  const faceBanFiredRef = useRef(false);               // ban ek hi baar lage
  const rewardPingRef = useRef<any>(null);

  // ---------- PREMIUM: follow / likes / viewers / moderation / summary ----------
  const [isFollowing, setIsFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const heartsRef = useRef<any>(null);
  const pendingLikesRef = useRef(0);
  const likeTimerRef = useRef<any>(null);
  // REALTIME (socket): likes + viewer count Firestore room doc se nahi, socket se jate hain (utils/liveSocket.js).
  // Socket na lage to neeche sab purane Firestore raste par chalta rehta hai.
  const liveSocketRef = useRef<any>(null);
  const socketUpRef = useRef(false);
  const seenActiveRef = useRef(false);
  const endedExitRef = useRef(false);
  const sockLikeTimerRef = useRef<any>(null);
  const pendingSockLikesRef = useRef(0);
  const [socketUp, setSocketUp] = useState(false);
  const [socketViewers, setSocketViewers] = useState<number | null>(null);
  // socket se aayi ONLINE viewers ki list (chhote room me). null = list nahi (bada room / purana server)
  const [socketOnline, setSocketOnline] = useState<Set<string> | null>(null);
  const lastLikesSeenRef = useRef<number | null>(null);
  const [viewerListVisible, setViewerListVisible] = useState(false);
  const [rankVisible, setRankVisible] = useState(false);
  const [profileCard, setProfileCard] = useState<any>(null);

  // SEAT / VIEWER ka card khulte hi uski profile peeche se (View Profile dabate hi TURANT khule)
  useEffect(() => {
    const u = profileCard?.uid;
    if (!u || u === auth?.currentUser?.uid) return undefined;
    const t = setTimeout(() => { try { require('../utils/profilePrefetch').prefetchProfile(String(u), 'both'); } catch (_) {} }, 250);
    return () => clearTimeout(t);
  }, [profileCard?.uid]);
  const [profileFollowing, setProfileFollowing] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [pinDraft, setPinDraft] = useState("");
  const [lockDraft, setLockDraft] = useState(false);
  const [summary, setSummary] = useState<any>(null);
  const [netQuality, setNetQuality] = useState(0); // 0 unknown, 1-2 good, 3 ok, 4-6 bad
  // YOUTUBE JAISA AUTO QUALITY (viewer): net kamzor -> turant halki stream (atakna / tharthrana band),
  // net lagatar theek -> wapas HD. Baar-baar upar-neeche nahi (hysteresis).
  const [autoLow, setAutoLow] = useState(false);
  const abrRef = useRef<any>({ uid: 0, low: false, bad: 0, good: 0, lastSwitch: 0 });
  const abrStepRef = useRef<any>(null);
  const hostRemoteUidRef = useRef<any>(null);
  const [giftPageIdx, setGiftPageIdx] = useState(0);
  const [giftSelId, setGiftSelId] = useState<any>(null); // selected gift in sheet (Tiki style)
  const [giftQty, setGiftQty] = useState(1); // 1 / 9 / 99 / 199 / 999
  const [emojiOpen, setEmojiOpen] = useState(false);
  const lastChatAtRef = useRef(0);
  const peakViewersRef = useRef(0);
  const kickedHandledRef = useRef(false);
  const meOfficial = useIsOfficial(); // official ko koi kick nahi kar sakta
  // HIDE ID: official + Settings me Hide ID ON -> ghost (null = abhi pata nahi)
  const [ghost, setGhost] = useState<boolean | null>(() => {
    const g = peekGhost();
    return g ? g.ghost : null;
  });
  const ghostOn = ghost === true && !isHost;
  const ghostRef = useRef(false);
  ghostRef.current = ghostOn;
  useEffect(() => {
    let alive = true;
    getMyGhost().then((g) => alive && setGhost(g.ghost));
    return () => { alive = false; };
  }, []);
  // OFFICIAL: live ke andar Hide / Show (join + socket effects khud ghost state par chalte hain)
  const [hideBusy, setHideBusy] = useState(false);
  const toggleHideId = async () => {
    if (hideBusy) return;
    const goHidden = !ghostOn;
    if (goHidden && amGuestRef.current) {
      Alert.alert("Leave the guest seat first", "You are a guest on this live. Leave the seat, then hide.");
      return;
    }
    setHideBusy(true);
    try {
      await setHideId(goHidden);
      setGhost(goHidden);
    } catch (e) {
      Alert.alert("Error", "Could not change Hide ID, please try again");
    } finally {
      setHideBusy(false);
    }
  };
  const [reportTarget, setReportTarget] = useState<any>(null);
  // ---------- comment reply / delete + Manage (mute / kick) ----------
  const [chatMenu, setChatMenu] = useState<any>(null); // long-press / tap on a comment
  const [replyTo, setReplyTo] = useState<any>(null); // { id, uid, name, text }
  const [manageOpen, setManageOpen] = useState(false); // profile card -> Manage sheet
  const [kickDlg, setKickDlg] = useState(false); // "Do you want to kick out this viewer?"
  const [kickBlock, setKickBlock] = useState(false); // "Add to Blocked List"
  const kickBaselineRef = useRef<any>(undefined);

  // ---------- guest seats ----------
  const [guestSheetVisible, setGuestSheetVisible] = useState(false); // host: requests / guests sheet
  const [guestMicOn, setGuestMicOn] = useState(true); // guest: my own mic switch
  const wantVideoRef = useRef(false);               // Video call se join -> camera on
  const [joinSheet, setJoinSheet] = useState(false); // viewer: Voice / Video call sheet
  const [guestCamOn, setGuestCamOn] = useState(false); // guest seat par pehle sirf awaaz; menu se camera on/off
  const [remoteVideoOn, setRemoteVideoOn] = useState<Record<number, boolean>>({}); // uid → video is really decoding
  const [guestFollowed, setGuestFollowed] = useState<Set<string>>(new Set());
  const guestPublishingRef = useRef(false);
  const remoteUsersRef = useRef<number[]>([]);
  const hostName = roomData?.hostName || preview?.hostName || "Host";
  const hostImg = roomData?.hostImg || preview?.hostImg || STABLE_AVATAR;
  const hostId = roomData?.hostId || (isHost ? currentUid : null);
  const hostStars = Number(roomData?.seatStars?.[hostId] || 0);
  const hostMicMuted = !!roomData?.hostMicMuted;
  const hostVideoOff = !!roomData?.hostVideoOff;

  // ---------- guest seats (derived) ----------
  // rooms/{id}.guests = { [uid]: { uid, name, img, agoraUid, hostMuted, at } }  (written by the host)
  const guestList: any[] = React.useMemo(
    () =>
      Object.values(roomData?.guests || {})
        .filter((g: any) => g && g.uid && !blockedIds.has(g.uid))
        .sort((a: any, b: any) => Number(a.at || 0) - Number(b.at || 0))
        .slice(0, MAX_GUESTS),
    [roomData?.guests, blockedIds]
  );
  const amGuest = !isHost && !!currentUid && !!roomData?.guests?.[currentUid];
  const myGuestEntry: any = amGuest ? roomData.guests[currentUid as string] : null;
  // EK ID = EK LIVE: screen kisi bhi tarah band ho (back gesture / doosri live khuli) -> guest seat khaali
  const amGuestRef = useRef(false);
  amGuestRef.current = amGuest;
  useEffect(() => () => {
    if (!amGuestRef.current || !db || !roomId || !currentUid) return;
    updateDoc(doc(db, "rooms", roomId), { [`guests.${currentUid}`]: deleteField() }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const hostMutedMe = !!myGuestEntry?.hostMuted;
  // agoraUid khaali ho to server wala formula (warna guest ka video host samajh liya jaata tha)
  const guestAgoraIds = new Set<number>(guestList.map((g: any) => Number(g.agoraUid || 0) || uidToNum(g.uid)).filter(Boolean));
  // The HOST's camera uid. remoteUsers can now also hold guests, so remoteUsers[0] is no longer safe.
  const wantedHostUid = Number(roomData?.hostAgoraUid || 0);
  const hostRemoteUid: number | null = wantedHostUid
    ? remoteUsers.includes(wantedHostUid)
      ? wantedHostUid
      : null
    : remoteUsers.find((u) => !guestAgoraIds.has(u)) ?? null;
  remoteUsersRef.current = remoteUsers;
  // rooms/{id}.guestReq = { [uid]: { uid, name, username, img, level, agoraUid, at } }  (written by the viewer)
  // Same room doc that viewers already write likes / gifts to, so no extra Firestore rule is needed.
  const guestRequests: any[] = React.useMemo(
    () =>
      Object.values(roomData?.guestReq || {})
        .filter((r: any) => r && r.uid)
        .sort((a: any, b: any) => Number(a.at || 0) - Number(b.at || 0)),
    [roomData?.guestReq]
  );
  const myReqEntry: any = !isHost && currentUid ? roomData?.guestReq?.[currentUid] : null;
  const myReqPending = !!myReqEntry && !amGuest && Date.now() - Number(myReqEntry.at || 0) < GUEST_REQUEST_TTL;
  const pendingRequests = guestRequests.filter(
    (r: any) =>
      r &&
      r.uid &&
      !blockedIds.has(r.uid) &&
      !roomData?.guests?.[r.uid] &&
      Date.now() - Number(r.at || 0) < GUEST_REQUEST_TTL
  );

  // PK derived state
  const pk = roomData?.pk || null;
  const pkActive = pk?.status === "active";
  const pkEnded = pk?.status === "ended";
  const pkInvited = pk?.status === "invited";
  const showPk = pkActive || pkEnded;
  const myScore = Number(pk?.score || 0);
  const oppScore = Number(oppRoom?.pk?.score || 0);
  rawMyRef.current = myScore;
  rawOppRef.current = oppScore;
  pkIdRef.current = pk?.status === "active" ? pk?.pkId || null : null;
  myScoreRef.current = pkEnded && pk?.finalMy != null ? Number(pk.finalMy) : myScore;
  oppScoreRef.current = pkEnded && pk?.finalOpp != null ? Number(pk.finalOpp) : oppScore;
  const boostOk = pk?.status === "active" && !!pk?.pkId && pkBoost.pkId === pk.pkId;
  const boostMy = boostOk && pkBoost.baseMy === myScore ? pkBoost.my : 0;
  const boostOpp = boostOk && pkBoost.baseOpp === oppScore ? pkBoost.opp : 0;
  const shownMy = pkEnded && pk?.finalMy != null ? Number(pk.finalMy) : myScore + boostMy;
  const shownOpp = pkEnded && pk?.finalOpp != null ? Number(pk.finalOpp) : oppScore + boostOpp;
  const pkTotal = shownMy + shownOpp;
  const myPct = pkTotal > 0 ? Math.max(6, Math.min(94, (shownMy / pkTotal) * 100)) : 50;

  const pkInvite = roomData?.pkInvite || null;
  const showInvite =
    isHost &&
    !!pkInvite &&
    !pk &&
    inviteHiddenId !== pkInvite.pkId &&
    Date.now() - (pkInvite.at || 0) < PK_INVITE_TTL;

  // audience (viewers) — everyone in the audience list except the host
  // FIX "3 log par 7 dikh raha": audience docs me wo bhi reh jaate the jo nikal gaye (app band / net gaya,
  // server 2 min baad hatata tha). Ab socket ki ONLINE list se chhaante: sirf jo abhi room me hain.
  // Naya aaya (60 sec ke andar) socket list me na ho tab bhi dikhe (list 3 sec me aati hai).
  const audienceArray = React.useMemo(() => {
    const all = Object.values(audienceMap).filter((u: any) => u && u.uid && u.uid !== hostId);
    if (!socketUp || !socketOnline) return all;
    const now = Date.now();
    return all.filter(
      (u: any) => socketOnline.has(u.uid) || now - Number(u.joinedAt || u.lastSeen || 0) < 60000
    );
  }, [audienceMap, hostId, socketUp, socketOnline]);
  // ORDER: SVIP5 > ... > SVIP1 sabse upar, phir jisne is room me sabse zyada gift bheje (utils/viewerSort.js)
  const audienceSorted = React.useMemo(
    () => sortViewers(audienceArray, roomData?.roomGifters),
    [audienceArray, roomData?.roomGifters]
  );
  const topViewers = React.useMemo(() => audienceSorted.slice(0, 3), [audienceSorted]);
  // socket chal raha ho to server ki sahi ginti (200 ki limit nahi, purane presence docs nahi); warna audience list
  // FIX: socket ki ginti tab kam aati thi jab kuch viewers ka socket judta nahi (host ko 1 dikhta tha, 8-10 the).
  // Ab socket aur audience list dono me se jo BADI ho wahi dikhegi -> kam nahi dikhega.
  // socket chal raha ho to server ki ginti hi sach (har user ek baar, nikalte hi ghat-ti hai).
  // Online list mili ho to usme naye aaye (abhi socket nahi juda) bhi jod lo.
  const viewerCount = socketUp && socketViewers !== null
    ? socketOnline
      ? Math.max(socketViewers, audienceArray.length)
      : socketViewers
    : isHost
    ? audienceArray.length
    : Math.max(audienceArray.length, Number(roomData?.viewerCount || 0));
  if (viewerCount > peakViewersRef.current) peakViewersRef.current = viewerCount;

  // ---------- premium derived values ----------
  const mods = roomData?.mods || {};
  const mutedUsers = roomData?.mutedUsers || {};
  // OFFICIAL: live me kahin bhi ho, moderator jaisa — kisi ko bhi kick / mute kar sake
  const isMod = isHost || !!(currentUid && mods[currentUid]) || meOfficial === true;
  const amMuted = !!(currentUid && mutedUsers[currentUid]);
  const chatLocked = !!roomData?.chatLocked;
  const roomTitle: string = roomData?.title || "";
  const pinnedText: string = roomData?.pinned?.text || "";
  const roomLikes = Number(roomData?.likes || 0);
  const rankedGifters: any[] = React.useMemo(
    () =>
      Object.values(roomData?.roomGifters || {})
        .filter((g: any) => g && g.uid && Number(g.stars) > 0)
        .sort((a: any, b: any) => Number(b.stars) - Number(a.stars)),
    [roomData?.roomGifters]
  );
  const top3Gifters = React.useMemo(() => rankedGifters.slice(0, 3), [rankedGifters]);
  // Header: max 4 log, viewers list jaisa hi order -> SVIP5 > ... > SVIP1 sabse aage (gift ho ya na ho),
  // phir sabse zyada gift wale, phir level. TOP1/2/3 tag sirf asli top-3 gifter par (giftRank), jahan bhi wo khada ho.
  const headerFive: any[] = React.useMemo(() => {
    const rank: Record<string, number> = {};
    rankedGifters.slice(0, 3).forEach((g: any, i: number) => { if (g?.uid) rank[g.uid] = i; });
    return audienceSorted.slice(0, 4).map((u: any) => {
      const r = rank[u.uid];
      return { ...u, isGifter: r !== undefined, giftRank: r !== undefined ? r : -1 };
    });
  }, [rankedGifters, audienceSorted]);

  // ---------- guard: no room id at all ----------
  useEffect(() => {
    if (!roomId) __DEV__ && console.log("VideoLive opened without a room id.");
  }, [roomId]);

  // ---------- MY wallet (stars) ----------
  useEffect(() => {
    if (!db || !currentUid) return;
    const unsub = onSnapshot(doc(db, "wallets", currentUid), (snap) => {
      if (snap.exists()) {
        setStars(snap.data()?.stars || 0);
        setMyTotalSpent(snap.data()?.totalSpent || 0);
        setMyWalletLevel(snap.data()?.level || 0);
        // wallet update ho gaya -> in-flight spend ab stars me included hai
        inflightSpendRef.current = 0;
        giftPendingStore.set(pendingSpendRef.current);
      }
    });
    return () => unsub();
  }, [currentUid]);

  // ---------- MY profile (name / avatar / level / verified) ----------
  // FAST + FIX: pehle phone ke cache se turant (entry turant likhi jaye), phir Firestore se taza.
  // Naam / photo saaf (trim) — " " jaisa khaali naam ab nahi likha jata (username / DP gayab wali dikkat).
  useEffect(() => {
    if (!db || !currentUid) {
      setProfileReady(true);
      return;
    }
    let alive = true;
    (async () => {
      const cached = await loadMyLiveIdentity(currentUid);
      if (alive && cached) {
        setCurrentName(cached.username);
        setCurrentRealName(cached.name);
        setCurrentAvatar(cached.img || STABLE_AVATAR);
        setMyVerified(!!cached.verified);
        setMyVerifiedColor(normTickColor(cached.verifiedColor));
        if (cached.level) setMyLevel(cached.level);
        setProfileReady(true);
      }
      // SLOW NET FIX: profile padhna fail ho to 4 baar dobara (0.8s, 1.6s, 2.4s, 3.2s).
      // Pehle fail par bhi "ready" ho jaata tha -> entry "User" + kaali DP ke saath likh jaati thi.
      let snap: any = null;
      let walletSnap: any = null;
      for (let attempt = 0; attempt < 5 && alive; attempt++) {
        try {
          [snap, walletSnap] = await Promise.all([
            getDoc(doc(db, "users", currentUid)),
            getDoc(doc(db, "wallets", currentUid)),
          ]);
          break;
        } catch (e) {
          __DEV__ && console.log("MY PROFILE LOAD retry", attempt, e);
          if (attempt < 4) await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        }
      }
      if (!alive) return;
      try {
        if (!snap) throw new Error("profile load failed");
        const data: any = snap.exists() ? snap.data() : {};
        const id = cleanIdentity(data, auth?.currentUser, STABLE_AVATAR);
        const lvl = walletSnap.exists() ? walletSnap.data()?.level || 1 : 1;
        setCurrentName(id.username);
        setCurrentRealName(id.name);
        setCurrentAvatar(id.img || STABLE_AVATAR);
        setMyVerified(isVerified(data.verified));
        setMyVerifiedColor(normTickColor(data.verifiedColor));
        setMyLevel(lvl);
        saveMyLiveIdentity(currentUid, {
          ...id,
          verified: isVerified(data.verified),
          verifiedColor: data.verifiedColor || null,
          level: lvl,
        });
      } catch (e) {
        __DEV__ && console.log("MY PROFILE LOAD ERROR:", e);
        // net bilkul nahi chala: login wala naam / photo (agar hai) — "User" se behtar
        const a = cleanIdentity({}, auth?.currentUser, "");
        if (alive && !cached && a.username !== "User") {
          setCurrentName(a.username);
          setCurrentRealName(a.name);
          if (a.img) setCurrentAvatar(a.img);
        }
      }
      if (alive) setProfileReady(true);
    })();
    return () => {
      alive = false;
    };
  }, [currentUid]);

  // DP/NAAM FIX: entry "User" / default DP ke saath likh gayi thi aur baad me asli profile aayi ->
  // meri audience doc turant sahi kar do (sabko viewer list / chat me asli naam-DP dikhe).
  useEffect(() => {
    const p = presencePayloadRef.current;
    if (!p || isHost || !db || !roomId || !currentUid || movedAwayRef.current) return;
    const img = currentAvatar || STABLE_AVATAR;
    if (p.name === currentRealName && p.username === currentName && p.img === img) return;
    if (currentName === "User" && img === STABLE_AVATAR) return; // abhi bhi placeholder
    const next = { ...p, name: currentRealName, username: currentName, img };
    presencePayloadRef.current = next;
    setDoc(doc(db, "rooms", roomId, "audience", currentUid), next, { merge: true }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentName, currentRealName, currentAvatar]);

  // ---------- listen to the room doc (rooms/{roomId}) ----------
  useEffect(() => {
    if (!db || !roomId) return;

    const roomRef = doc(db, "rooms", roomId);

    // SMOOTH FIX: gift aane par sirf seatStars/topGifters/liveGift badalte hain -> poori screen har baar
    // re-render hoti thi. Ab aisi badlav 700ms me ek baar; seat/PK/guest jaisi asli badlav turant.
    let coreSig = "";
    let pendingRoom: any = null;
    let throttleTimer: any = null;

    // server se bhi turant (listener ka pehla jawab kabhi der se) - sirf tab jab abhi kuch nahi dikha
    let alive = true;
    if (!roomDataRef.current && !isHost) {
      prefetchLiveRoom(roomId).then((r: any) => {
        if (!alive || roomDataRef.current || !r || !r.exists || !r.room) return;
        const me = auth?.currentUser?.uid;
        if (me && r.room.hostId === me) return; // apni live
        if (r.room.status === "ended" || (me && r.room.kicked && r.room.kicked[me] && r.room.hostId !== me)) return;
        seededAtRef.current = Date.now();
        roomDataRef.current = r.room;
        setRoomData(r.room);
      }).catch(() => {});
    }

    const unsub = onSnapshot(roomRef, { includeMetadataChanges: true }, (snap) => {
      // PURANA DATA FIX: taaza (server) room dikh raha hai -> phone cache ka purana snapshot skip
      if (!snap.metadata?.fromCache) gotServerRoomRef.current = true;
      else if (seededAtRef.current && !gotServerRoomRef.current && Date.now() - seededAtRef.current < 20000) return;
      if (!snap.exists()) {
        roomDataRef.current = null;
        lastRoomSigRef.current = "";
        setRoomData(null);
        return;
      }
      const data = snap.data();

      // First snapshot: remember whatever gift is already there so it
      // doesn't get replayed for someone who just joined.
      if (!giftBaselineSetRef.current) {
        giftBaselineSetRef.current = true;
        lastSeenGiftKeyRef.current = data?.liveGift
          ? `${data.liveGift.senderId}_${data.liveGift.timestamp}`
          : "";
      }

      roomDataRef.current = data;

      // FAST: gift turant dikhao - React state / re-render ka wait nahi (baaki sab neeche pehle jaisa)
      if (giftBaselineSetRef.current && data?.liveGift) remoteGiftHandlerRef.current?.(data.liveGift);

      // The host writes lastHeartbeat every 8s. That used to re-render this
      // whole screen (and every viewer's screen) each time. If nothing except
      // the heartbeat changed, don't touch state.
      // Likes never re-render the screen: hearts go straight into <HeartsLayer/>.
      const likesNow = Number((data as any).likes || 0);
      if (lastLikesSeenRef.current === null) {
        lastLikesSeenRef.current = likesNow;
      } else {
        const likeDelta = likesNow - lastLikesSeenRef.current;
        lastLikesSeenRef.current = likesNow;
        // socket chal raha ho to hearts socket se aate hain (server ka 15s-batch delta dobara na dikhao)
        if (likeDelta > 0 && !socketUpRef.current) heartsRef.current?.spawn(Math.min(likeDelta, 4));
      }

      // lastHeartbeat / likes / viewerCount change all the time but nothing on screen shows them
      const { lastHeartbeat: _hb, likes: _lk, viewerCount: _vc, ...restOfRoom } = data as any;
      let sig = "";
      try {
        sig = JSON.stringify(restOfRoom);
      } catch (_) {}
      if (sig && sig === lastRoomSigRef.current) return;
      lastRoomSigRef.current = sig;

      let core = "";
      try {
        const { liveGift: _g1, seatStars: _g2, topGifters: _g3, pk: _pk, ...coreRest } = restOfRoom;
        // SMOOTH PK: PK me har gift par pk.score badalta hai (aur loser face ~4x/sec) -> pehle har baar poori
        // screen turant re-render hoti thi. Ab score/face badlav throttle hote hain; status/pkId jaisi asli badlav turant.
        core = JSON.stringify(coreRest) + "|" + JSON.stringify(_pk ? { ..._pk, score: 0, face: null } : null);
      } catch (_) {}
      if (!core || core !== coreSig) {
        coreSig = core;
        pendingRoom = null;
        if (throttleTimer) { clearTimeout(throttleTimer); throttleTimer = null; }
        setRoomData(data);
      } else {
        pendingRoom = data;
        if (!throttleTimer) {
          throttleTimer = setTimeout(() => {
            throttleTimer = null;
            if (pendingRoom) { const d = pendingRoom; pendingRoom = null; setRoomData(d); }
          }, (data as any)?.pk?.status === "active" ? 350 : 700); // PK me score bar thoda tez (350ms)
        }
      }

      if (data.createdAt?.toMillis) {
        setRoomStartTime(data.createdAt.toMillis());
      } else if (data.createdAt?.seconds) {
        setRoomStartTime(data.createdAt.seconds * 1000);
      } else if (typeof data.createdAt === "number") {
        setRoomStartTime(data.createdAt);
      } else {
        setRoomStartTime((prev) => prev || Date.now());
      }

      // Room ended (host stopped it) → send the viewer back automatically.
      // FIX: phone ke purane (cache) snapshot me status "ended" hota hai to viewer "Connecting to live..." par hi
      // bahar fek diya jata tha. Ab sirf server ka taaza snapshot ya "active dekha phir ended hua" par hi bahar.
      if (data.status === "active") seenActiveRef.current = true;
      if (!isHost && data.status === "ended") {
        const fresh = !snap.metadata.fromCache;
        if (fresh || seenActiveRef.current) {
          if (!endedExitRef.current) { endedExitRef.current = true; exitToAllLive(router); } // host ne band kiya -> All Live
        }
      }
    });

    return () => { alive = false; unsub(); if (throttleTimer) clearTimeout(throttleTimer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  // ---------- fetch the HOST's profile (level / verified) ----------
  useEffect(() => {
    const loadHostProfile = async () => {
      if (!db || !hostId) return;
      try {
        const [snap, walletSnap] = await Promise.all([
          getDoc(doc(db, "users", hostId)),
          getDoc(doc(db, "wallets", hostId)),
        ]);
        if (snap.exists()) {
          const data = snap.data();
          setHostVerified(isVerified(data?.verified));
          setHostVerifiedColor(normTickColor(data?.verifiedColor));
          setHostLevel(data?.level || 1);
        }
        if (walletSnap.exists() && walletLevelOf(walletSnap.data())) {
          setHostLevel(walletLevelOf(walletSnap.data()));
        }
      } catch (e) {
        __DEV__ && console.log("HOST PROFILE LOAD ERROR:", e);
      }
    };
    loadHostProfile();
  }, [hostId]);

  // ---------- host: make sure the room is marked active + start heartbeat ----------
  useEffect(() => {
    if (!db || !roomId || !isHost) return;

    const roomRef = doc(db, "rooms", roomId);

    (async () => {
      try {
        await setDoc(roomRef, { status: "active", hostVideoOff: false, lastHeartbeat: serverTimestamp() }, { merge: true });
      } catch (e) {
        __DEV__ && console.log("ROOM ACTIVATE ERROR:", e);
      }
    })();

    heartbeatRef.current = registerTick("heartbeat", HEARTBEAT_INTERVAL, () => {
      updateDoc(roomRef, { lastHeartbeat: serverTimestamp() }).catch(() => {});
    });

    // Live reward: host ka time server gintta hai (30s ping)
    const rewardPing = () => {
      if (AppState.currentState !== "active") return;
      callApi("/reward/live-ping", { roomId, source: "videolive" }).catch(() => {});
    };
    rewardPing();
    rewardPingRef.current = registerTick("rewardPing", 30000, rewardPing);

    return () => {
      heartbeatRef.current?.();
      rewardPingRef.current?.();
      // Host leaving → live is really over, take it out of the list.
      updateDoc(roomRef, {
        status: "ended",
        endedAt: serverTimestamp(),
        pk: deleteField(),
        pkInvite: deleteField(),
        kicked: deleteField(),
        mutedUsers: deleteField(),
        mods: deleteField(),
        roomGifters: deleteField(),
        likes: deleteField(),
        newFollowers: deleteField(),
        pinned: deleteField(),
        chatLocked: deleteField(),
        guestReq: deleteField(),
      }).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, isHost]);

  // ---------- chat listener (last 50, subcollection) + join banner ----------
  useEffect(() => {
    if (!db || !roomId) return;

    // Viewer: sirf jab se room me aaya uske BAAD ke messages dikhein (purani chat nahi).
    // Host / moderator-host ko poori chat dikhti hai.
    const chatSince = isHost ? 0 : Date.now();
    const chatsQuery = isHost
      ? query(collection(db, "rooms", roomId, "chats"), orderBy("createdAt", "desc"), limit(50))
      : query(
          collection(db, "rooms", roomId, "chats"),
          where("createdAt", ">=", chatSince),
          orderBy("createdAt", "desc"),
          limit(50)
        );

    chatsReadyRef.current = false;

    // Coalesce bursts: max 1 re-render / 300ms (first one is instant)
    let chatPending: any[] | null = null;
    let chatCacheLocal = new Map<string, any>();
    let chatLastFlush = 0;
    let chatTimer: any = null;
    const CHAT_BATCH_MS = 250; // SMOOTH: busy chat me 250ms ke messages ek render me (apna turant)
    const flushChats = () => {
      if (chatTimer) clearTimeout(chatTimer);
      chatTimer = null;
      chatLastFlush = Date.now();
      if (chatPending) setChatMessages(chatPending);
    };

    const unsubChats = onSnapshot(
      chatsQuery,
      (snap) => {
        // NAYI join line: chat me dikhane se pehle upar pill ka time (3.5s) de do
        if (chatsReadyRef.current) {
          snap.docChanges().forEach((ch) => {
            if (ch.type === "added" && (ch.doc.data() as any)?.type === "join") markJoinPending(ch.doc.id);
          });
        }
        // PERF: sirf badle / naye messages ke naye objects; baaki purane object reuse
        // (taaki memo(ChatItem) baaki rows ko dobara render na kare)
        const changedIds = new Set<string>();
        snap.docChanges().forEach((ch) => {
          if (ch.type !== "removed") changedIds.add(ch.doc.id);
        });
        const nextCache = new Map<string, any>();
        const msgs = snap.docs
          .map((d) => {
            const prev = chatCacheLocal.get(d.id);
            const obj = prev && !changedIds.has(d.id) ? prev : { id: d.id, ...d.data() };
            nextCache.set(d.id, obj);
            return obj;
          })
          .reverse();
        chatCacheLocal = nextCache;
        chatPending = msgs;
        const sinceFlush = Date.now() - chatLastFlush;
        // SPEED: apna bheja hua / delete kiya hua comment turant dikhe (300ms wait nahi)
        const instant = snap.docChanges().some((ch) => ch.type === "removed" || ch.doc.metadata.hasPendingWrites);
        if (chatLastFlush === 0 || sinceFlush >= CHAT_BATCH_MS || instant) flushChats();
        else if (!chatTimer) chatTimer = setTimeout(flushChats, CHAT_BATCH_MS - sinceFlush);

        // Skip the banner for the initial history load — only NEW joins.
        if (chatsReadyRef.current) {
          snap.docChanges().forEach((ch) => {
            if (ch.type !== "added") return;
            const d: any = ch.doc.data();
            if (d?.type === "join" && Date.now() - (d.createdAt || 0) < 120000) {
              showJoinOnce(d);
            }
          });
        }
        chatsReadyRef.current = true;
      },
      (e) => __DEV__ && console.log("Chat listener error:", e)
    );

    return () => {
      unsubChats();
      if (chatTimer) clearTimeout(chatTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, isHost]);

  // socket ya Firestore — jo pehle aaye; ek user ki entry 60s me ek hi baar
  const showJoinOnce = (data: any) => {
    if (!data?.senderId || joinOnceRef.current.hit(data.senderId)) return;
    showJoinBanner(data);
  };
  // apni entry socket se bhejo (socket abhi juda na ho to judte hi; 15s se purani ho to chhod do)
  function flushJoinFx() {
    const j = pendingJoinFxRef.current;
    if (!j) return;
    if (Date.now() - (j.createdAt || 0) > 15000) {
      pendingJoinFxRef.current = null;
      return;
    }
    if (liveSocketRef.current?.sendFx?.("join", j)) pendingJoinFxRef.current = null;
  }

  const showJoinBanner = (data: any) => {
    if (data?.senderId && blockedRef.current.has(data.senderId)) return;
    // DP/NAAM FIX: entry me "User" / default DP aaye to pehle asli naam/DP lao (cache me ho to turant)
    if (data?.senderId && isPlaceholder(data.senderName || data.username, data.userImg, STABLE_AVATAR)) {
      const fixed = fixJoinLine(data, STABLE_AVATAR);
      if (fixed === data) {
        getUserMini(data.senderId).then((m) => {
          setJoinBanner({ ...cleanVerified(mergeLine(data, m, STABLE_AVATAR)), _k: Date.now() + Math.random() });
        });
        return;
      }
      data = fixed;
    }
    // _k: har naye join par JoinEntry animation restart (LiveRoom jaisa)
    setJoinBanner({ ...cleanVerified(data), _k: Date.now() + Math.random() });
  };
  const handleJoinDone = useCallback(() => setJoinBanner(null), []);

  // VIEWERS TURANT: server se upar ke viewers (Firestore listener ka pehla jawab aane tak)
  useEffect(() => {
    if (!roomId) return undefined;
    let alive = true;
    apiLiveTopViewers(roomId).then((r: any) => {
      if (!alive || !r || !Array.isArray(r.aud) || !r.aud.length) return;
      const seed: any = {};
      r.aud.forEach((a: any) => { if (a && a.uid) seed[a.uid] = a; });
      setAudienceMap((prev: any) => (prev && Object.keys(prev).length ? prev : seed));
    }).catch(() => {});
    return () => { alive = false; };
  }, [roomId]);

  // ---------- audience listener (presence) ----------
  useEffect(() => {
    if (!db || !roomId) return;

    const audienceQuery = query(
      collection(db, "rooms", roomId, "audience"),
      orderBy("joinedAt", "desc"),
      // COST FIX: har viewer join par 200 reads lagte the (aur har join/leave sabko). Viewer ko 50 kaafi;
      // sahi count socket / room.viewerCount se aata hai. Host ko poori (200) list.
      limit(isHost ? 200 : 50)
    );

    // First load is instant, then updates are coalesced (max 1 render / 600ms).
    let firstLoad = true;
    let latestMap: any = {};
    let flushTimer: any = null;

    const unsubAudience = onSnapshot(
      audienceQuery,
      (snap) => {
        // PERF: badle hue users ke hi naye objects; baaki reuse
        const changedAud = new Set<string>();
        snap.docChanges().forEach((ch) => {
          if (ch.type !== "removed") changedAud.add(ch.doc.id);
        });
        const map: any = {};
        snap.forEach((d) => {
          const prev = latestMap[d.id];
          map[d.id] = prev && !changedAud.has(d.id) ? prev : { uid: d.id, ...d.data() };
        });
        latestMap = map;

        if (firstLoad) {
          firstLoad = false;
          setAudienceMap(map);
          return;
        }
        if (!flushTimer) {
          flushTimer = setTimeout(() => {
            flushTimer = null;
            setAudienceMap(latestMap);
          }, 600);
        }
      },
      (e) => __DEV__ && console.log("Audience listener error:", e)
    );

    return () => {
      unsubAudience();
      if (flushTimer) clearTimeout(flushTimer);
    };
  }, [roomId, isHost]);

  // ---------- host: publish viewer count (PK list shows it) ----------
  useEffect(() => {
    if (!db || !roomId || !isHost) return;
    const t = setTimeout(() => {
      // socket chal raha ho to server 15s me ek baar likhta hai (har badlav par nahi => reads bachte hain)
      if (liveSocketRef.current?.isConnected?.()) return;
      updateDoc(doc(db, "rooms", roomId), { viewerCount }).catch(() => {});
    }, 15000); // COST FIX: 4s -> 15s (har write sabhi viewers ka read hota hai)
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerCount, roomId, isHost]);

  // socket reconnect par presence dobara likhne ke liye (EK ID = EK LIVE)
  const presencePayloadRef = useRef<any>(null);
  const movedAwayRef = useRef(false);

  // ---------- JOIN SYSTEM (viewer) ----------
  // Presence doc + "X joined" chat line the first time this user shows up.
  useEffect(() => {
    if (!db || !roomId || !currentUid || !profileReady || isHost) return;
    if (ghost === null || ghost) return; // GHOST: na audience doc, na "joined" msg

    const audRef = doc(db, "rooms", roomId, "audience", currentUid);

    (async () => {
      try {
        // USERNAME GATE: username ke bina viewer entry nahi
        // FAST: username check + audience check saath-saath (pehle ek ke baad ek)
        const [okName, existing] = await Promise.all([checkUsername(), getDoc(audRef)]);
        if (!okName) {
          Alert.alert("Username required", "Set your username in Edit Profile before joining a live.");
          try { (router as any).canGoBack?.() ? router.back() : router.replace("/"); } catch (_) {}
          return;
        }
        const isFirstJoin = !existing.exists();

        const payload = {
          uid: currentUid,
          name: currentRealName,
          username: currentName,
          img: currentAvatar || STABLE_AVATAR,
          level: myLevel,
          verified: myVerified,
          verifiedColor: normTickColor(myVerifiedColor),
          joinedAt: Date.now(),
          online: true,
        };
        presencePayloadRef.current = payload;
        const jobs: Promise<any>[] = [setDoc(audRef, payload)];

        if (isFirstJoin) {
          const joinLine = {
            type: "join",
            senderId: currentUid,
            senderName: currentRealName,
            username: currentName,
            userImg: currentAvatar || STABLE_AVATAR,
            verified: myVerified,
            verifiedColor: normTickColor(myVerifiedColor),
            level: myLevel,
            createdAt: Date.now(),
          };
          // ENTRY TURANT: socket se sabko abhi (Firestore line saath me, wo baad me aaye to dobara nahi dikhegi)
          pendingJoinFxRef.current = joinLine;
          flushJoinFx();
          showJoinOnce(joinLine); // apni entry apne phone par bhi turant
          jobs.push(addDoc(collection(db, "rooms", roomId, "chats"), joinLine));
        }
        await Promise.all(jobs);
      } catch (e) {
        __DEV__ && console.log("JOIN ERROR:", e);
      }
    })();

    // Leaving the screen = presence doc removed (viewer count drops).
    return () => {
      presencePayloadRef.current = null;
      if (handedOffRef.current) return; // chhote box me live chal raha hai -> audience me naam rehne do
      deleteDoc(audRef).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, currentUid, profileReady, isHost, ghost]);

  // ---------- remote gift (liveGift) → combo banner + animation (LiveRoom jaisa) ----------
  const handleRemoteGift = (gift: any) => {
    if (!gift) return;

    const giftKey = `${gift.senderId}_${gift.timestamp}`;

    // Already handled (or it's the gift that existed before we joined).
    if (giftKey === lastSeenGiftKeyRef.current) return;
    // socket se pehle aa chuka (ya purana echo) -> dobara nahi
    if (seenGiftsRef.current.seen(giftKey)) return;
    lastSeenGiftKeyRef.current = giftKey;

    // My own gift is already on screen (instant local display in the send handler).
    if (gift.senderId === currentUid) return;
    if (blockedRef.current.has(gift.senderId)) return; // BLOCK

    lastGiftRef.current = { senderId: gift.senderId, giftId: gift.giftId, time: Date.now() };

    if (giftLayerRef.current) {
      giftLayerRef.current.showCombo(
        {
          senderName: gift.senderName,
          senderImg: gift.senderImg,
          senderId: gift.senderId,
          level: gift.senderLevel,
          receiverName: gift.receiverName,
          receiverId: gift.receiverId,
          giftId: gift.giftId,
          giftName: gift.giftName,
          count: gift.comboCount || 1,
        },
        onComboEnd
      );
    }

    const giftData = gifts.find((g: any) => String(g.id) === String(gift.giftId));
    if (!giftData || !giftData.animation) return;

    if (giftLayerRef.current) {
      giftLayerRef.current.playDeferred(giftData.animation, giftData.duration, 1600, {
        senderName: gift.senderName,
        senderImg: gift.senderImg,
        receiverName: gift.receiverName,
        giftName: gift.giftName || giftData.name,
      });
    }
  };
  remoteGiftHandlerRef.current = handleRemoteGift;

  // PK: score kis taraf (meri side / opponent) — sirf active PK me
  const pkSideFor = (toHostId: string, pkId?: string) => {
    const cur = roomDataRef.current?.pk;
    if (!cur || cur.status !== "active" || !cur.pkId) return null;
    if (pkId && pkId !== cur.pkId) return null;
    if (toHostId && toHostId === roomDataRef.current?.hostId) return "my";
    if (toHostId && toHostId === cur.opponentHostId) return "opp";
    return null;
  };
  // SMOOTH: har gift par poori screen render nahi — 150ms ke gifts ek saath jodo
  const addPkBoost = (side: any, amt: number) => {
    if (!side || !pkIdRef.current || !amt) return;
    pkAccRef.current[side] += amt;
    if (pkAccTimerRef.current) return;
    pkAccTimerRef.current = setTimeout(() => {
      pkAccTimerRef.current = null;
      const acc = pkAccRef.current;
      pkAccRef.current = { my: 0, opp: 0 };
      const pkId = pkIdRef.current;
      if (!pkId || (!acc.my && !acc.opp)) return;
      const rm = rawMyRef.current;
      const ro = rawOppRef.current;
      setPkBoost((p: any) => {
        const n = p.pkId === pkId ? { ...p } : { pkId, my: 0, opp: 0, baseMy: rm, baseOpp: ro };
        if (acc.my) {
          if (n.baseMy !== rm) { n.my = 0; n.baseMy = rm; }
          n.my = Math.max(0, n.my + acc.my);
        }
        if (acc.opp) {
          if (n.baseOpp !== ro) { n.opp = 0; n.baseOpp = ro; }
          n.opp = Math.max(0, n.opp + acc.opp);
        }
        return n;
      });
    }, 150);
  };

  // SOCKET FX: gift / entry jo baaki phones ne bheja (turant). Firestore wala raasta backup hai.
  fxHandlerRef.current = (m: any) => {
    if (!m || !m.d || !m.from) return;
    const d = { ...m.d, senderId: m.from };
    if (m.kind === "gift") {
      if (d.pk && d.pk.toHostId) addPkBoost(pkSideFor(d.pk.toHostId, d.pk.pkId), Number(d.pk.amount) || 0);
      if (m.roomId === roomId) remoteGiftHandlerRef.current?.(d);
    } else if (m.kind === "join" && m.roomId === roomId) {
      showJoinOnce(d);
    }
  };
  // fallback (agar snapshot se miss ho gaya to yahan se; same key dobara nahi chalegi)
  useEffect(() => {
    remoteGiftHandlerRef.current?.(roomData?.liveGift);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomData?.liveGift?.timestamp]);

  // gift sheet: band hone ke baad sheet neeche reset (agli baar flash nahi hoga)
  useEffect(() => {
    if (!giftModalVisible) giftModalAnim.setValue(420);
  }, [giftModalVisible]);
  const closeGiftModal = useCallback(() => {
    Animated.timing(giftModalAnim, { toValue: 420, duration: 170, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() =>
      setGiftModalVisible(false)
    );
  }, []);

  // gift sheet slide-up
  useEffect(() => {
    if (giftModalVisible) {
      giftModalAnim.setValue(420);
      setGiftPageIdx(0);
      setGiftSelId((prev: any) => prev ?? (gifts[0] ? gifts[0].id : null));
      setGiftQty(1);
      Animated.spring(giftModalAnim, { toValue: 0, damping: 24, stiffness: 300, mass: 0.7, overshootClamping: true, useNativeDriver: true }).start();
    }
  }, [giftModalVisible]);

  // ---------- keyboard offset for the bottom bar ----------
  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      (e) => setKeyboardHeight(e.endCoordinates.height)
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => {
        setKeyboardHeight(0);
        setChatOpen(false);
        setEmojiOpen(false);
        setReplyTo(null);
      }
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  // ---------- SCREEN-ON FIX ----------
  // Pehle yahan keep-awake tha hi nahi -> phone ka screen timeout (~10-30s)
  // live ke beech screen band kar deta tha. Ab screen khuli rehti hai,
  // har 15s me dobara activate (Android me pehli call fail ho sakti hai).
  const keepAwakeOn = useCallback(() => {
    activateKeepAwakeAsync("video-live").catch(() => {
      setTimeout(() => {
        activateKeepAwakeAsync("video-live").catch(() => {});
      }, 1500);
    });
  }, []);
  useFocusEffect(
    useCallback(() => {
      keepAwakeOn();
      const t = registerTick("keepAwake", 15000, keepAwakeOn);
      return () => {
        t();
        try {
          deactivateKeepAwake("video-live");
        } catch (_) {}
      };
    }, [keepAwakeOn])
  );
  useEffect(() => {
    keepAwakeOn();
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") keepAwakeOn();
    });
    return () => {
      sub.remove();
      try {
        deactivateKeepAwake("video-live");
      } catch (_) {}
    };
  }, [keepAwakeOn]);

  // SMOOTH: chat list ab inverted hai (newest neeche, khud bottom se start) ->
  // har message par scrollToEnd ki zarurat nahi, scroll jerk khatam.
  const [chatH, setChatH] = useState(0);
  const chatListData = React.useMemo(() => chatMessages.slice().reverse(), [chatMessages]);
  const chatListStyle = React.useMemo(
    () => [
      styles.chatArea,
      { bottom: 96 + keyboardHeight },
      !showPk && guestList.length > 0 ? { right: GUEST_TILE_W + 16 } : null,
      showPk
        ? {
            maxHeight: Math.max(
              120,
              height -
                (Math.round(Math.max(Math.max(insets.top, 24) + 74, height * 0.128)) + PK_BAR_H + pkPanelHFixed + 38) -
                (96 + keyboardHeight)
            ),
          }
        : null,
    ],
    [keyboardHeight, showPk, guestList.length, insets.top]
  );

  // ============================================================
  // PK
  // ============================================================

  // opponent room listener (score + "did they leave")
  const oppRoomId = showPk ? pk?.opponentRoomId || null : null;
  useEffect(() => {
    setOppLoaded(false);
    lastOppSigRef.current = "";
    if (!db || !oppRoomId) {
      setOppRoom(null);
      return;
    }
    // TURANT PK: opponent ka score / gifters server se turant (listener ka server jawab baad me aata hai).
    // oppLoaded nahi lagate (wo "opponent chala gaya" wali jaanch ke liye sirf listener se).
    let oppAlive = true;
    prefetchLiveRoom(oppRoomId).then((r: any) => {
      if (!oppAlive || lastOppSigRef.current || !r || !r.exists || !r.room) return;
      setOppRoom({ status: r.room.status, pk: r.room.pk || null });
    }).catch(() => {});
    let oppCore = "";
    let oppPendingOd: any = null;
    let oppTimer: any = null;
    const unsub = onSnapshot(
      doc(db, "rooms", oppRoomId),
      { includeMetadataChanges: true },
      (s) => {
        // A snapshot served from the local cache can be OLD (opponent room
        // without the new pk yet). Using it made the PK end instantly.
        if (s.metadata.fromCache) return;
        const full: any = s.exists() ? s.data() : null;
        // SMOOTH FIX: opponent room me likes / viewerCount / seatStars / roomGifters / liveGift / chat
        // fields bahut baar badalte hain, par PK screen ko sirf status + pk (score, pkId, face, gifters)
        // chahiye. Pehle har badlav par poori screen re-render hoti thi -> PK me lag. Ab sirf kaam ke fields.
        const od: any = full ? { status: full.status, pk: full.pk || null } : null;
        let osig = "null";
        try {
          if (od) osig = JSON.stringify(od);
        } catch (_) {}
        if (osig !== lastOppSigRef.current) {
          lastOppSigRef.current = osig;
          // SMOOTH PK: sirf score/face badla to 300ms me ek hi baar render; status/pkId badle to turant
          let core = "null";
          try {
            if (od) core = JSON.stringify({ status: od.status, pk: od.pk ? { ...od.pk, score: 0, face: null } : null });
          } catch (_) {}
          if (core !== oppCore) {
            oppCore = core;
            oppPendingOd = null;
            if (oppTimer) { clearTimeout(oppTimer); oppTimer = null; }
            setOppRoom(od);
          } else {
            oppPendingOd = od;
            if (!oppTimer) {
              oppTimer = setTimeout(() => {
                oppTimer = null;
                if (oppPendingOd) { const d = oppPendingOd; oppPendingOd = null; setOppRoom(d); }
              }, 300);
            }
          }
        }
        setOppLoaded(true);
      }
    );
    return () => {
      oppAlive = false;
      unsub();
      if (oppTimer) clearTimeout(oppTimer);
    };
  }, [oppRoomId]);

  // End PK. Natural end → each host writes only its OWN room.
  // Early end (button) → also flips the opponent's room.
  // One host (the one whose room id sorts first) is the "authority" at the
  // natural end: it writes the SAME result + scores into BOTH rooms, so both
  // sides always show the same winner. The other host only steps in as a
  // fallback (force) if the authority never wrote (e.g. it left).
  const endPk = async (early = false, force = false) => {
    const cur = roomDataRef.current?.pk;
    if (!db || !roomId || !cur || cur.status !== "active") return;
    const isAuthority = !cur.opponentRoomId || roomId < cur.opponentRoomId;
    if (!early && !force && !isAuthority) return;
    if (pkEndingRef.current === cur.pkId) return;
    pkEndingRef.current = cur.pkId;

    const my = myScoreRef.current;
    const opp = oppScoreRef.current;
    const res = my > opp ? "win" : my < opp ? "lose" : "draw";
    const inv = res === "win" ? "lose" : res === "lose" ? "win" : "draw";
    const at = Date.now();

    try {
      await updateDoc(doc(db, "rooms", roomId), {
        "pk.status": "ended",
        "pk.result": res,
        "pk.finalMy": my,
        "pk.finalOpp": opp,
        "pk.endedAt": at,
      });
      if (cur.opponentRoomId && (early || isAuthority)) {
        updateDoc(doc(db, "rooms", cur.opponentRoomId), {
          "pk.status": "ended",
          "pk.result": inv,
          "pk.finalMy": opp,
          "pk.finalOpp": my,
          "pk.endedAt": at,
        }).catch(() => {});
      }
    } catch (e) {
      pkEndingRef.current = null;
      __DEV__ && console.log("PK END ERROR:", e);
    }
  };

  // countdown (host also triggers the end when it hits 0)
  useEffect(() => {
    if (!pkActive || !pk?.endAt) return;
    const tick = () => {
      // the visible countdown lives in <PkTimerPill/>; this only decides the end
      const left = Math.max(0, Math.ceil((pk.endAt - Date.now()) / 1000));
      if (left <= 0 && isHost) {
        endPk(false); // only the authority host actually writes
        // the other host waits a moment, then ends it itself if nothing came
        if (!pkFallbackTimerRef.current) {
          pkFallbackTimerRef.current = setTimeout(() => endPk(false, true), 3500);
        }
      }
    };
    tick();
    const i = setInterval(tick, 500);
    return () => {
      clearInterval(i);
      if (pkFallbackTimerRef.current) {
        clearTimeout(pkFallbackTimerRef.current);
        pkFallbackTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pkActive, pk?.endAt, pk?.pkId]);

  // opponent left / ended their live → end PK
  useEffect(() => {
    if (!isHost || !pkActive || !oppLoaded) return;
    const gone =
      !oppRoom ||
      oppRoom.status === "ended" ||
      !oppRoom.pk ||
      oppRoom.pk.pkId !== pk?.pkId;
    if (!gone) return;
    // Don't end on a single glitchy snapshot: the opponent must stay "gone"
    // for a few seconds, and never during the first seconds after PK start.
    const sinceStart = Date.now() - (pk?.startAt || 0);
    const wait = Math.max(4000, 10000 - sinceStart);
    const t = setTimeout(() => endPk(false, true), wait);
    return () => clearTimeout(t); // state changed back to normal → cancel
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oppRoom, oppLoaded, pkActive, pk?.pkId]);

  // PK result = LOSE → this host sends his tracked face position (~4x/sec) so everybody's
  // tears / moustache / black face stick to the real face.
  useEffect(() => {
    if (!isHost || !pkEnded || pk?.result !== "lose" || !db || !roomId) return;
    let last: any = null;
    const i = setInterval(() => {
      const f = faceRectRef.current;
      if (!f || Date.now() - f.at > 1500) return; // no fresh face → panel keeps last spot
      if (
        last &&
        Math.abs(f.cx - last.cx) < 0.008 &&
        Math.abs(f.cy - last.cy) < 0.008 &&
        Math.abs(f.w - last.w) < 0.01
      )
        return;
      last = f;
      updateDoc(doc(db, "rooms", roomId), {
        "pk.face": { cx: f.cx, cy: f.cy, w: f.w, h: f.h, ar: f.ar },
      }).catch(() => {});
    }, 250);
    return () => clearInterval(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, pkEnded, pk?.result, pk?.pkId]);

  // after the result was shown for 8s → clear PK from the room
  useEffect(() => {
    if (!isHost || !pkEnded || !db || !roomId) return;
    const t = setTimeout(() => {
      updateDoc(doc(db, "rooms", roomId), { pk: deleteField() }).catch(() => {});
    }, PK_RESULT_SHOW_MS);
    return () => clearTimeout(t);
  }, [isHost, pkEnded, pk?.pkId]);

  // PK khatam hone ke baad 5 sec ke liye "Start PK" button (sirf host ko)
  const [showStartPk, setShowStartPk] = useState(false);
  useEffect(() => {
    if (!isHost || !pkEnded) {
      setShowStartPk(false);
      return;
    }
    const left = 5000 - (Date.now() - Number(pk?.endedAt || Date.now()));
    if (left <= 0) {
      setShowStartPk(false);
      return;
    }
    setShowStartPk(true);
    const t = setTimeout(() => setShowStartPk(false), left);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, pkEnded, pk?.pkId, pk?.endedAt]);

  // score bar slides smoothly instead of jumping on every gift
  useEffect(() => {
    Animated.timing(pkBarAnim, { toValue: myPct, duration: 350, useNativeDriver: true }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myPct]);

  useEffect(() => {
    setOppMuted(false);
  }, [pk?.pkId]);

  // Fetch the opponent-channel token BEFORE the PK starts, so the right panel gets video at once
  // (before: token was fetched only after "accept" -> long dark "Connecting..." panel).
  const prefetchOppToken = (channel?: string | null) => {
    if (!channel || !agoraEngineRef.current) return;
    if (oppTokenRef.current?.channel === channel) return;
    const wantedUid = (myAgoraUidRef.current || 1) + PK_UID_OFFSET;
    oppTokenRef.current = { channel, promise: fetchAgoraToken(channel, wantedUid) };
  };

  // incoming invite → wake the token server while the host is deciding
  useEffect(() => {
    if (showInvite) {
      warmUpBackend();
      prefetchOppToken(pkInvite?.fromRoomId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showInvite]);

  // inviter (and the inviter's viewers): PK is "invited" -> prefetch the opponent token now
  useEffect(() => {
    if (agoraReady && pkInvited && pk?.opponentRoomId) prefetchOppToken(pk.opponentRoomId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agoraReady, pkInvited, pk?.opponentRoomId]);

  // inviter: cancel automatically if nobody answers
  useEffect(() => {
    if (!isHost || !pkInvited) return;
    const t = setTimeout(() => cancelPkInvite(), matching ? 15000 : PK_INVITE_TTL);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, pkInvited, pk?.pkId]);

  // receiver: hide the invite popup after its TTL
  useEffect(() => {
    if (!isHost || !pkInvite) return;
    const left = Math.max(0, PK_INVITE_TTL - (Date.now() - (pkInvite.at || 0)));
    const t = setTimeout(() => setInviteHiddenId(pkInvite.pkId), left);
    return () => clearTimeout(t);
  }, [isHost, pkInvite?.pkId]);

  // rooms snapshot -> PK candidate list (online = free, busy = "In PK" / "Voice room")
  const buildPkCandidates = (snap: any) => {
    const now = Date.now();
    const list: any[] = [];
    snap.forEach((d) => {
      if (d.id === roomId) return;
      const x: any = d.data();
      if (!x?.hostId || x.hostId === currentUid) return;
      if (blockedRef.current.has(x.hostId)) return; // BLOCK: PK list me blocked host nahi
      // server list (number ms) aur Firestore (Timestamp) dono
      if (x.status != null && x.status !== "active") return;
      const hbRaw = x.lastHeartbeat;
      const hb = typeof hbRaw === "number" ? hbRaw : hbRaw?.toMillis?.() || 0;
      // FIX: host heartbeat ab 60s par likhta hai (HEARTBEAT_INTERVAL), to 45s ka filter har minute me
      // ~15s ke liye live host ko list se gayab kar deta tha. 2.5 x heartbeat = 150s.
      if (!hb || now - hb > 150000) return; // not really live anymore
      // voice rooms can't PK / already in a PK or has a pending invite
      const isVoice = !!x.seatsData && Object.keys(x.seatsData).length > 0;
      const busy = isVoice ? "Voice room" : x.pk || x.pkInvite || x.pkBusy ? "In PK" : "";
      list.push({
        busy,
        id: d.id,
        hostId: x.hostId,
        name: x.hostName || "Host",
        img: x.hostImg || STABLE_AVATAR,
        title: x.title || x.roomName || "",
        viewers: Number(x.viewerCount || 0),
        stars: Number(x.seatStars?.[x.hostId] || 0),
      });
    });
    return list;
  };

  // active hosts I could battle (used by the PK sheet and Random Match)
  // SPEED/READS: ye saare active rooms padhta hai. 4 sec ke andar dobara bulaya to wahi list (force=true par taaza).
  const pkCandCacheRef = useRef<{ at: number; list: any[] } | null>(null);
  const fetchPkCandidates = async (includeBusy = false, force = false) => {
    if (!db) return [];
    const cached = pkCandCacheRef.current;
    // READS SAVER: random match har 3s poochta hai; list 10s tak same rakho (pehle 4s)
    if (!force && cached && Date.now() - cached.at < 10000) {
      return includeBusy ? cached.list : cached.list.filter((c: any) => !c.busy);
    }
    // BUDGET: pehle har baar SAARE active rooms Firestore se padhte the (random match me har 10s).
    // Ab server ki cached live list (/live/list, 0 Firestore read). Server purana ho (pkBusy field
    // nahi) ya fail ho to pehle jaisa Firestore. Invite bhejne se pehle getDoc se taaza check hota hi hai.
    let list: any[] | null = null;
    const srv: any[] | null = await getServerRoomsOnly(force ? 0 : 20000);
    if (srv && srv.every((r: any) => r && typeof r.pkBusy === "boolean")) {
      list = buildPkCandidates({ forEach: (fn: any) => srv.forEach((r: any) => fn({ id: r.id, data: () => r })) });
    }
    if (!list) {
      const snap = await getDocs(query(collection(db, "rooms"), where("status", "==", "active")));
      list = buildPkCandidates(snap);
    }
    pkCandCacheRef.current = { at: Date.now(), list };
    return includeBusy ? list : list.filter((c: any) => !c.busy);
  };

  const loadFollowing = async () => {
    if (!db || !currentUid) return;
    try {
      const fs = await getDocs(query(collection(db, "users", currentUid, "following"), limit(300)));
      const set = new Set<string>();
      fs.forEach((d) => set.add(d.id));
      setFollowingIds(set);
    } catch (e) {
      __DEV__ && console.log("FOLLOWING LOAD ERROR:", e);
    }
  };

  // my friends for the PK sheet (profiles cached for the session)
  // friendIdSet holds EVERY friend uid, so a friend who is live is always shown
  // (live rows come from the rooms query, they don't need a profile read).
  const friendsLoadedAtRef = useRef(0);
  const loadFriends = async (force = false) => {
    if (!db || !currentUid) return;
    // SPEED/COST: friends list 5 min tak cache (sheet baar baar kholne par dobara reads nahi)
    if (!force && friendsLoadedAtRef.current && Date.now() - friendsLoadedAtRef.current < 300000) return;
    try {
      const needFollowers = PK_FRIEND_MODE === "mutual" || PK_FRIEND_MODE === "either";
      // SPEED: following + followers ek saath (pehle ek ke baad ek)
      const [fSnap, rSnap] = await Promise.all([
        getDocs(query(collection(db, "users", currentUid, "following"), limit(300))),
        needFollowers ? getDocs(query(collection(db, "users", currentUid, "followers"), limit(300))) : Promise.resolve(null as any),
      ]);
      const following = new Set<string>();
      fSnap.forEach((d: any) => following.add(d.id));
      setFollowingIds(following);

      let ids: string[] = Array.from(following);
      if (rSnap) {
        const followers = new Set<string>();
        rSnap.forEach((d: any) => followers.add(d.id));
        ids =
          PK_FRIEND_MODE === "mutual"
            ? ids.filter((id) => followers.has(id))
            : Array.from(new Set<string>([...ids, ...Array.from(followers)]));
      }
      ids = ids.filter((id) => id !== currentUid && !blockedRef.current.has(id));
      setFriendIdSet(new Set(ids));
      friendsLoadedAtRef.current = Date.now();

      const top = ids.slice(0, PK_FRIEND_LIMIT);
      // SPEED: jinke profile pehle se cache me hain wo turant dikhao, baaki baad me
      const cachedNow = top.filter((uid) => friendProfilesRef.current[uid]).map((uid) => friendProfilesRef.current[uid]);
      if (cachedNow.length) setFriendsList(cachedNow);

      const missing = top.filter((uid) => !friendProfilesRef.current[uid]);
      if (missing.length) {
        await Promise.all(
          missing.map(async (uid) => {
            let prof: any = { uid, name: "User", img: STABLE_AVATAR };
            try {
              const sn = await getDoc(doc(db, "users", uid));
              if (sn.exists()) {
                const u: any = sn.data();
                prof = { uid, name: u.username || u.name || "User", img: u.profileImg || u.photoURL || STABLE_AVATAR };
              }
            } catch (e) {}
            friendProfilesRef.current[uid] = prof;
          })
        );
      }
      setFriendsList(top.map((uid) => friendProfilesRef.current[uid]).filter(Boolean));
    } catch (e) {
      friendsLoadedAtRef.current = 0;
      __DEV__ && console.log("FRIENDS LOAD ERROR:", e);
    }
  };

  const openPkList = () => {
    if (!db) return;
    // SPEED: sheet TURANT khulti hai; list cache se foran dikhti hai, fresh data live listener se aata hai
    setPkListVisible(true);
    const cached = pkCandCacheRef.current;
    if (cached?.list?.length) {
      setPkCandidates(cached.list);
      setPkLoading(false);
    } else {
      setPkLoading(true);
    }
    loadFriends();
    warmUpBackend(); // wake the token server now so the opponent video loads fast
  };

  // Room pehle smooth khule (camera + live start) — uske BAAD hi friends + live list chupke se load hoti hai,
  // taaki PK icon dabate hi sab data turant dikhe. Room khulte waqt koi extra kaam nahi.
  useEffect(() => {
    if (!isHost || !db || !roomId || !currentUid || !agoraReady || !localReady) return;
    let stop = false;
    let t2: any = null;
    const t1 = setTimeout(() => {
      runAfterInteractions(() => {
        if (stop) return;
        loadFriends();
        // list alag se thodi der baad, dono ek saath na chalein (jank nahi)
        t2 = setTimeout(() => {
          if (!stop) fetchPkCandidates(true, false).catch(() => {});
        }, 1500);
      });
    }, 5000);
    return () => {
      stop = true;
      clearTimeout(t1);
      if (t2) clearTimeout(t2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, roomId, currentUid, agoraReady, localReady]);

  // PK sheet open → list cache se turant; cache 20s se purani ho to ek baar refresh, phir har 30s.
  // COST FIX: live listener har room ka har badlav (likes/gifts/heartbeat) padhta tha = bahut reads.
  // Polling sasta hai; invite bhejte waqt wo host ek baar aur check hota hai (sendPkInvite), isliye galat invite nahi jata.
  useEffect(() => {
    if (!pkListVisible || !isHost || !db) return;
    let stop = false;
    let lastSig = "";
    const refresh = async () => {
      if (AppState.currentState !== "active") return;
      try {
        const l = await fetchPkCandidates(true, true);
        if (stop) return;
        const sig = l.map((c: any) => `${c.id}:${c.busy}:${c.viewers}`).join("|");
        if (sig !== lastSig) {
          lastSig = sig;
          setPkCandidates(l);
        }
      } catch (e) {}
      if (!stop) setPkLoading(false);
    };
    const cached = pkCandCacheRef.current;
    if (!cached || Date.now() - cached.at > 20000) refresh();
    else setPkLoading(false);
    const i = setInterval(refresh, 30000);
    return () => {
      stop = true;
      clearInterval(i);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pkListVisible, isHost]);

  // ----- Random Match: keeps picking a random live host and inviting until someone accepts -----
  const startRandomMatch = () => {
    if (pkBusy) return;
    warmUpBackend();
    matchTriedRef.current = new Set();
    matchStartRef.current = Date.now();
    setPkListVisible(false);
    setMatchMini(false);
    setMatching(true);
  };

  const cancelMatching = () => {
    setMatching(false);
    setMatchMini(false);
    if (roomDataRef.current?.pk?.status === "invited") cancelPkInvite();
  };

  useEffect(() => {
    if (!matching || !isHost) return;
    if (pkActive) {
      setMatching(false);
      setMatchMini(false);
      return;
    }
    let stop = false;
    let busy = false;
    const tryMatch = async () => {
      if (stop || busy) return;
      if (Date.now() - matchStartRef.current > MATCH_TIMEOUT_SEC * 1000) {
        setMatching(false);
        setMatchMini(false);
        cancelPkInvite();
        showToast("No host available right now. Try again later.");
        return;
      }
      // an invite is pending / a battle is starting → just wait
      if (roomDataRef.current?.pk || roomDataRef.current?.pkInvite) return;
      busy = true;
      try {
        let list = (await fetchPkCandidates()).filter((c: any) => !matchTriedRef.current.has(c.id));
        if (stop) return;
        if (!list.length) {
          matchTriedRef.current = new Set(); // everyone tried → allow retries
          return;
        }
        const pick = list[Math.floor(Math.random() * list.length)];
        matchTriedRef.current.add(pick.id);
        await sendPkInvite(pick);
      } catch (e) {
        __DEV__ && console.log("MATCH ERROR:", e);
      } finally {
        busy = false;
      }
    };
    tryMatch();
    const i = setInterval(tryMatch, 3000);
    return () => {
      stop = true;
      clearInterval(i);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matching, pkActive]);

  const sendPkInvite = async (target: any) => {
    if (!db || !roomId || pkBusy) return;
    setPkBusy(true);
    const pkId = `${Date.now()}`;
    try {
      // Invite se pehle dekho ki wo host abhi free hai (kisi PK me ya taaza invite pending to nahi).
      // Pehle seedha likh dete the = chalte PK / dusre ka invite overwrite ho sakta tha.
      // Check fail ho (network) to purane tareeke se aage badho.
      try {
        const ts = await getDoc(doc(db, "rooms", target.id));
        const tdata: any = ts.exists() ? ts.data() : null;
        const inviteLive = !!tdata?.pkInvite && Date.now() - (tdata.pkInvite.at || 0) < PK_INVITE_TTL;
        if (!tdata || tdata.status !== "active" || tdata.pk || inviteLive) {
          pkCandCacheRef.current = null; // list purani ho gayi
          showToast("That host is busy right now.");
          setPkBusy(false);
          return;
        }
      } catch (_) {}
      // SPEED: dono rooms ek hi batch me (pehle 2 alag awaits -> invite der se pahunchta tha)
      const inviteBatch = writeBatch(db);
      inviteBatch.update(doc(db, "rooms", roomId), {
        pk: {
          pkId,
          status: "invited",
          opponentRoomId: target.id,
          opponentHostId: target.hostId,
          opponentName: target.name,
          opponentImg: target.img,
          duration: pkDuration,
          score: 0,
        },
      });
      inviteBatch.update(doc(db, "rooms", target.id), {
        pkInvite: {
          pkId,
          fromRoomId: roomId,
          fromHostId: hostId,
          fromName: hostName,
          fromImg: hostImg,
          duration: pkDuration,
          at: Date.now(),
        },
      });
      await inviteBatch.commit();
      setPkListVisible(false);
    } catch (e) {
      __DEV__ && console.log("PK INVITE ERROR:", e);
      Alert.alert("PK", "Could not send the invite. Try again.");
      updateDoc(doc(db, "rooms", roomId), { pk: deleteField() }).catch(() => {});
    }
    setPkBusy(false);
  };

  const cancelPkInvite = async () => {
    const cur = roomDataRef.current?.pk;
    if (!db || !roomId || !cur || cur.status !== "invited") return;
    try {
      await updateDoc(doc(db, "rooms", roomId), { pk: deleteField() });
      if (cur.opponentRoomId) {
        const s = await getDoc(doc(db, "rooms", cur.opponentRoomId));
        if (s.exists() && s.data()?.pkInvite?.pkId === cur.pkId) {
          await updateDoc(doc(db, "rooms", cur.opponentRoomId), { pkInvite: deleteField() });
        }
      }
    } catch (e) {
      __DEV__ && console.log("PK CANCEL ERROR:", e);
    }
  };

  const acceptPkInvite = async () => {
    const inv = roomDataRef.current?.pkInvite;
    if (!db || !roomId || !inv || pkBusy) return;
    setPkBusy(true);
    try {
      const inviterRef = doc(db, "rooms", inv.fromRoomId);
      const inviterSnap = await getDoc(inviterRef);
      if (!inviterSnap.exists() || inviterSnap.data()?.pk?.pkId !== inv.pkId) {
        await updateDoc(doc(db, "rooms", roomId), { pkInvite: deleteField() });
        Alert.alert("PK", "This invite is no longer available.");
        setPkBusy(false);
        return;
      }

      const startAt = Date.now();
      const dur = PK_DURATION_SEC; // hamesha 3 min (purane app ka 5 min invite bhi 3 min hi chalega)
      const endAt = startAt + dur * 1000;
      const batch = writeBatch(db);
      batch.update(doc(db, "rooms", roomId), {
        pk: {
          pkId: inv.pkId,
          status: "active",
          opponentRoomId: inv.fromRoomId,
          opponentHostId: inv.fromHostId,
          opponentName: inv.fromName,
          opponentImg: inv.fromImg,
          startAt,
          endAt,
          score: 0,
        },
        pkInvite: deleteField(),
      });
      batch.update(inviterRef, {
        pk: {
          pkId: inv.pkId,
          status: "active",
          opponentRoomId: roomId,
          opponentHostId: hostId,
          opponentName: hostName,
          opponentImg: hostImg,
          startAt,
          endAt,
          score: 0,
        },
      });
      await batch.commit();
    } catch (e) {
      __DEV__ && console.log("PK ACCEPT ERROR:", e);
      Alert.alert("PK", "Could not start the PK.");
    }
    setPkBusy(false);
  };

  const declinePkInvite = async () => {
    const inv = roomDataRef.current?.pkInvite;
    if (!db || !roomId || !inv) return;
    try {
      await updateDoc(doc(db, "rooms", roomId), { pkInvite: deleteField() });
      const s = await getDoc(doc(db, "rooms", inv.fromRoomId));
      if (s.exists() && s.data()?.pk?.pkId === inv.pkId) {
        await updateDoc(doc(db, "rooms", inv.fromRoomId), { pk: deleteField() });
      }
    } catch (e) {
      __DEV__ && console.log("PK DECLINE ERROR:", e);
    }
  };

  const onStartPkAgain = () => {
    setShowStartPk(false);
    // purana result turant hata do, phir naya PK ke liye friend list kholo
    if (db && roomId) updateDoc(doc(db, "rooms", roomId), { pk: deleteField() }).catch(() => {});
    openPkList();
  };

  const onPkButton = () => {
    if (pkActive) {
      Alert.alert("End PK?", "The battle will end now and the current score decides the winner.", [
        { text: "Cancel", style: "cancel" },
        { text: "End PK", style: "destructive", onPress: () => endPk(true) },
      ]);
    } else if (pkInvited) {
      cancelPkInvite();
    } else if (!pkEnded) {
      openPkList();
    }
  };

  // ---------- PK: peek into the opponent's Agora channel (host + viewers) ----------
  // Joins the opponent's channel as AUDIENCE (no publishing) so we can show
  // their video on the right half and hear them.
  useEffect(() => {
    const engine = agoraEngineRef.current;
    const oppChannel = showPk ? pk?.opponentRoomId : null;
    if (!agoraReady || !engine || !oppChannel) return;

    let cancelled = false;
    let joinedConn: any = null;

    (async () => {
      const wantedUid = (myAgoraUidRef.current || 1) + PK_UID_OFFSET;
      const pre = oppTokenRef.current;
      oppTokenRef.current = null;
      let t: any =
        pre && pre.channel === oppChannel
          ? await pre.promise
          : await fetchAgoraToken(oppChannel, wantedUid, () => cancelled);
      if (!cancelled && !t?.token) {
        // token server was slow / cold → one more try before joining
        await new Promise((r) => setTimeout(r, 1500));
        if (cancelled) return;
        t = await fetchAgoraToken(oppChannel, wantedUid, () => cancelled);
      }
      if (cancelled) return;
      const conn = { channelId: oppChannel, localUid: t.uid || wantedUid };
      try {
        engine.joinChannelEx(t.token || "", conn, {
          channelProfile: ChannelProfileType.ChannelProfileLiveBroadcasting,
          clientRoleType: ClientRoleType.ClientRoleAudience,
          autoSubscribeAudio: true,
          autoSubscribeVideo: true,
          publishCameraTrack: false,
          publishMicrophoneTrack: false,
          audienceLatencyLevel: 1, // SMOOTH: low-latency buffer (ultra-low me PK video atakti hai)
        } as any);
        joinedConn = conn;
        setPkConn(conn);
        if (soundMutedRef.current) {
          try {
            engine.muteAllRemoteAudioStreamsEx(true, conn);
          } catch (_) {}
        }
      } catch (e) {
        __DEV__ && console.log("PK JOIN OPPONENT CHANNEL ERROR:", e);
      }
    })();

    return () => {
      cancelled = true;
      setPkConn(null);
      setOppRemoteUid(null);
      setOppVideoOn(false);
      if (joinedConn) {
        try {
          engine.leaveChannelEx(joinedConn);
        } catch (_) {}
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agoraReady, showPk, pk?.pkId, pk?.opponentRoomId]);

  // ---------- Agora: host broadcasts video, viewer just watches ----------
  // Order matters for speed:
  //   1) engine + camera preview start IMMEDIATELY (host sees himself at once)
  //   2) the token is fetched in the background (Render cold start = slow)
  //   3) join the channel with a real token; renew / retry if Agora complains
  useEffect(() => {
    if (!roomId) return;
    let mounted = true;
    let engine: any = null;
    let joinTimeoutId: any = null;
    let mainLive = false;
    let rejoinCount = 0;
    let forceFresh = false; // token reject hua => cache wala token dobara mat use karo
    let prefetchedToken: Promise<any> | null = null;
    let numericUid = Math.floor(Math.random() * 999999) + 1;

    const isCancelled = () => !mounted;
    const setStatus = (v: string) => {
      if (mounted) setAgoraStatus(v);
    };
    const clearJoinTimer = () => {
      if (joinTimeoutId) {
        clearTimeout(joinTimeoutId);
        joinTimeoutId = null;
      }
    };

    // fetch token (with retries) then join the main channel
    const getTokenAndJoin = async () => {
      if (!mounted || !engine) return;
      setStatus(isHost ? "Connecting..." : "Connecting to live...");

      let res: any;
      if (prefetchedToken && !forceFresh) {
        res = await prefetchedToken; // usually already finished while the engine started
        prefetchedToken = null;
      } else {
        prefetchedToken = null;
        res = await fetchAgoraToken(roomId, numericUid, isCancelled, () => setStatus("Waking up server..."), forceFresh);
        forceFresh = false;
      }
      if (!mounted || !engine) return;

      // Ban / login problem: khali token se join karke 110 error mat lo, wajah dikhao
      if (!res.token && res.error && (res.error.status === 403 || res.error.status === 401)) {
        clearJoinTimer();
        setStatus(`Failed: ${res.error.message || "Live access denied"}`);
        return;
      }

      numericUid = res.uid || numericUid;
      myAgoraUidRef.current = numericUid;

      if (!res.token) {
        __DEV__ && console.log("AGORA: no token from backend, trying to join without one");
      }

      // Failsafe: never spin on "Connecting..." forever.
      clearJoinTimer();
      joinTimeoutId = setTimeout(() => {
        if (!mounted) return;
        // 20 sec me join nahi -> "Failed" par rukna nahi, khud dobara koshish
        netRetry();
      }, 20000);

      const ret = engine.joinChannel(res.token || "", roomId, numericUid, {
        channelProfile: ChannelProfileType.ChannelProfileLiveBroadcasting,
        clientRoleType: isHost ? ClientRoleType.ClientRoleBroadcaster : ClientRoleType.ClientRoleAudience,
        publishCameraTrack: isHost,
        publishMicrophoneTrack: isHost,
        autoSubscribeAudio: true,
        autoSubscribeVideo: true,
        // SMOOTH FIX: low-latency (jitter buffer) - YouTube jaisa smooth, delay sirf 1-2 sec zyada
        ...(isHost ? {} : { audienceLatencyLevel: 1 }), // SMOOTH: 2 (ultra-low) me buffer ~0 tha -> atakta tha. 1 = thoda buffer, video smooth
      } as any);
      if (typeof ret === "number" && ret < 0) __DEV__ && console.log("AGORA joinChannel returned", ret);
    };

    // token close to expiry / expired while live → get a fresh one and renew
    const renewMainToken = async () => {
      const res = await fetchAgoraToken(roomId, numericUid, isCancelled, undefined, true); // renew => hamesha taaza token
      if (res.token && mounted && engine) {
        try {
          engine.renewToken(res.token);
        } catch (e) {
          __DEV__ && console.log("RENEW TOKEN ERROR:", e);
        }
      }
    };

    // token was rejected while joining → leave, get a new token, join again
    // NET GAYA / JOIN NAHI HUA -> khud dobara judo (pehle "Failed" likh kar ruk jaata tha,
    // user ko bahar jaakar dobara aana padta tha). 2s, 4s, 6s ... max 15s; screen khuli rahe tab tak.
    let netRetryN = 0;
    let netRetryTimer: any = null;
    const netRetry = () => {
      if (!mounted || !engine || netRetryTimer) return;
      const wait = Math.min(2000 * (netRetryN + 1), 15000);
      netRetryN++;
      setStatus("Reconnecting...");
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
      setStatus("Reconnecting...");
      try {
        engine.leaveChannel();
      } catch (_) {}
      getTokenAndJoin();
      return true;
    };

    const initAgora = async () => {
      try {
        // wake the backend up NOW, while permissions / camera are starting
        warmUpBackend();

        // uid + token request start immediately and run IN PARALLEL with
        // permissions / engine init, so the join happens the moment the engine is ready
        if (auth?.currentUser) {
          numericUid = uidToNum(currentUid || "guest") || 1;
        }
        myAgoraUidRef.current = numericUid;
        prefetchedToken = fetchAgoraToken(roomId, numericUid, isCancelled, () => setStatus("Waking up server..."));

        // Give the PREVIOUS screen's camera a brief moment to fully release
        // the hardware (otherwise the live can freeze on a single frame).
        if (isHost) {
          await new Promise((resolve) => setTimeout(resolve, 300));
          if (!mounted) return;
        }

        if (Platform.OS === "android" && isHost) {
          const perms = [PermissionsAndroid.PERMISSIONS.CAMERA, PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];
          const granted = await PermissionsAndroid.requestMultiple(perms);
          if (!mounted) return;
          if (granted[PermissionsAndroid.PERMISSIONS.CAMERA] !== PermissionsAndroid.RESULTS.GRANTED) {
            throw new Error("Camera permission denied");
          }
        }

        engine = createAgoraRtcEngine();
        engine.initialize({
          appId: AGORA_APP_ID,
          channelProfile: ChannelProfileType.ChannelProfileLiveBroadcasting,
        });
        agoraEngineRef.current = engine; // set early so cleanup + tools can always reach it
        // BOLNE KA NISHAAN: har 400ms kaun bol raha hai (guest tile par peela mic)
        try { engine.enableAudioVolumeIndication(400, 3, true); } catch (_) {}

        engine.registerEventHandler({
          onAudioVolumeIndication: (_c: any, speakers: any[]) => {
            try {
              talkStore.set((speakers || []).filter((sp: any) => Number(sp?.volume) > 15).map((sp: any) => Number(sp?.uid) || 0));
            } catch (_) {}
          },
          // CAMERA LOCK: host ka camera kisi bhi wajah se ruk jaye (doosre app ne camera liya,
          // camera atka, error) to app khula ho to turant khud wapas chalu.
          // state: 0 Stopped, 1 Capturing, 2 Encoding, 3 Failed
          onLocalVideoStateChanged: (_source: any, state: number) => {
            if (!isHost) return;
            camStateRef.current = Number(state);
            if ((Number(state) === 0 || Number(state) === 3) && AppState.currentState === "active") {
              setTimeout(() => ensureHostCameraRef.current?.(), 800);
            }
          },
          // BLACK SCREEN WATCHDOG: camera se frame aa rahe hain ya nahi (har ~2 sec Agora batata hai)
          onLocalVideoStats: (_source: any, stats: any) => {
            if (!isHost || !stats) return;
            camStatsSeenRef.current = true;
            const fps = Math.max(Number(stats.captureFrameRate) || 0, Number(stats.sentFrameRate) || 0, Number(stats.encoderOutputFrameRate) || 0);
            if (fps > 0) lastFrameAtRef.current = Date.now();
          },
          // Agora face detection: face dikhte hi time update. Black screen / camera band / face hata -> update nahi hota.
          onFacePositionChanged: (w: number, h: number, rects: any, _dist: any, numFaces: number) => {
            if (!isHost || !(Number(numFaces) > 0)) return;
            lastFaceAtRef.current = Date.now();
            // keep the biggest face as 0..1 fractions of the camera image (for the PK loser filter)
            try {
              const arr: any[] = Array.isArray(rects) ? rects : [];
              let best: any = null;
              for (const r of arr) {
                if (r && (!best || r.width * r.height > best.width * best.height)) best = r;
              }
              if (best && w > 0 && h > 0) {
                faceRectRef.current = {
                  cx: (best.x + best.width / 2) / w,
                  cy: (best.y + best.height / 2) / h,
                  w: best.width / w,
                  h: best.height / h,
                  ar: w / h,
                  at: Date.now(),
                };
              }
            } catch (_) {}
          },
          onJoinChannelSuccess: (connection: any) => {
            if (connection?.channelId && connection.channelId !== roomId) return; // PK channel
            __DEV__ && console.log("VIDEO LIVE: joined channel", roomId, "as", isHost ? "host" : "viewer");
            mainLive = true;
            clearJoinTimer();
            netRetryN = 0;
            rejoinCount = 0;
            setStatus("Live");
            // viewers use this to tell the HOST's video apart from guest videos
            if (isHost && db && roomId) {
              updateDoc(doc(db, "rooms", roomId), { hostAgoraUid: myAgoraUidRef.current || numericUid }).catch(() => {});
            }
          },
          onUserJoined: (connection: any, uid: number) => {
            if (!mounted) return;
            if (connection?.channelId && connection.channelId !== roomId) {
              // opponent host's camera (PK)
              // SMOOTH: panel aadha hai -> opponent ki chhoti (low) stream; 2 HD decode ek saath nahi
              try { (engine as any)?.setRemoteVideoStreamTypeEx?.(uid, 1, connection); } catch (_) {}
              setOppRemoteUid(uid);
              return;
            }
            setRemoteUsers((prev) => (prev.includes(uid) ? prev : [...prev, uid]));
          },
          // har ~2s: host ki video kaisi aa rahi hai (freeze / packet loss / fps) -> auto quality
          onRemoteVideoStats: (connection: any, stats: any) => {
            if (!mounted || isHost) return;
            if (connection?.channelId && connection.channelId !== roomId) return; // PK opponent (wo pehle se low)
            try { abrStepRef.current?.(stats); } catch (_) {}
          },
          onRemoteVideoStateChanged: (connection: any, uid: number, state: number) => {
            if (!mounted) return;
            if (connection?.channelId && connection.channelId !== roomId) {
              // 1 = starting, 2 = decoding → opponent video is really there
              if (state === 1 || state === 2) {
                try { (engine as any)?.setRemoteVideoStreamTypeEx?.(uid, 1, connection); } catch (_) {}
                setOppRemoteUid(uid);
              }
              if (state === 2) setOppVideoOn(true);
              else if (state === 0 || state === 4) setOppVideoOn(false);
              return;
            }
            // main channel: remember who's video is really showing (guest tiles use this)
            if (state === 1 || state === 2) setRemoteVideoOn((p) => (p[uid] ? p : { ...p, [uid]: true }));
            else if (state === 0) setRemoteVideoOn((p) => (p[uid] === false ? p : { ...p, [uid]: false }));
          },
          onUserOffline: (connection: any, uid: number) => {
            if (!mounted) return;
            if (connection?.channelId && connection.channelId !== roomId) {
              setOppRemoteUid((cur) => (cur === uid ? null : cur));
              setOppVideoOn(false);
              return;
            }
            setRemoteUsers((prev) => prev.filter((id) => id !== uid));
            setRemoteVideoOn((p) => {
              if (!(uid in p)) return p;
              const n = { ...p };
              delete n[uid];
              return n;
            });
          },
          // 8 = invalid token, 9 = token expired (only for the main channel)
          onConnectionStateChanged: (connection: any, _state: number, reason: number) => {
            if (!mounted) return;
            if (connection?.channelId !== roomId) return;
            if (reason === 8 || reason === 9) {
              if (mainLive) renewMainToken();
              else rejoin();
              return;
            }
            // 5 = FAILED (net bahut der gaya / server se kat gaye) -> khud dobara
            if (_state === 5) netRetry();
            // 3 = wapas jud gaye (Agora ne khud reconnect kiya)
            if (_state === 3 && mainLive) setStatus("Live");
          },
          onTokenPrivilegeWillExpire: (connection: any) => {
            if (connection?.channelId && connection.channelId !== roomId) return;
            renewMainToken();
          },
          onRequestToken: (connection: any) => {
            if (connection?.channelId && connection.channelId !== roomId) return;
            renewMainToken();
          },
          onError: (err: number, msg: string) => {
            __DEV__ && console.log("Agora Error:", err, msg);
            if (!mounted) return;
            // 109 = token expired, 110 = invalid token
            if (err === 109 || err === 110) {
              if (mainLive) {
                renewMainToken();
                return;
              }
              if (rejoin()) return;
            }
            clearJoinTimer();
            setStatus(`Failed: Agora error ${err}`);
          },
          // remoteUid 0 = my own connection. host → upload quality, viewer → download quality.
          onNetworkQuality: (connection: any, remoteUid: number, txQuality: number, rxQuality: number) => {
            if (!mounted) return;
            if (connection?.channelId && connection.channelId !== roomId) return;
            if (remoteUid !== 0) return;
            const q = Number(isHost ? txQuality : rxQuality) || 0;
            // SMOOTH: Agora har ~2s me 1..6 bhejta hai; raw value par poori screen re-render hoti thi.
            // Ab sirf bucket (good=1 / ok=3 / bad=4) badalne par state badalti hai.
            if (q > 0) setNetQuality(q >= 4 ? 4 : q === 3 ? 3 : 1);
          },
        });

        await engine.enableVideo();
        if (!mounted) return;

        if (!isHost) {
          try {
            // weak network → viewer automatically gets the small stream instead of freezing
            engine.setRemoteSubscribeFallbackOption(1);
          } catch (_) {}
        }

        if (isHost) {
          await engine.enableAudio();
          await engine.setClientRole(ClientRoleType.ClientRoleBroadcaster);
          if (!mounted) return;

          try {
            engine.setVideoEncoderConfiguration(VIDEO_PROFILE);
          } catch (e) {
            __DEV__ && console.log("VIDEO CONFIG ERROR:", e);
          }
          try {
            // viewers on a weak network automatically get a small stream
            // SMOOTH FIX: low stream ko saaf (288x512 @15fps) rakho, default 160x120 bahut blur hoti hai
            const e2: any = engine;
            if (typeof e2.setDualStreamMode === "function") {
              e2.setDualStreamMode(1, { dimensions: { width: 288, height: 512 }, kBitrate: 280, framerate: 15 });
            } else {
              engine.enableDualStreamMode(true);
            }
          } catch (_) {
            try { engine.enableDualStreamMode(true); } catch (__) {}
          }

          engine.startPreview();
          try {
            // 0 = chalu ho gaya. Kisi device par na chale to ban nahi lagayenge (galat ban se bachne ke liye)
            faceCheckOnRef.current = Number((engine as any).enableFaceDetection(true)) === 0;
            lastFaceAtRef.current = Date.now();
            __DEV__ && console.log("FACE DETECTION:", faceCheckOnRef.current ? "ON" : "NOT SUPPORTED");
          } catch (e) {
            faceCheckOnRef.current = false;
          }
          // Host sees his own camera right now — no need to wait for the token.
          if (mounted) setLocalReady(true);
        } else {
          await engine.setClientRole(ClientRoleType.ClientRoleAudience, { audienceLatencyLevel: 1 });
          if (!mounted) return;
        }

        await getTokenAndJoin();
        if (mounted) setAgoraReady(true);
      } catch (error: any) {
        __DEV__ && console.log("VIDEO LIVE AGORA INIT ERROR:", error?.message || error);
        setStatus(`Failed: ${error?.message || error}`);
      }
    };

    initAgora();

    return () => {
      mounted = false;
      if (netRetryTimer) { clearTimeout(netRetryTimer); netRetryTimer = null; }
      clearJoinTimer();
      const eng = handedOffRef.current ? null : (agoraEngineRef.current || engine);
      if (eng) {
        try {
          if (isHost) eng.stopPreview();
          eng.leaveChannel();
          eng.release();
        } catch (e) {
          __DEV__ && console.log("AGORA CLEANUP ERROR:", e);
        }
      }
      agoraEngineRef.current = null;
      guestPublishingRef.current = false;
      setAgoraReady(false);
      setLocalReady(false);
      setRemoteUsers([]);
      setRemoteVideoOn({});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, isHost, agoraRetry]);

  // ============================================================
  // TOOLS: mic / video / flip / filter / sound
  // ============================================================

  // VIEWER AUTO QUALITY (YouTube jaisa):
  //   ~4 sec lagatar kharab (freeze >= 6% / loss >= 10% / fps < 9)  -> LOW stream (288x512, chalti rahe)
  //   ~12 sec lagatar achha (freeze <= 1% / loss <= 3% / fps >= 13) + pichhle switch ko 20s -> wapas HD
  abrStepRef.current = (stats: any) => {
    const engine: any = agoraEngineRef.current;
    const uid = Number(stats?.uid) || 0;
    if (!engine || !uid || uid !== hostRemoteUidRef.current) return;
    const a = abrRef.current;
    if (a.uid !== uid) {
      abrRef.current = { uid, low: false, bad: 0, good: 0, lastSwitch: 0 };
      return;
    }
    const frozen = Number(stats.frozenRate) || 0;
    const loss = Number(stats.packetLossRate) || 0;
    const fps = Number(stats.rendererOutputFrameRate ?? stats.decoderOutputFrameRate) || 0;
    const now = Date.now();
    // Agora ke apne fallback ne stream badli ho to hum bhi wahi maanein
    if (stats.rxStreamType != null) {
      const rxLow = Number(stats.rxStreamType) === 1;
      if (rxLow !== a.low) {
        a.low = rxLow;
        a.bad = 0;
        a.good = 0;
        setAutoLow(rxLow);
      }
    }
    const bad = frozen >= 6 || loss >= 10 || (fps > 0 && fps < 9);
    const good = frozen <= 1 && loss <= 3 && fps >= 13;
    try {
      if (!a.low) {
        a.bad = bad ? a.bad + 1 : 0;
        if (a.bad >= 2 && now - a.lastSwitch > 3000) { // neeche aana TURANT (YouTube jaisa)
          engine.setRemoteVideoStreamType(uid, 1);
          Object.assign(a, { low: true, bad: 0, good: 0, lastSwitch: now });
          setAutoLow(true);
        }
      } else {
        a.good = good ? a.good + 1 : 0;
        if (a.good >= 6 && now - a.lastSwitch > 20000) {
          engine.setRemoteVideoStreamType(uid, 0);
          Object.assign(a, { low: false, bad: 0, good: 0, lastSwitch: now });
          setAutoLow(false);
        }
      }
    } catch (_) {}
  };

  // Host: network kharab ho to automatically halka stream (kam encode = kam heat, no freeze),
  // network theek ho to wapas normal. 20s se pehle dubara switch nahi hota (flapping nahi).
  const netQualityRef = useRef(0);
  netQualityRef.current = netQuality;
  const lowProfileRef = useRef(false);
  const pkProfileOnRef = useRef(false);
  const lastProfileSwitchRef = useRef(0);
  useEffect(() => {
    if (!isHost || !agoraReady) return;
    const t = registerTick("autoProfile", 5000, () => {
      const engine = agoraEngineRef.current;
      const q = netQualityRef.current;
      if (!engine || !q) return;
      // neeche (halka) TURANT — host ka net gira to sab viewers ki video atakti hai;
      // upar (HD) dheere — 30s achha rahe tab (baar-baar badalna = jhatke)
      const gap = Date.now() - lastProfileSwitchRef.current;
      if (pkProfileOnRef.current) return; // PK me PK profile chal rahi hai
      if (!lowProfileRef.current ? gap < 6000 : gap < 30000) return;
      try {
        if (!lowProfileRef.current && q >= 4) {
          engine.setVideoEncoderConfiguration(VIDEO_PROFILE_LOW);
          lowProfileRef.current = true;
          lastProfileSwitchRef.current = Date.now();
        } else if (lowProfileRef.current && q <= 2) {
          engine.setVideoEncoderConfiguration(VIDEO_PROFILE);
          lowProfileRef.current = false;
          lastProfileSwitchRef.current = Date.now();
        }
      } catch (e) {
        __DEV__ && console.log("AUTO PROFILE ERROR:", e);
      }
    });
    return () => t();
  }, [isHost, agoraReady]);

  // SMOOTH PK: PK me viewers ko aadha panel dikhta hai + host 2 video decode karta hai ->
  // host ki encode halki (360x640 @20fps) = kam garam, kam atakna. PK khatam -> wapas normal.
  useEffect(() => {
    if (!isHost || !agoraReady) return;
    const engine: any = agoraEngineRef.current;
    if (!engine) return;
    try {
      if (showPk) {
        pkProfileOnRef.current = true;
        engine.setVideoEncoderConfiguration({
          dimensions: { width: 360, height: 640 },
          frameRate: 20,
          bitrate: 700,
          minBitrate: 250,
          orientationMode: 2,
          degradationPreference: 1,
        });
      } else if (pkProfileOnRef.current) {
        pkProfileOnRef.current = false;
        engine.setVideoEncoderConfiguration(lowProfileRef.current ? VIDEO_PROFILE_LOW : VIDEO_PROFILE);
      }
    } catch (_) {}
  }, [isHost, agoraReady, showPk]);

  // HEAT FIX: face detection har frame par chalta tha (CPU). Ab har 30s me sirf 6s ON.
  // PK me haarne ke baad face-tracking chahiye -> tab lagatar ON.
  useEffect(() => {
    if (!isHost || !agoraReady) return;
    const setFace = (on: boolean) => {
      try { (agoraEngineRef.current as any)?.enableFaceDetection(on); } catch (_) {}
    };
    if (pkEnded) { setFace(true); return; }
    let offTimer: any = null;
    const cycle = () => {
      if (!faceCheckOnRef.current) return;
      setFace(true);
      offTimer = setTimeout(() => setFace(false), 6000);
    };
    const iv = registerTick("faceCycle", 30000, cycle);
    offTimer = setTimeout(() => setFace(false), 6000); // pehle 6s ke baad band
    return () => { iv(); if (offTimer) clearTimeout(offTimer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, agoraReady, pkEnded]);

  const toggleMic = () => {
    const engine = agoraEngineRef.current;
    if (!engine || !isHost) return;
    const next = !micMuted;
    try {
      engine.muteLocalAudioStream(next);
    } catch (e) {
      __DEV__ && console.log("MIC TOGGLE ERROR:", e);
    }
    setMicMuted(next);
    if (db && roomId) updateDoc(doc(db, "rooms", roomId), { hostMicMuted: next }).catch(() => {});
  };

  // =====================================================================
  // CAMERA LOCK SYSTEM: video live me host camera band nahi kar sakta.
  //  - camera ka koi button nahi (toggleVideo band)
  //  - camera ruke (doosra app / error) -> turant khud wapas chalu
  //  - app se bahar gaya (Home / screen lock) -> viewers ko "Host paused the video",
  //    wapas aate hi camera khud chalu; 2 min se zyada bahar raha -> live apne aap band
  //  - camera dhak diya / face nahi -> purana 5 min face rule (neeche)
  // =====================================================================
  const HOST_AWAY_LIMIT_MS = 2 * 60 * 1000;
  const ensureHostCameraRef = useRef<any>(null);
  const camStateRef = useRef<number>(1);          // Agora local video state (0 stop, 1 capture, 2 encode, 3 fail)
  const camStatsSeenRef = useRef(false);          // is phone par frame stats aate hain ya nahi
  const lastFrameAtRef = useRef<number>(Date.now()); // aakhri baar camera se frame kab aaya
  const lastCamResetAtRef = useRef<number>(0);
  ensureHostCameraRef.current = () => {
    const engine: any = agoraEngineRef.current;
    if (!engine || !isHost) return;
    if (roomDataRef.current?.status === "ended") return;
    try { engine.enableVideo(); } catch (_) {}
    try { engine.enableLocalVideo(true); } catch (_) {}
    try { engine.muteLocalVideoStream(false); } catch (_) {}
    try { engine.startPreview(); } catch (_) {}
    try { engine.updateChannelMediaOptions({ publishCameraTrack: true }); } catch (_) {}
    setVideoOff(false);
    if (db && roomId && roomDataRef.current?.hostVideoOff) {
      updateDoc(doc(db, "rooms", roomId), { hostVideoOff: false }).catch(() => {});
    }
  };

  // AGORA MINUTES BACHAO (viewer): app background me ho to video dekh hi nahi raha ->
  // remote VIDEO band (Agora video minute ~3x mehnga, ab sirf awaaz ka minute). Wapas aate hi turant video.
  // Host / guest (khud camera chala rahe) par kuch nahi.
  useEffect(() => {
    if (isHost) return;
    let off = false;
    const sub = AppState.addEventListener("change", (st) => {
      const eng = agoraEngineRef.current;
      if (!eng || amGuestRef.current) return;
      try {
        if (st === "background" && !off) { off = true; eng.muteAllRemoteVideoStreams(true); }
        else if (st === "active" && off) { off = false; eng.muteAllRemoteVideoStreams(false); }
      } catch (_) {}
    });
    return () => {
      sub.remove();
      if (off) { try { agoraEngineRef.current?.muteAllRemoteVideoStreams(false); } catch (_) {} }
    };
  }, [isHost]);

  useEffect(() => {
    if (!isHost || !roomId || !db) return;
    let awayAt = 0;
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "background") {
        if (awayAt) return;
        awayAt = Date.now();
        // viewers ko turant pata chale (kaala/atka frame nahi, saaf message)
        if (roomDataRef.current?.status !== "ended") {
          updateDoc(doc(db, "rooms", roomId), { hostVideoOff: true, hostAwayAt: Date.now() }).catch(() => {});
        }
        return;
      }
      if (st !== "active" || !awayAt) return;
      const away = Date.now() - awayAt;
      awayAt = 0;
      if (roomDataRef.current?.status === "ended") return;
      if (away > HOST_AWAY_LIMIT_MS) {
        // bahut der camera band raha -> live band
        updateDoc(doc(db, "rooms", roomId), {
          status: "ended",
          endedAt: serverTimestamp(),
          endReason: "host_camera_off",
          hostVideoOff: false,
          pk: deleteField(),
          pkInvite: deleteField(),
          guestReq: deleteField(),
        }).catch(() => {});
        Alert.alert("Live ended", "You were away from the app for more than 2 minutes (camera was off), so the live was ended.");
        try { router.replace("/"); } catch (_) {}
        return;
      }
      // wapas aaye -> camera turant chalu (2 baar, Android camera thodi der me milta hai)
      ensureHostCameraRef.current?.();
      setTimeout(() => ensureHostCameraRef.current?.(), 1200);
      showToast("⚠️ You can't turn off the camera during a live. If you stay away from the app for more than 2 minutes, the live will end.");
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, roomId]);

  // Galti se camera "off" reh gaya ho (purana version / glitch) -> host ke liye hamesha on
  useEffect(() => {
    if (!isHost || !agoraReady) return;
    if (videoOff || hostVideoOff) {
      if (AppState.currentState === "active") ensureHostCameraRef.current?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, agoraReady, videoOff, hostVideoOff]);

  // =====================================================================
  // BLACK SCREEN AUTO-RESET: host baitha hai aur kisi wajah se screen kaali ho gayi
  // (camera atka, frame aane band, face bahut der se nahi dikha) -> har ~2.5 min me check,
  // gadbad lage to camera EK BAAR band-chalu (reset). Sab theek ho to kuch nahi chhedta
  // (bina wajah flicker nahi). Face-ban ka timer reset NAHI hota (camera dhakne wale bach na payein).
  // =====================================================================
  const hardResetHostCamera = () => {
    const engine: any = agoraEngineRef.current;
    if (!engine || !isHost) return;
    lastCamResetAtRef.current = Date.now();
    try { engine.stopPreview(); } catch (_) {}
    try { engine.enableLocalVideo(false); } catch (_) {}
    setTimeout(() => {
      if (!agoraEngineRef.current || roomDataRef.current?.status === "ended") return;
      ensureHostCameraRef.current?.();
      // camera wapas aane ka mauka do, phir frame-timer taaza
      lastFrameAtRef.current = Date.now();
    }, 500);
  };

  useEffect(() => {
    if (!isHost || !agoraReady) return;
    const CHECK_MS = 150000;        // 2.5 min
    const NO_FRAME_MS = 20000;      // 20 sec se frame nahi
    const NO_FACE_MS = 2 * 60 * 1000; // 2 min se face nahi (kaali screen me face nahi dikhta)
    const iv = registerTick("camWatchdog", CHECK_MS, () => {
      if (AppState.currentState !== "active") return;
      if (roomDataRef.current?.status === "ended") return;
      const now = Date.now();
      if (now - lastCamResetAtRef.current < 120000) return; // 2 min me ek hi reset
      const stateBad = camStateRef.current === 0 || camStateRef.current === 3;
      const noFrames = camStatsSeenRef.current && now - lastFrameAtRef.current > NO_FRAME_MS;
      const noFace = faceCheckOnRef.current && now - lastFaceAtRef.current > NO_FACE_MS;
      if (stateBad || noFrames || noFace) {
        __DEV__ && console.log("CAM WATCHDOG RESET", { stateBad, noFrames, noFace });
        hardResetHostCamera();
      }
    });
    return () => iv();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, agoraReady]);

  // "Video push / play" → pause & resume the camera stream
  const toggleVideo = () => {
    // TIKI JAISA: host live ke beech video band / pause nahi kar sakta (menu se option hata diya).
    return;
    const engine = agoraEngineRef.current;
    if (!engine || !isHost) return;
    const next = !videoOff;
    try {
      engine.enableLocalVideo(!next);
      engine.muteLocalVideoStream(next);
    } catch (e) {
      __DEV__ && console.log("VIDEO TOGGLE ERROR:", e);
    }
    setVideoOff(next);
    if (db && roomId) updateDoc(doc(db, "rooms", roomId), { hostVideoOff: next }).catch(() => {});
  };

  const flipCamera = () => {
    try {
      agoraEngineRef.current?.switchCamera();
      camFrontRef.current = !camFrontRef.current;
    } catch (e) {
      __DEV__ && console.log("FLIP CAMERA ERROR:", e);
    }
  };

  const applyFilter = (f: any) => {
    const engine = agoraEngineRef.current;
    if (!engine || !isHost) return;
    try {
      if (f.beauty) {
        engine.setBeautyEffectOptions(true, f.beauty);
      } else {
        engine.setBeautyEffectOptions(false, {
          lighteningContrastLevel: 1,
          lighteningLevel: 0,
          smoothnessLevel: 0,
          rednessLevel: 0,
          sharpnessLevel: 0,
        });
      }
    } catch (e) {
      __DEV__ && console.log("BEAUTY ERROR:", e);
    }
    try {
      if (engine.setColorEnhanceOptions) {
        if (f.color) engine.setColorEnhanceOptions(true, f.color);
        else engine.setColorEnhanceOptions(false, { strengthLevel: 0, skinProtectLevel: 1 });
      }
    } catch (e) {
      __DEV__ && console.log("COLOR ENHANCE ERROR:", e);
    }
    setFilterId(f.id);
  };

  // mute / unmute only the OPPONENT's sound during PK
  const toggleOppMute = () => {
    const engine = agoraEngineRef.current;
    if (!engine || !pkConn) return;
    const next = !oppMuted;
    setOppMuted(next);
    try {
      engine.muteAllRemoteAudioStreamsEx(next || soundMutedRef.current, pkConn);
    } catch (e) {
      __DEV__ && console.log("OPP MUTE ERROR:", e);
    }
  };

  // viewer: mute the live's sound on this phone only
  const toggleSound = () => {
    const engine = agoraEngineRef.current;
    const next = !soundMuted;
    setSoundMuted(next);
    soundMutedRef.current = next;
    if (!engine) return;
    try {
      engine.muteAllRemoteAudioStreams(next);
      if (pkConn) engine.muteAllRemoteAudioStreamsEx(next || oppMuted, pkConn);
    } catch (e) {
      __DEV__ && console.log("SOUND TOGGLE ERROR:", e);
    }
  };

  // ============================================================
  // Exit / share / chat
  // ============================================================

  // hardware back → confirm before leaving / ending the live
  useFocusEffect(
    useCallback(() => {
      const onBack = () => {
        setExitModalVisible(true);
        return true;
      };
      const sub = scopedBackHandler('/videolive', "hardwareBackPress", onBack);
      return () => sub.remove();
    }, [])
  );

  // Firestore doesn't delete subcollections with the parent → clear them
  // when the host ends the live, otherwise the next live under the same
  // roomId would show old chat / old viewers.
  const clearRoomSubcollection = async (subName: string) => {
    try {
      const snap = await getDocs(collection(db, "rooms", roomId as string, subName));
      if (snap.empty) return;
      const all = snap.docs;
      for (let i = 0; i < all.length; i += 400) {
        const batch = writeBatch(db);
        all.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    } catch (e) {
      __DEV__ && console.log(`Clear ${subName} error:`, e);
    }
  };

  const fmtDur = (ms: number) => {
    const t = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const sc = t % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sc).padStart(2, "0")}`;
  };

  // final leave (after the host has seen the summary, or a plain viewer leaving)
  const doLeaveNow = () => {
    setSummary(null);
    if (amGuest) leaveGuestSeat(); // free my seat before the screen closes
    router.back();
    if (isHost && db && roomId) {
      clearRoomSubcollection("chats");
      clearRoomSubcollection("audience");
    }
  };

  // Host: 5 min se zyada face nahi dikha / black screen -> live end + 30 min live band.
  // 4 min par ek warning. Timer Date.now() par chalta hai.
  useEffect(() => {
    if (!isHost || !roomId || !db) return;
    const NO_FACE_LIMIT_MS = 5 * 60 * 1000;
    const WARN_AT_MS = 4 * 60 * 1000;
    const iv = registerTick("noFaceBan", 10000, () => {
      if (!faceCheckOnRef.current || faceBanFiredRef.current) return;
      const idle = Date.now() - lastFaceAtRef.current;
      if (idle < WARN_AT_MS) {
        faceWarnedRef.current = false;
        return;
      }
      if (idle < NO_FACE_LIMIT_MS) {
        if (!faceWarnedRef.current) {
          faceWarnedRef.current = true;
          showToast("⚠️ Face not visible! The live will end in 1 minute");
        }
        return;
      }
      faceBanFiredRef.current = true;
      // 1) live end (viewers wapas bhej diye jayenge)
      updateDoc(doc(db, "rooms", roomId), {
        status: "ended",
        endedAt: serverTimestamp(),
        pk: deleteField(),
        pkInvite: deleteField(),
        guestReq: deleteField(),
      }).catch(() => {});
      // 2) 30 min ban. Server liveBans likhta hai -> useLiveBanGuard alert dikhakar bahar nikal deta hai
      callApi("/live/auto-video-ban", { roomId }).catch(() => {
        try { router.replace("/"); } catch (_) {}
      });
    });
    return () => iv();
  }, [isHost, roomId]);

  const confirmExit = () => {
    setExitModalVisible(false);
    if (isHost && db && roomId) {
      // End the live NOW (viewers get sent back), then show the host a summary.
      const rd = roomDataRef.current || {};
      const gifters = Object.values(rd.roomGifters || {})
        .filter((g: any) => g && Number(g.stars) > 0)
        .sort((a: any, b: any) => Number(b.stars) - Number(a.stars))
        .slice(0, 3);
      heartbeatRef.current?.();
      setSummary({
        durationMs: Date.now() - (roomStartTime || Date.now()),
        peak: Math.max(peakViewersRef.current, viewerCount),
        likes: Number(rd.likes || 0),
        stars: Number(rd.seatStars?.[hostId as string] || 0),
        followers: Number(rd.newFollowers || 0),
        gifters,
      });
      updateDoc(doc(db, "rooms", roomId), {
        status: "ended",
        endedAt: serverTimestamp(),
        pk: deleteField(),
        pkInvite: deleteField(),
        guestReq: deleteField(),
      }).catch(() => {});
      return;
    }
    if (minimizeToBox()) return;
    doLeaveNow();
  };

  // CHHOTA BOX: viewer bahar nikle -> live band nahi, chhota box (host ki video) peeche chalta rahe.
  // Guest seat par ho / engine nahi -> pehle jaisa poora exit.
  function minimizeToBox(): boolean {
    const engine = agoraEngineRef.current;
    if (isHost || amGuest || !engine || !roomId || movedAwayRef.current || !hostRemoteUid) return false;
    const ok = handOffLive({
      roomId,
      kind: "video",
      engine,
      videoUid: hostRemoteUid,
      hostId,
      hostName,
      hostImage: hostImg,
      roomName: roomData?.title || hostName,
      reopen: { pathname: "/videolive", params: { id: roomId, role: "viewer" } },
    });
    if (!ok) return false;
    handedOffRef.current = true;
    agoraEngineRef.current = null;
    try { flushGiftBatchRef.current?.(); } catch (_) {}
    setSummary(null);
    try { (router as any).canGoBack?.() ? router.back() : router.replace("/"); } catch (_) {}
    return true;
  }

  // SHARE: For You feed jaisa popup (TopKing Friends + WhatsApp + ...)
  const handleShare = () => setSharePopupVisible(true);

  const openChat = () => {
    if (amMuted && !isMod) {
      Alert.alert("Muted", "The host has muted you in this live.");
      return;
    }
    if (chatLocked && !isMod) {
      Alert.alert("Chat is off", "The host has turned chat off for viewers.");
      return;
    }
    setChatOpen(true);
  };

  // ============================================================
  // GUEST SEATS — viewer joins the host's video call (live-room style)
  //   viewer taps the gold link button → request → host accepts →
  //   viewer becomes a broadcaster and shows up as a tile on the right.
  //   rooms/{id}/requests/{uid}  = waiting request (written by the viewer)
  //   rooms/{id}.guests.{uid}    = seated guest   (written by the host)
  // ============================================================

  const withdrawGuestRequest = () => {
    if (!db || !roomId || !currentUid) return;
    updateDoc(doc(db, "rooms", roomId), { [`guestReq.${currentUid}`]: deleteField() }).catch(() => {});
  };

  // GUEST CALL FIX: permission PEHLE (request bhejne se pehle). Kuch phones par user ne pehle
  // "Don't allow / dobara mat poochho" dabaya ho to Android dibba hi nahi dikhata -> pehle accept ke
  // baad chupchap seat chhoot jaati thi. Ab saaf batao + Settings ka button.
  const ensureCallPerms = async (video: boolean) => {
    if (Platform.OS !== "android") return true;
    const want = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, ...(video ? [PermissionsAndroid.PERMISSIONS.CAMERA] : [])];
    try {
      const res: any = await PermissionsAndroid.requestMultiple(want as any);
      const bad = want.filter((p) => res[p] !== PermissionsAndroid.RESULTS.GRANTED);
      if (!bad.length) return true;
      const names = bad.map((p) => (p === PermissionsAndroid.PERMISSIONS.CAMERA ? "Camera" : "Microphone")).join(" + ");
      const blocked = bad.some((p) => res[p] === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN);
      Alert.alert(
        `${names} permission needed`,
        blocked
          ? `Call join karne ke liye ${names} chahiye. Settings > Permissions me jaakar ${names} ko Allow karo.`
          : `Call join karne ke liye ${names} ko Allow karo.`,
        blocked
          ? [{ text: "Cancel", style: "cancel" }, { text: "Open Settings", onPress: () => { Linking.openSettings().catch(() => {}); } }]
          : [{ text: "OK" }]
      );
      return false;
    } catch (_) {
      return false;
    }
  };

  const sendGuestRequest = async (mode: any = "voice") => {
  const joinMode = mode === "video" ? "video" : "voice"; // Tiki: Voice call / Video call
    if (ghostRef.current) { ghostNotice(); return; } // Hidden ID: ye kaam band
    if (!db || !roomId || !currentUid) {
      showToast("Please log in again to send a request");
      return;
    }
    if (amGuest) {
      setMenuVisible(true);
      return;
    }
    if (showPk) {
      showToast("Guest join is off while a PK is running");
      return;
    }
    if (guestList.length >= MAX_GUESTS) {
      showToast("All guest seats are full");
      return;
    }
    if (!myReqPending && !(await ensureCallPerms(joinMode === "video"))) return;
    if (myReqPending) {
      Alert.alert("Join request", "Your request is waiting for the host.", [
        { text: "Keep waiting", style: "cancel" },
        {
          text: "Cancel request",
          style: "destructive",
          onPress: () => {
            reqCancelledByMeRef.current = true;
            withdrawGuestRequest();
          },
        },
      ]);
      return;
    }
    try {
      // dotted path = only MY entry changes, other viewers' requests are never overwritten
      await updateDoc(doc(db, "rooms", roomId), {
        [`guestReq.${currentUid}`]: {
          uid: currentUid,
          name: currentRealName || "User",
          username: currentName || "User",
          img: currentAvatar || STABLE_AVATAR,
          level: Number(myLevel) || 1,
          verified: myVerified,
          verifiedColor: normTickColor(myVerifiedColor),
          agoraUid: myAgoraUidRef.current || null,
          mode: joinMode,
          at: Date.now(),
        },
      });
      wantVideoRef.current = joinMode === "video"; // seat milte hi camera khud on
      reqCancelledByMeRef.current = false;
      showToast("Request sent, please wait for confirmation");
    } catch (e: any) {
      __DEV__ && console.log("REQUEST ERROR:", e?.code, e?.message || e);
      showToast(`Could not send the request${e?.code ? ` (${e.code})` : ""}`);
    }
  };

  // viewer: my request disappeared and I'm not seated = the host declined it
  const reqWasPendingRef = useRef(false);
  const reqCancelledByMeRef = useRef(false);
  useEffect(() => {
    if (isHost) return;
    if (myReqPending) {
      reqWasPendingRef.current = true;
      return;
    }
    if (!reqWasPendingRef.current) return;
    reqWasPendingRef.current = false;
    if (!amGuest && !reqCancelledByMeRef.current) showToast("The host did not accept your request");
    reqCancelledByMeRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, myReqPending, amGuest]);

  // viewer leaves the screen → my waiting request must not stay on the host's list
  useEffect(() => {
    if (isHost || !db || !roomId || !currentUid) return;
    return () => {
      updateDoc(doc(db, "rooms", roomId), { [`guestReq.${currentUid}`]: deleteField() }).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, roomId, currentUid]);

  // ----- guest: start / stop publishing my camera + mic -----
  const stopGuestPublishing = () => {
    guestPublishingRef.current = false;
    const engine = agoraEngineRef.current;
    if (!engine) return;
    try {
      engine.stopPreview();
    } catch (_) {}
    try {
      engine.updateChannelMediaOptions({
        clientRoleType: ClientRoleType.ClientRoleAudience,
        publishCameraTrack: false,
        publishMicrophoneTrack: false,
      });
    } catch (_) {}
    try {
      engine.setClientRole(ClientRoleType.ClientRoleAudience, { audienceLatencyLevel: 1 });
    } catch (_) {}
  };

  // guest leaves the seat (button) or screen closes
  const leaveGuestSeat = async () => {
    if (!db || !roomId || !currentUid) return;
    stopGuestPublishing();
    try {
      await updateDoc(doc(db, "rooms", roomId), { [`guests.${currentUid}`]: deleteField() });
    } catch (e) {
      __DEV__ && console.log("LEAVE SEAT ERROR:", e);
    }
  };

  useEffect(() => {
    const engine = agoraEngineRef.current;
    if (isHost || !engine || !agoraReady) return;

    if (amGuest && !guestPublishingRef.current) {
      guestPublishingRef.current = true;
      setGuestMicOn(true);
      setGuestCamOn(false);
      (async () => {
        try {
          if (!(await ensureCallPerms(false))) {
            guestPublishingRef.current = false;
            leaveGuestSeat();
            return;
          }
          engine.enableAudio();
          // guest = AUDIO ONLY: camera never opens
          try { engine.enableLocalVideo(false); } catch (_) {}
          engine.muteLocalAudioStream(false);
          engine.muteLocalVideoStream(true);
          engine.setClientRole(ClientRoleType.ClientRoleBroadcaster);
          engine.updateChannelMediaOptions({
            clientRoleType: ClientRoleType.ClientRoleBroadcaster,
            publishCameraTrack: false,
            publishMicrophoneTrack: true,
            autoSubscribeAudio: true,
            autoSubscribeVideo: true,
          });
          showToast("You are on the call with the host 🎤");
        } catch (e: any) {
          __DEV__ && console.log("GUEST PUBLISH ERROR:", e?.message || e);
          Alert.alert("Could not join", e?.message || "Mic could not start.");
          leaveGuestSeat();
        }
      })();
    } else if (!amGuest && guestPublishingRef.current) {
      // host removed me (or I left) → back to a normal viewer
      stopGuestPublishing();
      showToast("You left the call");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amGuest, agoraReady, isHost]);

  // GUEST VIDEO FIX: dheeme phone par request bhejte waqt video connection pura nahi juda hota ->
  // agoraUid null / purana chala jaata tha aur host ko guest ka video kabhi nahi dikhta tha.
  // Seat milne + judne ke baad apna asli uid khud likh do.
  const myGuestAid = roomData?.guests?.[currentUid as string]?.agoraUid;
  useEffect(() => {
    if (isHost || !amGuest || !agoraReady || !db || !roomId || !currentUid) return;
    const mine = Number(myAgoraUidRef.current) || 0;
    if (!mine || Number(myGuestAid) === mine) return;
    updateDoc(doc(db, "rooms", roomId), { [`guests.${currentUid}.agoraUid`]: mine }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, amGuest, agoraReady, myGuestAid, roomId, currentUid]);

  // guest: apply my mic switch + the host's "mute" together
  useEffect(() => {
    if (!amGuest) return;
    try {
      agoraEngineRef.current?.muteLocalAudioStream(hostMutedMe || !guestMicOn);
    } catch (_) {}
  }, [amGuest, hostMutedMe, guestMicOn]);

  // GUEST CAMERA (Tiki jaisa): seat par aate hi sirf awaaz. 3-line menu se "Camera" dabao -> camera on,
  // tile me apna video aur sab viewers / host ko dikhe. Dobara dabao -> band (phir sirf awaaz).
  useEffect(() => {
    const engine = agoraEngineRef.current;
    if (!amGuest || !engine || !guestPublishingRef.current) return;
    try {
      if (guestCamOn) {
        engine.enableVideo();
        engine.enableLocalVideo(true);
        try { engine.startPreview(); } catch (_) {}
        engine.muteLocalVideoStream(false);
        engine.updateChannelMediaOptions({ publishCameraTrack: true });
      } else {
        engine.muteLocalVideoStream(true);
        engine.updateChannelMediaOptions({ publishCameraTrack: false });
        engine.enableLocalVideo(false);
      }
    } catch (e: any) {
      __DEV__ && console.log("GUEST CAM ERROR:", e?.message || e);
    }
  }, [amGuest, guestCamOn]);

  const toggleGuestCam = async () => {
    if (!amGuest) return;
    if (!guestCamOn && !(await ensureCallPerms(true))) return;
    setGuestCamOn((v) => !v);
  };

  // Tiki jaisa: "Video call" se aaya guest -> seat milte hi camera apne aap on
  useEffect(() => {
    if (isHost || !amGuest || !agoraReady || !wantVideoRef.current) return undefined;
    wantVideoRef.current = false;
    const t = setTimeout(() => { toggleGuestCam(); }, 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amGuest, agoraReady, isHost]);

  // viewer ka 🔗 = Tiki jaisa join sheet (line + Voice call / Video call)
  const openJoinSheet = () => {
    if (ghostRef.current) { ghostNotice(); return; }
    if (amGuest) { setMenuVisible(true); return; }
    if (showPk) { showToast("Guest join is off while a PK is running"); return; }
    setJoinSheet(true);
  };

  const toggleGuestMic = () => {
    if (hostMutedMe) {
      showToast("The host muted your mic");
      return;
    }
    setGuestMicOn((v) => !v);
  };

  // ----- host: tell me when a NEW viewer asks to join -----
  const seenReqRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!isHost) return;
    pendingRequests.forEach((r: any) => {
      if (seenReqRef.current.has(r.uid)) return;
      seenReqRef.current.add(r.uid);
      showToast(`${r.username || r.name || "A viewer"} wants to join the call`);
    });
    // forget people who are no longer waiting so a second request toasts again
    const live = new Set(pendingRequests.map((r: any) => r.uid));
    seenReqRef.current.forEach((u) => {
      if (!live.has(u)) seenReqRef.current.delete(u);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, roomData?.guestReq]);

  // ----- host: accept / reject / remove / mute -----
  const acceptGuest = async (req: any) => {
    if (!db || !roomId || !req?.uid) return;
    if (showPk) {
      showToast("End the PK first, then accept guests");
      return;
    }
    if (guestList.length >= MAX_GUESTS) {
      showToast("All guest seats are full");
      return;
    }
    try {
      // ONE atomic write: seat the guest and drop the request together
      await updateDoc(doc(db, "rooms", roomId), {
        [`guests.${req.uid}`]: {
          uid: req.uid,
          name: req.username || req.name || "Guest",
          img: req.img || STABLE_AVATAR,
          level: Number(req.level || 1),
          verified: isVerified(req.verified),
          verifiedColor: normTickColor(req.verifiedColor),
          agoraUid: Number(req.agoraUid) || null,
          hostMuted: false,
          at: Date.now(),
        },
        [`guestReq.${req.uid}`]: deleteField(),
        ...(roomData?.seatInvites?.[req.uid] ? { [`seatInvites.${req.uid}`]: deleteField() } : {}),
      });
    } catch (e: any) {
      __DEV__ && console.log("ACCEPT GUEST ERROR:", e?.code, e?.message || e);
      showToast(`Could not accept the request${e?.code ? ` (${e.code})` : ""}`);
    }
  };

  const rejectGuest = (req: any) => {
    if (!db || !roomId || !req?.uid) return;
    updateDoc(doc(db, "rooms", roomId), { [`guestReq.${req.uid}`]: deleteField() }).catch(() => {});
  };

  // ===== TIKI JAISA GUEST INVITE =====
  const [guestPanel, setGuestPanel] = useState<string | null>(null);
  const INVITE_TTL = 2 * 60 * 1000;
  const inviteFresh = (inv: any) => !!inv && Date.now() - Number(inv.at || inv.invitedAt || 0) < Number(inv.ttl || INVITE_TTL);

  // host: bulaya hua user request bheje / Automatic on ho -> apne aap accept (ek baar)
  const autoAcceptedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!isHost || showPk) return;
    pendingRequests.forEach((r: any) => {
      if (!r?.uid || autoAcceptedRef.current.has(r.uid)) return;
      const invited = inviteFresh(roomData?.seatInvites?.[r.uid]);
      if (!invited && roomData?.autoAccept !== true) return;
      autoAcceptedRef.current.add(r.uid);
      setTimeout(() => autoAcceptedRef.current.delete(r.uid), 15000);
      acceptGuest(r);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, roomData?.guestReq, roomData?.autoAccept, roomData?.seatInvites, showPk]);

  // host: invite bhejo (server: room me popup + Friends / Family ko app me kahin bhi + notification)
  const inviteGuest = async (u: any) => {
    if (!roomId || !u?.uid) return false;
    if (showPk) { showToast("End the PK first, then invite guests"); return false; }
    try {
      await callApi("/live/guest-invite", { roomId, toUid: u.uid }, { timeoutMs: 10000 });
      showToast(`Invite sent to ${u.name || u.username || "user"} ✅`);
      return true;
    } catch (e: any) {
      const m = String(e?.message || "");
      showToast(/full/i.test(m) ? "All guest seats are full" : /seat/i.test(m) ? "Already a guest" : "Could not send invite");
      return false;
    }
  };

  // viewer: mujhe bulaya gaya?
  const myGuestInvite: any = !isHost && !amGuest && currentUid ? roomData?.seatInvites?.[currentUid] : null;
  const [guestInviteSeen, setGuestInviteSeen] = useState(0);
  const guestInviteOpen = inviteFresh(myGuestInvite) && guestInviteSeen !== Number(myGuestInvite?.at || myGuestInvite?.invitedAt || 0) && !myReqPending;
  const declineGuestInvite = () => {
    setGuestInviteSeen(Number(myGuestInvite?.at || myGuestInvite?.invitedAt || 0));
    callApi("/live/guest-call-clear", {}).catch(() => {});
    if (db && roomId && currentUid) updateDoc(doc(db, "rooms", roomId), { [`seatInvites.${currentUid}`]: deleteField() }).catch(() => {});
  };
  const acceptGuestInvite = (mode: any = "video") => {
    setGuestInviteSeen(Number(myGuestInvite?.at || myGuestInvite?.invitedAt || 0));
    callApi("/live/guest-call-clear", {}).catch(() => {});
    sendGuestRequest(mode === "voice" ? "voice" : "video"); // host ka app bulaye hue ko turant accept karta hai
  };
  // app me kahin aur "Video join" dabaya tha (params.join) -> video connect hote hi request (dobara popup nahi)
  const joinParam = Array.isArray((params as any)?.join) ? (params as any).join[0] : (params as any)?.join;
  const guestJoinDoneRef = useRef(false);
  useEffect(() => {
    if (guestJoinDoneRef.current || !joinParam || isHost || amGuest || !inviteFresh(myGuestInvite)) return undefined;
    guestJoinDoneRef.current = true;
    let tries = 0;
    const tick = () => {
      if (myAgoraUidRef.current || tries > 16) { acceptGuestInvite(); return; }
      tries += 1;
      setTimeout(tick, 500);
    };
    tick();
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joinParam, isHost, amGuest, myGuestInvite?.at]);

  const removeGuest = (uid: string) => {
    if (!db || !roomId || !uid) return;
    updateDoc(doc(db, "rooms", roomId), { [`guests.${uid}`]: deleteField() }).catch(() => {});
  };

  const muteGuest = (uid: string, muted: boolean) => {
    if (!db || !roomId || !uid) return;
    updateDoc(doc(db, "rooms", roomId), { [`guests.${uid}.hostMuted`]: muted }).catch(() => {});
  };

  // host: a guest who crashed / lost network never leaves by himself → free the seat
  useEffect(() => {
    if (!isHost || !db || !roomId) return;
    const t = registerTick("guestGhosts", 6000, () => {
      const guests = roomDataRef.current?.guests || {};
      Object.values(guests).forEach((g: any) => {
        if (!g?.uid) return;
        if (Date.now() - Number(g.at || 0) < GUEST_JOIN_GRACE_MS) return;
        const aid = Number(g.agoraUid || 0); // yahan andaaza nahi (galat guest hat jaata)
        if (aid && !remoteUsersRef.current.includes(aid)) {
          updateDoc(doc(db, "rooms", roomId), { [`guests.${g.uid}`]: deleteField() }).catch(() => {});
        }
      });
    });
    return () => t();
  }, [isHost, roomId]);

  // PK shuru hote hi call par baithe sabhi guests hata do (aur pending requests bhi saaf).
  // Har host sirf apna room likhta hai. Guest ki taraf amGuest false hote hi uska mic/cam apne aap band ho jata hai.
  useEffect(() => {
    if (!isHost || !db || !roomId || !pkActive) return;
    const hasGuests = Object.keys(roomData?.guests || {}).length > 0;
    const hasReqs = Object.keys(roomData?.guestReq || {}).length > 0;
    if (!hasGuests && !hasReqs) return;
    updateDoc(doc(db, "rooms", roomId), {
      ...(hasGuests ? { guests: deleteField() } : null),
      ...(hasReqs ? { guestReq: deleteField() } : null),
    }).catch(() => {});
  }, [isHost, roomId, pkActive, roomData?.guests, roomData?.guestReq]);

  // guest ko pata chale ki PK ki wajah se call se hata diya gaya
  const wasGuestRef = useRef(false);
  useEffect(() => {
    if (wasGuestRef.current && !amGuest && pkActive) {
      showToast("PK started - you were removed from the call");
    }
    wasGuestRef.current = amGuest;
  }, [amGuest, pkActive]);

  const onGuestTilePress = (g: any) => {
    if (g.uid === currentUid) {
      setMenuVisible(true);
      return;
    }
    // host + viewer: dono ko pehle profile POPUP khulta hai.
    // Mute / Remove sirf popup ke "Manage" button ke andar (host ko) milta hai.
    openProfile({
      uid: g.uid,
      name: g.name,
      img: g.img,
      level: Number(g.level || 1),
      verified: g.verified,
      verifiedColor: g.verifiedColor,
      isGuestCard: true,
    });
  };

  const followGuest = async (g: any) => {
    if (!g?.uid || g.uid === currentUid) return;
    const ok = await setFollow(g.uid, true);
    if (ok) {
      setGuestFollowed((prev) => new Set(prev).add(g.uid));
      setIsFollowing((cur) => (g.uid === hostId ? true : cur));
    } else {
      showToast("Could not follow right now");
    }
  };

  const handleSendChat = async () => {
    if (ghostRef.current) { ghostNotice(); return; } // Hidden ID: ye kaam band
    const chatMessage: string = chatInputRef.current?.getText?.() || "";
    if (!chatMessage.trim() || !db || !roomId) return;
    if (amMuted && !isMod) {
      Alert.alert("Muted", "The host has muted you in this live.");
      return;
    }
    if (chatLocked && !isMod) {
      Alert.alert("Chat is off", "The host has turned chat off for viewers.");
      return;
    }
    const nowMs = Date.now();
    if (nowMs - lastChatAtRef.current < 600) return; // anti-spam (Tiki jaisa fast)
    lastChatAtRef.current = nowMs;
    if (blockIfLiveText(chatMessage)) return;
    const messageText = cleanText(chatMessage.trim()).slice(0, 200);
    const replySnap = replyTo;
    setReplyTo(null);
    Keyboard.dismiss();
    setEmojiOpen(false);
    chatInputRef.current?.clear?.();
    try {
      // setDoc(doc(collection)) = id pehle se pata (delete / reply ke liye) + local snapshot instant
      await setDoc(doc(collection(db, "rooms", roomId, "chats")), {
        senderName: currentRealName,
        username: currentName,
        message: messageText,
        senderId: currentUid,
        ...(replySnap
          ? { replyTo: { id: replySnap.id || "", uid: replySnap.uid || "", name: replySnap.name || "User", text: String(replySnap.text || "").slice(0, 80) } }
          : null),
        role: isHost ? "host" : mods[currentUid as string] ? "mod" : "user",
        userImg: currentAvatar || STABLE_AVATAR,
        verified: myVerified,
        verifiedColor: normTickColor(myVerifiedColor),
        level: myLevel,
        createdAt: Date.now(),
      });
    } catch (e) {
      __DEV__ && console.log("CHAT SEND ERROR:", e);
    }
  };

  // ============================================================
  // PREMIUM: follow / hearts / moderation / settings / report
  // ============================================================

  const goRecharge = () => {
    setGiftModalVisible(false);
    try {
      router.push(RECHARGE_ROUTE as any);
    } catch (e) {
      Alert.alert("Recharge", "Recharge screen is not linked yet (set RECHARGE_ROUTE).");
    }
  };

  // ----- follow (users/{target}/followers/{me} + users/{me}/following/{target}) -----
  const setFollow = async (targetId: string, follow: boolean) => {
    if (ghostRef.current) { ghostNotice(); return; } // Hidden ID: ye kaam band
    if (!db || !currentUid || !targetId || targetId === currentUid) return false;
    const a = doc(db, "users", targetId, "followers", currentUid);
    const b = doc(db, "users", currentUid, "following", targetId);
    try {
      if (follow) {
        await Promise.all([
          setDoc(a, { uid: currentUid, name: currentRealName, img: currentAvatar || STABLE_AVATAR, at: Date.now() }),
          setDoc(b, { uid: targetId, at: Date.now() }),
        ]);
        updateDoc(doc(db, "users", targetId), { followersCount: increment(1) }).catch(() => {});
        updateDoc(doc(db, "users", currentUid), { followingCount: increment(1) }).catch(() => {});
        notifyNewFollower(targetId);
        if (targetId === hostId && roomId) {
          updateDoc(doc(db, "rooms", roomId), { newFollowers: increment(1) }).catch(() => {});
        }
      } else {
        await Promise.all([deleteDoc(a), deleteDoc(b)]);
        updateDoc(doc(db, "users", targetId), { followersCount: increment(-1) }).catch(() => {});
        updateDoc(doc(db, "users", currentUid), { followingCount: increment(-1) }).catch(() => {});
      }
      return true;
    } catch (e) {
      __DEV__ && console.log("FOLLOW ERROR:", e);
      return false;
    }
  };

  useEffect(() => {
    if (!db || !hostId || !currentUid || hostId === currentUid) return;
    let alive = true;
    getDoc(doc(db, "users", hostId, "followers", currentUid))
      .then((sn) => alive && setIsFollowing(sn.exists()))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [hostId, currentUid]);

  const toggleFollowHost = async () => {
    if (followBusy || !hostId) return;
    setFollowBusy(true);
    const next = !isFollowing;
    setIsFollowing(next);
    const ok = await setFollow(hostId, next);
    if (!ok) setIsFollowing(!next);
    setFollowBusy(false);
  };

  // profile card: is the tapped user followed by me?
  useEffect(() => {
    setProfileFollowing(false);
    if (!db || !profileCard?.uid || !currentUid || profileCard.uid === currentUid) return;
    let alive = true;
    getDoc(doc(db, "users", profileCard.uid, "followers", currentUid))
      .then((sn) => alive && setProfileFollowing(sn.exists()))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [profileCard?.uid]);

  const toggleProfileFollow = async () => {
    const t = profileCard;
    if (!t) return;
    const next = !profileFollowing;
    setProfileFollowing(next);
    const ok = await setFollow(t.uid, next);
    if (!ok) setProfileFollowing(!next);
    else {
      if (t.uid === hostId) setIsFollowing(next);
      // popup ka Followers turant +1 / -1
      bumpProfileFollowers(t.uid, next ? 1 : -1);
      setPcInfo((p: any) => (p && p.followers != null ? { ...p, followers: Math.max(0, p.followers + (next ? 1 : -1)) } : p));
    }
  };

  // ----- profile popup extras: followers / following / likes + FAMILY card -----
  const [pcInfo, setPcInfo] = useState<any>(null);
  useEffect(() => {
    setPcInfo(null);
    const uid = profileCard?.uid;
    if (!db || !uid) return;
    let alive = true;
    (async () => {
      try {
        // ASLI GINTI (profile page jaisi) - users doc ke purane counters nahi
        const cachedSt = peekProfileStats(uid);
        const statsP = cachedSt ? Promise.resolve(cachedSt) : getProfileStats(uid);
        const u: any = (await getDoc(doc(db, "users", uid))).data() || {};
        const info: any = {
          ...(cachedSt || { statsLoading: true }),
          bio: String(u.bioText || "").trim(), // popup me bio
          familyId: u.familyId || "",
          familyName: u.familyName || "",
          familyLogo: u.familyLogo || "",
          familyPoints: 0,
          familyMembers: 0,
        };
        if (alive) setPcInfo(info);
        statsP.then((st: any) => {
          if (!alive || !st) return;
          setPcInfo((p: any) => ({ ...(p || info), statsLoading: false, followers: st.followers ?? 0, following: st.following ?? 0, likes: st.likes ?? 0 }));
        }).catch(() => { if (alive) setPcInfo((p: any) => ({ ...(p || info), statsLoading: false })); });
        if (info.familyId) {
          const f: any = (await getDoc(doc(db, "families", info.familyId))).data();
          if (f && f.status === "approved" && alive) {
            setPcInfo((p: any) => ({
              ...(p || info),
              familyName: f.name || info.familyName,
              familyLogo: f.logo || info.familyLogo,
              familyPoints: Number(f.points || 0),
              familyMembers: Number(f.memberCount || 1),
            }));
          } else if (alive && f && f.status !== "approved") {
            setPcInfo((p: any) => ({ ...(p || info), familyId: "" })); // family band/reject -> card mat dikhao
          }
        }
      } catch (e) {}
    })();
    return () => { alive = false; };
  }, [profileCard?.uid]);

  const goUserProfile = (u: any) => {
    if (!u?.uid) return;
    pkReturnRef.current = false; // profile page khul raha hai -> PK list wapas mat kholo
    setProfileCard(null);
    router.push({ pathname: "/userProfile", params: { userId: u.uid, roomId } } as any);
  };

  const openProfile = useCallback((u: any) => setProfileCard(u), []);

  // Viewers list: khulte hi "main kisko follow karta hoon" (5 min cache) -> Follow / Following sahi dikhe
  const followingLoadedAtRef = useRef(0);
  useEffect(() => {
    if (!viewerListVisible || Date.now() - followingLoadedAtRef.current < 300000) return;
    followingLoadedAtRef.current = Date.now();
    loadFollowing();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerListVisible]);
  const followFromList = async (u: any) => {
    if (!u?.uid || u.uid === currentUid) return false;
    const ok = await setFollow(u.uid, true);
    if (ok) {
      setGuestFollowed((prev) => new Set(prev).add(u.uid));
      if (u.uid === hostId) setIsFollowing(true);
    } else showToast("Could not follow right now");
    return ok;
  };

  // PK list me kisi host par tap -> list band, popup khule; popup band -> PK list wapas
  const pkReturnRef = useRef(false);
  const onPkUserPress = useCallback((r: any) => {
    if (!r?.hostId) return;
    const info = peekHostInfo(r.hostId);
    pkReturnRef.current = true;
    setPkListVisible(false);
    setTimeout(() => {
      setProfileCard({
        uid: r.hostId,
        name: info?.name || r.name,
        img: info?.img || r.img,
        verified: !!info?.verified,
        verifiedColor: info?.verifiedColor,
        live: !r.offline,
        viewers: r.viewers,
      });
    }, 250);
  }, []);
  useEffect(() => {
    if (profileCard || !pkReturnRef.current) return;
    pkReturnRef.current = false;
    if (reportTarget) return; // Report khula hai -> PK list upar mat lao
    const t = setTimeout(() => setPkListVisible(true), 250);
    return () => clearTimeout(t);
  }, [profileCard]);
  const openHostCard = () => {
    if (!hostId) return;
    setProfileCard({
      uid: hostId,
      name: hostName,
      img: hostImg,
      level: hostLevel,
      verified: hostVerified,
      verifiedColor: hostVerifiedColor,
      isHostCard: true,
    });
  };

  const openChatMenu = useCallback((c: any) => setChatMenu(c), []);
  const renderChat = useCallback(
    ({ item }: any) => <ChatItem chat={item} onUser={openProfile} onMenu={openChatMenu} />,
    [openProfile, openChatMenu]
  );

  // ----- hearts (tap the screen) -----
  const spawnHearts = useCallback((n: number) => {
    heartsRef.current?.spawn(n);
  }, []);

  const flushLikes = () => {
    likeTimerRef.current = null;
    const n = pendingLikesRef.current;
    pendingLikesRef.current = 0;
    if (!n || !db || !roomId) return;
    // pre-advance so my own echo doesn't spawn hearts a second time
    lastLikesSeenRef.current = (lastLikesSeenRef.current || 0) + n;
    updateDoc(doc(db, "rooms", roomId), { likes: increment(n) }).catch(() => {});
  };

  const sendLike = () => {
    if (ghostRef.current) return; // Hidden ID: like nahi
    spawnHearts(1);
    // SOCKET: 300ms ka batch seedha doosre phones tak; Firestore likhna nahi
    if (liveSocketRef.current?.isConnected?.()) {
      pendingSockLikesRef.current += 1;
      if (!sockLikeTimerRef.current) {
        sockLikeTimerRef.current = setTimeout(() => {
          sockLikeTimerRef.current = null;
          const n = pendingSockLikesRef.current;
          pendingSockLikesRef.current = 0;
          if (n > 0 && !liveSocketRef.current?.sendLike?.(n)) {
            // socket beech me gira => purane Firestore raste se bhejo
            pendingLikesRef.current += n;
            if (!likeTimerRef.current) likeTimerRef.current = setTimeout(flushLikes, 2500);
          }
        }, 300);
      }
      return;
    }
    pendingLikesRef.current += 1;
    if (!likeTimerRef.current) likeTimerRef.current = setTimeout(flushLikes, 2500);
  };

  const goingOppRef = useRef(false);
  const goToOpponentRoom = () => {
    const targetId = pk?.opponentRoomId;
    if (isHost || !targetId || targetId === roomId || goingOppRef.current) return;
    goingOppRef.current = true;
    setTimeout(() => { goingOppRef.current = false; }, 2000);
    flushGiftBatchRef.current?.(); // bacha hua gift batch isi room ke host ko bhej do
    if (amGuest) leaveGuestSeat();
    try {
      router.replace({ pathname: "/videolive", params: { id: targetId, role: "viewer" } } as any);
    } catch (_) {
      goingOppRef.current = false;
    }
  };

  // ↕ Swipe up/down = dusre live me jao (sirf normal viewer)
  const liveSwipe = useLiveSwipe({
    db, roomId, router, blockedRef, mode: 'video',
    enabled: !isHost && !amGuest,
    onBeforeSwitch: () => {
      try { flushGiftBatchRef.current?.(); } catch (_) {}
    },
  });

  const tapHeartsRef = useRef<any>(null);
  const onScreenTap = (e?: any) => {
    Keyboard.dismiss();
    setEmojiOpen(false);
    // PK me viewer doosri side ke panel par tap kare -> us host ke live room me chala jaye
    if (!isHost && pkActive && !!pk?.opponentHostId && e?.nativeEvent) {
      const { pageX, pageY } = e.nativeEvent;
      if (pageY >= pkPanelTop && pageY <= pkPanelTop + pkPanelH) {
        // Doosri side ke panel par tap -> us host ke live room me chale jao (wahin gift de sakte ho)
        if (pageX >= pkPanelW) {
          goToOpponentRoom();
          return;
        }
      }
    }
    // tap ki jagah peela-gulabi dil (For You jaisa)
    if (e?.nativeEvent && e.nativeEvent.pageX != null) {
      tapHeartsRef.current?.burst(e.nativeEvent.pageX, e.nativeEvent.pageY);
    }
    sendLike();
  };


  useEffect(() => {
    return () => {
      if (likeTimerRef.current) {
        clearTimeout(likeTimerRef.current);
        flushLikes();
      }
    };
  }, []);

  // ----- REALTIME socket: likes (hearts) + viewer count -----
  useEffect(() => {
    if (!roomId) return;
    if (!isHost && (ghost === null || ghost)) return; // GHOST: socket nahi -> viewer count me nahi gina jata
    const rt = createLiveSocket({
      roomId,
      isHost,
      onLike: (n: number) => heartsRef.current?.spawn(Math.min(n, 4)),
      onViewers: (n: number, u?: string[] | null) => {
        setSocketViewers((p) => (p === n ? p : n));
        setSocketOnline((p) => {
          if (!u) return p === null ? p : null;
          if (p && p.size === u.length && u.every((x) => p.has(x))) return p; // same => re-render nahi
          return new Set(u);
        });
      },
      onStatus: (up: boolean) => {
        socketUpRef.current = up;
        setSocketUp(up);
        if (up) setTimeout(() => flushJoinFx(), 0); // entry socket judne se pehle likhi gayi ho
      },
      onFx: (m: any) => fxHandlerRef.current?.(m),
      // net/background se socket 2 min+ band raha -> server ne audience se hata diya -> wapas likho
      onRejoin: () => {
        const p = presencePayloadRef.current;
        if (isHost || !p || !db || !currentUid || movedAwayRef.current) return;
        setDoc(doc(db, "rooms", roomId, "audience", currentUid), { ...p, lastSeen: Date.now() }, { merge: true }).catch(() => {});
      },
      // EK ID = EK LIVE: yahi ID doosre phone se doosre live me gayi -> is live se bahar
      onMoved: () => {
        if (isHost || movedAwayRef.current) return;
        movedAwayRef.current = true;
        presencePayloadRef.current = null;
        try { Alert.alert("Live", "Your ID joined another live, so you were removed from here."); } catch (_) {}
        try { (router as any).canGoBack?.() ? router.back() : router.replace("/"); } catch (_) {}
      },
    });
    liveSocketRef.current = rt;
    return () => {
      if (sockLikeTimerRef.current) {
        clearTimeout(sockLikeTimerRef.current);
        sockLikeTimerRef.current = null;
      }
      const n = pendingSockLikesRef.current;
      pendingSockLikesRef.current = 0;
      if (n > 0) rt.sendLike(n); // bache hue likes na khoyen
      rt.close();
      if (liveSocketRef.current === rt) liveSocketRef.current = null;
      socketUpRef.current = false;
    };
  }, [roomId, isHost, ghost]);

  // ----- kicked by host / moderator -----
  // Pehle se purani (block nahi) kick entry ho to dobara aane par rok nahi; nayi kick ya blocked = bahar.
  useEffect(() => {
    if (isHost || !currentUid || !roomData || kickedHandledRef.current) return;
    if (meOfficial !== false) return; // official par kick ka asar nahi (null = abhi check ho raha)
    const k: any = roomData?.kicked?.[currentUid];
    const sig = k ? (k === true ? "legacy" : String(k.id || k.at || "x")) : "";
    const blocked = !!k && (k === true || !!k.blocked);
    if (kickBaselineRef.current === undefined) {
      kickBaselineRef.current = sig;
      if (!blocked) return;
    }
    if (!k) return;
    if (blocked || sig !== kickBaselineRef.current) {
      kickedHandledRef.current = true;
      Alert.alert("Removed", "You were removed from this live.");
      router.back();
    }
  }, [roomData?.kicked, currentUid, !!roomData, meOfficial]);

  // host ki Blocked List me ho to live me aa hi nahi sakta
  useEffect(() => {
    if (isHost || !db || !hostId || !currentUid) return;
    if (meOfficial !== false) return; // official ko host block list nahi rok sakti
    let alive = true;
    getDoc(doc(db, "users", hostId, "liveBlocked", currentUid))
      .then((sn) => {
        if (alive && sn.exists() && !kickedHandledRef.current) {
          kickedHandledRef.current = true;
          Alert.alert("Blocked", "The host has blocked you from this live.");
          router.back();
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [hostId, currentUid, isHost, meOfficial]);

  // profile card band hote hi Manage / Kick popup bhi band
  useEffect(() => {
    if (!profileCard) {
      setManageOpen(false);
      setKickDlg(false);
    }
  }, [profileCard]);

  // ----- moderation -----
  const canModerate = (t: any) =>
    isMod && !!t?.uid && t.uid !== currentUid && t.uid !== hostId && (isHost || !mods[t.uid]);

  const muteUser = async (t: any, mute: boolean) => {
    if (!db || !roomId) return;
    try {
      await updateDoc(doc(db, "rooms", roomId), { [`mutedUsers.${t.uid}`]: mute ? true : deleteField() });
    } catch (e) {
      __DEV__ && console.log("MUTE ERROR:", e);
    }
    setProfileCard(null);
  };

  // Kick Out (Tiki jaisa): "Add to Blocked List" ho to dobara kabhi nahi aa sakta,
  // warna sirf abhi nikalta hai (wapas aa sakta hai).
  const kickUser = async (t: any, block = false) => {
    if (!db || !roomId || !t?.uid) return;
    if (!(await guardNotOfficial(t.uid, 'kick'))) return; // official ko koi kick / block nahi kar sakta
    try {
      await updateDoc(doc(db, "rooms", roomId), {
        [`kicked.${t.uid}`]: { id: `${Date.now()}_${Math.floor(Math.random() * 1e6)}`, at: Date.now(), blocked: !!block },
      });
      deleteDoc(doc(db, "rooms", roomId, "audience", t.uid)).catch(() => {});
      if (block && hostId) {
        setDoc(doc(db, "users", hostId, "liveBlocked", t.uid), { uid: t.uid, name: t.name || "", at: Date.now() }).catch(() => {});
      }
    } catch (e) {
      __DEV__ && console.log("KICK ERROR:", e);
      showToast("Could not kick, please try again");
    }
    setKickDlg(false);
    setProfileCard(null);
  };

  // viewer list se Kick -> wahi Tiki wala confirm dialog
  const askKick = (t: any) => {
    setViewerListVisible(false);
    setProfileCard(t);
    setKickBlock(false);
    setTimeout(() => setKickDlg(true), 350);
  };

  const toggleMod = async (t: any) => {
    if (!isHost || !db || !roomId) return;
    try {
      await updateDoc(doc(db, "rooms", roomId), { [`mods.${t.uid}`]: mods[t.uid] ? deleteField() : true });
    } catch (e) {
      __DEV__ && console.log("MOD ERROR:", e);
    }
    setProfileCard(null);
  };

  // ----- chat lock (quick toggle) + delete all chats (host / moderators) -----
  const toggleChatLock = async () => {
    if (!isMod || !db || !roomId) return;
    try {
      await updateDoc(doc(db, "rooms", roomId as string), { chatLocked: !chatLocked });
    } catch (e) {
      __DEV__ && console.log("CHAT LOCK ERROR:", e);
    }
  };

  // ----- comment: delete (user = sirf apna, host / mod = koi bhi) + reply -----
  const canDeleteChat = (c: any) => !!c && !c.type && !!c.id && (isMod || (!!currentUid && c.senderId === currentUid));
  const deleteChatMsg = async (c: any) => {
    setChatMenu(null);
    if (!db || !roomId || !canDeleteChat(c)) return;
    setChatMessages((prev: any[]) => prev.filter((m: any) => m.id !== c.id)); // turant gayab
    try {
      await deleteDoc(doc(db, "rooms", roomId, "chats", c.id));
    } catch (e) {
      __DEV__ && console.log("DELETE CHAT ERROR:", e);
      setChatMessages((prev: any[]) =>
        prev.some((m: any) => m.id === c.id) ? prev : [...prev, c].sort((x: any, y: any) => Number(x.createdAt || 0) - Number(y.createdAt || 0))
      );
      showToast("Could not delete the comment");
    }
  };
  const startReply = (c: any) => {
    setChatMenu(null);
    if (!c || c.type) return;
    if (amMuted && !isMod) {
      Alert.alert("Muted", "The host has muted you in this live.");
      return;
    }
    if (chatLocked && !isMod) {
      Alert.alert("Chat is off", "The host has turned chat off for viewers.");
      return;
    }
    setReplyTo({
      id: c.id,
      uid: c.senderId || c.uid || "",
      name: c.senderName || c.username || "User",
      text: String(c.message || "").slice(0, 80),
    });
    setTimeout(() => setChatOpen(true), 120);
  };

  const deleteAllChats = () => {
    if (!isMod || !db || !roomId) return;
    Alert.alert("Delete all chats", "Remove every message from this live chat for everyone?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete all",
        style: "destructive",
        onPress: async () => {
          await clearRoomSubcollection("chats");
          setChatMessages([]);
        },
      },
    ]);
  };

  const submitReport = async (reason: string) => {
    const t = reportTarget;
    setReportTarget(null);
    if (!t || !db) return;
    try {
      await addDoc(collection(db, "reports"), {
        roomId,
        hostId: hostId || null,
        reporterId: currentUid,
        targetId: t.uid,
        targetName: t.name || "",
        reason,
        createdAt: Date.now(),
      });
      if (reason === VOICE_ABUSE_REASON) {
        reportVoiceAbuse(roomId as string, t.uid);
        return;
      }
      Alert.alert("Thanks", "Your report was sent. Our team will review it.");
    } catch (e) {
      Alert.alert("Report", "Could not send the report. Try again.");
    }
  };

  // ----- host settings (title / pinned message / chat on-off) -----
  const openSettings = () => {
    setTitleDraft(roomTitle);
    setPinDraft(pinnedText);
    setLockDraft(chatLocked);
    setSettingsVisible(true);
  };

  const saveSettings = async () => {
    if (!db || !roomId) return;
    try {
      await updateDoc(doc(db, "rooms", roomId), {
        title: titleDraft.trim().slice(0, 60),
        chatLocked: lockDraft,
        pinned: pinDraft.trim()
          ? { text: pinDraft.trim().slice(0, 140), by: currentName, at: Date.now() }
          : deleteField(),
      });
    } catch (e) {
      __DEV__ && console.log("SETTINGS ERROR:", e);
    }
    setSettingsVisible(false);
  };

  // ============================================================
  // GIFTING (same flow as LiveRoom.js)
  // ============================================================

  // ---------- PK side (Tiki style) ----------
  // Viewer apni side ke host ko hi gift de sakta hai. Doosri side par jana ho to
  // us panel par tap karo -> turant switch, koi await nahi. (Gift sheet me ab Switch button nahi hai,
  // taaki ek viewer dono hosts ko gift na bhej sake.)
  const switchPkSide = useCallback((to?: "me" | "opp") => {
    const next = to || (pkSideRef.current === "me" ? "opp" : "me");
    if (next === pkSideRef.current) return;
    pkSideRef.current = next;
    setPkSide(next);
    Animated.timing(pkSideAnim, {
      toValue: next === "me" ? 0 : 1,
      duration: 160,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, []);

  // PK khatam / naya PK -> wapas apni side par
  useEffect(() => {
    if (!showPk) {
      pkSideRef.current = "me";
      setPkSide("me");
      pkSideAnim.setValue(0);
    }
  }, [showPk, pk?.pkId]);

  // Friend = dono taraf follow. Sirf main follow karu to "Following".
  const iFollowId = (id: string) =>
    followingIds.has(id) || guestFollowed.has(id) || (id === hostId && isFollowing);
  const isFriendId = (id: string) => iFollowId(id) && followedByIds.has(id);

  // PK me dono hosts (aur viewers) ke liye: opponent / host ko follow kiya hai ya nahi (sirf ek getDoc)
  useEffect(() => {
    if (!db || !currentUid || !pk?.opponentHostId || !showPk) return;
    const ids = [pk.opponentHostId, hostId].filter((id: any) => id && id !== currentUid);
    let alive = true;
    ids.forEach((id: string) => {
      getDoc(doc(db, "users", currentUid, "following", id))
        .then((sn) => {
          if (alive && sn.exists()) setGuestFollowed((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
        })
        .catch(() => {});
      getDoc(doc(db, "users", currentUid, "followers", id))
        .then((sn) => {
          if (alive && sn.exists()) setFollowedByIds((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
        })
        .catch(() => {});
    });
    return () => {
      alive = false;
    };
  }, [pk?.opponentHostId, pk?.pkId, showPk, hostId, currentUid]);

  // Who can receive a gift here: ONLY the host of the side the viewer is on.
  // Gift hamesha is room ke host ko jata hai. Doosre host ko gift karna ho to uske PK panel par tap karke
  // uske live room me jao (goToOpponentRoom) - ek room se dono ko gift nahi ja sakta.
  const onOppSide = false;
  const giftUsers: any[] = [];
  if (onOppSide) {
    if (pk.opponentHostId !== currentUid) {
      giftUsers.push({ uid: pk.opponentHostId, name: pk.opponentName, img: pk.opponentImg });
    }
  } else if (hostId && hostId !== currentUid) {
    giftUsers.push({ uid: hostId, name: hostName, img: hostImg, verified: hostVerified, verifiedColor: hostVerifiedColor });
  }

  const openGiftModal = () => {
    if (ghostRef.current) { ghostNotice(); return; } // Hidden ID: ye kaam band
    if (!giftUsers.length) {
      Alert.alert("Gift", "There is nobody to send a gift to right now.");
      return;
    }
    setSelectedGiftUser(giftUsers[0].uid);
    setGiftModalVisible(true);
  };

  // ============================================================
  // SEND GIFT (LiveRoom.js jaisa):
  //  1) combo banner x1, x2, x3 turant (har tap par), full-screen animation tap ruke tab
  //  2) sheet band NAHI hoti -> lagatar 10-20 tap
  //  3) taps batch hote hain, ~1s me ek Firestore write
  // ============================================================
  const handleSendGift = (item: any, qtyArg: number = 1) => {
    let qty = Math.max(1, Math.floor(Number(qtyArg) || 1));
    const wantedQty = qty;
    const receiverId = giftUsers[0]?.uid;
    if (!receiverId || typeof receiverId !== "string") {
      Alert.alert("Gift", "Please select a user");
      return false;
    }

    const unitPrice = Number(item.price || 0);

    // balance = wallet - (abhi tak write na hue taps) - (write ho chuke par snapshot pending)
    const available = stars - pendingSpendRef.current - inflightSpendRef.current;
    if (unitPrice > 0) qty = Math.min(qty, Math.floor(available / unitPrice)); // jitne afford ho utne hi
    if (qty < 1) {
      Alert.alert("Gift", "Not enough T coins");
      return false;
    }
    const price = unitPrice * qty;

    // never gift yourself, and only users that are in the list
    if (receiverId === currentUid || !giftUsers.some((u) => u.uid === receiverId)) {
      Alert.alert("Gift", "Please select another user");
      return false;
    }

    // gift ya receiver badal gaya (PK me side switch) -> pehle purana batch bhej do
    const open = giftBatchRef.current;
    if (open && (open.item.id !== item.id || open.receiverId !== receiverId)) {
      flushGiftBatchRef.current?.();
    }

    const isComboContinue =
      lastGiftRef.current &&
      lastGiftRef.current.senderId === currentUid &&
      lastGiftRef.current.giftId === item.id &&
      lastGiftRef.current.receiverId === receiverId &&
      Date.now() - lastGiftRef.current.time < 3000;

    const startedCombo = !giftComboCountRef.current || !isComboContinue;
    if (startedCombo) giftComboCountRef.current = qty;
    else giftComboCountRef.current += qty;

    const comboCount = giftComboCountRef.current;

    lastGiftRef.current = { senderId: currentUid, giftId: item.id, receiverId, time: Date.now() };

    const _receiver = giftUsers.find((u) => u.uid === receiverId);
    const _receiverName =
      _receiver?.name ||
      audienceMap?.[receiverId]?.name ||
      audienceMap?.[receiverId]?.username ||
      "user";
    const _senderDisplay =
      currentRealName && currentRealName !== "User" ? currentRealName : currentName;

    if (giftLayerRef.current) {
      // 1) instant: combo banner x1, x2, x3 ... (har tap par)
      giftLayerRef.current.showCombo(
        {
          senderName: _senderDisplay,
          senderImg: currentAvatar || STABLE_AVATAR,
          senderId: currentUid,
          level: myLevel,
          receiverName: _receiverName,
          receiverId,
          giftId: item.id,
          giftName: item.name,
          count: comboCount,
        },
        onComboEnd
      );

      // 2) full-screen animation: tap ruke tab SIRF last gift ki chalegi
      if (item.animation) {
        giftLayerRef.current.playDeferred(item.animation, item.duration, 600, {
          senderName: _senderDisplay,
          senderImg: currentAvatar || STABLE_AVATAR,
          receiverName: _receiverName,
          giftName: item.name,
        });
      }
    }

    // PK: apna gift score par turant (Firestore aate hi asli score le leta hai)
    addPkBoost(pkSideFor(receiverId), price);

    // 3) local balance turant kam dikhe
    pendingSpendRef.current += price;
    giftPendingStore.set(pendingSpendRef.current);

    // 4) tap ko batch me jodo (Firestore write baad me, ek saath)
    if (!giftBatchRef.current) {
      giftBatchRef.current = {
        item,
        receiverId,
        receiverName: _receiverName,
        senderDisplay: _senderDisplay,
        taps: 0,
        comboCount: 0,
        chat: false,
      };
    }
    const batch = giftBatchRef.current;
    batch.taps += qty;
    batch.comboCount = comboCount;
    if (startedCombo) batch.chat = true; // chat line sirf combo ke pehle batch me

    // FAST: pehla tap TURANT Firestore me jata hai (pehle 1s rukta tha -> dusri taraf late dikhta tha).
    // Lagatar tap ho to max har 500ms me ek write (x count smooth badhta dikhe).
    const sinceWrite = Date.now() - lastGiftWriteAtRef.current;
    if (sinceWrite >= GIFT_WRITE_GAP) {
      flushGiftBatchRef.current?.();
    } else if (!giftFlushTimerRef.current) {
      giftFlushTimerRef.current = setTimeout(() => {
        flushGiftBatchRef.current?.();
      }, GIFT_WRITE_GAP - sinceWrite);
    }
    if (qty < wantedQty) Alert.alert("Gift", "Not enough T coins");
    return true;
  };

  const flushGiftBatch = () => {
    if (giftFlushTimerRef.current) {
      clearTimeout(giftFlushTimerRef.current);
      giftFlushTimerRef.current = null;
    }

    const batch = giftBatchRef.current;
    if (!batch) return;
    giftBatchRef.current = null;

    const total = Number(batch.item.price || 0) * batch.taps;
    pendingSpendRef.current = Math.max(0, pendingSpendRef.current - total);
    inflightSpendRef.current += total;

    // Own gift timestamp: mark as seen so the Firestore echo is ignored.
    const giftTimestamp = Math.max(Date.now(), lastGiftWriteAtRef.current + 1);
    lastGiftWriteAtRef.current = giftTimestamp;
    lastSeenGiftKeyRef.current = `${currentUid}_${giftTimestamp}`;

    // GIFT TURANT: socket se sabko abhi (Firestore liveGift saath me jata hai; echo dobara nahi chalega)
    try {
      const curPk = roomDataRef.current?.pk;
      const side = pkSideFor(batch.receiverId);
      liveSocketRef.current?.sendFx?.(
        "gift",
        {
          giftId: batch.item.id,
          giftName: batch.item.name,
          senderName: batch.senderDisplay,
          senderImg: currentAvatar || STABLE_AVATAR,
          senderLevel: myLevel,
          receiverId: batch.receiverId,
          receiverName: batch.receiverName,
          timestamp: giftTimestamp,
          comboCount: batch.comboCount,
          ...(side ? { pk: { pkId: curPk.pkId, toHostId: batch.receiverId, amount: total } } : {}),
        },
        side ? curPk?.opponentRoomId || undefined : undefined
      );
    } catch (_) {}

    sendGiftInBackground({
      item: batch.item,
      receiverId: batch.receiverId,
      receiverName: batch.receiverName,
      senderDisplay: batch.senderDisplay,
      comboCount: batch.comboCount,
      taps: batch.taps,
      chat: batch.chat,
      giftTimestamp,
    });
  };
  flushGiftBatchRef.current = flushGiftBatch;

  // room chhodte waqt bacha hua batch bhi bhej do (stars kat chuke hain)
  useEffect(() => () => {
    flushGiftBatchRef.current?.();
  }, []);

  const handleSendGiftRef = useRef<any>(null);
  handleSendGiftRef.current = handleSendGift;
  const stableSendGift = useCallback((item: any) => handleSendGiftRef.current?.(item), []);
  const stableSelectGift = useCallback((item: any) => setGiftSelId(item.id), []);
  // Send button: selected gift ko giftQty baar bhejo (stars kam pade to wahin ruk jata hai)
  const comboRef = useRef<any>(null);
  const comboItemRef = useRef<any>(null);
  // Combo button tap: wahi gift, wahi qty dobara (true = gaya, false = stars kam / user nahi)
  const comboTap = () => {
    const c = comboItemRef.current;
    if (!c) return false;
    return handleSendGiftRef.current?.(c.item, c.qty) === true;
  };
  // Tiki jaisa bottom bar ka gulab: ek tap = host ko 1 Rose, phir Combo button (aur tap karte raho)
  const sendQuickRose = () => {
    const rose: any = gifts.find((g: any) => String(g.id).toLowerCase() === "rose");
    if (!rose) return;
    if (!giftUsers.length) {
      Alert.alert("Gift", "There is nobody to send a gift to right now.");
      return;
    }
    const ok = handleSendGiftRef.current?.(rose, 1);
    if (ok) {
      comboItemRef.current = { item: rose, qty: 1 };
      comboRef.current?.start();
    }
  };
  const sendSelectedGift = () => {
    const item = gifts.find((g: any) => String(g.id) === String(giftSelId)) || gifts[0];
    if (!item) return;
    // SMOOTH: pehle 999 baar loop chalta tha (UI hang). Ab ek hi call me poori qty.
    const ok = handleSendGiftRef.current?.(item, giftQty);
    if (ok) {
      // Tiki jaisa: sheet band + Combo button (3s countdown, 10 tak tap)
      comboItemRef.current = { item, qty: giftQty };
      closeGiftModal();
      comboRef.current?.start();
    }
  };

  const sendGiftInBackground = async ({
    item,
    receiverId,
    receiverName,
    senderDisplay,
    comboCount,
    taps = 1,
    chat = false,
    giftTimestamp,
  }: any) => {
    if (!db || !roomId || !currentUid) return;

    // taps = is batch me kitne gift tap hue -> total price ek hi write me
    const price = Number(item.price || 0) * taps;
    const roomRef = doc(db, "rooms", roomId);
    const receiverWalletRef = doc(db, "wallets", receiverId);
    const receiverUserRef = doc(db, "users", receiverId);

    // seatStars + liveGift (+ PK score) in ONE write → one snapshot per gift
    const roomUpdate: any = {
      [`seatStars.${receiverId}`]: increment(price),
      // per-live ranking (shown in the Top Gifters sheet)
      [`roomGifters.${currentUid}.uid`]: currentUid,
      [`roomGifters.${currentUid}.name`]: senderDisplay,
      [`roomGifters.${currentUid}.img`]: currentAvatar || STABLE_AVATAR,
      [`roomGifters.${currentUid}.level`]: myLevel,
      [`roomGifters.${currentUid}.verified`]: myVerified,
      [`roomGifters.${currentUid}.verifiedColor`]: normTickColor(myVerifiedColor),
      [`roomGifters.${currentUid}.stars`]: increment(price),
      liveGift: {
        giftId: item.id,
        giftName: item.name,
        senderId: currentUid,
        senderName: senderDisplay,
        senderImg: currentAvatar || STABLE_AVATAR,
        senderLevel: myLevel,
        receiverId,
        receiverName,
        timestamp: giftTimestamp,
        comboCount,
      },
    };

    // INSTANT STAR / PK FIX: pehle order tha -> PK bonus transaction (wait) -> server charge (Render,
    // 2-5 sec wait) -> PHIR seatStars / pk.score. Isliye gift ke baad star der se badhte the aur us beech
    // PK koi aur jeet leta tha. Ab seatStars + pk.score TURANT likhte hain, server charge saath-saath.
    // Server mana kare to jo joda tha wapas ghata dete hain. PK first-gift bonus charge ke baad alag se.
    const curPk = roomDataRef.current?.pk;
    const rollback: any = {
      [`seatStars.${receiverId}`]: increment(-price),
      [`roomGifters.${currentUid}.stars`]: increment(-price),
    };
    let oppRef: any = null;
    let oppUpdate: any = null;
    let bonusTarget: any = null; // PK first-gift bonus kis room ke pk.score me jayega
    let bonusAuth: any = null;
    if (curPk?.status === "active") {
      // who supports which side (top-3 avatars on every PK panel)
      const supporter = {
        [`pk.gifters.${currentUid}.uid`]: currentUid,
        [`pk.gifters.${currentUid}.name`]: senderDisplay,
        [`pk.gifters.${currentUid}.img`]: currentAvatar || STABLE_AVATAR,
        [`pk.gifters.${currentUid}.stars`]: increment(price),
      };
      const isPkSide = receiverId === roomDataRef.current?.hostId || receiverId === curPk.opponentHostId;
      const fbTaken =
        curPk.firstBonus?.[receiverId] === curPk.pkId || oppRoom?.pk?.firstBonus?.[receiverId] === curPk.pkId;
      if (receiverId === roomDataRef.current?.hostId) {
        roomUpdate["pk.score"] = increment(price);
        Object.assign(roomUpdate, supporter);
        rollback["pk.score"] = increment(-price);
        rollback[`pk.gifters.${currentUid}.stars`] = increment(-price);
        bonusTarget = roomRef;
      } else if (receiverId === curPk.opponentHostId && curPk.opponentRoomId) {
        oppRef = doc(db, "rooms", curPk.opponentRoomId);
        oppUpdate = { "pk.score": increment(price), ...supporter };
        bonusTarget = oppRef;
      }
      if (curPk.pkId && isPkSide && receiverId && !fbTaken && bonusTarget) {
        const authId = curPk.opponentRoomId && curPk.opponentRoomId < roomId ? curPk.opponentRoomId : roomId;
        bonusAuth = { ref: doc(db, "rooms", authId), pkId: curPk.pkId };
      } else {
        bonusTarget = null;
      }
    }

    const okOrFalse = (pr: Promise<any>, tag: string) =>
      pr.then(() => true, (e: any) => { console.warn(tag, e?.code, e?.message); return false; });
    const roomWrite = okOrFalse(updateDoc(roomRef, roomUpdate), "GIFT ROOM WRITE FAILED:");
    const oppWrite = oppRef ? okOrFalse(updateDoc(oppRef, oppUpdate), "PK OPP WRITE FAILED:") : Promise.resolve(false);

    // PAISA SERVER PAR: stars server transaction me kat-te hain (phone wallet nahi chhoota).
    try {
      await chargeLiveGift({ roomId, giftId: item.id, taps, receiverIds: [receiverId] });
    } catch (e0: any) {
      let e: any = e0;
      console.warn("GIFT CHARGE FAILED:", e?.code, e?.status, e?.message);
      const undo = async () => {
        inflightSpendRef.current = Math.max(0, inflightSpendRef.current - price);
        giftPendingStore.set(pendingSpendRef.current);
        showToast(e?.code === "NO_STARS" ? "Not enough T coins" : "⚠️ Gift failed (server), please try again");
        addPkBoost(pkSideFor(receiverId), -price); // PK display se wapas
        if (await roomWrite) updateDoc(roomRef, rollback).catch(() => {});
        if (oppRef && (await oppWrite)) {
          updateDoc(oppRef, {
            "pk.score": increment(-price),
            [`pk.gifters.${currentUid}.stars`]: increment(-price),
          }).catch(() => {});
        }
      };
      if (isGiftRefused(e)) { await undo(); return; }
      // jawab pakka nahi (net / server dheema) -> stars / PK score mat ghatao, peeche se pakka karo
      confirmGiftLater(e, (e2: any) => { e = e2 || e; undo(); });
    }
    if (!(await roomWrite)) {
      // paisa kat chuka -> ek baar aur (stars / animation dikhne chahiye)
      try { await updateDoc(roomRef, roomUpdate); } catch (e: any) { console.warn("GIFT ROOM WRITE RETRY FAILED:", e?.code); }
    }
    if (oppRef && !(await oppWrite)) {
      try { await updateDoc(oppRef, oppUpdate); } catch (e: any) { console.warn("PK OPP WRITE RETRY FAILED:", e?.code); }
    }

    const jobs: Promise<any>[] = [];

    // PK ka PEHLA gift HAR SIDE ke liye -> us side ke PK score me ek gift ka extra (2x). Ab ye charge ke
    // baad background me hota hai (pehle isi transaction ki wajah se har PK gift late hota tha).
    if (bonusAuth && bonusTarget) {
      jobs.push((async () => {
        const got = await runTransaction(db, async (tx: any) => {
          const snap = await tx.get(bonusAuth.ref);
          const apk = snap.exists() ? snap.data()?.pk : null;
          if (!apk || apk.status !== "active") return false;
          if (apk.firstBonus && apk.firstBonus[receiverId] === bonusAuth.pkId) return false;
          tx.update(bonusAuth.ref, { [`pk.firstBonus.${receiverId}`]: bonusAuth.pkId });
          return true;
        });
        if (got) await updateDoc(bonusTarget, { "pk.score": increment(Number(item.price || 0)) });
      })());
    }

    // chat line only once per combo (avoid spam)
    if (chat) {
      jobs.push(
        addDoc(collection(db, "rooms", roomId, "chats"), {
          type: "gift",
          senderId: currentUid,
          qty: 1,
          senderName: senderDisplay,
          username: currentName,
          userImg: currentAvatar || STABLE_AVATAR,
          level: myLevel,
          verified: myVerified,
          verifiedColor: normTickColor(myVerifiedColor),
          receiverName,
          giftId: item.id,
          giftName: item.name,
          comboCount,
          createdAt: Date.now(),
        })
      );
    }

    // one failing write must not cancel the others
    const results = await Promise.allSettled(jobs);
    results.forEach((r, idx) => {
      if (r.status === "rejected") __DEV__ && console.log("GIFT WRITE FAILED #" + idx, (r as any).reason?.code, (r as any).reason?.message);
    });
  };

  // ============================================================
  // RENDER
  // ============================================================

  const levelTheme = getLevelTheme(hostLevel);

  const showLocalVideo = isHost && localReady;
  const showRemoteVideo = !isHost && hostRemoteUid != null;
  hostRemoteUidRef.current = hostRemoteUid;

  const pkPanelW = width / 2;
  const pkPanelH = pkPanelHFixed; // Tiki ratio 1.547
  const safeTop = Math.max(insets.top, 24);
  // Tiki: score bar starts ~13% from the top (below the header with a gap), panels sit right under it.
  const pkBarTop = Math.round(Math.max(safeTop + 74, height * 0.128));
  const pkPanelTop = pkBarTop + PK_BAR_H;

  const myResult = pk?.result; // "win" | "lose" | "draw" — from THIS room's point of view
  const oppResult = myResult === "win" ? "lose" : myResult === "lose" ? "win" : myResult;
  const resultText = (r?: string) => (r === "win" ? "WIN 🏆" : r === "lose" ? "LOSE" : r === "draw" ? "DRAW" : "");

  const filterLabel = FILTERS.find((f) => f.id === filterId)?.label || "Filter";

  const agoraFailed = /^(Failed|Error)/.test(agoraStatus);
  const retryAgora = () => {
    setAgoraStatus(isHost ? "Starting camera..." : "Connecting to live...");
    setAgoraRetry((k) => k + 1);
  };

  const menuItems: any[] = isHost
    ? [
        { key: "flip", label: "Flip", icon: <Ionicons name="camera-reverse-outline" size={24} color="#fff" />, onPress: flipCamera },
        {
          key: "mic",
          label: micMuted ? "Unmute" : "Mute",
          active: micMuted,
          icon: <Ionicons name={micMuted ? "mic-off" : "mic"} size={24} color="#fff" />,
          onPress: toggleMic,
        },
        {
          key: "music",
          label: "Music",
          active: !!music.playing,
          icon: <Ionicons name="musical-notes" size={24} color={music.playing ? "#2ee6a6" : "#fff"} />,
          onPress: () => setMusicSheetVisible(true),
        },
        // TIKI JAISA: Setup = upar ⚙️ | Top gifters = coin par tap | Viewers = upar photos | Guests = neeche 🔗
      ]
    : [
        ...(amGuest
          ? [
              {
                key: "gmic",
                label: hostMutedMe ? "Muted by host" : guestMicOn ? "Mute" : "Unmute",
                active: hostMutedMe || !guestMicOn,
                icon: <Ionicons name={hostMutedMe || !guestMicOn ? "mic-off" : "mic"} size={24} color="#fff" />,
                onPress: toggleGuestMic,
              },
              {
                key: "gcam",
                label: guestCamOn ? "Camera off" : "Camera on",
                active: guestCamOn,
                icon: <Ionicons name={guestCamOn ? "videocam" : "videocam-off"} size={24} color="#fff" />,
                onPress: toggleGuestCam,
              },
              ...(guestCamOn
                ? [{ key: "gflip", label: "Flip", icon: <Ionicons name="camera-reverse-outline" size={24} color="#fff" />, onPress: () => { try { agoraEngineRef.current?.switchCamera(); } catch (_) {} } }]
                : []),
              {
                key: "gleave",
                label: "Leave call",
                icon: <MaterialCommunityIcons name="phone-hangup" size={24} color="#fff" />,
                onPress: leaveGuestSeat,
              },
            ]
          : []),
        {
          key: "sound",
          label: soundMuted ? "Sound off" : "Sound",
          active: soundMuted,
          icon: <Ionicons name={soundMuted ? "volume-mute" : "volume-high"} size={24} color="#fff" />,
          onPress: toggleSound,
        },
        // Like = screen par tap | Top gifters = coin par tap | Viewers = upar photos
        {
          key: "report",
          label: "Report",
          icon: <Ionicons name="flag-outline" size={24} color="#fff" />,
          onPress: () => hostId && setReportTarget({ uid: hostId, name: hostName }),
        },
      ];

  // SMOOTH: PK list ke rows (map + sort) pehle HAR render par ban rahe the, sheet band ho tab bhi.
  // Ab sirf jab sheet khuli ho aur data badle tab (useMemo).
  const pkRows = React.useMemo(() => {
    if (!pkListVisible) return { friendRows: [] as any[], friendsLive: 0, recommended: [] as any[] };
    const liveByHost = new Map<string, any>(pkCandidates.map((c: any) => [c.hostId, c]));
    const friendRank = (r: any) => (r.offline ? 2 : r.busy ? 1 : 0);
    // 1) every friend who is live right now (even if not in the first PK_FRIEND_LIMIT profiles)
    const liveFriendRows = pkCandidates.filter((c: any) => friendIdSet.has(c.hostId));
    // 2) friends who are not live
    const offlineFriendRows = friendsList
      .filter((f: any) => !liveByHost.has(f.uid))
      .map((f: any) => ({
        id: `off_${f.uid}`,
        hostId: f.uid,
        name: f.name,
        img: f.img,
        offline: true,
        viewers: 0,
        stars: 0,
      }));
    const friendRows = [...liveFriendRows, ...offlineFriendRows].sort((x: any, y: any) => friendRank(x) - friendRank(y));
    const friendsLive = friendRows.filter((r: any) => !r.offline && !r.busy).length;
    const recommended = pkCandidates
      .filter((c: any) => !c.busy && !friendIdSet.has(c.hostId))
      .slice()
      .sort((a: any, b: any) => b.viewers - a.viewers);
    return { friendRows, friendsLive, recommended };
  }, [pkListVisible, pkCandidates, friendsList, friendIdSet]);
  const pkFriendRows = pkRows.friendRows;
  const pkFriendsLive = pkRows.friendsLive;
  const pkRecommended = pkRows.recommended;

  const renderPkRow = (item: any) => {
    const off = !!item.offline;
    const busy = !!item.busy;
    const canInvite = !off && !busy;
    return (
      <View key={item.id} style={[styles.pkListRow, (off || busy) && { opacity: off ? 0.55 : 0.85 }]}>
        <View>
          <ExpoImage source={{ uri: item.img }} style={styles.pkListAva} cachePolicy="memory-disk" transition={0} />
          {!off && !busy && <View style={styles.pkLiveDot} />}
        </View>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.pkListName} numberOfLines={1}>
            {item.name}
          </Text>
          {off ? (
            <Text style={[styles.pkListStat, { marginLeft: 0, marginTop: 3 }]}>Offline</Text>
          ) : busy ? (
            <Text style={[styles.pkListStat, { marginLeft: 0, marginTop: 3, color: "#FF8A4C" }]}>
              {item.busy === "In PK" ? "Playing PK" : item.busy}
            </Text>
          ) : (
            <View style={{ flexDirection: "row", alignItems: "center", marginTop: 3 }}>
              <Text style={[styles.pkListStat, { marginLeft: 0, marginRight: 10, color: "#2ee6a6", fontWeight: "700" }]}>Online</Text>
              <Ionicons name="people" size={11} color="#9aa0b4" />
              <Text style={styles.pkListStat}>{fmtK(item.viewers)}</Text>
              {/* PK list me STAR (T coin sirf upar) */}
              <Ionicons name="star" size={11} color="#FFB800" style={{ marginLeft: 12 }} />
              <Text style={styles.pkListStat}>{fmtK(item.stars)}</Text>
            </View>
          )}
        </View>
        <TouchableOpacity
          style={[styles.inviteYellow, !canInvite && styles.inviteGrey, pkBusy && { opacity: 0.5 }]}
          disabled={!canInvite || pkBusy}
          onPress={() => sendPkInvite(item)}
        >
          <Text
            numberOfLines={1}
            style={[styles.inviteYellowTxt, !canInvite && { color: "#9aa0b4", fontSize: 11 }]}
          >
            {off ? "Offline" : busy ? (item.busy === "In PK" ? "Off" : item.busy) : "Invite"}
          </Text>
        </TouchableOpacity>
      </View>
    );
  };

  const mainVideoArea = () => {
    if (showLocalVideo) return <RtcSurfaceView style={StyleSheet.absoluteFill} canvas={{ uid: 0 }} />;
    if (showRemoteVideo)
      return <RtcSurfaceView style={StyleSheet.absoluteFill} canvas={{ uid: hostRemoteUid as number }} />;
    // VIEWER (TikTok jaisa): video aane tak kaali screen + bada spinner NAHI ->
    // host ka cover / DP dhundhla (blur) poori screen par + beech me DP + chhota "Connecting".
    const waitCover = !isHost ? roomData?.roomCover || preview?.cover || roomData?.hostImg || preview?.hostImg || "" : "";
    if (waitCover && !agoraFailed) {
      return (
        <View style={[StyleSheet.absoluteFill, styles.loadingBg]}>
          <ExpoImage
            source={{ uri: waitCover }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            blurRadius={18}
            cachePolicy="memory-disk"
            transition={0}
          />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.35)" }]} />
          <FastImage
            uri={hostImg}
            uid={roomData?.hostId || hostId}
            fallback={STABLE_AVATAR}
            style={{ width: 84, height: 84, borderRadius: 42, borderWidth: 2, borderColor: "rgba(255,255,255,0.85)" }}
            transition={0}
          />
          {/* TIKTOK JAISA: "Connecting..." likha nahi; der lage tab hi chhota spinner */}
          <DelayedSpinner style={{ marginTop: 14 }} />
        </View>
      );
    }
    return (
      <View style={[StyleSheet.absoluteFill, styles.loadingBg]}>
        {isHost || agoraStatus !== "Live" ? (
          <>
            {!agoraFailed && <ActivityIndicator size="large" color="#F71084" />}
            {/* viewer ko "Connecting to live..." nahi likha; sirf fail hone par wajah + Retry */}
            {(isHost || agoraFailed) && <Text style={styles.loadingText}>{agoraStatus}</Text>}
            {agoraFailed && (
              <TouchableOpacity style={styles.retryBtn} onPress={retryAgora}>
                <Text style={styles.retryBtnTxt}>Retry</Text>
              </TouchableOpacity>
            )}
          </>
        ) : (
          <>
            <Ionicons name="videocam-off-outline" size={40} color="#555" />
            <Text style={styles.loadingText}>Waiting for host's camera...</Text>
          </>
        )}
      </View>
    );
  };

  const pausedOverlay = (label: string, style?: any, showAvatar = true) => (
    <View pointerEvents="none" style={[styles.pausedOverlay, style]}>
      {showAvatar ? (
        <FastImage uri={hostImg} uid={roomData?.hostId || hostId} fallback={STABLE_AVATAR} style={styles.pausedAvatar} transition={0} />
      ) : (
        <View style={styles.pkBadge}>
          <Text style={styles.pkBadgeTxt}>PK</Text>
        </View>
      )}
      <Text style={styles.pausedText}>{label}</Text>
    </View>
  );

  return (
    <LiveSwipeShell swipe={liveSwipe}>
    <View style={styles.container}>
      <StatusBar translucent backgroundColor="transparent" barStyle="light-content" />

      <BackgroundStage camFrontRef={camFrontRef} hostImg={hostImg} hostRemoteUid={hostRemoteUid} hostVideoOff={hostVideoOff} isHost={isHost} mainVideoArea={mainVideoArea} myResult={myResult} oppRemoteUid={oppRemoteUid} oppVideoOn={oppVideoOn} hostVideoOn={!!(hostRemoteUid != null && remoteVideoOn[hostRemoteUid as number])} oppResult={oppResult} oppRoom={oppRoom} pausedOverlay={pausedOverlay} pk={pk} pkActive={pkActive} pkBarAnim={pkBarAnim} pkBarTop={pkBarTop} pkConn={pkConn} pkEnded={pkEnded} pkPanelH={pkPanelH} pkPanelTop={pkPanelTop} pkPanelW={pkPanelW} pkSideAnim={pkSideAnim} showLocalVideo={showLocalVideo} showPk={showPk} showRemoteVideo={showRemoteVideo} shownMy={shownMy} shownOpp={shownOpp} videoOff={videoOff} />

      {/* tap anywhere on the video = send a heart */}
      <View style={StyleSheet.absoluteFill} {...liveSwipe.panHandlers}>
        <TouchableWithoutFeedback onPress={onScreenTap}>
          <View style={StyleSheet.absoluteFill} />
        </TouchableWithoutFeedback>
      </View>
      <TapHearts ref={tapHeartsRef} />

      {/* PK ke baad 5 sec: yellow "Start PK" (Tiki) -> tap overlay ke UPAR */}
      {isHost && pkEnded && showStartPk && (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={onStartPkAgain}
          style={[styles.startPkBtn, { top: pkPanelTop + pkPanelH - 28, left: width / 2 - 113 }]}
        >
          <Text style={styles.startPkTxt}>Start PK</Text>
        </TouchableOpacity>
      )}

      <PkPills currentUid={currentUid} followGuest={followGuest} hostId={hostId} hostImg={hostImg} hostName={hostName} iFollowId={iFollowId} isFriendId={isFriendId} oppMuted={oppMuted} oppRemoteUid={oppRemoteUid} pk={pk} pkActive={pkActive} pkPanelH={pkPanelH} pkPanelTop={pkPanelTop} pkPanelW={pkPanelW} showPk={showPk} toggleOppMute={toggleOppMute} />

      {/* soft top/bottom scrims so the white text stays readable */}
      {!showPk && (
        <>
          <LinearGradient pointerEvents="none" colors={["rgba(0,0,0,0.5)", "rgba(0,0,0,0)"]} style={styles.topScrim} />
          <LinearGradient pointerEvents="none" colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.55)"]} style={styles.bottomScrim} />
        </>
      )}

      <GuestTiles currentUid={currentUid} followGuest={followGuest} followingIds={followingIds} guestCamOn={guestCamOn} guestFollowed={guestFollowed} guestList={guestList} guestMicOn={guestMicOn} guestPublishingRef={guestPublishingRef} hostId={hostId} hostMutedMe={hostMutedMe} insets={insets} isFollowing={isFollowing} isHost={isHost} myVerified={myVerified} myVerifiedColor={myVerifiedColor} onGuestTilePress={onGuestTilePress} remoteVideoOn={remoteVideoOn} showPk={showPk} />

      <TopHeader currentUid={currentUid} followBusy={followBusy} headerFive={headerFive} hostId={hostId} hostImg={hostImg} hostLevel={hostLevel} hostMicMuted={hostMicMuted} hostName={hostName} hostStars={hostStars} hostVerified={hostVerified} hostVerifiedColor={hostVerifiedColor} isFollowing={isFollowing} isHost={isHost} netQuality={netQuality} openHostCard={openHostCard} roomStartTime={roomStartTime} safeTop={safeTop} setExitModalVisible={setExitModalVisible} setProfileCard={setProfileCard} setViewerListVisible={setViewerListVisible} showPk={showPk} toggleFollowHost={toggleFollowHost} viewerCount={viewerCount} openRank={() => setRankVisible(true)} openSettings={openSettings} chatLocked={chatLocked} />

      {/* title / pinned message / weak network */}
      {!showPk && (!!roomTitle || !!pinnedText || netQuality >= 4 || (autoLow && !isHost)) && (
        <View pointerEvents="none" style={styles.infoWrap}>
          {!!roomTitle && (
            <View style={styles.titlePill}>
              <Text numberOfLines={1} style={styles.titleTxt}>
                {roomTitle}
              </Text>
            </View>
          )}
          {!!pinnedText && (
            <View style={styles.pinPill}>
              <Text style={{ fontSize: 12 }}>📌</Text>
              <Text numberOfLines={2} style={styles.pinTxt}>
                {pinnedText}
              </Text>
            </View>
          )}
          {netQuality >= 4 ? (
            <View style={styles.netPill}>
              <Text style={styles.netTxt}>⚠ {isHost ? "Your network is weak" : "Weak connection"}</Text>
            </View>
          ) : autoLow && !isHost ? (
            <View style={styles.netPill}>
              <Text style={styles.netTxt}>Auto quality: Low (smooth on weak network)</Text>
            </View>
          ) : null}
        </View>
      )}

      {/* host: camera is on but the channel isn't live yet */}
      {isHost && localReady && agoraStatus !== "Live" && (
        <TouchableOpacity
          activeOpacity={agoraFailed ? 0.7 : 1}
          onPress={agoraFailed ? retryAgora : undefined}
          style={styles.statusPill}
        >
          {!agoraFailed && <ActivityIndicator size="small" color="#fff" />}
          <Text style={styles.statusPillTxt} numberOfLines={1}>
            {agoraFailed ? agoraStatus : `${agoraStatus} viewers can't see you yet`}
          </Text>
          {agoraFailed && <Text style={styles.pkWaitCancel}>Retry</Text>}
        </TouchableOpacity>
      )}

      {/* PK invite waiting pill (inviter) */}
      {isHost && pkInvited && !matching && (
        <View style={styles.pkWaitPill}>
          <ActivityIndicator size="small" color="#fff" />
          <Text style={styles.pkWaitPillTxt}>Waiting for {pk?.opponentName || "host"}...</Text>
          <TouchableOpacity onPress={cancelPkInvite}>
            <Text style={styles.pkWaitCancel}>Cancel</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* ================= CHAT OVERLAY ================= */}
      <FlatList
        ref={chatListRef}
        data={chatListData}
        inverted
        keyExtractor={chatKeyExtractor}
        renderItem={renderChat}
        maxToRenderPerBatch={6}
        updateCellsBatchingPeriod={40}
        ListFooterComponent={
          <View style={styles.welcomeBox}>
            <Text style={styles.welcomeTxt}>{WELCOME_TEXT}</Text>
          </View>
        }
        style={chatListStyle}
        onLayout={(e) => setChatH(Math.round(e.nativeEvent.layout.height))}
        showsVerticalScrollIndicator={false}
        initialNumToRender={10}
        windowSize={5}
        removeClippedSubviews={false}
      />

      {/* ================= FLOATING HEARTS ================= */}
      <HeartsLayer ref={heartsRef} bottom={96 + keyboardHeight} />

      {/* ================= GIFT COMBO BUTTON (Tiki jaisa) ================= */}
      <ComboButton
        ref={comboRef}
        bottom={(Platform.OS === "android" ? insets.bottom + 8 : insets.bottom) + 8 + keyboardHeight}
        onTap={comboTap}
      />

      <BottomControls sendQuickRose={sendQuickRose} filterId={filterId} setFilterModalVisible={setFilterModalVisible} amGuest={amGuest} chatInputRef={chatInputRef} chatOpen={chatOpen} handleSendChat={handleSendChat} handleShare={handleShare} insets={insets} isHost={isHost} keyboardHeight={keyboardHeight} matchMini={matchMini} matchStartRef={matchStartRef} matching={matching} myReqPending={myReqPending} onPkButton={onPkButton} openChat={openChat} openGiftModal={openGiftModal} pendingRequests={pendingRequests} pkActive={pkActive} sendGuestRequest={openJoinSheet} setEmojiOpen={setEmojiOpen} setGuestSheetVisible={setGuestSheetVisible} setMatchMini={setMatchMini} setMenuVisible={setMenuVisible} showInvite={showInvite} showPk={showPk} />


      {!chatOpen && keyboardHeight === 0 && eventVisible() && (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => router.push("/event" as any)}
        style={{ position: "absolute", right: 7, bottom: (Platform.OS === "android" ? insets.bottom + 8 : insets.bottom) + 62, width: 56, alignItems: "center", zIndex: 50, elevation: 50 }}
      >
        <Image
          source={require("../assets/images/topking-logo.webp")}
          style={{ width: 44, height: 44, borderRadius: 10, borderWidth: 1.5, borderColor: "#FFD700", backgroundColor: "#fff" }}
          resizeMode="cover"
        />
        <Text style={{ color: "#fff", fontSize: 9, fontWeight: "800", textAlign: "center", marginTop: 2, textShadowColor: "rgba(0,0,0,0.9)", textShadowRadius: 3 }} numberOfLines={1}>
          TopKing Event
        </Text>
      </TouchableOpacity>
      )}

      {!!replyTo && chatOpen && (
        <View
          style={[
            styles.replyBar,
            { bottom: keyboardHeight + 58 + (Platform.OS === "android" ? insets.bottom + 8 : insets.bottom) + (emojiOpen ? 52 : 0) },
          ]}
        >
          <Ionicons name="arrow-undo" size={14} color="#F71084" />
          <Text numberOfLines={1} style={styles.replyBarTxt}>
            Replying to <Text style={{ fontWeight: "800" }}>{replyTo.name}</Text>: {replyTo.text}
          </Text>
          <TouchableOpacity hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} onPress={() => setReplyTo(null)}>
            <Ionicons name="close" size={16} color="#fff" />
          </TouchableOpacity>
        </View>
      )}

      {emojiOpen && chatOpen && (
        <View
          style={[
            styles.emojiStrip,
            { bottom: keyboardHeight + 60 + (Platform.OS === "android" ? insets.bottom + 8 : insets.bottom) },
          ]}
        >
          {QUICK_EMOJIS.map((e) => (
            <TouchableOpacity key={e} onPress={() => chatInputRef.current?.append?.(e)}>
              <Text style={{ fontSize: 24, marginHorizontal: 6 }}>{e}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {!!toast && (
        <View
          pointerEvents="none"
          style={[
            styles.toastWrap,
            { bottom: 64 + keyboardHeight + (Platform.OS === "android" ? insets.bottom + 8 : insets.bottom) },
          ]}
        >
          <View style={styles.toastPill}>
            <View style={styles.toastIcon}>
              <Ionicons name="checkmark" size={14} color="#111" />
            </View>
            <Text style={styles.toastTxt}>{toast}</Text>
          </View>
        </View>
      )}

      {!showPk && hostId ? <HostGiftSpot hostId={hostId} /> : null}
      <LiveAwaySync roomId={roomId} room={roomData} myUid={currentUid} onSeat={!isHost && amGuest} />

      {/* ================= GIFT ANIMATION + BANNERS ================= */}
      <GiftLayer
        ref={giftLayerRef}
        comboTop={pkPanelTop + pkPanelH + 4} // PK ho ya na ho, hamesha PK panel ke niche se
        // PK: gift animation upar (banners ke upar se overlap hoga, touch-through hai) + bada size
        animTop={showPk ? pkPanelTop + pkPanelH + 44 - 65 : undefined}
        animSize={showPk ? Math.min(width * 0.9, 360) : undefined}
      />

      {/* ================= JOIN ENTRY ANIMATION (LiveRoom jaisa: frame + tick) ================= */}
      {joinBanner && (
        <JoinEntry
          key={joinBanner._k}
          data={joinBanner}
          variant={JOIN_ANIM_VARIANT}
          onDone={handleJoinDone}
          pillBottom={96 + keyboardHeight + chatH + 6}
        />
      )}

      <ExitModal confirmExit={confirmExit} exitModalVisible={exitModalVisible} isHost={isHost} setExitModalVisible={setExitModalVisible} />

      <GiftModal closeGiftModal={closeGiftModal} giftModalAnim={giftModalAnim} giftModalVisible={giftModalVisible} giftPageIdx={giftPageIdx} giftQty={giftQty} giftSelId={giftSelId} goRecharge={goRecharge} insets={insets} myTotalSpent={myTotalSpent} myWalletLevel={myWalletLevel} sendSelectedGift={sendSelectedGift} setGiftPageIdx={setGiftPageIdx} setGiftQty={setGiftQty} stableSelectGift={stableSelectGift} stars={stars} />

      <ViewerListModal askKick={askKick} audienceArray={audienceArray} audienceSorted={audienceSorted} canModerate={canModerate} chatLocked={chatLocked} deleteAllChats={deleteAllChats} hostId={hostId} hostImg={hostImg} hostName={hostName} isMod={isMod} mods={mods} mutedUsers={mutedUsers} openHostCard={openHostCard} setProfileCard={setProfileCard} setViewerListVisible={setViewerListVisible} toggleChatLock={toggleChatLock} viewerCount={viewerCount} viewerListVisible={viewerListVisible} roomGifters={roomData?.roomGifters} currentUid={currentUid} iFollowId={iFollowId} followUser={followFromList} />

      <RankModal rankVisible={rankVisible} rankedGifters={rankedGifters} setProfileCard={setProfileCard} setRankVisible={setRankVisible} stars={stars} />

      <ProfileCardModal canModerate={canModerate} currentUid={currentUid} goUserProfile={goUserProfile} hostId={hostId} insets={insets} isHost={isHost} kickBlock={kickBlock} kickDlg={kickDlg} kickUser={kickUser} manageOpen={manageOpen} mods={mods} muteGuest={muteGuest} muteUser={muteUser} mutedUsers={mutedUsers} openGiftModal={openGiftModal} params={params} pcInfo={pcInfo} profileCard={profileCard} profileFollowing={profileFollowing} removeGuest={removeGuest} roomData={roomData} router={router} setKickBlock={setKickBlock} setKickDlg={setKickDlg} setManageOpen={setManageOpen} setProfileCard={setProfileCard} setReportTarget={setReportTarget} toggleMod={toggleMod} toggleProfileFollow={toggleProfileFollow} />

      <ChatMenuModal canDeleteChat={canDeleteChat} chatMenu={chatMenu} currentUid={currentUid} deleteChatMsg={deleteChatMsg} insets={insets} openProfile={openProfile} setChatMenu={setChatMenu} setReportTarget={setReportTarget} startReply={startReply} />

      <ReportModal reportTarget={reportTarget} setReportTarget={setReportTarget} submitReport={submitReport} />

      <SettingsModal deleteAllChats={deleteAllChats} lockDraft={lockDraft} pinDraft={pinDraft} saveSettings={saveSettings} setLockDraft={setLockDraft} setPinDraft={setPinDraft} setSettingsVisible={setSettingsVisible} setTitleDraft={setTitleDraft} settingsVisible={settingsVisible} titleDraft={titleDraft} />

      <SummaryModal doLeaveNow={doLeaveNow} fmtDur={fmtDur} stars={stars} summary={summary} />

      {isHost ? (
        <GuestPanel
          visible={guestSheetVisible || !!guestPanel}
          initialTab={guestPanel || "waiting"}
          onClose={() => { setGuestSheetVisible(false); setGuestPanel(null); }}
          roomId={roomId}
          height={height}
          bottomInset={insets.bottom}
          requests={pendingRequests.map((r: any) => ({ uid: r.uid, name: r.name || r.username, img: r.img, verified: isVerified(r.verified), mode: r.mode === "voice" ? "voice" : "video", _r: r }))}
          viewers={(audienceSorted || []).filter((u: any) => u && u.uid && u.uid !== hostId).map((u: any) => ({ uid: u.uid, name: u.name || u.username, img: u.img, verified: isVerified(u.verified) }))}
          onSeatUids={new Set(guestList.map((g: any) => g.uid))}
          invites={roomData?.seatInvites || {}}
          inviteTtl={INVITE_TTL}
          autoAccept={roomData?.autoAccept === true}
          onToggleAuto={(v: boolean) => { if (db && roomId) updateDoc(doc(db, "rooms", roomId), { autoAccept: !!v }).catch(() => showToast("Could not change")); }}
          onAccept={(it: any) => acceptGuest(it._r || it)}
          onReject={(it: any) => rejectGuest(it._r || it)}
          onInvite={inviteGuest}
        />
      ) : null}
      <JoinInviteCard
        visible={guestInviteOpen}
        img={myGuestInvite?.fromImg || hostImg}
        fromName={myGuestInvite?.from || myGuestInvite?.hostName || hostName || "Host"}
        onVideo={() => acceptGuestInvite("video")}
        onVoice={() => acceptGuestInvite("voice")}
        onRefuse={declineGuestInvite}
      />
      {/* ===== viewer: Tiki jaisa join sheet (kaun line me hai + Voice call / Video call) ===== */}
      {!isHost ? (
        <ViewerJoinSheet
          visible={joinSheet && !amGuest}
          onClose={() => setJoinSheet(false)}
          roomId={roomId}
          me={{ uid: currentUid, name: currentRealName || currentName, img: currentAvatar }}
          pending={myReqPending}
          autoAccept={roomData?.autoAccept === true}
          queue={pendingRequests.map((r: any) => ({ uid: r.uid, name: r.name || r.username, img: r.img, mode: r.mode }))}
          onRequest={(mode: any) => { sendGuestRequest(mode); setTimeout(() => setJoinSheet(false), 600); }}
          onCancel={() => { reqCancelledByMeRef.current = true; withdrawGuestRequest(); setJoinSheet(false); }}
          bottomInset={insets.bottom}
        />
      ) : null}
      <GuestsMenuModals acceptGuest={acceptGuest} guestList={guestList} guestSheetVisible={false} menuItems={menuItems} menuVisible={menuVisible} onGuestTilePress={onGuestTilePress} pendingRequests={pendingRequests} rejectGuest={rejectGuest} setGuestSheetVisible={setGuestSheetVisible} setMenuVisible={setMenuVisible} />

      {/* ================= MUSIC SHEET (host) ================= */}
      {isHost && (
        <MusicSheet
          visible={musicSheetVisible}
          onClose={() => setMusicSheetVisible(false)}
          onReopen={() => setMusicSheetVisible(true)}
          music={music}
          micMuted={micMuted}
          onToggleMic={toggleMic}
        />
      )}

      <FilterModal applyFilter={applyFilter} filterId={filterId} filterModalVisible={filterModalVisible} insets={insets} setFilterModalVisible={setFilterModalVisible} />

      <PkSheetModal friendsList={friendsList} pkCandidates={pkCandidates} pkDuration={pkDuration} pkFriendRows={pkFriendRows} pkFriendsLive={pkFriendsLive} pkListVisible={pkListVisible} pkLoading={pkLoading} pkRecommended={pkRecommended} pkSettingsOpen={pkSettingsOpen} renderPkRow={renderPkRow} setPkDuration={setPkDuration} setPkListVisible={setPkListVisible} setPkSettingsOpen={setPkSettingsOpen} startRandomMatch={startRandomMatch} pkBusy={pkBusy} onInvite={sendPkInvite} onUserPress={onPkUserPress} />

      <PkMatchingModal cancelMatching={cancelMatching} hostImg={hostImg} isHost={isHost} matchMini={matchMini} matchStartRef={matchStartRef} matching={matching} setMatchMini={setMatchMini} />

      <PkInviteModal acceptPkInvite={acceptPkInvite} declinePkInvite={declinePkInvite} pkBusy={pkBusy} pkInvite={pkInvite} showInvite={showInvite} />
      {/* Official / Admin: live ke andar hi search + ID/device ban + live band */}
      {meOfficial === true && !isHost && (
        <HideIdButton hidden={ghostOn} busy={hideBusy} onToggle={toggleHideId} top={120} />
      )}
      {ghostOn && (
        <View pointerEvents="none" style={{ position: "absolute", top: 90, alignSelf: "center", flexDirection: "row", alignItems: "center", backgroundColor: "rgba(0,0,0,0.65)", borderWidth: 1, borderColor: "rgba(255,215,0,0.6)", borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5, zIndex: 999, elevation: 30 }}>
          <Ionicons name="eye-off" size={14} color="#FFD700" />
          <Text allowFontScaling={false} style={{ color: "#fff", fontSize: 11.5, fontWeight: "700", marginLeft: 6 }}>Hidden ID — no one can see you</Text>
        </View>
      )}
      <OfficialLiveTools roomId={roomId} hostId={hostId} />

      <LiveSharePopup
        visible={sharePopupVisible}
        onClose={() => setSharePopupVisible(false)}
        roomId={roomId}
        hostName={hostName}
        kind="video"
      />

    </View>
    </LiveSwipeShell>
  );
}

// SPEED: tap karte hi page khulta dikhe, bhaari hissa 2 frame baad (components/DeferredScreen.tsx)
export default withSingleLive(withDeferredMount(VideoLive, LivePlaceholder), '/videolive');
