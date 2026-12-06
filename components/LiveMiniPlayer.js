// components/LiveMiniPlayer.js
// =====================================================================
// CHHOTA LIVE BOX (floating mini live) - jaise har live app me hota hai
//
// - Live se "Yes" (exit) dabate hi live band nahi hota: ye chhota box screen par aa jata hai,
//   awaaz (aur video live me host ki video) peeche chalti rehti hai.
// - Box par TAP  -> wapas poori live screen.
// - ✕            -> live se poori tarah bahar (audience se naam hat jata hai).
// - 🔇           -> sirf awaaz band/chalu.
// - Box ko ungli se kahin bhi khiskao; chhodne par paas wale kinare se chipak jata hai.
// - Doosre live me jate hi ye box apne aap band (utils/singleLive.js).
// - Live khatam / host ne nikaala / app 5 min background -> box apne aap band.
// =====================================================================
import React, { useEffect, useMemo, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
  PanResponder,
  Dimensions,
} from "react-native";
import Image from "./FastImage"; // MEMORY/CRASH FIX: expo-image (downsample + cache) instead of RN Image
import { Ionicons } from "@expo/vector-icons";
import { usePathname } from "expo-router";

import { useLive } from "../context/LiveContext";
import { useAttachedLive } from "../utils/singleLive";

let RtcSurfaceView = null;
try {
  RtcSurfaceView = require("react-native-agora").RtcSurfaceView;
} catch (_) {
  RtcSurfaceView = null;
}

// Box app ke HAR page par dikhta hai. Sirf logout (login page) par band.
const CLOSE_ON = ["/login"];

const DEFAULT_AVATAR = "https://cdn-icons-png.flaticon.com/512/149/149071.png";
const BOX_W = 112;
const BOX_H = 168;
const MARGIN = 10;
const TOP_SAFE = 70;
const BOTTOM_SAFE = 90; // bottom tab bar ke upar

function MiniBox({ mini, muted, onOpen, onClose, onMute }) {
  const { width: W, height: H } = Dimensions.get("window");
  const minX = MARGIN;
  const maxX = W - BOX_W - MARGIN;
  const minY = TOP_SAFE;
  const maxY = H - BOX_H - BOTTOM_SAFE;

  // shuru me: neeche-daayein
  const pos = useRef(new Animated.ValueXY({ x: maxX, y: maxY })).current;
  const start = useRef({ x: maxX, y: maxY });
  const cur = useRef({ x: maxX, y: maxY });

  const pan = useMemo(
    () =>
      PanResponder.create({
        // chhota tap = button / open; thoda khiskaya = drag
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 6 || Math.abs(g.dy) > 6,
        onPanResponderGrant: () => {
          start.current = { ...cur.current };
        },
        onPanResponderMove: (_e, g) => {
          const x = Math.min(maxX, Math.max(minX, start.current.x + g.dx));
          const y = Math.min(maxY, Math.max(minY, start.current.y + g.dy));
          cur.current = { x, y };
          pos.setValue({ x, y });
        },
        onPanResponderRelease: () => {
          // paas wale kinare (left / right) se chipko
          const x = cur.current.x + BOX_W / 2 < W / 2 ? minX : maxX;
          cur.current = { x, y: cur.current.y };
          Animated.spring(pos, {
            toValue: { x, y: cur.current.y },
            useNativeDriver: true, // SMOOTH: sirf transform hai, native thread par chalega
            friction: 7,
            tension: 60,
          }).start();
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [W, H]
  );

  const showVideo = mini.kind === "video" && RtcSurfaceView && mini.videoUid != null && mini.videoUid > 0;
  const avatar = mini.hostImage || DEFAULT_AVATAR;

  return (
    <Animated.View
      {...pan.panHandlers}
      style={[styles.box, { transform: pos.getTranslateTransform() }]}
    >
      <TouchableOpacity activeOpacity={0.9} onPress={onOpen} style={StyleSheet.absoluteFill}>
        {showVideo ? (
          <RtcSurfaceView
            style={StyleSheet.absoluteFill}
            canvas={{ uid: mini.videoUid }}
            zOrderMediaOverlay
          />
        ) : (
          <View style={styles.audioBg}>
            <Image source={{ uri: avatar }} style={styles.audioBlur} blurRadius={12} />
            <View style={styles.avatarRing}>
              <Image source={{ uri: avatar }} style={styles.avatar} />
            </View>
            <View style={styles.wave}>
              <Ionicons name="musical-notes" size={13} color="#FFD700" />
            </View>
          </View>
        )}

        {/* niche naam */}
        <View style={styles.bottomBar} pointerEvents="none">
          <Text numberOfLines={1} style={styles.hostName}>
            {mini.hostName}
          </Text>
        </View>
      </TouchableOpacity>

      {/* LIVE badge */}
      <View style={styles.liveBadge} pointerEvents="none">
        <View style={styles.liveDot} />
        <Text style={styles.liveText}>LIVE</Text>
      </View>

      {/* close (host ke apne live par nahi) */}
      {onClose ? (
        <TouchableOpacity
          onPress={onClose}
          style={styles.closeBtn}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="close" size={15} color="#fff" />
        </TouchableOpacity>
      ) : null}

      {/* mute */}
      {onMute ? (
        <TouchableOpacity
          onPress={onMute}
          style={styles.muteBtn}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name={muted ? "volume-mute" : "volume-high"} size={13} color="#fff" />
        </TouchableOpacity>
      ) : null}
    </Animated.View>
  );
}

// App ke bahar (Picture-in-Picture window): poori window me sirf live dikhao
function PipView({ mini }) {
  const showVideo = mini.kind === "video" && RtcSurfaceView && mini.videoUid != null && mini.videoUid > 0;
  const avatar = mini.hostImage || DEFAULT_AVATAR;
  return (
    <View style={styles.pipWrap} pointerEvents="none">
      {showVideo ? (
        <RtcSurfaceView style={StyleSheet.absoluteFill} canvas={{ uid: mini.videoUid }} />
      ) : (
        <View style={styles.audioBg}>
          <Image source={{ uri: avatar }} style={styles.audioBlur} blurRadius={12} />
          <View style={styles.avatarRing}>
            <Image source={{ uri: avatar }} style={styles.avatar} />
          </View>
          <Text numberOfLines={1} style={[styles.hostName, { marginTop: 8 }]}>
            {mini.hostName}
          </Text>
        </View>
      )}
      <View style={styles.liveBadge}>
        <View style={styles.liveDot} />
        <Text style={styles.liveText}>LIVE</Text>
      </View>
    </View>
  );
}

export default function LiveMiniPlayer() {
  const { mini, miniMuted, inPip, openMini, closeMini, toggleMiniMute } = useLive();
  // live screen peeche khuli hai aur user profile / wallet / chat par hai -> ye box
  const att = useAttachedLive();
  const pathname = usePathname();
  useEffect(() => {
    if (mini && pathname && CLOSE_ON.includes(pathname)) closeMini();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, !!mini]);

  if (!mini && att) {
    const attMini = { roomId: att.roomId, kind: "audio", videoUid: null, hostName: att.hostName, hostImage: att.hostImage };
    if (inPip) return <PipView mini={attMini} />;
    return (
      <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        <MiniBox
          key={"att:" + att.roomId + ":" + att.token}
          mini={attMini}
          muted={false}
          onOpen={att.open}
          onClose={att.canClose ? att.close : null}
          onMute={null}
        />
      </View>
    );
  }

  if (!mini) return null;
  if (inPip) return <PipView mini={mini} />;
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <MiniBox
        key={mini.roomId + ":" + mini.at}
        mini={mini}
        muted={miniMuted}
        onOpen={openMini}
        onClose={closeMini}
        onMute={toggleMiniMute}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    position: "absolute",
    left: 0,
    top: 0,
    width: BOX_W,
    height: BOX_H,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: "#111",
    borderWidth: 1.5,
    borderColor: "rgba(255,215,0,0.85)",
    elevation: 12,
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    zIndex: 9999,
  },
  pipWrap: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "#000",
    zIndex: 99999,
    elevation: 30,
  },
  audioBg: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#1a1030",
  },
  audioBlur: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.55,
  },
  avatarRing: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 2,
    borderColor: "#FFD700",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#000",
  },
  avatar: { width: 58, height: 58, borderRadius: 29 },
  wave: {
    marginTop: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  bottomBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 6,
    paddingVertical: 5,
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  hostName: { color: "#fff", fontSize: 11, fontWeight: "700" },
  liveBadge: {
    position: "absolute",
    top: 6,
    left: 6,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ff2d55",
    borderRadius: 8,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
  },
  liveDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: "#fff", marginRight: 3 },
  liveText: { color: "#fff", fontSize: 9, fontWeight: "800" },
  closeBtn: {
    position: "absolute",
    top: 5,
    right: 5,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "rgba(0,0,0,0.6)",
    alignItems: "center",
    justifyContent: "center",
  },
  muteBtn: {
    position: "absolute",
    bottom: 28,
    right: 5,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "rgba(0,0,0,0.6)",
    alignItems: "center",
    justifyContent: "center",
  },
});
