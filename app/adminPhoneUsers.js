// =====================================================
// ADMIN: PHONE USERS -> EMAIL
// Jinhone number (SMS OTP) se account banaya tha, unki list. "Change to Email" se number
// hata kar email lagao. Phir user "Continue with Google" (usi Gmail se) ya Email + Password
// se login kare -> WAHI purani ID (followers, stars, videos sab wahi).
// =====================================================
import React, { memo, useCallback, useEffect, useState } from "react";
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, FlatList, Modal, Switch,
  KeyboardAvoidingView, Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Image from "../components/FastImage";
import useIsStaff from "./useIsStaff"; // Admin YA Official
import { callApi } from "../utils/api";

const DEFAULT_DP = "https://cdn-icons-png.flaticon.com/512/3135/3135715.png";
const fmtDate = (ms) =>
  ms ? new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "-";

const Row = memo(function Row({ u, onPick }) {
  return (
    <TouchableOpacity style={s.row} activeOpacity={0.85} onPress={() => onPick(u)}>
      <Image source={{ uri: u.profileImg || DEFAULT_DP }} style={s.dp} />
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={s.name} numberOfLines={1}>
          {u.name || u.username || "No name"} {u.username ? <Text style={s.un}>@{u.username}</Text> : null}
        </Text>
        <Text style={s.phone}>📱 {u.phone || "no phone"}</Text>
        {!!u.email && <Text style={s.email} numberOfLines={1}>✉️ {u.email}</Text>}
        <Text style={s.meta}>
          Last login: {fmtDate(u.lastLogin)}
          {u.disabled ? "  •  🔴 Banned" : ""}
        </Text>
      </View>
      <View style={s.btn}>
        <Text style={s.btnText}>{u.email ? "Edit" : "Email"}</Text>
      </View>
    </TouchableOpacity>
  );
});

export default function AdminPhoneUsers() {
  const isAdmin = useIsStaff();
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [next, setNext] = useState(null);
  const [q, setQ] = useState("");
  const [pick, setPick] = useState(null);
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [removePhone, setRemovePhone] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (search = "") => {
    setLoading(true);
    try {
      const r = await callApi("/admin/phone-users", { q: search });
      setList(Array.isArray(r.users) ? r.users : []);
      setNext(r.nextPageToken || null);
    } catch (e) {
      Alert.alert("Phone users", e?.message || "Could not load");
    }
    setLoading(false);
  }, []);

  useEffect(() => { if (isAdmin) load(""); }, [isAdmin, load]);

  const loadMore = useCallback(async () => {
    if (!next || more || q.trim()) return;
    setMore(true);
    try {
      const r = await callApi("/admin/phone-users", { pageToken: next });
      setList((l) => {
        const seen = new Set(l.map((x) => x.uid));
        return [...l, ...(r.users || []).filter((x) => !seen.has(x.uid))];
      });
      setNext(r.nextPageToken || null);
    } catch (e) {}
    setMore(false);
  }, [next, more, q]);

  const open = useCallback((u) => {
    setPick(u);
    setEmail(u.email || "");
    setPass("");
    setRemovePhone(true);
  }, []);

  const save = async () => {
    const em = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) return Alert.alert("Email", "Enter a valid email");
    if (pass && pass.length < 6) return Alert.alert("Password", "Password must be at least 6 characters");
    Alert.alert(
      "Change to email?",
      `@${pick.username || pick.uid}\n${pick.phone || ""} → ${em}${removePhone ? "\n\nThe phone number will be removed from this account." : ""}`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Save",
          onPress: async () => {
            setBusy(true);
            try {
              await callApi("/admin/phone-to-email", { uid: pick.uid, email: em, password: pass, removePhone });
              setList((l) =>
                l.map((x) => (x.uid === pick.uid ? { ...x, email: em, phone: removePhone ? "" : x.phone } : x))
              );
              setPick(null);
              Alert.alert(
                "Done ✅",
                `Now the user can log in with:\n• Continue with Google (${em})${pass ? `\n• Email + this password` : ""}\n\nThe same account (same ID) will open.`
              );
            } catch (e) {
              Alert.alert("Error", e?.message || "Could not save");
            }
            setBusy(false);
          },
        },
      ]
    );
  };

  if (!isAdmin) {
    return (
      <View style={[s.c, { alignItems: "center", justifyContent: "center" }]}>
        <Text style={{ color: "red", fontSize: 18 }}>{isAdmin === null ? "Checking..." : "Access Denied"}</Text>
      </View>
    );
  }

  return (
    <View style={s.c}>
      <Text style={s.title}>📱 Phone Users → Email</Text>
      <Text style={s.help}>
        Accounts made with a phone number. Tap one to remove the number and add the user's email. Then the user logs in
        with Google (same email) and gets the same old ID.
      </Text>

      <View style={s.searchRow}>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Search phone number or username"
          placeholderTextColor="#666"
          style={s.search}
          autoCapitalize="none"
          returnKeyType="search"
          onSubmitEditing={() => load(q.trim())}
        />
        <TouchableOpacity style={s.searchBtn} onPress={() => load(q.trim())}>
          <Ionicons name="search" size={20} color="#000" />
        </TouchableOpacity>
        {!!q && (
          <TouchableOpacity style={[s.searchBtn, { backgroundColor: "#333", marginLeft: 6 }]} onPress={() => { setQ(""); load(""); }}>
            <Ionicons name="close" size={20} color="#fff" />
          </TouchableOpacity>
        )}
      </View>

      {loading ? (
        <ActivityIndicator color="#FFD700" style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={list}
          keyExtractor={(u) => u.uid}
          renderItem={({ item }) => <Row u={item} onPick={open} />}
          initialNumToRender={12}
          maxToRenderPerBatch={12}
          windowSize={7}
          removeClippedSubviews
          ListEmptyComponent={<Text style={s.empty}>{q ? "No user found" : "No phone users"}</Text>}
          ListHeaderComponent={!q && list.length ? <Text style={s.count}>{list.length} phone accounts{next ? "+" : ""}</Text> : null}
          ListFooterComponent={
            next && !q ? (
              <TouchableOpacity style={s.more} onPress={loadMore} disabled={more}>
                {more ? <ActivityIndicator color="#000" /> : <Text style={s.moreText}>Load more</Text>}
              </TouchableOpacity>
            ) : null
          }
          contentContainerStyle={{ paddingBottom: 40 }}
        />
      )}

      <Modal visible={!!pick} transparent animationType="fade" onRequestClose={() => !busy && setPick(null)}>
        <KeyboardAvoidingView style={s.bg} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          {pick && (
            <View style={s.sheet}>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <Image source={{ uri: pick.profileImg || DEFAULT_DP }} style={s.dp} />
                <View style={{ marginLeft: 12, flex: 1 }}>
                  <Text style={s.name} numberOfLines={1}>{pick.name || pick.username || "No name"}</Text>
                  <Text style={s.un}>@{pick.username || "-"}</Text>
                  <Text style={s.phone}>📱 {pick.phone || "no phone"}</Text>
                </View>
              </View>

              <Text style={s.label}>User's email (Gmail they will log in with)</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="name@gmail.com"
                placeholderTextColor="#666"
                style={s.input}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
              />
              <Text style={s.label}>Password (optional, for Email + Password login)</Text>
              <TextInput
                value={pass}
                onChangeText={setPass}
                placeholder="Leave empty for Google login only"
                placeholderTextColor="#666"
                style={s.input}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <View style={s.switchRow}>
                <Text style={{ color: "#fff", flex: 1 }}>Remove phone number</Text>
                <Switch value={removePhone} onValueChange={setRemovePhone} />
              </View>
              <Text style={s.warn}>
                {removePhone
                  ? "After removing, WhatsApp OTP with this number will NOT open this account (it would make a new one)."
                  : "The number stays. The user can log in with the number or the email."}
              </Text>

              <View style={{ flexDirection: "row", marginTop: 14 }}>
                <TouchableOpacity style={[s.mBtn, { backgroundColor: "#333" }]} onPress={() => setPick(null)} disabled={busy}>
                  <Text style={{ color: "#fff", fontWeight: "bold" }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.mBtn, { backgroundColor: "#FFD700", marginLeft: 10 }]} onPress={save} disabled={busy}>
                  {busy ? <ActivityIndicator color="#000" /> : <Text style={{ color: "#000", fontWeight: "bold" }}>Save</Text>}
                </TouchableOpacity>
              </View>
            </View>
          )}
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  c: { flex: 1, backgroundColor: "#000", paddingTop: 50, paddingHorizontal: 14 },
  title: { color: "#FFD700", fontSize: 22, fontWeight: "bold" },
  help: { color: "#999", fontSize: 12, marginTop: 6, lineHeight: 18 },
  searchRow: { flexDirection: "row", alignItems: "center", marginVertical: 12 },
  search: { flex: 1, backgroundColor: "#151515", color: "#fff", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: "#2a2a2a" },
  searchBtn: { backgroundColor: "#FFD700", borderRadius: 10, padding: 10, marginLeft: 8 },
  count: { color: "#888", fontSize: 12, marginBottom: 6 },
  row: { flexDirection: "row", alignItems: "center", backgroundColor: "#111", borderRadius: 12, padding: 10, marginBottom: 8 },
  dp: { width: 50, height: 50, borderRadius: 25, backgroundColor: "#222" },
  name: { color: "#fff", fontWeight: "bold", fontSize: 15 },
  un: { color: "#aaa", fontWeight: "normal", fontSize: 13 },
  phone: { color: "#ddd", fontSize: 13, marginTop: 2 },
  email: { color: "#00e676", fontSize: 12, marginTop: 2 },
  meta: { color: "#777", fontSize: 11, marginTop: 2 },
  btn: { backgroundColor: "#FFD700", borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7, marginLeft: 8 },
  btnText: { color: "#000", fontWeight: "bold", fontSize: 12 },
  empty: { color: "#777", textAlign: "center", marginTop: 40 },
  more: { backgroundColor: "#FFD700", borderRadius: 10, padding: 12, alignItems: "center", marginTop: 8 },
  moreText: { color: "#000", fontWeight: "bold" },
  bg: { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", justifyContent: "center", padding: 18 },
  sheet: { backgroundColor: "#0b0b0b", borderRadius: 16, padding: 16, borderWidth: 1, borderColor: "#333" },
  label: { color: "#aaa", fontSize: 12, marginTop: 14, marginBottom: 5 },
  input: { backgroundColor: "#151515", color: "#fff", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: "#2a2a2a", fontSize: 15 },
  switchRow: { flexDirection: "row", alignItems: "center", marginTop: 14 },
  warn: { color: "#ff9500", fontSize: 11, marginTop: 6, lineHeight: 16 },
  mBtn: { flex: 1, borderRadius: 10, paddingVertical: 12, alignItems: "center" },
});
