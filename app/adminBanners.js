// =====================================================
// ADMIN: APP BANNERS (bina app update ke)
// Explore + All-live ke upar wale slide banner me sabse aage dikhte hain.
// Har banner: photo + kab se kab tak (IST date) + kahan (Explore / All-live) + On/Off + order.
// "Save" dabate hi sab users ke phone me (10 min ke andar, ya app dobara kholte hi) badal jaata hai.
// =====================================================
import React, { useCallback, useEffect, useState } from "react";
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, ScrollView, Switch,
} from "react-native";
import { Image as ExpoImage } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { launchImageLibraryAsync } from '../utils/pickMedia'; // purane Android par Play services me na atke
import { Ionicons } from "@expo/vector-icons";
import useIsAdmin from "./useIsAdmin";
import { callApi } from "../utils/api";
import { uploadImage } from "../utils/uploadImage";
import { setAppBannersLocal, bannerMs } from "../utils/appBanners";
import { DEFAULT_BANNERS } from "../constants/defaultBanners";

const IST_MS = 330 * 60 * 1000;
const dayStr = (addDays = 0) => new Date(Date.now() + IST_MS + addDays * 86400000).toISOString().slice(0, 10);
const dayRe = /^\d{4}-\d{2}-\d{2}$/;
const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
// "2026-12-11 18:30" <-> { d: "2026-12-11", t: "18:30" }
const split = (s) => { const [d = "", t = ""] = String(s || "").split(" "); return { d, t }; };
const join = (d, t) => (d ? (t ? `${d} ${t}` : d) : "");
const fmt = (s, end) => { if (!s) return end ? "no end" : "now"; const { d, t } = split(s); return `${d} ${t || (end ? "23:59" : "00:00")}`; };
const newId = () => Date.now() + "_" + Math.random().toString(36).slice(2, 8);

function statusOf(b) {
  const now = Date.now();
  if (b.on === false) return { txt: "Off", col: "#777" };
  if (now > bannerMs(b.to, true)) return { txt: "Finished", col: "#777" };
  if (now < bannerMs(b.from, false)) return { txt: `Starts ${fmt(b.from, false)}`, col: "#FFC107" };
  return { txt: "Showing now", col: "#22C55E" };
}

export default function AdminBanners() {
  const isAdmin = useIsAdmin();
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [dirty, setDirty] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await callApi("/admin/banners/list", {});
      setList(Array.isArray(r.list) ? r.list : []);
      setDirty(false);
    } catch (e) {
      Alert.alert("Banners", e?.message || "Could not load banners");
    }
    setLoading(false);
  }, []);

  useEffect(() => { if (isAdmin) load(); }, [isAdmin, load]);

  const patch = (id, p) => { setList((l) => l.map((b) => (b.id === id ? { ...b, ...p } : b))); setDirty(true); };
  const move = (i, d) => {
    setList((l) => {
      const j = i + d;
      if (j < 0 || j >= l.length) return l;
      const n = l.slice();
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
    setDirty(true);
  };
  const remove = (id) =>
    Alert.alert("Delete banner?", "It will be removed after you tap Save.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => { setList((l) => l.filter((b) => b.id !== id)); setDirty(true); } },
    ]);

  const pickImage = async (replaceId) => {
    if (busy) return;
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return Alert.alert("Permission", "Please allow gallery permission");
      const r = await launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.95 });
      if (r.canceled || !r.assets || !r.assets[0]) return;
      setBusy("upload");
      const url = await uploadImage(r.assets[0].uri, "banner");
      if (replaceId) patch(replaceId, { url, builtin: undefined });
      else {
        // naya banner sabse UPAR (pehle dikhe). Default: abhi se 30 din.
        setList((l) => [{ id: newId(), url, from: "", to: `${dayStr(30)} 23:59`, where: ["explore", "live"], on: true }, ...l]);
        setDirty(true);
      }
    } catch (e) {
      Alert.alert("Upload", e?.message || "Photo not uploaded");
    }
    setBusy("");
  };

  const save = async () => {
    if (busy) return;
    for (const b of list) {
      for (const v of [b.from, b.to]) {
        if (!v) continue;
        const { d, t } = split(v);
        if (!dayRe.test(d)) return Alert.alert("Date", "Date format: YYYY-MM-DD (example 2026-12-11)");
        if (t && !timeRe.test(t)) return Alert.alert("Time", "Time format: HH:mm, 24 hour (example 18:30)");
      }
      if (b.from && b.to && bannerMs(b.to, true) < bannerMs(b.from, false)) return Alert.alert("Time", "End time is before start time");
      if (!b.where || !b.where.length) return Alert.alert("Banner", "Choose Explore or All-live for every banner");
    }
    setBusy("save");
    try {
      const r = await callApi("/admin/banners/save", { list });
      setList(r.list || list);
      setAppBannersLocal(r.list || list);
      setDirty(false);
      Alert.alert("Saved", "Banners updated. Users will see them within a few minutes.");
    } catch (e) {
      Alert.alert("Save", e?.message || "Could not save");
    }
    setBusy("");
  };

  if (!isAdmin) {
    return (
      <View style={st.center}>
        <Text style={{ color: "red", fontSize: 18 }}>{isAdmin === null ? "Checking..." : "Access Denied"}</Text>
      </View>
    );
  }

  return (
    <View style={st.container}>
      <Text style={st.title}>App Banners</Text>
      <Text style={st.sub}>Only admins can add / change / remove. Top of the list shows first. Time is IST (24 hour).</Text>

      {loading ? (
        <ActivityIndicator color="#FFD700" style={{ marginTop: 40 }} />
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: 120 }}>
          {list.length === 0 && <Text style={st.empty}>No banners yet. Tap "Add banner".</Text>}
          {list.map((b, i) => {
            const s = statusOf(b);
            const where = b.where || [];
            const toggleWhere = (w) => patch(b.id, { where: where.includes(w) ? where.filter((x) => x !== w) : [...where, w] });
            return (
              <View key={b.id} style={st.card}>
                <TouchableOpacity activeOpacity={0.85} onPress={() => pickImage(b.id)}>
                  <ExpoImage source={b.url ? { uri: b.url } : DEFAULT_BANNERS[(b.builtin || 1) - 1]} style={st.img} contentFit="cover" cachePolicy="memory-disk" />
                  {!b.url && <View style={st.builtinTag}><Text style={st.changeTxt}>Old app banner {b.builtin}</Text></View>}
                  <View style={st.changeTag}><Ionicons name="image-outline" size={12} color="#fff" /><Text style={st.changeTxt}> Change</Text></View>
                </TouchableOpacity>

                <View style={st.row}>
                  <Text style={[st.status, { color: s.col }]}>● {s.txt}</Text>
                  <View style={{ flexDirection: "row", alignItems: "center" }}>
                    <Text style={st.lbl}>On </Text>
                    <Switch value={b.on !== false} onValueChange={(v) => patch(b.id, { on: v })} />
                  </View>
                </View>

                <Text style={[st.lbl, { marginTop: 10 }]}>Start (IST) — empty = now</Text>
                <View style={st.dtRow}>
                  <TextInput style={[st.input, { flex: 1.4, marginRight: 6 }]} value={split(b.from).d} onChangeText={(v) => patch(b.id, { from: join(v.trim(), split(b.from).t) })} placeholder="2026-12-11" placeholderTextColor="#555" />
                  <TextInput style={[st.input, { flex: 1 }]} value={split(b.from).t} onChangeText={(v) => patch(b.id, { from: join(split(b.from).d, v.trim()) })} placeholder="00:00" placeholderTextColor="#555" />
                </View>
                <Text style={[st.lbl, { marginTop: 8 }]}>End (IST) — empty = never ends</Text>
                <View style={st.dtRow}>
                  <TextInput style={[st.input, { flex: 1.4, marginRight: 6 }]} value={split(b.to).d} onChangeText={(v) => patch(b.id, { to: join(v.trim(), split(b.to).t) })} placeholder="2026-12-11" placeholderTextColor="#555" />
                  <TextInput style={[st.input, { flex: 1 }]} value={split(b.to).t} onChangeText={(v) => patch(b.id, { to: join(split(b.to).d, v.trim()) })} placeholder="23:59" placeholderTextColor="#555" />
                </View>
                <Text style={st.when}>Shows: {fmt(b.from, false)}  →  {fmt(b.to, true)}</Text>

                <View style={st.quickRow}>
                  <TouchableOpacity style={st.quick} onPress={() => patch(b.id, { from: `${dayStr(0)} 00:00`, to: `${dayStr(0)} 23:59` })}><Text style={st.quickTxt}>Today</Text></TouchableOpacity>
                  <TouchableOpacity style={st.quick} onPress={() => patch(b.id, { from: `${dayStr(1)} 00:00`, to: `${dayStr(1)} 23:59` })}><Text style={st.quickTxt}>Tomorrow</Text></TouchableOpacity>
                  <TouchableOpacity style={st.quick} onPress={() => patch(b.id, { from: "", to: `${dayStr(30)} 23:59` })}><Text style={st.quickTxt}>30 days</Text></TouchableOpacity>
                  <TouchableOpacity style={st.quick} onPress={() => patch(b.id, { from: "", to: "" })}><Text style={st.quickTxt}>Always</Text></TouchableOpacity>
                </View>

                <View style={st.row}>
                  <View style={{ flexDirection: "row" }}>
                    <TouchableOpacity style={[st.chip, where.includes("explore") && st.chipOn]} onPress={() => toggleWhere("explore")}>
                      <Text style={[st.chipTxt, where.includes("explore") && st.chipTxtOn]}>Explore</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[st.chip, where.includes("live") && st.chipOn]} onPress={() => toggleWhere("live")}>
                      <Text style={[st.chipTxt, where.includes("live") && st.chipTxtOn]}>All-live</Text>
                    </TouchableOpacity>
                  </View>
                  <View style={{ flexDirection: "row" }}>
                    <TouchableOpacity style={st.iconBtn} onPress={() => move(i, -1)}><Ionicons name="arrow-up" size={18} color="#fff" /></TouchableOpacity>
                    <TouchableOpacity style={st.iconBtn} onPress={() => move(i, 1)}><Ionicons name="arrow-down" size={18} color="#fff" /></TouchableOpacity>
                    <TouchableOpacity style={[st.iconBtn, { backgroundColor: "#7f1d1d" }]} onPress={() => remove(b.id)}><Ionicons name="trash-outline" size={18} color="#fff" /></TouchableOpacity>
                  </View>
                </View>
              </View>
            );
          })}

          <TouchableOpacity style={st.addBtn} onPress={() => pickImage(null)} disabled={!!busy}>
            {busy === "upload" ? <ActivityIndicator color="#000" /> : <Text style={st.addTxt}>＋ Add banner</Text>}
          </TouchableOpacity>
          <Text style={st.hint}>Best size: wide 16:9 (e.g. 1672×941). JPG / PNG / WEBP up to 5 MB.</Text>
        </ScrollView>
      )}

      <TouchableOpacity style={[st.saveBtn, !dirty && { opacity: 0.5 }]} onPress={save} disabled={!!busy || !dirty}>
        {busy === "save" ? <ActivityIndicator color="#000" /> : <Text style={st.saveTxt}>{dirty ? "Save changes" : "Saved"}</Text>}
      </TouchableOpacity>
    </View>
  );
}

const st = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#000", paddingHorizontal: 14, paddingTop: 14 },
  center: { flex: 1, backgroundColor: "#000", justifyContent: "center", alignItems: "center" },
  title: { color: "#FFD700", fontSize: 22, fontWeight: "900" },
  sub: { color: "#999", fontSize: 12, marginTop: 4, marginBottom: 12 },
  empty: { color: "#777", textAlign: "center", marginVertical: 30 },
  card: { backgroundColor: "#15151a", borderRadius: 14, padding: 10, marginBottom: 14 },
  img: { width: "100%", aspectRatio: 16 / 9, borderRadius: 10, backgroundColor: "#222" },
  changeTag: { position: "absolute", right: 8, top: 8, flexDirection: "row", alignItems: "center", backgroundColor: "rgba(0,0,0,0.6)", borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  changeTxt: { color: "#fff", fontSize: 11, fontWeight: "700" },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 10 },
  status: { fontSize: 13, fontWeight: "800" },
  lbl: { color: "#aaa", fontSize: 12, marginBottom: 4 },
  input: { backgroundColor: "#0c0c10", color: "#fff", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, borderWidth: 1, borderColor: "#2a2a33" },
  quickRow: { flexDirection: "row", marginTop: 8, flexWrap: "wrap" },
  dtRow: { flexDirection: "row" },
  when: { color: "#FFD700", fontSize: 12, marginTop: 6, fontWeight: "700" },
  builtinTag: { position: "absolute", left: 8, top: 8, backgroundColor: "rgba(0,0,0,0.6)", borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  quick: { backgroundColor: "#2a2a33", borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5, marginRight: 6, marginBottom: 6 },
  quickTxt: { color: "#ddd", fontSize: 11, fontWeight: "700" },
  chip: { borderWidth: 1, borderColor: "#444", borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5, marginRight: 6 },
  chipOn: { backgroundColor: "#FFD700", borderColor: "#FFD700" },
  chipTxt: { color: "#ccc", fontSize: 12, fontWeight: "700" },
  chipTxtOn: { color: "#000" },
  iconBtn: { backgroundColor: "#2a2a33", borderRadius: 8, padding: 7, marginLeft: 6 },
  addBtn: { backgroundColor: "#FFD700", borderRadius: 24, paddingVertical: 13, alignItems: "center", marginTop: 4 },
  addTxt: { color: "#000", fontSize: 15, fontWeight: "900" },
  hint: { color: "#666", fontSize: 11, textAlign: "center", marginTop: 8 },
  saveBtn: { position: "absolute", left: 14, right: 14, bottom: 20, backgroundColor: "#22C55E", borderRadius: 24, paddingVertical: 14, alignItems: "center" },
  saveTxt: { color: "#000", fontSize: 16, fontWeight: "900" },
});
