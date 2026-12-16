// =====================================================================
// DELETE REQUESTS (Official / Admin)
// Jin users ne Settings se "Delete Account Permanently" kiya. 7 din baad server apne aap mita deta hai.
//   Undelete   -> ID wapas chalu (login ho jayega), request khatam
//   Delete Now -> abhi poori ID mita do (7 din se pehle ya baad)
// =====================================================================
import React, { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Image,
} from "react-native";
import SafeAreaView from "../components/SafeView";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "../utils/safeRouter";
import { callApi } from "../utils/api";
import useIsStaff from "./useIsStaff";

const PLACEHOLDER = "https://ui-avatars.com/api/?name=U&background=333&color=fff";
const DAY = 24 * 60 * 60 * 1000;

const leftText = (deleteAt, now) => {
  const ms = Number(deleteAt) - now;
  if (ms <= 0) return "Deleting soon";
  const d = Math.floor(ms / DAY);
  const h = Math.floor((ms % DAY) / (60 * 60 * 1000));
  return d > 0 ? `${d}d ${h}h left` : `${h}h left`;
};

export default function DeleteRequests() {
  const router = useRouter();
  const allowed = useIsStaff();
  const [list, setList] = useState([]);
  const [now, setNow] = useState(Date.now());
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await callApi("/official/delete-requests/list", {});
      setList(r.requests || []);
      setNow(r.now || Date.now());
    } catch (e) {
      Alert.alert("Error", e.message || "Could not load the requests");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (allowed === true) load();
  }, [allowed, load]);

  const act = (item, kind) => {
    const del = kind === "delete";
    Alert.alert(
      del ? "Delete now?" : "Undelete?",
      del
        ? `@${item.username} will be permanently deleted right now (videos, wallet, chats). This can't be undone.`
        : `@${item.username}'s ID will be active again and they can log in.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: del ? "Delete" : "Undelete",
          style: del ? "destructive" : "default",
          onPress: async () => {
            setBusy(item.uid);
            try {
              await callApi(del ? "/official/delete-requests/delete-now" : "/official/delete-requests/undelete", { uid: item.uid });
              setList((p) => p.filter((x) => x.uid !== item.uid));
            } catch (e) {
              Alert.alert("Error", e.message || "Failed");
            } finally {
              setBusy("");
            }
          },
        },
      ]
    );
  };

  if (allowed !== true) {
    return (
      <SafeAreaView style={st.center}>
        <Text style={{ color: allowed === null ? "#aaa" : "red", fontSize: 18 }}>
          {allowed === null ? "Checking..." : "Access Denied"}
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={st.wrap}>
      <View style={st.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="arrow-back" size={24} color="#fff" />
        </TouchableOpacity>
        <Text style={st.title}>Delete Requests</Text>
        <Text style={st.count}>{list.length}</Text>
      </View>

      {loading && !list.length ? (
        <ActivityIndicator color="#FFD700" style={{ marginTop: 30 }} />
      ) : (
        <FlatList
          data={list}
          keyExtractor={(i) => i.uid}
          refreshing={loading}
          onRefresh={load}
          contentContainerStyle={{ padding: 12 }}
          ListEmptyComponent={<Text style={st.empty}>No delete requests</Text>}
          renderItem={({ item }) => (
            <View style={st.card}>
              <View style={st.row}>
                <Image source={{ uri: item.profileImg || PLACEHOLDER }} style={st.avatar} />
                <View style={{ flex: 1 }}>
                  <Text style={st.name} numberOfLines={1}>@{item.username || item.uid}</Text>
                  <Text style={st.info} numberOfLines={1}>
                    Requested {new Date(item.requestedAt).toLocaleDateString()} •{" "}
                    <Text style={{ color: "#ff6b6b" }}>{leftText(item.deleteAt, now)}</Text>
                  </Text>
                  {!!item.reason && <Text style={st.info} numberOfLines={2}>Reason: {item.reason}</Text>}
                </View>
              </View>
              <View style={st.btnRow}>
                <TouchableOpacity
                  style={[st.btn, { backgroundColor: "#2ecc71" }]}
                  disabled={!!busy}
                  onPress={() => act(item, "undelete")}
                >
                  <Text style={st.btnText}>Undelete</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[st.btn, { backgroundColor: "#e74c3c" }]}
                  disabled={!!busy}
                  onPress={() => act(item, "delete")}
                >
                  {busy === item.uid ? <ActivityIndicator color="#fff" size="small" /> : <Text style={st.btnText}>Delete Now</Text>}
                </TouchableOpacity>
              </View>
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: "#000" },
  center: { flex: 1, backgroundColor: "#000", justifyContent: "center", alignItems: "center" },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 12 },
  title: { color: "#fff", fontSize: 19, fontWeight: "bold", marginLeft: 14, flex: 1 },
  count: { color: "#FFD700", fontSize: 16, fontWeight: "bold" },
  empty: { color: "#888", textAlign: "center", marginTop: 40 },
  card: { backgroundColor: "#1a1a1a", borderRadius: 12, padding: 12, marginBottom: 10 },
  row: { flexDirection: "row", alignItems: "center" },
  avatar: { width: 46, height: 46, borderRadius: 23, marginRight: 10, backgroundColor: "#333" },
  name: { color: "#fff", fontSize: 15, fontWeight: "bold" },
  info: { color: "#aaa", fontSize: 12, marginTop: 2 },
  btnRow: { flexDirection: "row", marginTop: 10 },
  btn: { flex: 1, paddingVertical: 9, borderRadius: 8, alignItems: "center", marginHorizontal: 4 },
  btnText: { color: "#fff", fontWeight: "bold", fontSize: 13 },
});
