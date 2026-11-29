import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  doc,
  updateDoc,
  deleteField,
  deleteDoc,
  onSnapshot,
} from "@react-native-firebase/firestore";
import { AppState } from "react-native";

import { useRouter } from "../utils/safeRouter";
import {
  setMiniLive,
  clearMiniLive,
  removeMeFromRoom,
  rememberLive,
  forgetLive,
  useAttachedLive,
} from "../utils/singleLive";

// App se bahar (Home) jane par live ka chhota window - Android Picture-in-Picture
import { setPipEnabled, addPipListener } from "../modules/live-pip";
// Chhote box me bhi presence zinda rahe (server 45 min se purana naam hata deta hai)
const MINI_BEAT_MS = 10 * 60 * 1000;


// =====================================================
// FIREBASE
// =====================================================

let db = null;
let auth = null;

try {
  const firebaseModule = require("../app/firebaseConfig");

  db = firebaseModule.db;
  auth = firebaseModule.auth;

} catch (e) {

  try {

    const firebaseModule = require("../app/firebaseConfig");

    db = firebaseModule.db;
    auth = firebaseModule.auth;

  } catch (err) {

    console.log(
      "LiveContext: Firebase config not found",
      err
    );

  }

}


// =====================================================
// CONTEXT
// =====================================================

const LiveContext = createContext(null);


// =====================================================
// PROVIDER
// =====================================================

export function LiveProvider({ children }) {

  const router = useRouter();


  // ===================================================
  // GLOBAL LIVE DATA
  // ===================================================

  const [activeLive, setActiveLive] = useState(null);

  const [isMiniPlayerVisible, setIsMiniPlayerVisible] =
    useState(false);

  const [isLiveMuted, setIsLiveMuted] =
    useState(false);

  const [liveDuration, setLiveDuration] =
    useState("00:00:00");


  // ===================================================
  // AGORA ENGINE
  // ===================================================

  const agoraEngineRef = useRef(null);

  const agoraUidRef = useRef(null);

  const isAgoraJoinedRef = useRef(false);


  // ===================================================
  // TIMER
  // ===================================================

  const timerRef = useRef(null);


  // ===================================================
  // MINI LIVE (chhota box): live se bahar nikle, live peeche chalta rahe
  //   mini = { roomId, kind:'audio'|'video', videoUid, hostName, hostImage, roomName, hostId, reopen }
  // ===================================================

  const [mini, setMini] = useState(null);
  const miniRef = useRef(null);
  const miniEngineRef = useRef(null);
  const [miniMuted, setMiniMuted] = useState(false);
  const [inPip, setInPip] = useState(false);

  // Agora turant (sync) band - taaki naya live engine banaye to purana use na tode
  const releaseMiniEngine = () => {
    const e = miniEngineRef.current;
    miniEngineRef.current = null;
    if (!e) return;
    try { e.leaveChannel(); } catch (_) {}
    try { e.release(); } catch (_) {}
  };

  const clearMiniState = () => {
    const m = miniRef.current;
    miniRef.current = null;
    setMini(null);
    setMiniMuted(false);
    if (m) clearMiniLive(m.roomId);
    return m;
  };

  // Usi live me wapas ja rahe hain: box + awaaz band, par audience me naam rehne do
  const detachMini = () => {
    releaseMiniEngine();
    clearMiniState();
  };

  // ✕ dabaya / doosre live me gaye / live khatam: poori tarah bahar
  const closeMini = () => {
    releaseMiniEngine();
    const m = clearMiniState();
    if (!m) return;
    forgetLive(m.roomId);
    const uid = auth?.currentUser?.uid;
    if (uid) removeMeFromRoom(m.roomId, uid).catch(() => {});
  };

  // Live screen se: "main bahar ja raha hoon, engine tum sambhalo"
  const handOffLive = (info = {}) => {
    if (!info.roomId || !info.engine) return false;
    if (miniRef.current && miniRef.current.roomId !== String(info.roomId)) closeMini();
    else releaseMiniEngine();
    miniEngineRef.current = info.engine;
    const m = {
      roomId: String(info.roomId),
      kind: info.kind === "video" ? "video" : "audio",
      videoUid: info.videoUid != null ? Number(info.videoUid) : null,
      hostName: info.hostName || "Live",
      hostImage: info.hostImage || null,
      roomName: info.roomName || "Live",
      hostId: info.hostId || null,
      reopen: info.reopen || { pathname: "/LiveRoom", params: { id: String(info.roomId) } },
      at: Date.now(),
    };
    miniRef.current = m;
    setMini(m);
    setMiniMuted(false);
    setMiniLive(m.roomId, { close: closeMini, detach: detachMini });
    rememberLive(m.roomId);
    return true;
  };

  // Box par tap: wapas poori live screen
  const openMini = () => {
    const m = miniRef.current;
    if (!m) return;
    detachMini();
    try {
      router.push({ ...m.reopen, params: { ...(m.reopen.params || {}), k: String(Date.now()) } });
    } catch (_) {}
  };

  const toggleMiniMute = () => {
    const e = miniEngineRef.current;
    if (!e) return;
    const next = !miniMuted;
    try { e.muteAllRemoteAudioStreams(next); } catch (_) {}
    setMiniMuted(next);
  };

  // Box chal raha ho tab: live khatam / kick -> box band; presence heartbeat; background me der tak -> band
  const miniRoomId = mini ? mini.roomId : null;
  useEffect(() => {
    if (!miniRoomId || !db) return undefined;
    const uid = auth?.currentUser?.uid;
    const unsub = onSnapshot(
      doc(db, "rooms", miniRoomId),
      (snap) => {
        if (!miniRef.current || miniRef.current.roomId !== miniRoomId) return;
        const d = snap.exists() ? snap.data() || {} : null;
        const st = d && d.status ? String(d.status).toLowerCase().trim() : "";
        if (!d || st === "ended" || st === "closed" || st === "inactive" || (uid && d.kicked && d.kicked[uid])) {
          closeMini();
        }
      },
      () => {}
    );
    const beat = setInterval(() => {
      if (!uid) return;
      updateDoc(doc(db, "rooms", miniRoomId, "audience", uid), { lastSeen: Date.now() }).catch(() => {});
    }, MINI_BEAT_MS);
    // App se bahar bhi live chalta rahe (jab tak user ✕ na dabaye). Wapas aate hi presence taaza.
    const sub = AppState.addEventListener("change", (st) => {
      if (st !== "active" || !uid) return;
      updateDoc(doc(db, "rooms", miniRoomId, "audience", uid), { lastSeen: Date.now() }).catch(() => {});
    });
    return () => {
      unsub();
      clearInterval(beat);
      sub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [miniRoomId]);


  // ===================================================
  // REGISTER AGORA ENGINE
  // ===================================================

  const registerAgoraEngine = (
    engine,
    agoraUid = null
  ) => {

    if (!engine) {
      console.log(
        "LiveContext: Agora engine missing"
      );

      return;
    }


    agoraEngineRef.current = engine;

    if (agoraUid !== null) {
      agoraUidRef.current = agoraUid;
    }


    isAgoraJoinedRef.current = true;


    console.log(
      "LiveContext: Agora engine registered"
    );

  };


  // ===================================================
  // UNREGISTER AGORA ENGINE
  // ===================================================

  const unregisterAgoraEngine = () => {

    agoraEngineRef.current = null;

    agoraUidRef.current = null;

    isAgoraJoinedRef.current = false;

  };


  // ===================================================
  // START LIVE
  // ===================================================

  const startLive = ({
    roomId,
    roomData = null,
    roomName = "Live Room",
    hostName = "User",
    hostImage = null,
    hostId = null,
    userRole = "listener",
    startTime = null,
    seatKey = null,
    agoraEngine = null,
    agoraUid = null,
  }) => {

    if (!roomId) {

      console.log(
        "LiveContext: roomId missing"
      );

      return;

    }


    const currentUser =
      auth?.currentUser;


    const currentUid =
      currentUser?.uid || null;


    const finalHostId =
      hostId ||
      roomData?.hostId ||
      null;


    const finalStartTime =
      startTime ||
      roomData?.createdAt ||
      Date.now();


    const liveInfo = {

      roomId: String(roomId),

      roomName:
        roomName ||
        roomData?.title ||
        "Live Room",

      hostName:
        hostName ||
        roomData?.hostName ||
        roomData?.host ||
        "User",

      hostImage:
        hostImage ||
        roomData?.hostImg ||
        roomData?.profileImg ||
        null,

      hostId:
        finalHostId,

      userId:
        currentUid,

      userRole:
        userRole || "listener",

      seatKey:
        seatKey || null,

      roomData:
        roomData || null,

      startTime:
        finalStartTime,

      type:
        roomData?.type ||
        "audio",

    };


    setActiveLive(liveInfo);

    setIsMiniPlayerVisible(false);

    setIsLiveMuted(false);


    if (agoraEngine) {

      registerAgoraEngine(
        agoraEngine,
        agoraUid
      );

    }


    console.log(
      "LiveContext: Live started",
      liveInfo
    );

  };


  // ===================================================
  // UPDATE LIVE DATA
  // ===================================================

  const updateLiveInfo = (data = {}) => {

    setActiveLive(prev => {

      if (!prev) {
        return prev;
      }

      return {
        ...prev,
        ...data,
      };

    });

  };


  // ===================================================
  // REGISTER ENGINE AFTER startLive
  // ===================================================

  const setAgoraEngine = (
    engine,
    agoraUid = null
  ) => {

    registerAgoraEngine(
      engine,
      agoraUid
    );

  };


  // ===================================================
  // MINIMIZE LIVE
  // ===================================================

  const minimizeLive = () => {

    if (!activeLive) {

      console.log(
        "LiveContext: No active live"
      );

      return;

    }


    setIsMiniPlayerVisible(true);


    console.log(
      "LiveContext: Live minimized"
    );

  };


  // PiP: box chal raha hai -> Home dabate hi live chhote window me (app ke bahar bhi dikhe)
  // (chhota box ho, ya live screen peeche khuli ho aur user profile / wallet par ho)
  const att = useAttachedLive();
  const attRef = useRef(null);
  attRef.current = att;
  const pipRoomId = miniRoomId || (att ? att.roomId : null);
  const miniKind = mini ? mini.kind : "audio";
  useEffect(() => {
    if (!pipRoomId) {
      setPipEnabled(false);
      setInPip(false);
      return undefined;
    }
    if (miniKind === "video") setPipEnabled(true, 9, 16);
    else setPipEnabled(true, 3, 4);
    const sub = addPipListener((e) => {
      const on = !!(e && e.inPip);
      setInPip(on);
      // window ka ✕ dabaya / neeche phenka -> live se bahar
      if (!on && e && e.dismissed) {
        if (miniRef.current) closeMini();
        else if (attRef.current && attRef.current.canClose) attRef.current.close();
      }
    });
    return () => {
      try { sub.remove(); } catch (_) {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pipRoomId, miniKind]);


  // ===================================================
  // OPEN FULL LIVE
  // ===================================================

  const openLive = () => {

    if (miniRef.current) {
      openMini();
      return;
    }

    if (!activeLive?.roomId) {

      console.log(
        "LiveContext: No room to open"
      );

      return;

    }


    setIsMiniPlayerVisible(false);


    router.push({

      pathname: "/LiveRoom",

      params: {

        id:
          String(activeLive.roomId),

        from:
          "mini-live",

      },

    });

  };


  // ===================================================
  // CLEAN FIREBASE USER FROM ROOM
  // ===================================================

  const removeUserFromRoom = async () => {

    if (!db) {

      console.log(
        "LiveContext: Firebase DB missing"
      );

      return;

    }


    if (!activeLive?.roomId) {
      return;
    }


    const currentUid =
      auth?.currentUser?.uid;


    if (!currentUid) {
      return;
    }


    try {

      const roomRef =
        doc(
          db,
          "rooms",
          String(activeLive.roomId)
        );


      const updates = {};


      // Remove audience
      updates[
        `audienceList.${currentUid}`
      ] = deleteField();


      // Remove own speaker seat
      const seats =
        activeLive?.roomData?.seatsData || {};


      Object.entries(seats).forEach(
        ([key, seat]) => {

          if (
            key !== "seat_1" &&
            seat?.userId === currentUid
          ) {

            updates[
              `seatsData.${key}`
            ] = {

              userId: null,

              userName: "Open",

              realName: "",

              userImg: "",

              isMuted: false,

            };

          }

        }
      );


      // EK ID = EK LIVE: asli presence ab audience subcollection me hai
      await Promise.all([
        deleteDoc(
          doc(db, "rooms", String(activeLive.roomId), "audience", currentUid)
        ).catch(() => {}),
        updateDoc(
          roomRef,
          updates
        ),
      ]);


      console.log(
        "LiveContext: Firebase room cleanup complete"
      );


    } catch (error) {

      console.log(
        "LiveContext: Firebase cleanup error",
        error
      );

    }

  };


  // ===================================================
  // STOP AGORA
  // ===================================================

  const stopAgora = async () => {

    const engine =
      agoraEngineRef.current;


    if (!engine) {

      isAgoraJoinedRef.current = false;

      return;

    }


    try {

      console.log(
        "LiveContext: Leaving Agora..."
      );


      await engine.leaveChannel();


    } catch (error) {

      console.log(
        "LiveContext: Agora leave error",
        error
      );

    }


    try {

      engine.release();


    } catch (error) {

      console.log(
        "LiveContext: Agora release error",
        error
      );

    }


    agoraEngineRef.current = null;

    agoraUidRef.current = null;

    isAgoraJoinedRef.current = false;


    console.log(
      "LiveContext: Agora stopped"
    );

  };


  // ===================================================
  // CLOSE / EXIT MINI LIVE
  // ===================================================

  const closeLive = async () => {

    if (miniRef.current) {
      closeMini();
      return;
    }

    if (!activeLive) {
      return;
    }


    console.log(
      "LiveContext: Closing live"
    );


    setIsMiniPlayerVisible(false);


    // Firebase cleanup
    await removeUserFromRoom();


    // Agora cleanup
    await stopAgora();


    // Stop timer
    if (timerRef.current) {

      clearInterval(
        timerRef.current
      );

      timerRef.current = null;

    }


    // Clear state
    setActiveLive(null);

    setLiveDuration("00:00:00");

    setIsLiveMuted(false);


    console.log(
      "LiveContext: Live closed"
    );

  };


  // ===================================================
  // END LIVE ROOM
  // ONLY HOST SHOULD USE THIS
  // ===================================================

  const endLive = async () => {

    if (!activeLive?.roomId) {
      return;
    }


    const roomId =
      String(activeLive.roomId);


    console.log(
      "LiveContext: Ending live room",
      roomId
    );


    try {

      // First stop mini player
      setIsMiniPlayerVisible(false);


      // Stop Agora
      await stopAgora();


      // Delete Firebase room
      if (db) {

        await deleteDoc(
          doc(
            db,
            "rooms",
            roomId
          )
        );

      }


    } catch (error) {

      console.log(
        "LiveContext: End live error",
        error
      );

    }


    // Stop timer
    if (timerRef.current) {

      clearInterval(
        timerRef.current
      );

      timerRef.current = null;

    }


    setActiveLive(null);

    setLiveDuration("00:00:00");

    setIsLiveMuted(false);


    console.log(
      "LiveContext: Live ended"
    );

  };


  // ===================================================
  // MUTE / UNMUTE MINI LIVE AUDIO
  // ===================================================

  const toggleLiveMute = async () => {

    const engine =
      agoraEngineRef.current;


    if (!engine) {

      console.log(
        "LiveContext: Agora engine unavailable"
      );

      return;

    }


    try {

      const newMute =
        !isLiveMuted;


      await engine.muteAllRemoteAudioStreams(
        newMute
      );


      setIsLiveMuted(
        newMute
      );


      console.log(
        "LiveContext: Audio muted =",
        newMute
      );


    } catch (error) {

      console.log(
        "LiveContext: Mute error",
        error
      );

    }

  };


  // ===================================================
  // SWITCH TO ANOTHER LIVE
  // ===================================================

  const switchLive = async ({
    roomId,
    roomData = null,
    roomName = "Live Room",
    hostName = "User",
    hostImage = null,
    hostId = null,
    userRole = "listener",
    startTime = null,
  }) => {

    if (!roomId) {
      return;
    }


    // Existing live close
    await closeLive();


    // New live
    startLive({

      roomId,

      roomData,

      roomName,

      hostName,

      hostImage,

      hostId,

      userRole,

      startTime,

    });


    // Open new room
    setTimeout(() => {

      router.push({

        pathname: "/LiveRoom",

        params: {

          id:
            String(roomId),

          from:
            "all-live",

        },

      });

    }, 100);

  };


  // ===================================================
  // TIMER
  // Duration ka 1-second tick ab LiveMiniPlayer ke andar chalta hai
  // (pehle yahan state badalti thi -> LiveRoom/LivePrivate har second re-render hote the).



  // ===================================================
  // CONTEXT VALUE
  // ===================================================

  // SPEED: value ko memoize kiya taaki jab tak live ka state na badle,
  // useLive() wale sab components (mini player, live screens) re-render na hon.
  // Functions upar closures hain (state padhte hain) -> stale na hon isliye
  // fnsRef me hamesha latest rakhte hain aur bahar stable wrapper dete hain.
  const fnsRef = useRef({});
  fnsRef.current = {
    startLive,
    updateLiveInfo,
    minimizeLive,
    openLive,
    closeLive,
    endLive,
    switchLive,
    registerAgoraEngine,
    setAgoraEngine,
    unregisterAgoraEngine,
    stopAgora,
    toggleLiveMute,
    handOffLive,
    openMini,
    closeMini,
    toggleMiniMute,
  };

  const stableFns = useMemo(() => {
    const out = {};
    Object.keys(fnsRef.current).forEach((k) => {
      out[k] = (...args) => fnsRef.current[k](...args);
    });
    return out;
  }, []);

  const value = useMemo(
    () => ({
      // Live state
      activeLive,
      isMiniPlayerVisible,
      liveDuration,
      isLiveMuted,

      // Chhota box (mini live)
      mini,
      miniMuted,
      inPip,

      // Agora (refs - stable)
      agoraEngineRef,
      agoraUidRef,
      isAgoraJoinedRef,

      // Live control + Agora control (stable wrappers)
      ...stableFns,
    }),
    [activeLive, isMiniPlayerVisible, liveDuration, isLiveMuted, mini, miniMuted, inPip, stableFns]
  );


  return (

    <LiveContext.Provider
      value={value}
    >

      {children}

    </LiveContext.Provider>

  );

}


// =====================================================
// HOOK
// =====================================================

export function useLive() {

  const context =
    useContext(
      LiveContext
    );


  if (!context) {

    throw new Error(
      "useLive must be used inside LiveProvider"
    );

  }


  return context;

}


export default LiveContext;