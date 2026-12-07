// app/creator-verification.js
// Tiki jaisa "Creator Verification" page. Explore -> Creator Verification dabane par ye khulta hai.
// Ek hi page ke andar 2 view hain (alag screen nahi => turant, smooth):
//   1) Privileges  : Verified User -> White V -> Grey V -> Blue V timeline + "Creator Hub" bar
//   2) Creator Hub : levels par swipe, stats, Grey V viral target, Blue V locked
import { eventVisible } from '../utils/eventFlag';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { categoryOf } from "../constants/creatorCategories";
import {
  View, Text, StyleSheet, ScrollView, FlatList, TouchableOpacity,
  ActivityIndicator, Animated, Dimensions, Easing, StatusBar,
} from "react-native";
import Image from "../components/FastImage"; // MEMORY/CRASH FIX: expo-image (downsample + cache) instead of RN Image
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons, MaterialCommunityIcons, FontAwesome5 } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { doc, getDoc, onSnapshot } from "@react-native-firebase/firestore";
import { useRouter } from "../utils/safeRouter";
import useBackStep from "../utils/useBackStep";
import { auth, db } from "./firebaseConfig";
import { fetchMonthVideos, fetchUserVideoTotals } from "../utils/userVideos";
import { callApi } from "../utils/api";
import { daysAgo, shortDate, splitTickVideos } from "../utils/creatorTickRules";

const GREY_V_IMG = require("../assets/images/grey-v-tick.webp");
const { width: W } = Dimensions.get("window");

const YELLOW = "#FFE600";
const BG = "#0E0E0E";
const CARD = "#1C1C1E";
// Rule server (backend/tickEngine.js) jaisa hi — MONTHLY, Tiki jaisa:
//   is mahine ki 5 videos x 300+ -> White V,  phir ALAG 5 videos x 3000+ -> Grey V
const VIRAL_PLAYS = 3000;
const VIRAL_NEEDED = 5;
const WHITE_VIEWS = 300;
const WHITE_NEEDED = 5;

// ---------- levels ----------
const LEVELS = [
  { key: "user", name: "Verified User", traffic: 1, benefits: 3, money: 1, color: "#C9CCD6",
    gradient: ["#6b6b70", "#4a4a4f"], desc: "Unlock level 1 traffic perks, 3 functional benefits, and 1 monetisation opportunities" },
  { key: "white", name: "White V", traffic: 2, benefits: 5, money: 2, color: "#FFFFFF",
    gradient: ["#7d7d82", "#55555a"], desc: "Unlock level 2 traffic perks, 5 functional benefits, and 2 monetisation opportunities" },
  { key: "grey", name: "Grey V", traffic: 3, benefits: 9, money: 2, color: "#A99BD6",
    gradient: ["#7a74a6", "#4d4a72"], desc: "Unlock level 3 traffic perks, 9 functional benefits, and 2 monetisation opportunities" },
  { key: "blue", name: "Blue V", traffic: 4, benefits: 13, money: 3, color: "#2FB8FF",
    gradient: ["#3FC4FF", "#1D7BE0"], desc: "Unlock level 4 traffic perks, 13 functional benefits, and 3 monetisation opportunities" },
];

const fmt = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 2).replace(/\.?0+$/, "") + "k" : String(n));

// ---------- small pieces ----------
const Badge = memo(function Badge({ k, size = 26, dim }) {
  const o = dim ? 0.55 : 1;
  if (k === "user")
    return <Ionicons name="person-circle-outline" size={size} color="#C9CCD6" style={{ opacity: o }} />;
  if (k === "grey")
    return <Image source={GREY_V_IMG} style={{ width: size, height: size, opacity: o }} resizeMode="contain" />;
  return (
    <MaterialCommunityIcons
      name="check-decagram" size={size} color={k === "blue" ? "#2FB8FF" : "#FFFFFF"} style={{ opacity: o }}
    />
  );
});

const Perks = memo(function Perks({ lv, style }) {
  return (
    <View style={[s.perkRow, style]}>
      <MaterialCommunityIcons name="fire" size={16} color="#fff" />
      <View style={s.bars}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={[s.bar, i < lv.traffic && { backgroundColor: i > 2 ? "#FF5A1F" : "#FFB21E" }]} />
        ))}
      </View>
      <Text style={s.perkSep}>/</Text>
      <FontAwesome5 name="gem" size={12} color="#fff" />
      <Text style={s.perkTxt}> {lv.benefits} Benefits</Text>
      <Text style={s.perkSep}> / </Text>
      <View style={s.dollar}><Text style={s.dollarTxt}>$</Text></View>
      <Text style={s.perkTxt}> {lv.money} Monetisation</Text>
    </View>
  );
});

// ======================================================================
export default function CreatorVerification() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const uid = auth?.currentUser?.uid;

  const [view, setView] = useState("privileges"); // privileges | hub
  const [data, setData] = useState(null);
  const [vids, setVids] = useState({ plays: 0, likes: 0 });
  const viewRef = useRef(view);
  viewRef.current = view;

  // hub se back -> privileges, privileges se back -> peeche
  useBackStep("/(tabs)/explore", () => {
    if (viewRef.current === "hub") { setView("privileges"); return true; }
    return false;
  });

  useEffect(() => {
    if (!uid) { setData({}); return; }
    return onSnapshot(doc(db, "users", uid), (sn) => setData(sn.exists() ? sn.data() : {}), () => setData({}));
  }, [uid]);

  // user ki videos (newest 300, 2 min cache) -> plays/likes + tick progress ka raw data
  const [list, setList] = useState(null);
  const [extra, setExtra] = useState({}); // locked videos jo list me nahi aayi (id -> doc | null)
  useEffect(() => {
    if (!uid) return;
    let dead = false;
    // SPEED: sirf IS MAHINE ki videos (tick progress) — pehle newest 300 (bhaari, page der se / kaala).
    // Kul plays / likes server se gin ke (docs download nahi)
    fetchMonthVideos(uid)
      .then((l) => { if (!dead) setList(l); })
      .catch(() => !dead && setList([]));
    fetchUserVideoTotals(uid)
      .then((t) => {
        if (dead || !t || t.views == null) return;
        setVids((p) => ({ ...p, plays: Number(t.views || 0), likes: Number(t.likes || 0) }));
      })
      .catch(() => {});
    return () => { dead = true; };
  }, [uid]);

  // White / Grey progress, locked videos, "X days ago" — sab ek memo me (fast)
  const tick = useMemo(
    () => (list ? splitTickVideos(list, data, extra) : null),
    [list, data, extra]
  );

  // Locked video list (300 newest) me nahi aayi -> sirf unka seedha getDoc (max 10)
  useEffect(() => {
    if (!tick || !tick.missing.length) return;
    const need = tick.missing.filter((id) => !(id in extra)).slice(0, 10);
    if (!need.length) return;
    let dead = false;
    Promise.all(need.map((id) => getDoc(doc(db, "all_videos", id)).then((s) => [id, s.exists() ? { id, ...s.data() } : null]).catch(() => [id, null])))
      .then((pairs) => {
        if (dead) return;
        setExtra((p) => { const n = { ...p }; pairs.forEach(([id, v]) => { n[id] = v; }); return n; });
      });
    return () => { dead = true; };
  }, [tick, extra]);

  // current level: -1 = none, 0 = Verified User, 1 = White, 2 = Grey, 3 = Blue
  const current = useMemo(() => {
    if (!data) return -1;
    if (data.verified) return data.verifiedColor === "blue" ? 3 : data.verifiedColor === "yellow" ? 2 : 1;
    const face = data.faceStatus === "submitted" || data.faceStatus === "approved";
    return face ? 0 : -1;
  }, [data]);

  // Server se sync (tick lagana / hatana server hi karta hai). Sirf tab bulao jab zarurat dikhe:
  //   - White nahi hai aur is mahine 5x300 ho gaye
  //   - White hai, Grey nahi aur alag 5x3000 ho gaye
  //   - koi locked video delete/block ho gayi (tick hatna chahiye)
  const synced = useRef("");
  useEffect(() => {
    if (!tick || !data || tick.missing.some((id) => !(id in extra))) return;
    const whiteOn = !!tick.whiteLocked || current >= 1;
    const needWhite = !tick.whiteLocked && current < 1 && tick.whiteCount >= WHITE_NEEDED;
    const needGrey = !tick.greyLocked && current < 2 && tick.greyCount >= VIRAL_NEEDED && (whiteOn || tick.whiteCount >= WHITE_NEEDED);
    if (!needWhite && !needGrey && !tick.lockBroken) return;
    const key = `${needWhite}|${needGrey}|${tick.lockBroken}`;
    if (synced.current === key) return;
    synced.current = key;
    callApi("/creator/tick-check", {}).catch(() => { synced.current = ""; });
  }, [tick, data, current, extra]);

  // ---- smooth cross-fade between the two views ----
  const fade = useRef(new Animated.Value(1)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true })
      .start(({ finished }) => { if (!finished) fade.setValue(1); });
    // FIX "page kaala": animation beech me ruk jaaye to bhi screen kabhi invisible na rahe
    const t = setTimeout(() => fade.setValue(1), 400);
    return () => clearTimeout(t);
  }, [view, fade]);

  const openHub = useCallback(() => setView("hub"), []);
  const goBack = useCallback(() => {
    if (viewRef.current === "hub") setView("privileges");
    else { try { router.canGoBack() ? router.back() : router.replace("/(tabs)/explore"); } catch (e) {} }
  }, [router]);

  if (!data) {
    return (
      <View style={[s.root, { alignItems: "center", justifyContent: "center" }]}>
        <ActivityIndicator color={YELLOW} size="large" />
      </View>
    );
  }

  const me = {
    name: data.username || data.name || "",
    img: data.profileImg || null,
    wallet: Number(data.coins ?? data.stars ?? 0) || 0,
    fans: Number(data.followersCount ?? 0) || 0,
    // Creator category (verify -> admin review -> badge). Rejected = phir se chunna hoga
    category: data.categoryStatus === "rejected" ? "" : data.creatorCategory || "",
    catVerified: data.categoryVerified === true,
    catStatus: data.categoryStatus || "",
  };

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={BG} />
      <SafeAreaView style={{ flex: 1 }} edges={["top"]}>
        <Animated.View style={{ flex: 1, opacity: fade }}>
          {view === "privileges" ? (
            <Privileges current={current} onBack={goBack} router={router} />
          ) : (
            <Hub current={current} me={me} vids={vids} tick={tick} onBack={goBack} router={router} />
          )}
        </Animated.View>
      </SafeAreaView>

      {/* Creator Hub bar (sirf Privileges par, Tiki jaisa) */}
      {view === "privileges" && (
        <TouchableOpacity activeOpacity={0.85} onPress={openHub}
          style={[s.hubBar, { paddingBottom: 10 + insets.bottom }]}>
          {me.img ? <Image source={{ uri: me.img }} style={s.hubAv} /> : <View style={[s.hubAv, { backgroundColor: "#555" }]} />}
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={s.hubTitle}>Creator Hub</Text>
            <Text style={s.hubSub}>Tap to enter creator hub</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color="#000" />
        </TouchableOpacity>
      )}
    </View>
  );
}

// ======================================================================
// VIEW 1 : Privileges
// ======================================================================
const Privileges = memo(function Privileges({ current, onBack, router }) {
  return (
    <View style={{ flex: 1 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 150 }}>
        <TouchableOpacity onPress={onBack} style={s.back} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="arrow-back" size={26} color="#fff" />
        </TouchableOpacity>

        <View style={s.head}>
          <View style={{ flex: 1 }}>
            <Text style={s.brand}>TOPKING</Text>
            <Text style={s.title}>Creator{"\n"}Verification</Text>
            <Text style={s.headSub}>Verification allows you to get privileges and more traffic</Text>
          </View>
          <MaterialCommunityIcons name="check-decagram-outline" size={118} color={YELLOW} />
        </View>

        <Text style={s.section}>Privileges</Text>

        <View style={s.timeline}>
          <View style={s.line} />
          {LEVELS.map((lv, i) => (
            <View key={lv.key} style={s.tRow}>
              <View style={s.tIcon}><Badge k={lv.key} size={30} dim={i > current} /></View>
              <View style={s.tCard}>
                <Text style={s.tName}>{lv.name}</Text>
                <Text style={s.tDesc}>{lv.desc}</Text>
                <Perks lv={lv} style={{ marginTop: 14 }} />
              </View>
            </View>
          ))}
        </View>

        <Text style={[s.section, { marginTop: 26 }]}>Conditions</Text>
        <TouchableOpacity activeOpacity={0.8} style={s.guide} onPress={() => router.push("/creator")}>
          <Ionicons name="document-text" size={20} color="#fff" />
          <Text style={s.guideTxt}>Creator Verification Guide</Text>
          <Ionicons name="chevron-forward" size={18} color="#fff" />
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
});

// ======================================================================
// VIEW 2 : Creator Hub
// ======================================================================
const Hub = memo(function Hub({ current, me, vids, tick, onBack, router }) {
  const initial = Math.max(0, Math.min(current, 3));
  const [idx, setIdx] = useState(initial);
  const listRef = useRef(null);
  const scrollX = useRef(new Animated.Value(initial * W)).current;

  const goTo = useCallback((i) => {
    setIdx(i);
    listRef.current?.scrollToIndex({ index: i, animated: true });
  }, []);

  const onEnd = useCallback((e) => {
    const i = Math.round(e.nativeEvent.contentOffset.x / W);
    setIdx((p) => (p === i ? p : i));
  }, []);

  const renderPage = useCallback(({ item, index }) => (
    <View style={{ width: W }}>
      <Page lv={item} index={index} current={current} me={me} vids={vids} tick={tick} router={router} goTo={goTo} />
    </View>
  ), [current, me, vids, tick, router, goTo]);

  const lv = LEVELS[idx];
  const status = idx === current ? "Current Identity" : idx < current ? "Unlocked" : "Locked";

  return (
    <View style={{ flex: 1 }}>
      {/* top bar */}
      <View style={s.hubTop}>
        <TouchableOpacity onPress={onBack} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="arrow-back" size={26} color="#fff" />
        </TouchableOpacity>
        <Text style={s.hubTopTitle}>Creator Hub</Text>
        <TouchableOpacity onPress={() => router.push("/creator")}>
          <Ionicons name="book-outline" size={24} color="#ddd" />
        </TouchableOpacity>
      </View>

      {/* level selector (arc ki jagah simple row — swipe/tap dono) */}
      <View style={s.arc}>
        {LEVELS.map((l, i) => {
          const active = i === idx;
          const scale = scrollX.interpolate({
            inputRange: [(i - 1) * W, i * W, (i + 1) * W], outputRange: [0.8, 1.25, 0.8], extrapolate: "clamp",
          });
          return (
            <TouchableOpacity key={l.key} activeOpacity={0.8} onPress={() => goTo(i)} style={s.arcItem}>
              <Animated.View style={[s.arcDot, active && s.arcDotOn, { transform: [{ scale }] }]}>
                <Badge k={l.key} size={active ? 34 : 26} dim={i > current} />
              </Animated.View>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* identity card */}
      <LinearGradient colors={lv.gradient} style={s.idCard}>
        <View style={s.statusPill}>
          {status === "Locked" && <Ionicons name="lock-closed" size={12} color="#fff" style={{ marginRight: 4 }} />}
          <Text style={[s.statusTxt, status === "Current Identity" && { color: YELLOW }]}>{status}</Text>
        </View>
        <Text style={s.idName}>{lv.name}</Text>
        <Perks lv={lv} style={{ justifyContent: "center", marginTop: 12 }} />
      </LinearGradient>

      <Animated.FlatList
        ref={listRef}
        data={LEVELS}
        keyExtractor={(l) => l.key}
        renderItem={renderPage}
        horizontal pagingEnabled showsHorizontalScrollIndicator={false}
        initialScrollIndex={initial}
        getItemLayout={(_, i) => ({ length: W, offset: W * i, index: i })}
        onMomentumScrollEnd={onEnd}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true })}
        scrollEventThrottle={16}
        windowSize={3} initialNumToRender={2} removeClippedSubviews
        decelerationRate="fast"
      />
    </View>
  );
});

// ---------- one page per level ----------
// Stats + tiles (unlocked level par)
const UnlockedExtras = memo(function UnlockedExtras({ me, vids, router, week }) {
  return (
    <>
      <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false} style={{ marginTop: 14 }} contentContainerStyle={s.tiles}>
        <Tile icon={<MaterialCommunityIcons name="shield-check" size={30} color="#2EE6B6" />} big="Excellent" small="Status" />
        <CategoryTile me={me} router={router} />
        <Tile icon={<View style={s.coin}><Text style={s.coinT}>T</Text></View>} big={String(me.wallet)} small="Wallet"
          onPress={() => router.push("/wallet")} />
        <Tile icon={<MaterialCommunityIcons name="trophy" size={30} color="#FFB21E" />} big="Join ›" bigColor={YELLOW}
          small="Family" onPress={() => router.push("/family")} />
      </ScrollView>
      <View style={s.panel}>
        <Text style={s.panelTitle}>Data analysis {week && <Text style={s.panelHint}>(Latest 7 days)</Text>}</Text>
        <View style={s.stats}>
          <Stat n={fmt(vids.plays)} l="Plays" />
          <Stat n={String(vids.likes)} l="Likes" />
          <Stat n={String(me.fans)} l="New fans" />
        </View>
      </View>
    </>
  );
});

// Rule box: har video post date se 1 mahina ginti me
const MonthBar = memo(function MonthBar({ active }) {
  return (
    <View style={s.monthBar}>
      <Ionicons name="calendar-outline" size={15} color="#d0d0d4" />
      <Text style={s.monthTxt}>Progress resets on the 1st of every month</Text>
      <Text style={s.monthLeft}>{active} active</Text>
    </View>
  );
});

// Tick dene wali 5 videos — hamesha dikhti hain (lock)
const LockedPanel = memo(function LockedPanel({ title, items, need, router, tier }) {
  return (
    <View style={s.panel}>
      <View style={s.rowBetween}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Badge k={tier} size={20} />
          <Text style={[s.panelTitle, { marginLeft: 8, fontSize: 16.5 }]}>{title}</Text>
        </View>
        <Ionicons name="lock-closed" size={16} color={YELLOW} />
      </View>
      {items.map((v, i) => (
        <VideoRow key={v.id} v={v.gone ? null : v} n={i + 1} need={need} router={router} locked />
      ))}
      <View style={s.warn}>
        <Ionicons name="information-circle-outline" size={16} color="#FFB21E" />
        <Text style={s.warnTxt}>
          {tier === "grey" ? "Grey V" : "White V"} is linked to these videos. Deleting any of them removes this tick.
        </Text>
      </View>
    </View>
  );
});

const Page = memo(function Page({ lv, index, current, me, vids, tick, router, goTo }) {
  if (!tick && (lv.key === "white" || lv.key === "grey")) {
    return <View style={s.lockedBox}><ActivityIndicator color={YELLOW} /></View>;
  }

  // ---------------- WHITE V ----------------
  if (lv.key === "white") {
    // Mil chuka (auto) -> wahi 5 locked videos hamesha
    if (tick.whiteLocked) {
      return (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 14, paddingBottom: 40 }}>
          <Text style={s.hint}>You are White V! These videos earned your tick</Text>
          <LockedPanel title="White V videos" items={tick.whiteLocked} need={WHITE_VIEWS} router={router} tier="white" />
          <UnlockedExtras me={me} vids={vids} router={router} />
        </ScrollView>
      );
    }
    // Admin / purana White tick (locked videos nahi)
    if (index <= current) {
      return (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 14, paddingBottom: 40 }}>
          <Text style={s.hint}>You are White V!</Text>
          <UnlockedExtras me={me} vids={vids} router={router} />
        </ScrollView>
      );
    }
    const got = Math.min(tick.whiteCount, WHITE_NEEDED);
    const done = tick.whiteCount >= WHITE_NEEDED;
    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 14, paddingBottom: 40 }}>
        <Text style={s.hint}>
          {done ? "Target complete! White V is being applied..." : `Get ${WHITE_VIEWS}+ views on ${WHITE_NEEDED} videos posted this month to become White V!`}
        </Text>
        <MonthBar active={tick.activeCount} />
        <View style={s.panel}>
          <View style={s.rowBetween}>
            <Text style={s.panelTitle}>This month's videos</Text>
            <Text style={[s.count, { fontSize: 15, color: done ? YELLOW : "#8d8d92" }]}>{got}/{WHITE_NEEDED}</Text>
          </View>
          <Segs got={got} total={WHITE_NEEDED} />
          <Text style={[s.small, { marginTop: 8 }]}>
            Any 5 videos posted this month. On the 1st of next month progress starts again from 0.
          </Text>
          {Array.from({ length: WHITE_NEEDED }).map((_, i) => (
            <VideoRow key={i} v={tick.whiteTop[i]} n={i + 1} need={WHITE_VIEWS} router={router} />
          ))}
        </View>
        {!done && (
          <TouchableOpacity activeOpacity={0.85} style={[s.yBtn, { marginTop: 16 }]} onPress={() => router.push("/camera")}>
            <Text style={s.yBtnT}>Shoot video now</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    );
  }

  // ---------------- GREY V ----------------
  if (lv.key === "grey") {
    if (tick.greyLocked) {
      return (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 14, paddingBottom: 40 }}>
          <Text style={s.hint}>You are Grey V! These videos earned your tick</Text>
          <LockedPanel title="Grey V videos" items={tick.greyLocked} need={VIRAL_PLAYS} router={router} tier="grey" />
          <UnlockedExtras me={me} vids={vids} router={router} week />
        </ScrollView>
      );
    }
    if (index <= current) {
      return (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 14, paddingBottom: 40 }}>
          <UnlockedExtras me={me} vids={vids} router={router} week />
        </ScrollView>
      );
    }
    // White pehle
    if (current < 1 && !tick.whiteLocked) {
      return (
        <View style={s.lockedBox}>
          <Badge k="white" size={90} dim />
          <Text style={s.lockedTxt}>Become White V first, then get Grey V with {VIRAL_NEEDED} new videos</Text>
          <TouchableOpacity activeOpacity={0.85} style={s.yBtn} onPress={() => goTo(1)}>
            <Text style={s.yBtnT}>Become White V</Text>
          </TouchableOpacity>
        </View>
      );
    }
    const got = Math.min(tick.greyCount, VIRAL_NEEDED);
    const done = tick.greyCount >= VIRAL_NEEDED;
    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 14, paddingBottom: 40 }}>
        <Text style={s.hint}>
          {done ? "Target complete! Grey V is being applied..." : `Get ${VIRAL_PLAYS}+ views on ${VIRAL_NEEDED} other videos posted this month to become Grey V!`}
        </Text>
        <MonthBar active={tick.activeCount} />
        <View style={s.panel}>
          <View style={s.viralRow}>
            <LinearGradient colors={["#FF5A6A", "#FF8A3D"]} style={s.viralIcon}>
              <MaterialCommunityIcons name="video-vintage" size={30} color="#fff" />
            </LinearGradient>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <View style={s.rowBetween}>
                <Text style={s.viralT}>Viral Video x {VIRAL_NEEDED}</Text>
                <Text style={[s.count, { fontSize: 15, color: done ? YELLOW : "#8d8d92" }]}>{got}/{VIRAL_NEEDED}</Text>
              </View>
              <Text style={s.small}>Viral Video: Play time ≥ {VIRAL_PLAYS}</Text>
              <Segs got={got} total={VIRAL_NEEDED} />
            </View>
          </View>
          <Text style={s.small}>White V videos don't count — need 5 different active videos.</Text>
          {Array.from({ length: VIRAL_NEEDED }).map((_, i) => (
            <VideoRow key={i} v={tick.greyTop[i]} n={i + 1} need={VIRAL_PLAYS} router={router} />
          ))}
          {!done && (
            <TouchableOpacity activeOpacity={0.85} style={[s.yBtn, { marginTop: 14 }]} onPress={() => router.push("/camera")}>
              <Text style={s.yBtnT}>Shoot video now</Text>
            </TouchableOpacity>
          )}
        </View>

        {tick.whiteLocked && (
          <LockedPanel title="Your White V videos" items={tick.whiteLocked} need={WHITE_VIEWS} router={router} tier="white" />
        )}

        <Text style={[s.small, { marginTop: 20, marginBottom: 6, fontSize: 15 }]}>How to make a video viral</Text>
        <Task icon="videocam-outline" t="Improve shooting skills" b="Learn" onPress={() => router.push("/guidelines")} />
        <Task icon="chatbubble-ellipses-outline" t="Reply to comments" b="Reply" onPress={() => router.push("/(tabs)/messages")} />
        <Task icon="share-social-outline" t="Share videos with others" b="Share" onPress={() => router.push("/(tabs)/")} />
      </ScrollView>
    );
  }

  // Unlocked / current -> stats
  if (index <= current) {
    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 14, paddingBottom: 40 }}>
        <UnlockedExtras me={me} vids={vids} router={router} week />
        {eventVisible() && (
        <TouchableOpacity activeOpacity={0.9} style={s.panel} onPress={() => router.push("/event")}>
          <Text style={s.panelTitle}>Challenge Activity Centre</Text>
          <LinearGradient colors={["#FFC25A", "#FF8A3D"]} style={s.banner}>
            <Text style={s.bannerT}>#TopKingRewind</Text>
            <Text style={s.bannerS}>UNITED BY CREATIVITY</Text>
          </LinearGradient>
        </TouchableOpacity>
        )}
      </ScrollView>
    );
  }

  // Blue V locked & Grey V abhi nahi mila
  if (lv.key === "blue") {
    return (
      <View style={s.lockedBox}>
        <Ionicons name="person-circle-outline" size={110} color="#555" />
        <Text style={s.lockedTxt}>Let's try to become a Grey V first!</Text>
        <TouchableOpacity activeOpacity={0.85} style={s.yBtn} onPress={() => goTo(2)}>
          <Text style={s.yBtnT}>Become Grey V</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // Verified User locked (face verify baaki)
  return (
    <View style={s.lockedBox}>
      <Ionicons name="person-circle-outline" size={110} color="#555" />
      <Text style={s.lockedTxt}>Complete face verification to unlock {lv.name}</Text>
      <TouchableOpacity activeOpacity={0.85} style={s.yBtn} onPress={() => router.push("/creator")}>
        <Text style={s.yBtnT}>Verify now</Text>
      </TouchableOpacity>
    </View>
  );
});

const Segs = memo(function Segs({ got, total }) {
  return (
    <View style={s.segs}>
      {Array.from({ length: total }).map((_, i) => (
        <View key={i} style={[s.seg, i < got && { backgroundColor: YELLOW }]} />
      ))}
    </View>
  );
});

const VideoRow = memo(function VideoRow({ v, n, need = WHITE_VIEWS, router, locked }) {
  const views = v ? v.views : 0;
  const pct = Math.min(1, views / need);
  const ok = views >= need;
  const ago = v ? daysAgo(v.at) : "";
  return (
    <TouchableOpacity
      activeOpacity={v ? 0.8 : 1}
      onPress={v ? () => router.push({ pathname: "/openVideo", params: { id: v.id } }) : undefined}
      style={s.vRow}
    >
      <Text style={s.vNum}>{n}</Text>
      {v && v.thumb ? (
        <Image source={{ uri: v.thumb }} style={s.vThumb} />
      ) : (
        <View style={[s.vThumb, { alignItems: "center", justifyContent: "center" }]}>
          <Ionicons name={locked && !v ? "trash-outline" : "videocam-outline"} size={22} color="#666" />
        </View>
      )}
      <View style={{ flex: 1, marginLeft: 12 }}>
        <View style={s.rowBetween}>
          <Text style={s.vViews}>{v ? `${fmt(views)} views` : locked ? "Video deleted" : "No video yet"}</Text>
          {ok ? <Ionicons name="checkmark-circle" size={20} color={YELLOW} /> : v ? <Text style={s.small}>{views}/{need}</Text> : null}
        </View>
        {!!ago && (
          <View style={s.agoRow}>
            <Ionicons name="time-outline" size={12} color="#8d8d92" />
            <Text style={s.agoTxt}>
              Posted {ago === "Today" || ago === "Yesterday" ? ago.toLowerCase() : ago} · {shortDate(v.at)}
            </Text>
            {!locked && !ok && v.until > 0 && (
              <Text style={[s.agoLeft, v.left <= 3 && { color: "#FF5A6A" }]}>
                {v.left === 0 ? "Last day" : `${v.left}d left`}
              </Text>
            )}
          </View>
        )}
        <View style={s.vBarBg}><View style={[s.vBar, { width: `${pct * 100}%` }, ok && { backgroundColor: YELLOW }]} /></View>
      </View>
    </TouchableOpacity>
  );
});

const Tile = memo(function Tile({ icon, big, bigColor, small, onPress }) {
  return (
    <TouchableOpacity activeOpacity={onPress ? 0.8 : 1} onPress={onPress} style={s.tile}>
      {icon}
      <Text style={[s.tileBig, bigColor && { color: bigColor }]} numberOfLines={1} adjustsFontSizeToFit>{big}</Text>
      <Text style={s.small}>{small}</Text>
    </TouchableOpacity>
  );
});
// Creator category tile (screenshot jaisa: ☀️ Inspiration / Category). Dabao -> category verification
const CategoryTile = memo(function CategoryTile({ me, router }) {
  const c = categoryOf(me.category);
  const small = !c ? "Category" : me.catVerified ? "Category ✓" : me.catStatus === "pending" ? "In review" : "Category";
  return (
    <Tile
      icon={<Text style={{ fontSize: 28 }}>{c ? c.emoji : "🏷️"}</Text>}
      big={c ? c.label : "Select ›"}
      bigColor={c ? undefined : YELLOW}
      small={small}
      onPress={() => router.push("/creatorCategory")}
    />
  );
});
const Stat = memo(function Stat({ n, l }) {
  return (
    <View style={{ alignItems: "center", flex: 1 }}>
      <Text style={s.statN}>{n}</Text>
      <Text style={s.statL}>{l}</Text>
    </View>
  );
});
const Task = memo(function Task({ icon, t, b, onPress }) {
  return (
    <View style={s.task}>
      <Ionicons name={icon} size={22} color="#fff" />
      <Text style={s.taskT}>{t}</Text>
      <TouchableOpacity activeOpacity={0.85} style={s.taskBtn} onPress={onPress}>
        <Text style={s.taskBtnT}>{b}</Text>
      </TouchableOpacity>
    </View>
  );
});

// ---------- styles ----------
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  back: { padding: 16 },
  head: { flexDirection: "row", alignItems: "center", paddingHorizontal: 18 },
  brand: { color: "#6b5d00", fontSize: 34, fontWeight: "900", letterSpacing: 3 },
  title: { color: YELLOW, fontSize: 30, fontWeight: "800", marginTop: 2, lineHeight: 36 },
  headSub: { color: "#8d8d92", fontSize: 14, marginTop: 10, lineHeight: 20, paddingRight: 10 },
  section: { color: "#fff", fontSize: 19, fontWeight: "700", marginTop: 30, marginBottom: 14, paddingHorizontal: 18 },

  timeline: { paddingLeft: 18, paddingRight: 18 },
  line: { position: "absolute", left: 18 + 18, top: 20, bottom: 40, width: 1, backgroundColor: "#3a3a3d" },
  tRow: { flexDirection: "row", alignItems: "center", marginBottom: 14 },
  tIcon: { width: 36, alignItems: "center", backgroundColor: BG, paddingVertical: 4, zIndex: 2 },
  tCard: { flex: 1, backgroundColor: CARD, borderRadius: 14, padding: 16, marginLeft: 14 },
  tName: { color: "#8d8d92", fontSize: 14, marginBottom: 6 },
  tDesc: { color: "#fff", fontSize: 16.5, fontWeight: "600", lineHeight: 24 },

  perkRow: { flexDirection: "row", alignItems: "center" },
  bars: { flexDirection: "row", marginLeft: 6, alignItems: "center" },
  bar: { width: 14, height: 5, backgroundColor: "#4a4a4d", marginRight: 2, borderRadius: 1 },
  perkSep: { color: "#8d8d92", marginHorizontal: 6, fontSize: 14 },
  perkTxt: { color: "#d0d0d4", fontSize: 13.5 },
  dollar: { width: 17, height: 17, borderRadius: 9, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  dollarTxt: { color: "#000", fontSize: 11, fontWeight: "900" },

  guide: { flexDirection: "row", alignItems: "center", backgroundColor: CARD, borderRadius: 12, marginHorizontal: 18, padding: 18 },
  guideTxt: { flex: 1, color: "#fff", fontSize: 17, fontWeight: "600", marginLeft: 14 },

  hubBar: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: YELLOW, flexDirection: "row", alignItems: "center", paddingHorizontal: 18, paddingTop: 10 },
  hubAv: { width: 48, height: 48, borderRadius: 24 },
  hubTitle: { color: "#000", fontSize: 19, fontWeight: "800" },
  hubSub: { color: "#333", fontSize: 13.5, marginTop: 2 },

  hubTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 12 },
  hubTopTitle: { color: "#fff", fontSize: 19, fontWeight: "700" },
  arc: { flexDirection: "row", justifyContent: "space-around", alignItems: "flex-end", height: 62, paddingHorizontal: 20 },
  arcItem: { alignItems: "center", justifyContent: "center", width: 64, height: 56 },
  arcDot: { alignItems: "center", justifyContent: "center" },
  arcDotOn: {},
  idCard: { marginHorizontal: 14, marginTop: 6, borderRadius: 14, paddingVertical: 22, paddingHorizontal: 14, alignItems: "center", marginBottom: 6 },
  statusPill: { position: "absolute", left: 0, top: -10, flexDirection: "row", alignItems: "center", backgroundColor: "#2a2a2c", paddingHorizontal: 12, paddingVertical: 6, borderTopLeftRadius: 14, borderBottomRightRadius: 14 },
  statusTxt: { color: "#fff", fontSize: 13 },
  idName: { color: "#fff", fontSize: 20, fontWeight: "700", marginTop: 10 },

  tiles: { flexDirection: "row", gap: 10, paddingRight: 4 },
  tile: { width: (W - 28 - 20) / 3, backgroundColor: CARD, borderRadius: 12, padding: 14, height: 118, justifyContent: "space-between" },
  tileBig: { color: "#fff", fontSize: 19, fontWeight: "800" },
  coin: { width: 32, height: 32, borderRadius: 16, backgroundColor: "#F5A623", alignItems: "center", justifyContent: "center" },
  coinT: { color: "#fff", fontWeight: "900", fontSize: 16 },
  panel: { backgroundColor: CARD, borderRadius: 12, padding: 16, marginTop: 14 },
  panelTitle: { color: "#fff", fontSize: 18, fontWeight: "700" },
  panelHint: { color: "#8d8d92", fontSize: 13, fontWeight: "400" },
  stats: { flexDirection: "row", marginTop: 16 },
  statN: { color: YELLOW, fontSize: 24, fontWeight: "800" },
  statL: { color: "#fff", fontSize: 14.5, marginTop: 6 },
  banner: { height: 150, borderRadius: 8, marginTop: 14, alignItems: "center", justifyContent: "center" },
  bannerT: { color: "#fff", fontSize: 30, fontWeight: "900", fontStyle: "italic" },
  bannerS: { color: "#fff", fontSize: 11, marginTop: 4, letterSpacing: 1 },

  hint: { color: "#d0d0d4", fontSize: 15.5, textAlign: "center", marginTop: 12, marginBottom: 8 },
  small: { color: "#8d8d92", fontSize: 13 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between" },
  viralRow: { flexDirection: "row", alignItems: "center", marginVertical: 20 },
  viralIcon: { width: 64, height: 64, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  viralT: { color: "#fff", fontSize: 18, fontWeight: "700", marginBottom: 2 },
  segs: { flexDirection: "row", alignItems: "center", marginTop: 12 },
  seg: { flex: 1, height: 8, backgroundColor: "#3a3a3d", borderRadius: 4, marginRight: 3 },
  count: { color: "#8d8d92", fontSize: 13, marginLeft: 8 },
  yBtn: { backgroundColor: YELLOW, borderRadius: 8, paddingVertical: 15, alignItems: "center", alignSelf: "stretch" },
  yBtnT: { color: "#000", fontSize: 18, fontWeight: "800" },
  task: { flexDirection: "row", alignItems: "center", paddingVertical: 12 },
  taskT: { flex: 1, color: "#fff", fontSize: 16.5, fontWeight: "600", marginLeft: 12 },
  taskBtn: { backgroundColor: YELLOW, borderRadius: 6, paddingVertical: 9, paddingHorizontal: 22, minWidth: 82, alignItems: "center" },
  taskBtnT: { color: "#000", fontSize: 15.5, fontWeight: "800" },

  vRow: { flexDirection: "row", alignItems: "center", marginTop: 14 },
  vNum: { color: "#8d8d92", fontSize: 15, width: 18, fontWeight: "700" },
  vThumb: { width: 54, height: 72, borderRadius: 8, backgroundColor: "#2a2a2c" },
  vViews: { color: "#fff", fontSize: 15.5, fontWeight: "700" },
  vBarBg: { height: 6, borderRadius: 3, backgroundColor: "#3a3a3d", marginTop: 10, overflow: "hidden" },
  vBar: { height: 6, borderRadius: 3, backgroundColor: "#FFB21E" },
  lockedBox: { alignItems: "center", paddingHorizontal: 34, paddingTop: 70 },
  lockedTxt: { color: "#9a9a9f", fontSize: 18, fontWeight: "600", textAlign: "center", marginTop: 22, marginBottom: 26 },
  agoRow: { flexDirection: "row", alignItems: "center", marginTop: 3 },
  agoTxt: { color: "#8d8d92", fontSize: 12, marginLeft: 4, flex: 1 },
  agoLeft: { color: YELLOW, fontSize: 11.5, fontWeight: "700", marginLeft: 6 },
  monthBar: { flexDirection: "row", alignItems: "center", backgroundColor: "#262628", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, marginTop: 6 },
  monthTxt: { color: "#fff", fontSize: 14, fontWeight: "700", marginLeft: 6, flex: 1 },
  monthLeft: { color: YELLOW, fontSize: 13, fontWeight: "700" },
  warn: { flexDirection: "row", alignItems: "flex-start", marginTop: 14, backgroundColor: "#2a2418", borderRadius: 8, padding: 10 },
  warnTxt: { color: "#e8c98a", fontSize: 12.5, marginLeft: 6, flex: 1, lineHeight: 17 },
});
