import React, { useCallback, useEffect, useRef, useState, memo } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Pressable,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { scopedBackHandler } from "../utils/scopedBack";
import {
  doc,
  getDoc,
  onSnapshot,
  collection,
  query,
  where,
  documentId,
  getDocs,
} from "@react-native-firebase/firestore";
import { onAuthStateChanged } from "@react-native-firebase/auth";
import { auth, db } from "./firebaseConfig";
import { Ionicons } from "@expo/vector-icons";
import { Image as ExpoImage } from "expo-image";
import { useLocalSearchParams } from "expo-router";
import { useRouter } from "../utils/safeRouter";
import UserTick from "../components/UserTick";
import { AvatarFrame } from "../components/FramedAvatar";
import { fixCdn } from "../utils/videoSource";
import { seedProfile } from "../utils/profilePrefetch";

// =====================================================================
// ANGELS / STARS screen (Tiki jaisa)
//   TopKing Star : jinhone MUJHE star diye   (users/{uid}.topGifters)
//   Rising Star  : jinko MAINE star diye     (users/{uid}.topReceivers)
// Dono ek hi users doc se aate hain -> tab badalna turant (0 wait).
// Neeche khinch ke refresh. Apni list par neeche "Remaining Stars".
// =====================================================================

// For You wala star logo (StarUp jaisa)
const STAR_LOGO = require("../assets/star-logo.webp");

const ROW_H = 68; // fixed -> getItemLayout -> lambi list bhi smooth
const TABS = [
  { key: "gifters", label: "TopKing Star" },
  { key: "receivers", label: "Rising Star" },
];

const toList = (map) =>
  Object.entries(map || {})
    .map(([id, g]) => ({
      ...(g || {}),
      uid: (g && g.uid) || id,
      username: (g && g.username) || "",
      name: (g && g.name) || "",
      profileImg: (g && (g.profileImg || g.photoURL || g.photo)) || "",
      stars: Number((g && g.stars) || 0),
    }))
    .filter((g) => g.uid && g.stars > 0)
    .sort((a, b) => b.stars - a.stars);

// LIVE profile (photo / naam / tick) lagao, sirf jab kuch badla ho
const mergeLive = (x, l) => {
  if (!l) return x;
  const img = l.img || x.profileImg;
  const username = l.username || x.username;
  const name = l.name || x.name;
  if (
    img === x.profileImg && username === x.username && name === x.name &&
    l.verified === !!x.verified && l.verifiedColor === (x.verifiedColor || "")
  ) return x;
  return { ...x, profileImg: img, username, name, verified: l.verified, verifiedColor: l.verifiedColor };
};

const Avatar = ({ uri }) =>
  uri ? (
    <ExpoImage
      source={{ uri: fixCdn(uri) }}
      style={styles.memberImg}
      contentFit="cover"
      cachePolicy="memory-disk"
      transition={120}
      recyclingKey={uri}
    />
  ) : (
    <View style={[styles.memberImg, styles.emptyImage]}>
      <Ionicons name="person" size={22} color="#999" />
    </View>
  );

const StarRow = memo(
  function StarRow({ item, rank, onOpen }) {
    return (
      <TouchableOpacity style={styles.row} activeOpacity={0.7} onPress={() => onOpen(item.uid)}>
        <Text style={styles.rankText}>{rank}</Text>

        <View style={styles.imageWrapper}>
          <Avatar uri={item.profileImg} />
          <View pointerEvents="none" style={styles.frameBox}>
            <AvatarFrame uid={item.uid} size={48} ratio={1.3} animated={false} />
          </View>
        </View>

        <View style={styles.infoBox}>
          <View style={styles.nameRow}>
            <Text numberOfLines={1} ellipsizeMode="tail" style={styles.name}>
              {item.username || item.name || "User"}
            </Text>
            <UserTick uid={item.uid} verified={!!item.verified} verifiedColor={item.verifiedColor} size={14} />
          </View>
          <View style={styles.starRow}>
            <ExpoImage source={STAR_LOGO} style={{ width: 16, height: 16 }} contentFit="contain" />
            <Text style={styles.starText}>{item.stars.toLocaleString()}</Text>
          </View>
        </View>

        <Ionicons name="chevron-forward" size={18} color="#666" />
      </TouchableOpacity>
    );
  },
  (p, n) => p.item === n.item && p.rank === n.rank && p.onOpen === n.onOpen
);

export default function TopGifters() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const pick = (v) => (Array.isArray(v) ? v[0] : v);
  const paramUserId = pick(params?.userId);
  const [tab, setTab] = useState(pick(params?.tab) === "rising" ? "receivers" : "gifters");

  const [authUid, setAuthUid] = useState(auth.currentUser?.uid || null);
  const [authReady, setAuthReady] = useState(!!auth.currentUser);
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setAuthUid(u?.uid || null);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const targetUid = paramUserId || authUid;
  const isMe = !!authUid && targetUid === authUid;

  const [lists, setLists] = useState({ gifters: [], receivers: [] });
  const listsRef = useRef(lists);
  listsRef.current = lists;
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [myStars, setMyStars] = useState(null);

  const liveInfo = useRef({}); // uid -> live photo/naam/tick
  const liveDone = useRef(new Set());

  // ---- BACK ----
  useEffect(() => {
    const sub = scopedBackHandler("/TopGifters", "hardwareBackPress", () => {
      if (router.canGoBack()) { router.back(); return true; }
      return false;
    });
    return () => sub.remove();
  }, [router]);

  // ---- LIVE profile: 10-10 ke group me ek query, ek group = ek render ----
  const loadLive = useCallback((uids) => {
    const need = uids.filter((id) => id && !liveDone.current.has(id)).slice(0, 300);
    need.forEach((id) => liveDone.current.add(id));
    const jobs = [];
    for (let i = 0; i < need.length; i += 10) {
      const part = need.slice(i, i + 10);
      jobs.push(
        getDocs(query(collection(db, "users"), where(documentId(), "in", part)))
          .then((qs) => {
            const upd = {};
            qs.forEach((d) => {
              const u = d.data() || {};
              upd[d.id] = {
                img: u.profileImg || u.photoURL || "",
                username: u.username || "",
                name: u.name || "",
                verified: !!u.verified,
                verifiedColor: u.verifiedColor || "",
              };
            });
            liveInfo.current = { ...liveInfo.current, ...upd };
            setLists((prev) => ({
              gifters: prev.gifters.map((x) => mergeLive(x, upd[x.uid])),
              receivers: prev.receivers.map((x) => mergeLive(x, upd[x.uid])),
            }));
          })
          .catch(() => { part.forEach((id) => liveDone.current.delete(id)); })
      );
    }
    return Promise.all(jobs);
  }, []);

  const applyUserDoc = useCallback((data) => {
    const g = toList(data?.topGifters).map((x) => mergeLive(x, liveInfo.current[x.uid]));
    const r = toList(data?.topReceivers).map((x) => mergeLive(x, liveInfo.current[x.uid]));
    setLists({ gifters: g, receivers: r });
    setLoading(false);
    loadLive([...g, ...r].map((x) => x.uid));
  }, [loadLive]);

  // ---- users doc LIVE (phone cache se turant, phir server) ----
  useEffect(() => {
    if (!targetUid) {
      if (authReady) setLoading(false);
      return;
    }
    setLoading(true);
    const unsub = onSnapshot(
      doc(db, "users", targetUid),
      (snap) => applyUserDoc(snap.exists() ? snap.data() : {}),
      (e) => {
        if (__DEV__) console.log("STARS LIST ERROR =", e);
        setLoading(false);
      }
    );
    return () => unsub();
  }, [targetUid, authReady, applyUserDoc]);

  // ---- Remaining Stars (sirf apni list par) ----
  useEffect(() => {
    if (!isMe) return;
    return onSnapshot(
      doc(db, "wallets", authUid),
      (s) => setMyStars(s.exists() ? Number(s.data().stars || 0) : 0),
      () => {}
    );
  }, [isMe, authUid]);

  // ---- PULL TO REFRESH ----
  const onRefresh = useCallback(async () => {
    if (!targetUid) return;
    setRefreshing(true);
    try {
      liveDone.current = new Set(); // photo / naam bhi dobara naye
      const snap = await getDoc(doc(db, "users", targetUid));
      applyUserDoc(snap.exists() ? snap.data() : {});
    } catch (e) {
      if (__DEV__) console.log("STARS REFRESH ERROR =", e);
    } finally {
      setRefreshing(false);
    }
  }, [targetUid, applyUserDoc]);

  const openProfile = useCallback((uid) => {
    if (!uid) return;
    // INSTANT: naam / photo pehle se hain -> profile pehle frame me hi dikhe
    try {
      const L = listsRef.current;
      const x = L.gifters.find((g) => g.uid === uid) || L.receivers.find((g) => g.uid === uid);
      if (x) seedProfile(uid, { name: x.name, username: x.username, profileImg: x.profileImg });
    } catch (e) {}
    router.push({ pathname: "/userProfile", params: { userId: uid } });
  }, [router]); // stable: rows dobara render nahi hoti

  const renderItem = useCallback(
    ({ item, index }) => <StarRow item={item} rank={index + 1} onOpen={openProfile} />,
    [openProfile]
  );
  const keyExtractor = useCallback((item) => item.uid, []);
  const getItemLayout = useCallback((_d, i) => ({ length: ROW_H, offset: ROW_H * i, index: i }), []);

  const data = lists[tab];
  const emptyText =
    tab === "gifters"
      ? (isMe ? "No one has sent you stars yet" : "No stars received yet")
      : (isMe ? "You haven't sent stars to anyone yet" : "No stars sent yet");

  return (
    <View style={styles.container}>
      {/* HEADER: back + 2 tabs */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="chevron-back" size={26} color="#fff" />
        </TouchableOpacity>

        <View style={styles.tabs}>
          {TABS.map((t) => {
            const on = tab === t.key;
            return (
              <Pressable key={t.key} style={styles.tab} onPress={() => setTab(t.key)}>
                <Text style={[styles.tabText, on && styles.tabTextOn]}>{t.label}</Text>
                <View style={[styles.tabLine, on && styles.tabLineOn]} />
              </Pressable>
            );
          })}
        </View>
        <View style={styles.backBtn} />
      </View>

      {/* LIST CARD */}
      <View style={styles.card}>
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color="#FFD700" />
          </View>
        ) : (
          <FlatList
            key={tab}
            data={data}
            renderItem={renderItem}
            keyExtractor={keyExtractor}
            getItemLayout={getItemLayout}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            removeClippedSubviews
            initialNumToRender={12}
            maxToRenderPerBatch={10}
            windowSize={9}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={["#FFD700"]} tintColor="#FFD700" />
            }
            ListEmptyComponent={
              <View style={styles.empty}>
                <Ionicons name="star-outline" size={30} color="#666" />
                <Text style={styles.emptyText}>{emptyText}</Text>
              </View>
            }
          />
        )}
      </View>

      {/* REMAINING STARS (apni list) */}
      {isMe && (
        <TouchableOpacity style={styles.remainBar} activeOpacity={0.8} onPress={() => router.push("/wallet")}>
          <Text style={styles.remainLabel}>Remaining Stars</Text>
          <View style={styles.remainRight}>
            <ExpoImage source={STAR_LOGO} style={{ width: 18, height: 18 }} contentFit="contain" />
            <Text style={styles.remainCount}>{myStars == null ? "--" : myStars.toLocaleString()}</Text>
            <Ionicons name="chevron-forward" size={16} color="#888" />
          </View>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#000", paddingHorizontal: 8, paddingBottom: 10 },

  header: { flexDirection: "row", alignItems: "center", marginTop: 32, marginBottom: 10 },
  backBtn: { width: 34 },
  tabs: { flex: 1, flexDirection: "row", justifyContent: "space-around" },
  tab: { alignItems: "center", paddingHorizontal: 6, paddingVertical: 4 },
  tabText: { color: "#8a8a8a", fontSize: 16, fontWeight: "700" },
  tabTextOn: { color: "#fff" },
  tabLine: { marginTop: 5, width: 22, height: 3, borderRadius: 2, backgroundColor: "transparent" },
  tabLineOn: { backgroundColor: "#FFE500" },

  card: { flex: 1, backgroundColor: "#161616", borderRadius: 16, overflow: "hidden" },
  listContent: { paddingVertical: 6, flexGrow: 1 },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },

  row: { flexDirection: "row", alignItems: "center", height: ROW_H, paddingHorizontal: 12 },
  rankText: { width: 40, color: "#bdbdbd", fontSize: 15, fontWeight: "700" },
  imageWrapper: { width: 48, height: 48, marginRight: 14 },
  memberImg: { width: 48, height: 48, borderRadius: 24, backgroundColor: "#222" },
  frameBox: { position: "absolute", top: 0, left: 0 },
  emptyImage: { alignItems: "center", justifyContent: "center" },
  infoBox: { flex: 1, justifyContent: "center" },
  nameRow: { flexDirection: "row", alignItems: "center" },
  name: { color: "#fff", fontSize: 15, fontWeight: "700", flexShrink: 1, marginRight: 4 },
  starRow: { flexDirection: "row", alignItems: "center", marginTop: 4 },
  starText: { color: "#d9d9d9", fontSize: 13, fontWeight: "600", marginLeft: 4 },

  empty: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: 60 },
  emptyText: { color: "#777", fontSize: 13, marginTop: 8 },

  remainBar: {
    marginTop: 8,
    height: 44,
    borderRadius: 10,
    backgroundColor: "#1c1c1c",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
  },
  remainLabel: { color: "#aaa", fontSize: 13, fontWeight: "600" },
  remainRight: { flexDirection: "row", alignItems: "center" },
  remainCount: { color: "#fff", fontSize: 14, fontWeight: "700", marginLeft: 4, marginRight: 6 },
});
