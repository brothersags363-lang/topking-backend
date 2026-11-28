// ADMIN: Creator category verification requests
// User ne category chuni (white tick ke baad) -> yahan aati hai. Admin uske videos dekhta hai:
//   Approve -> profile par "🛡 Category" badge (+ chahe to Blue / Creator tick)
//   Reject  -> wajah ke saath (user ko apni screen par dikhti hai)
import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Image as ExpoImage } from "expo-image";
import { useRouter } from "../utils/safeRouter";
import { callApi } from "../utils/api";
import useIsAdmin from "./useIsAdmin";
import UserTick from "../components/UserTick";
import { categoryOf } from "../constants/creatorCategories";
import { formatCount } from "../utils/profileHelpers";

const TABS = [
  ["pending", "Pending"],
  ["approved", "Approved"],
  ["rejected", "Rejected"],
];

const fmtDate = (ms) => {
  if (!ms) return "";
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

function RequestCard({ r, tab, onDone, router }) {
  const [giveBlue, setGiveBlue] = useState(true);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const cat = categoryOf(r.category);
  const prev = categoryOf(r.prevCategory);

  const decide = (approve) => {
    const go = async () => {
      setBusy(true);
      try {
        await callApi("/admin/category-decide", { uid: r.uid, approve, giveBlue, note: note.trim() });
        onDone(r.uid);
      } catch (e) {
        Alert.alert("Error", e?.message || "Nahi hua");
      } finally {
        setBusy(false);
      }
    };
    Alert.alert(
      approve ? "Approve karein?" : "Reject karein?",
      approve
        ? `@${r.username} ko "${cat?.label || r.category}" badge${giveBlue ? " + Blue tick" : ""} milega.`
        : `@${r.username} ki request reject hogi.${note.trim() ? "\nWajah: " + note.trim() : ""}`,
      [
        { text: "Cancel", style: "cancel" },
        { text: approve ? "Approve" : "Reject", style: approve ? "default" : "destructive", onPress: go },
      ]
    );
  };

  return (
    <View style={s.card}>
      <TouchableOpacity
        style={s.userRow}
        activeOpacity={0.8}
        onPress={() => router.push({ pathname: "/userProfile", params: { userId: r.uid } })}
      >
        <ExpoImage source={{ uri: r.profileImg }} style={s.ava} cachePolicy="memory-disk" />
        <View style={{ flex: 1, marginLeft: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <Text style={s.uname} numberOfLines={1}>@{r.username || "user"}</Text>
            <UserTick uid={r.uid} size={14} />
          </View>
          <Text style={s.meta}>
            {r.videoCount || 0} videos · {formatCount(r.totalViews || 0)} views · {fmtDate(r.createdAt)}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color="#666" />
      </TouchableOpacity>

      <View style={s.catRow}>
        <Text style={s.catEmoji}>{cat?.emoji || "❔"}</Text>
        <Text style={s.catLabel}>{cat?.label || r.category}</Text>
        {!!prev && <Text style={s.prev}>  (pehle: {prev.label})</Text>}
      </View>
      {!!cat?.desc && <Text style={s.catDesc}>{cat.desc}</Text>}

      {/* Latest videos - dekh kar decide karo */}
      {(r.videos || []).length === 0 ? (
        <Text style={s.noVid}>Koi video nahi</Text>
      ) : (
        <View style={s.grid}>
          {r.videos.map((v) => (
            <TouchableOpacity
              key={v.id}
              style={s.thumbWrap}
              activeOpacity={0.85}
              onPress={() => router.push({ pathname: "/openVideo", params: { id: v.id } })}
            >
              <ExpoImage source={{ uri: v.thumbnail }} style={s.thumb} cachePolicy="memory-disk" />
              <View style={s.views}>
                <Ionicons name="play" size={10} color="#fff" />
                <Text style={s.viewsTxt}>{formatCount(v.views)}</Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {tab === "pending" ? (
        <>
          <View style={s.blueRow}>
            <Text style={s.blueTxt}>Approve par Blue (Creator) tick bhi do</Text>
            <Switch value={giveBlue} onValueChange={setGiveBlue} thumbColor={giveBlue ? "#2FB8FF" : "#888"} />
          </View>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Reject ki wajah (optional)"
            placeholderTextColor="#666"
            style={s.note}
            maxLength={200}
          />
          <View style={s.btnRow}>
            <TouchableOpacity style={[s.btn, s.reject]} disabled={busy} onPress={() => decide(false)}>
              <Text style={s.rejectTxt}>Reject</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.btn, s.approve]} disabled={busy} onPress={() => decide(true)}>
              {busy ? <ActivityIndicator color="#111" /> : <Text style={s.approveTxt}>Approve</Text>}
            </TouchableOpacity>
          </View>
        </>
      ) : (
        <Text style={[s.done, { color: tab === "approved" ? "#2EE6A6" : "#FF6B6B" }]}>
          {tab === "approved" ? `Approved${r.giveBlue ? " + Blue tick" : ""}` : `Rejected${r.note ? ": " + r.note : ""}`}
          {r.decidedAt ? `  ·  ${fmtDate(r.decidedAt)}` : ""}
        </Text>
      )}
    </View>
  );
}

export default function AdminCategory() {
  const router = useRouter();
  const isAdmin = useIsAdmin();
  const [tab, setTab] = useState("pending");
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await callApi("/admin/category-requests", { status: tab });
      setList(d.requests || []);
    } catch (e) {
      Alert.alert("Error", e?.message || "Load nahi hua");
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => {
    if (isAdmin) load();
  }, [isAdmin, load]);

  if (!isAdmin) {
    return (
      <View style={[s.container, { alignItems: "center", justifyContent: "center" }]}>
        <Text style={{ color: "red", fontSize: 18 }}>{isAdmin === null ? "Checking..." : "Access Denied"}</Text>
      </View>
    );
  }

  return (
    <View style={s.container}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="arrow-back" size={24} color="#fff" />
        </TouchableOpacity>
        <Text style={s.title}>Category Verify</Text>
        <TouchableOpacity onPress={load} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="refresh" size={22} color="#fff" />
        </TouchableOpacity>
      </View>

      <View style={s.tabs}>
        {TABS.map(([k, label]) => (
          <TouchableOpacity key={k} style={[s.tab, tab === k && s.tabOn]} onPress={() => setTab(k)}>
            <Text style={[s.tabTxt, tab === k && { color: "#111" }]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <ActivityIndicator color="#FFE600" style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          style={{ flex: 1 }}
          data={list}
          keyExtractor={(r) => r.uid}
          contentContainerStyle={{ padding: 12, paddingBottom: 40 }}
          ListEmptyComponent={<Text style={s.empty}>Koi request nahi</Text>}
          renderItem={({ item }) => (
            <RequestCard r={item} tab={tab} router={router} onDone={(uid) => setList((l) => l.filter((x) => x.uid !== uid))} />
          )}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#000" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingTop: Platform.OS === "android" ? 40 : 54,
    paddingBottom: 10,
  },
  title: { color: "#fff", fontSize: 18, fontWeight: "bold" },
  tabs: { flexDirection: "row", marginHorizontal: 12, backgroundColor: "#111", borderRadius: 10, padding: 4 },
  tab: { flex: 1, paddingVertical: 9, borderRadius: 8, alignItems: "center" },
  tabOn: { backgroundColor: "#FFE600" },
  tabTxt: { color: "#999", fontWeight: "bold" },
  empty: { color: "#777", textAlign: "center", marginTop: 50 },
  card: { backgroundColor: "#151515", borderRadius: 12, padding: 12, marginBottom: 14, borderWidth: 1, borderColor: "#222" },
  userRow: { flexDirection: "row", alignItems: "center" },
  ava: { width: 44, height: 44, borderRadius: 22, backgroundColor: "#333" },
  uname: { color: "#fff", fontSize: 15, fontWeight: "bold", flexShrink: 1 },
  meta: { color: "#888", fontSize: 12, marginTop: 3 },
  catRow: { flexDirection: "row", alignItems: "center", marginTop: 12 },
  catEmoji: { fontSize: 20, marginRight: 6 },
  catLabel: { color: "#FFE600", fontSize: 16, fontWeight: "bold" },
  prev: { color: "#777", fontSize: 12 },
  catDesc: { color: "#999", fontSize: 12, marginTop: 4 },
  noVid: { color: "#777", marginTop: 10 },
  grid: { flexDirection: "row", flexWrap: "wrap", marginTop: 10, marginHorizontal: -2 },
  thumbWrap: { width: "33.33%", aspectRatio: 0.72, padding: 2 },
  thumb: { flex: 1, borderRadius: 6, backgroundColor: "#222" },
  views: { position: "absolute", left: 6, bottom: 6, flexDirection: "row", alignItems: "center" },
  viewsTxt: { color: "#fff", fontSize: 11, fontWeight: "bold", marginLeft: 2 },
  blueRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 10 },
  blueTxt: { color: "#ddd", fontSize: 13, flex: 1 },
  note: { backgroundColor: "#1f1f1f", color: "#fff", borderRadius: 8, paddingHorizontal: 10, height: 40, marginTop: 8 },
  btnRow: { flexDirection: "row", gap: 10, marginTop: 10 },
  btn: { flex: 1, height: 42, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  reject: { backgroundColor: "#2a1414", borderWidth: 1, borderColor: "#ff5b5b" },
  rejectTxt: { color: "#ff6b6b", fontWeight: "bold" },
  approve: { backgroundColor: "#FFE600" },
  approveTxt: { color: "#111", fontWeight: "bold" },
  done: { marginTop: 10, fontSize: 13, fontWeight: "600" },
});
