import useBackStep from '../utils/useBackStep';
import React, { useState } from "react";
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, Alert, ActivityIndicator,
  ScrollView, Modal, KeyboardAvoidingView, Platform,
} from "react-native";
import Image from "../components/FastImage"; // MEMORY/CRASH FIX: expo-image (downsample + cache) instead of RN Image
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "../utils/safeRouter";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { launchImageLibraryAsync } from '../utils/pickMedia'; // purane Android par Play services me na atke
import {
  addDoc, collection, doc, getDoc, getDocs, query, where, serverTimestamp, Timestamp,
} from "@react-native-firebase/firestore";
import { auth, db } from "./firebaseConfig";
import { Y, REVIEW_HOURS, canCreateFamily, uploadFamilyLogo } from "../utils/familyUtils";

export default function BuildFamily() {
  const router = useRouter();
  useBackStep('/family');
  const insets = useSafeAreaInsets(); // navigation bar ke upar rakhne ke liye
  const [logo, setLogo] = useState("");
  const [name, setName] = useState("");
  const [slogan, setSlogan] = useState("");
  const [contact, setContact] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const pickLogo = async () => {
    const r = await launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.5 });
    if (!r.canceled) { setLogo(r.assets[0].uri); }
  };

  const submit = async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) return Alert.alert("Login", "Please log in first");
    const n = name.trim(), sl = slogan.trim(), ct = contact.trim();
    if (!logo) return Alert.alert("Logo required", "Select a logo for the family");
    if (n.length < 3 || n.length > 24) return Alert.alert("Family Name", "Name must be 3 to 24 characters");
    if (!sl) return Alert.alert("Slogan", "Write a slogan for the family");
    if (!ct) return Alert.alert("Contact", "Enter a WhatsApp number or email");

    setBusy(true);
    try {
      const u = (await getDoc(doc(db, "users", uid))).data() || {};
      if (!canCreateFamily(u)) throw new Error("Only Grey V creators can create a family. Get the Grey V tick first.");
      if (u.familyId) throw new Error("You are already in a family.");

      const mine = await getDocs(query(collection(db, "families"), where("leaderId", "==", uid)));
      if (mine.docs.some((d) => ["pending", "approved"].includes(d.data().status)))
        throw new Error("You already have a pending/active family.");

      const lower = n.toLowerCase();
      const same = await getDocs(query(collection(db, "families"), where("nameLower", "==", lower)));
      if (same.docs.some((d) => d.data().status !== "rejected")) throw new Error("This family name is already taken.");

      const logoUrl = await uploadFamilyLogo(logo);

      await addDoc(collection(db, "families"), {
        name: n, nameLower: lower, slogan: sl, contact: ct, logo: logoUrl,
        leaderId: uid, leaderName: u.name || "", leaderUsername: u.username || "", leaderPhoto: u.profileImg || u.photoURL || "",
        status: "pending",
        points: 0, memberCount: 1,
        createdAt: serverTimestamp(),
        reviewDeadline: Timestamp.fromMillis(Date.now() + REVIEW_HOURS * 3600 * 1000),
        rejectReason: "",
      });
      setDone(true);
    } catch (e) {
      Alert.alert("Could not create the family", e.message || "Please try again");
    } finally { setBusy(false); }
  };

  return (
    <SafeAreaView style={s.container} edges={["top", "left", "right"]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={{ padding: 6 }}>
          <Ionicons name="chevron-back" size={24} color="#fff" />
        </TouchableOpacity>
        <Text style={s.title}>Build Family</Text>
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 120 + insets.bottom }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: "center", marginBottom: 22 }}>
            <TouchableOpacity style={s.logoBox} onPress={pickLogo}>
              {logo ? <Image source={{ uri: logo }} style={s.logoImg} /> : <Ionicons name="camera-outline" size={38} color="#888" />}
            </TouchableOpacity>
            <Text style={s.label}>Family Logo<Text style={s.star}> *</Text></Text>
          </View>

          <Text style={s.label}>Family Name<Text style={s.star}> *</Text></Text>
          <TextInput style={s.input} value={name} onChangeText={setName} maxLength={24} placeholder="Please add your family name" placeholderTextColor="#666" />

          <Text style={s.label}>Family Slogan<Text style={s.star}> *</Text></Text>
          <TextInput style={[s.input, { height: 90, textAlignVertical: "top" }]} value={slogan} onChangeText={setSlogan} maxLength={80} multiline
            placeholder="Add a slogan that best represents your team's identity" placeholderTextColor="#666" />

          <Text style={s.label}>Contact information<Text style={s.star}> *</Text></Text>
          <TextInput style={s.input} value={contact} onChangeText={setContact} autoCapitalize="none" placeholder="Your whatsapp number or email" placeholderTextColor="#666" />

          <View style={s.note}>
            <Ionicons name="time-outline" size={18} color={Y} />
            <Text style={s.noteText}>After you submit, an admin will review your request. The review may take {REVIEW_HOURS} hours.</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <View style={[s.footer, { paddingBottom: 14 + insets.bottom }]}>
        <TouchableOpacity style={[s.cta, busy && { opacity: 0.6 }]} onPress={submit} disabled={busy}>
          {busy ? <ActivityIndicator color="#000" /> : <Text style={s.ctaText}>Build Family</Text>}
        </TouchableOpacity>
      </View>

      <Modal visible={done} transparent animationType="fade">
        <View style={s.overlay}>
          <View style={s.modal}>
            <Image source={require("../assets/images/grey-v-tick.png")} style={{ width: 56, height: 56 }} resizeMode="contain" />
            <Text style={s.mTitle}>Request Submitted!</Text>
            <Text style={s.mText}>Your family will be reviewed within {REVIEW_HOURS} hours. Once approved, the family will appear in the ranking and people can join.</Text>
            <TouchableOpacity style={[s.cta, { alignSelf: "stretch" }]} onPress={() => { setDone(false); router.replace("/family"); }}>
              <Text style={s.ctaText}>OK</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0f0f0f" },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingVertical: 6 },
  title: { color: "#fff", fontSize: 18, fontWeight: "800", marginLeft: 6 },
  logoBox: { width: 96, height: 96, borderRadius: 18, backgroundColor: "#262626", alignItems: "center", justifyContent: "center", overflow: "hidden", marginBottom: 8 },
  logoImg: { width: "100%", height: "100%" },
  label: { color: "#fff", fontWeight: "700", fontSize: 14, marginBottom: 8, marginTop: 6 },
  star: { color: "#e91e63" },
  input: { backgroundColor: "#1e1e1e", color: "#fff", borderRadius: 10, padding: 12, fontSize: 14, marginBottom: 12 },
  note: { flexDirection: "row", gap: 8, backgroundColor: "#1a1a1a", borderRadius: 10, padding: 12, marginTop: 6 },
  noteText: { color: "#bbb", flex: 1, fontSize: 13, lineHeight: 19 },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, padding: 14, backgroundColor: "rgba(15,15,15,0.97)" },
  cta: { backgroundColor: Y, borderRadius: 14, paddingVertical: 14, alignItems: "center" },
  ctaText: { color: "#000", fontSize: 16, fontWeight: "800" },
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", justifyContent: "center", padding: 28 },
  modal: { backgroundColor: "#1a1a1a", borderRadius: 18, padding: 22, alignItems: "center" },
  mTitle: { color: "#fff", fontSize: 18, fontWeight: "800", marginTop: 10 },
  mText: { color: "#bbb", textAlign: "center", marginVertical: 12, lineHeight: 20 },
});
