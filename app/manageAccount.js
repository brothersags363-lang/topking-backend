// =====================================================================
// MANAGE ACCOUNT  (Settings -> Manage Account)
// Upar: account ki jaankari. Neeche chhota sa "Delete account" (saamne nahi, taaki jaldbaazi me koi na kare).
// Delete = 3 step: 1) wajah chuno (break chahiye to sirf Logout ka raasta)  2) kya-kya jayega
// (stars, gift stars) + 10 sec ruko  3) DELETE likho. Phir logout, 7 din baad delete
// (7 din ke andar login = delete cancel).
// =====================================================================
import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import SafeAreaView from "../components/SafeView";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { doc, getDoc } from "@react-native-firebase/firestore";
import { signOut } from "@react-native-firebase/auth";
import { GoogleSignin } from "@react-native-google-signin/google-signin";
import { useRouter } from "../utils/safeRouter";
import { callApi } from "../utils/api";
import { releaseSession } from "../utils/session";
import { auth, db } from "./firebaseConfig";

const REASONS = [
  "I want to take a break",
  "I have another account",
  "Privacy concern",
  "Too many notifications",
  "Problem with the app",
  "Other",
];
const WAIT_SEC = 10;

export default function ManageAccount() {
  const router = useRouter();
  const uid = auth.currentUser?.uid || "";
  const [user, setUser] = useState(null);
  const [wallet, setWallet] = useState(null);
  const [step, setStep] = useState(0); // 0 info, 1 wajah, 2 kya jayega, 3 confirm
  const [reason, setReason] = useState("");
  const [other, setOther] = useState("");
  const [wait, setWait] = useState(WAIT_SEC);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!uid) return;
    getDoc(doc(db, "users", uid)).then((s) => setUser(s.exists() ? s.data() : {})).catch(() => setUser({}));
    getDoc(doc(db, "wallets", uid)).then((s) => setWallet(s.exists() ? s.data() : {})).catch(() => setWallet({}));
  }, [uid]);

  // step 2: 10 sec padhne ka samay
  useEffect(() => {
    if (step !== 2) return;
    setWait(WAIT_SEC);
    const t = setInterval(() => setWait((w) => (w <= 1 ? (clearInterval(t), 0) : w - 1)), 1000);
    return () => clearInterval(t);
  }, [step]);

  const staff = user && user.isOfficial === true;

  const logoutOnly = async () => {
    try {
      await releaseSession();
      await signOut(auth);
      try { await GoogleSignin.signOut(); } catch (e) {}
      router.replace("/login");
    } catch (e) {
      Alert.alert("Error", "Could not log out");
    }
  };

  const submit = async () => {
    if (typed.trim().toUpperCase() !== "DELETE") {
      Alert.alert("Type DELETE", "Please type DELETE to confirm.");
      return;
    }
    setBusy(true);
    try {
      const why = reason === "Other" ? `Other: ${other.trim()}` : reason;
      await callApi("/account/delete-request", { reason: why });
      try { await signOut(auth); } catch (e) {}
      try { await GoogleSignin.signOut(); } catch (e) {}
      Alert.alert(
        "Delete request sent",
        "Your ID will be permanently deleted after 7 days. If you log in again before that, the delete will be cancelled."
      );
      router.replace("/login");
    } catch (e) {
      Alert.alert("Error", e.message || "Could not send the request");
    } finally {
      setBusy(false);
    }
  };

  const Header = ({ title, onBack }) => (
    <View style={st.header}>
      <TouchableOpacity onPress={onBack} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
        <Ionicons name="arrow-back" size={24} color="#fff" />
      </TouchableOpacity>
      <Text style={st.headerTitle}>{title}</Text>
    </View>
  );

  if (!user) {
    return (
      <SafeAreaView style={st.center}>
        <ActivityIndicator color="#FFD700" />
      </SafeAreaView>
    );
  }

  // ---------------- STEP 0: account info ----------------
  if (step === 0) {
    const InfoRow = ({ label, value, copy }) => (
      <View style={st.infoRow}>
        <Text style={st.infoLabel}>{label}</Text>
        <Text style={st.infoValue} numberOfLines={1}>{value || "-"}</Text>
        {copy && !!value && (
          <TouchableOpacity
            onPress={() => { Clipboard.setStringAsync(String(value)); Alert.alert("Copied"); }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="copy-outline" size={17} color="#888" />
          </TouchableOpacity>
        )}
      </View>
    );
    return (
      <SafeAreaView style={st.wrap}>
        <Header title="Manage Account" onBack={() => router.back()} />
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
          <View style={st.card}>
            <InfoRow label="Username" value={user.username ? "@" + user.username : ""} />
            <InfoRow label="Name" value={user.name} />
            <InfoRow label="User ID" value={uid} copy />
            <InfoRow label="Email" value={auth.currentUser?.email} />
            <InfoRow label="Phone" value={auth.currentUser?.phoneNumber} />
          </View>

          <View style={st.card}>
            <InfoRow label="Stars" value={String(Number(wallet?.stars) || 0)} />
            <InfoRow label="Gift Stars" value={String(Number(wallet?.receivedStars) || 0)} />
          </View>

          {!staff && (
            <TouchableOpacity style={st.smallLink} onPress={() => { setReason(""); setOther(""); setStep(1); }}>
              <Text style={st.smallLinkText}>Delete account</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ---------------- STEP 1: wajah ----------------
  if (step === 1) {
    return (
      <SafeAreaView style={st.wrap}>
        <Header title="Delete account" onBack={() => setStep(0)} />
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
          <Text style={st.stepNo}>Step 1 of 3</Text>
          <Text style={st.h1}>Why do you want to leave?</Text>
          {REASONS.map((r) => (
            <TouchableOpacity key={r} style={st.reason} onPress={() => setReason(r)} activeOpacity={0.7}>
              <Ionicons name={reason === r ? "radio-button-on" : "radio-button-off"} size={20} color={reason === r ? "#FFD700" : "#777"} />
              <Text style={st.reasonText}>{r}</Text>
            </TouchableOpacity>
          ))}
          {reason === "Other" && (
            <TextInput
              value={other}
              onChangeText={setOther}
              placeholder="Tell us more"
              placeholderTextColor="#777"
              maxLength={250}
              style={st.input}
            />
          )}

          {reason === "I want to take a break" && (
            <View style={st.tip}>
              <Text style={st.tipText}>
                You don't need to delete your ID for a break. Just log out — your videos, followers and stars stay safe.
              </Text>
              <TouchableOpacity style={[st.btn, { backgroundColor: "#FFD700", marginTop: 10 }]} onPress={logoutOnly}>
                <Text style={[st.btnText, { color: "#000" }]}>Just log out</Text>
              </TouchableOpacity>
            </View>
          )}
          {reason === "Too many notifications" && (
            <View style={st.tip}>
              <Text style={st.tipText}>You can turn off TopKing notifications from your phone's app settings instead.</Text>
            </View>
          )}

          <TouchableOpacity
            style={[st.btn, { backgroundColor: reason ? "#333" : "#222", marginTop: 18 }]}
            disabled={!reason || (reason === "Other" && other.trim().length < 3)}
            onPress={() => setStep(2)}
          >
            <Text style={[st.btnText, { color: reason ? "#fff" : "#666" }]}>Continue</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ---------------- STEP 2: kya-kya jayega ----------------
  if (step === 2) {
    const L = ({ icon, text }) => (
      <View style={st.lose}>
        <Ionicons name={icon} size={18} color="#ff6b6b" />
        <Text style={st.loseText}>{text}</Text>
      </View>
    );
    return (
      <SafeAreaView style={st.wrap}>
        <Header title="Delete account" onBack={() => setStep(1)} />
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
          <Text style={st.stepNo}>Step 2 of 3</Text>
          <Text style={st.h1}>You will lose everything</Text>
          <L icon="star" text={`${Number(wallet?.stars) || 0} Stars and ${Number(wallet?.receivedStars) || 0} Gift Stars`} />
          <L icon="videocam" text="All your videos, likes and comments" />
          <L icon="people" text="All followers and following" />
          <L icon="chatbubbles" text="All chats and messages" />
          <L icon="ribbon" text="Ticks, level, frames, family and agency" />
          <Text style={st.note}>
            This can't be undone after 7 days. Your username may be taken by someone else.
          </Text>
          <TouchableOpacity
            style={[st.btn, { backgroundColor: wait ? "#222" : "#333", marginTop: 18 }]}
            disabled={wait > 0}
            onPress={() => { setTyped(""); setStep(3); }}
          >
            <Text style={[st.btnText, { color: wait ? "#666" : "#fff" }]}>
              {wait ? `Please read (${wait})` : "I understand, continue"}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity style={[st.btn, { backgroundColor: "#FFD700", marginTop: 10 }]} onPress={() => router.back()}>
            <Text style={[st.btnText, { color: "#000" }]}>Keep my account</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ---------------- STEP 3: DELETE likho ----------------
  return (
    <SafeAreaView style={st.wrap}>
      <Header title="Delete account" onBack={() => setStep(2)} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <Text style={st.stepNo}>Step 3 of 3</Text>
          <Text style={st.h1}>Confirm delete</Text>
          <Text style={st.note}>
            You will be logged out now. Your ID will be permanently deleted after 7 days.{"\n"}
            Changed your mind? Just log in again within 7 days and the delete will be cancelled.
          </Text>
          <TextInput
            value={typed}
            onChangeText={setTyped}
            placeholder="Type DELETE"
            placeholderTextColor="#777"
            autoCapitalize="characters"
            style={st.input}
          />
          <TouchableOpacity
            style={[st.btn, { backgroundColor: "#FF3B30", marginTop: 6, opacity: busy ? 0.6 : 1 }]}
            disabled={busy}
            onPress={submit}
          >
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={st.btnText}>Delete my account</Text>}
          </TouchableOpacity>
          <TouchableOpacity style={[st.btn, { backgroundColor: "#FFD700", marginTop: 10 }]} onPress={() => router.back()}>
            <Text style={[st.btnText, { color: "#000" }]}>Keep my account</Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: "#000" },
  center: { flex: 1, backgroundColor: "#000", justifyContent: "center", alignItems: "center" },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 12 },
  headerTitle: { color: "#fff", fontSize: 19, fontWeight: "bold", marginLeft: 14 },
  card: { backgroundColor: "#141414", borderRadius: 12, paddingHorizontal: 14, marginBottom: 14 },
  infoRow: { flexDirection: "row", alignItems: "center", paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#262626" },
  infoLabel: { color: "#888", fontSize: 14, width: 95 },
  infoValue: { color: "#fff", fontSize: 14, flex: 1, marginRight: 8 },
  smallLink: { alignSelf: "center", marginTop: 40, padding: 8 },
  smallLinkText: { color: "#666", fontSize: 13, textDecorationLine: "underline" },
  stepNo: { color: "#888", fontSize: 12, marginBottom: 4 },
  h1: { color: "#fff", fontSize: 20, fontWeight: "bold", marginBottom: 14 },
  reason: { flexDirection: "row", alignItems: "center", paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#222" },
  reasonText: { color: "#eee", fontSize: 15, marginLeft: 12 },
  input: { backgroundColor: "#1c1c1e", color: "#fff", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, marginTop: 12, marginBottom: 10, fontSize: 15 },
  tip: { backgroundColor: "#1a1a10", borderColor: "#5c5212", borderWidth: 1, borderRadius: 10, padding: 12, marginTop: 14 },
  tipText: { color: "#e8dca0", fontSize: 13.5, lineHeight: 19 },
  lose: { flexDirection: "row", alignItems: "center", paddingVertical: 9 },
  loseText: { color: "#eee", fontSize: 15, marginLeft: 12, flex: 1 },
  note: { color: "#aaa", fontSize: 13.5, lineHeight: 20, marginTop: 12 },
  btn: { paddingVertical: 13, borderRadius: 10, alignItems: "center" },
  btnText: { color: "#fff", fontWeight: "bold", fontSize: 15 },
});
