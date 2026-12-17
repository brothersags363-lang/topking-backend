import React, { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import Image from "../components/FastImage"; // MEMORY/CRASH FIX: expo-image (downsample + cache) instead of RN Image
import * as ImagePicker from "expo-image-picker";
import { launchImageLibraryAsync } from '../utils/pickMedia'; // purane Android par Play services me na atke
import { Ionicons } from "@expo/vector-icons";

import useIsStaff from "./useIsStaff"; // Admin YA Official
import { callApi } from "../utils/api";
import { uploadImage } from "../utils/uploadImage";

// Admin: ghoshna likho (photo optional) -> sabhi users ko notification
export default function AdminAnnouncement() {
  const isAdmin = useIsStaff();
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);

  // ---- bheje hue announcements: list + delete ----
  const [old, setOld] = useState([]);
  const [oldLoading, setOldLoading] = useState(false);
  const loadOld = useCallback(async () => {
    setOldLoading(true);
    try {
      const r = await callApi("/admin/announcements/list", {});
      setOld(Array.isArray(r.list) ? r.list : []);
    } catch (e) {}
    setOldLoading(false);
  }, []);
  useEffect(() => { if (isAdmin) loadOld(); }, [isAdmin, loadOld]);

  const removeOld = (a) => {
    Alert.alert("Delete announcement?", (a.title || a.text || "").slice(0, 80), [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          setOld((l) => l.filter((x) => x.id !== a.id));
          try {
            await callApi("/admin/announcements/delete", { id: a.id });
          } catch (e) {
            Alert.alert("Error", e.message || "Could not delete");
            loadOld();
          }
        },
      },
    ]);
  };

  const pickPhoto = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Permission", "Please allow gallery permission");
        return;
      }
      const r = await launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.9,
      });
      if (!r.canceled && r.assets && r.assets[0]) setPhoto(r.assets[0].uri);
    } catch (e) {
      Alert.alert("Error", "Could not pick the photo");
    }
  };

  const send = () => {
    if (busy) return;
    if (!text.trim() && !photo) return Alert.alert("Announcement", "Write something or add a photo");

    Alert.alert("Send to everyone?", "This announcement will be sent as a notification to ALL app users.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Send",
        onPress: async () => {
          setBusy(true);
          try {
            const imageUrl = photo ? await uploadImage(photo, "announcement") : "";
            await callApi("/admin/send-announcement", {
              title: title.trim(),
              text: text.trim(),
              imageUrl,
            });
            Alert.alert("Sent ✅", "Sending the announcement to all users");
            setTitle("");
            setText("");
            setPhoto(null);
            setTimeout(loadOld, 1500);
          } catch (e) {
            Alert.alert("Error", e.message || "Could not send");
          }
          setBusy(false);
        },
      },
    ]);
  };

  if (!isAdmin) {
    return (
      <View style={s.center}>
        <Text style={{ color: "red", fontSize: 20 }}>
          {isAdmin === null ? "Checking..." : "Access Denied"}
        </Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: "#000" }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView style={s.container} contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <Text style={s.title}>Announcement</Text>
        <Text style={s.sub}>Send with text or a photo - everyone will get a notification</Text>

        <Text style={s.label}>Heading (optional)</Text>
        <TextInput
          style={s.input}
          placeholder="e.g. New Event Started!"
          placeholderTextColor="#777"
          value={title}
          onChangeText={setTitle}
          maxLength={80}
        />

        <Text style={s.label}>Write the announcement</Text>
        <TextInput
          style={[s.input, { minHeight: 140, textAlignVertical: "top" }]}
          placeholder="Write your announcement here..."
          placeholderTextColor="#777"
          value={text}
          onChangeText={setText}
          multiline
          maxLength={2000}
        />
        <Text style={s.count}>{text.length}/2000</Text>

        <Text style={s.label}>Photo (optional)</Text>
        <TouchableOpacity style={s.photoBox} onPress={pickPhoto} activeOpacity={0.8}>
          {photo ? (
            <Image source={{ uri: photo }} style={{ width: "100%", height: "100%" }} resizeMode="contain" />
          ) : (
            <View style={{ alignItems: "center" }}>
              <Ionicons name="image" size={36} color="#8B5CF6" />
              <Text style={{ color: "#aaa", marginTop: 6 }}>Choose photo</Text>
            </View>
          )}
        </TouchableOpacity>
        {photo && (
          <TouchableOpacity onPress={() => setPhoto(null)} style={{ alignSelf: "center", marginTop: 6 }}>
            <Text style={{ color: "#ff3b30", fontWeight: "bold" }}>Remove photo</Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity style={[s.submit, busy && { opacity: 0.6 }]} onPress={send} disabled={busy} activeOpacity={0.85}>
          {busy ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Ionicons name="megaphone" size={18} color="#fff" />
              <Text style={s.submitText}>Send to Everyone</Text>
            </>
          )}
        </TouchableOpacity>

        {/* ---- purane announcements ---- */}
        <View style={s.oldHead}>
          <Text style={s.label}>Sent announcements ({old.length})</Text>
          <TouchableOpacity onPress={loadOld} hitSlop={10}>
            <Ionicons name="refresh" size={18} color="#aaa" />
          </TouchableOpacity>
        </View>
        <Text style={s.oldNote}>Only the latest 5 are shown to users. Older ones are removed automatically.</Text>
        {oldLoading && !old.length ? <ActivityIndicator color="#8B5CF6" style={{ marginTop: 10 }} /> : null}
        {!oldLoading && !old.length ? <Text style={s.oldEmpty}>No announcements</Text> : null}
        {old.map((a) => (
          <View key={a.id} style={s.oldCard}>
            {a.imageUrl ? <Image source={{ uri: a.imageUrl }} style={s.oldImg} /> : null}
            <View style={{ flex: 1 }}>
              <Text style={s.oldTitle} numberOfLines={1}>{a.title || "Announcement"}</Text>
              {a.text ? <Text style={s.oldText} numberOfLines={2}>{a.text}</Text> : null}
              <Text style={s.oldTime}>{a.at ? new Date(a.at).toLocaleString() : ""}</Text>
            </View>
            <TouchableOpacity style={s.delBtn} onPress={() => removeOld(a)}>
              <Ionicons name="trash-outline" size={18} color="#fff" />
            </TouchableOpacity>
          </View>
        ))}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#000", paddingHorizontal: 14, paddingTop: 12 },
  center: { flex: 1, backgroundColor: "#000", justifyContent: "center", alignItems: "center" },
  title: { color: "#fff", fontSize: 20, fontWeight: "bold", textAlign: "center" },
  sub: { color: "#888", fontSize: 12, textAlign: "center", marginTop: 4, marginBottom: 6 },
  label: { color: "#FFD700", fontWeight: "bold", marginTop: 16, marginBottom: 8 },
  input: {
    backgroundColor: "#15151a",
    color: "#fff",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: "#26262d",
  },
  count: { color: "#666", fontSize: 11, textAlign: "right", marginTop: 4 },
  photoBox: {
    height: 220,
    backgroundColor: "#15151a",
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "#8B5CF6",
    justifyContent: "center",
    alignItems: "center",
    overflow: "hidden",
  },
  submit: {
    marginTop: 22,
    backgroundColor: "#8B5CF6",
    borderRadius: 12,
    paddingVertical: 14,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
  },
  submitText: { color: "#fff", fontWeight: "bold", fontSize: 16 },
  oldHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 18 },
  oldNote: { color: "#666", fontSize: 11, marginBottom: 6 },
  oldEmpty: { color: "#666", textAlign: "center", marginVertical: 14 },
  oldCard: { flexDirection: "row", alignItems: "center", backgroundColor: "#15151a", borderRadius: 12, padding: 10, marginTop: 8 },
  oldImg: { width: 54, height: 54, borderRadius: 8, marginRight: 10, backgroundColor: "#222" },
  oldTitle: { color: "#fff", fontWeight: "bold", fontSize: 14 },
  oldText: { color: "#aaa", fontSize: 12, marginTop: 2 },
  oldTime: { color: "#666", fontSize: 11, marginTop: 3 },
  delBtn: { backgroundColor: "#7f1d1d", borderRadius: 8, padding: 8, marginLeft: 8 },
});
