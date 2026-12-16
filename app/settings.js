import { eventVisible } from '../utils/eventFlag';
import { rememberMyGhost, setHideId } from "../utils/ghostMode";
import React, { useEffect, useState } from "react";

import {
  Alert,
  
  ScrollView,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  BackHandler,
  Linking,
  Switch,
  Modal,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { callApi } from "../utils/api";
import SafeAreaView from '../components/SafeView';
import { scopedBackHandler } from "../utils/scopedBack";

import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "../utils/safeRouter";

import { onAuthStateChanged, signOut } from "@react-native-firebase/auth";
import { releaseSession } from "../utils/session";
import { doc, getDoc, updateDoc } from "@react-native-firebase/firestore";
import { patchMyVideoLocks } from "../utils/videoLocks";
import { GoogleSignin } from "@react-native-google-signin/google-signin";

// NOTE: settings.js app/ folder me hai to "./firebaseConfig" sahi hai,
// warna path apne folder ke hisaab se badlo.
import { auth, db } from "./firebaseConfig";

// Ek row (icon + title + arrow)
function Row({ icon, label, onPress, color = "#fff", iconColor }) {
  return (
    <TouchableOpacity
      style={styles.settingRow}
      activeOpacity={0.6}
      onPress={onPress}
    >
      <View style={styles.iconContainer}>
        <Ionicons name={icon} size={25} color={iconColor || color} />
      </View>

      <Text style={[styles.settingTitle, { color }]}>{label}</Text>

      <Ionicons
        name="chevron-forward"
        size={24}
        color="#888"
        style={styles.arrow}
      />
    </TouchableOpacity>
  );
}

// Ek toggle row (icon + title + switch)
function ToggleRow({ icon, label, sub, value, onValueChange, disabled }) {
  return (
    <View style={styles.settingRow}>
      <View style={styles.iconContainer}>
        <Ionicons name={icon} size={25} color="#FFD700" />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.settingTitle, { color: "#fff" }]}>{label}</Text>
        {!!sub && <Text style={{ color: "#888", fontSize: 12, marginTop: 2 }}>{sub}</Text>}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: "#333", true: "#b8860b" }}
        thumbColor={value ? "#FFD700" : "#bbb"}
      />
    </View>
  );
}

export default function Settings() {

  const router = useRouter();

  const [isBD, setIsBD] = useState(false);
  const [isOfficial, setIsOfficial] = useState(false);
  const [hasAgency, setHasAgency] = useState(false);
  const [joinedAgency, setJoinedAgency] = useState(false);
  const [commentsLocked, setCommentsLocked] = useState(false);
  const [shareLocked, setShareLocked] = useState(false);
  const [lockBusy, setLockBusy] = useState(false);
  const [hideId, setHideIdState] = useState(false); // Official: Hide ID (ghost mode)
  const [hideBusy, setHideBusy] = useState(false);

  // User ka role (BD / agency) padho
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) return;
      try {
        const snap = await getDoc(doc(db, "users", user.uid));
        if (!snap.exists()) return;
        const d = snap.data();
        setIsBD(d.isBD === true);
        setIsOfficial(d.isOfficial === true);
        setHideIdState(d.isOfficial === true && d.hideId === true);
        rememberMyGhost(d);
        setHasAgency(d.agencyApproved === true);
        setJoinedAgency(!!d.agencyId);
        setCommentsLocked(d.commentsLocked === true);
        setShareLocked(d.shareLocked === true);
      } catch (e) {}
    });
    return () => unsub();
  }, []);

  // Official: Hide ID ON/OFF (turant dikhao, fail ho to wapas)
  const changeHideId = async (value) => {
    if (hideBusy) return;
    setHideIdState(value);
    setHideBusy(true);
    try {
      await setHideId(value);
    } catch (e) {
      setHideIdState(!value);
      Alert.alert("Error", "Could not save the setting, please try again");
    } finally {
      setHideBusy(false);
    }
  };

  // Video Comments / Share lock (users/{uid}.commentsLocked / shareLocked)
  const changeLock = async (field, value) => {
    const uid = auth.currentUser && auth.currentUser.uid;
    if (!uid || lockBusy) return;
    const setLocal = field === "commentsLocked" ? setCommentsLocked : setShareLocked;
    setLocal(value);            // turant dikhao (smooth)
    setLockBusy(true);
    try {
      await updateDoc(doc(db, "users", uid), { [field]: value });
      patchMyVideoLocks({ [field]: value });
    } catch (e) {
      setLocal(!value);         // fail hua to wapas
      Alert.alert("Error", "Could not save the setting, please try again");
    } finally {
      setLockBusy(false);
    }
  };

  // PERMANENT ID DELETE: 7 din baad poori ID mit jaayegi (tab tak ID band, Official wapas chalu kar sakta hai)
  const [delOpen, setDelOpen] = useState(false);
  const [delText, setDelText] = useState("");
  const [delReason, setDelReason] = useState("");
  const [delBusy, setDelBusy] = useState(false);
  const confirmDelete = async () => {
    if (delText.trim().toUpperCase() !== "DELETE") {
      Alert.alert("Type DELETE", "Please type DELETE to confirm.");
      return;
    }
    setDelBusy(true);
    try {
      await callApi("/account/delete-request", { reason: delReason.trim() });
      setDelOpen(false);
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
      setDelBusy(false);
    }
  };

  // Logout
  const handleLogout = () => {
    Alert.alert("Logout", "Do you want to log out??", [
      { text: "no", style: "cancel" },
      {
        text: "yes",
        onPress: async () => {
          try {
            // EK ID = EK PHONE: is phone ka lock chhodo -> ab doosre phone me login ho sakta hai
            await releaseSession();
            await signOut(auth);
            try {
              await GoogleSignin.signOut();
            } catch (err) {}
            router.replace("/login");
          } catch (e) {
            Alert.alert("Error", "Could not log out");
          }
        },
      },
    ]);
  };

  // =====================================================
  // MOBILE HARDWARE BACK BUTTON
  // =====================================================

  useEffect(() => {

    const handleBackButton = () => {

      router.back();

      return true;
    };

    const subscription = scopedBackHandler('/settings', 
      "hardwareBackPress",
      handleBackButton
    );

    return () => {
      subscription.remove();
    };

  }, [router]);


  // =====================================================
  // OPEN AGENCY REQUEST FORM
  // =====================================================

  const openAgencyRequest = async () => {

    const agencyUrl =
      "https://topking-short.vercel.app/agency-request";

    try {

      await Linking.openURL(agencyUrl);

    } catch (error) {

      console.log(
        "Agency Request URL open error:",
        error
      );

    }
  };


  return (
    <SafeAreaView style={styles.container}>

      {/* =====================================================
          HEADER
      ===================================================== */}

      <View style={styles.header}>

        {/* BACK BUTTON */}

        <TouchableOpacity
          style={styles.backButton}
          activeOpacity={0.7}
          onPress={() => router.back()}
        >

          <Ionicons
            name="arrow-back"
            size={26}
            color="#fff"
          />

        </TouchableOpacity>


        {/* TITLE */}

        <Text style={styles.headerTitle}>
          Settings
        </Text>


        {/* RIGHT EMPTY SPACE */}

        <View style={styles.rightSpace} />

      </View>


      {/* =====================================================
          SETTINGS CONTENT
      ===================================================== */}

      <ScrollView
        style={styles.content}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 40 }}
      >

        <View style={styles.section}>

          <Text style={styles.sectionTitle}>
            TopKing
          </Text>

          <Row
            icon="stats-chart"
            iconColor="#FFD700"
            label="Video Rank"
            onPress={() => router.push("/Videorank")}
          />

          <Row
            icon="color-palette-outline"
            iconColor="#FFD700"
            label="Frames & Entries"
            onPress={() => router.push("/framesEntries")}
          />

          <Row
            icon="gift-outline"
            iconColor="#FFD700"
            label="Rewards"
            onPress={() => router.push("../reward")}
          />

          {eventVisible() && (
          <Row
            icon="trophy-outline"
            iconColor="#FFD700"
            label="TopKing Event"
            onPress={() => router.push("/event")}
          />
          )}

          {isBD && (
            <Row
              icon="briefcase-outline"
              iconColor="#FF9800"
              label="BD"
              onPress={() => router.push("../bd")}
            />
          )}

          {isOfficial && (
            <Row
              icon="shield-checkmark-outline"
              iconColor="#6c5ce7"
              label="Official"
              onPress={() => router.push("../officialPanel")}
            />
          )}

          {isOfficial && (
            <ToggleRow
              icon="eye-off-outline"
              label="Hide ID"
              sub="Enter any live or room (locked or public) — no one will see you or know you joined"
              value={hideId}
              disabled={hideBusy}
              onValueChange={changeHideId}
            />
          )}

          {joinedAgency && !hasAgency && (
            <Row
              icon="people-outline"
              iconColor="#00E5FF"
              label="User Agency"
              onPress={() => router.push("../useragency")}
            />
          )}

          <Row
            icon="business-outline"
            label="Agency Request"
            onPress={openAgencyRequest}
          />

          <ToggleRow
            icon="chatbubble-outline"
            label="Lock Comments"
            sub="No one will be able to comment on your videos"
            value={commentsLocked}
            disabled={lockBusy}
            onValueChange={(v) => changeLock("commentsLocked", v)}
          />

          <Row
            icon="ban-outline"
            iconColor="#ff4444"
            label="Block"
            onPress={() => router.push("/block")}
          />

          <Row
            icon="log-out-outline"
            color="#FF3B30"
            label="Logout"
            onPress={handleLogout}
          />

          {!isOfficial && (
            <Row
              icon="trash-outline"
              color="#FF3B30"
              iconColor="#ff4444"
              label="Delete Account Permanently"
              onPress={() => { setDelText(""); setDelReason(""); setDelOpen(true); }}
            />
          )}

        </View>

      </ScrollView>

      <Modal visible={delOpen} transparent animationType="fade" onRequestClose={() => !delBusy && setDelOpen(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={delStyles.bg}>
          <View style={delStyles.box}>
            <Text style={delStyles.title}>Delete Account Permanently</Text>
            <Text style={delStyles.text}>
              • You will be logged out now and your ID will be permanently deleted after 7 days.{"\n"}
              • All videos, followers, chats, stars and earnings will be lost forever.{"\n"}
              • Changed your mind? Just log in again within 7 days and the delete will be cancelled.
            </Text>
            <TextInput
              value={delReason}
              onChangeText={setDelReason}
              placeholder="Reason (optional)"
              placeholderTextColor="#777"
              maxLength={300}
              style={delStyles.input}
            />
            <TextInput
              value={delText}
              onChangeText={setDelText}
              placeholder="Type DELETE"
              placeholderTextColor="#777"
              autoCapitalize="characters"
              style={delStyles.input}
            />
            <View style={delStyles.row}>
              <TouchableOpacity style={[delStyles.btn, { backgroundColor: "#333" }]} disabled={delBusy} onPress={() => setDelOpen(false)}>
                <Text style={delStyles.btnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[delStyles.btn, { backgroundColor: "#FF3B30", opacity: delBusy ? 0.6 : 1 }]} disabled={delBusy} onPress={confirmDelete}>
                {delBusy ? <ActivityIndicator color="#fff" /> : <Text style={delStyles.btnText}>Delete</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

    </SafeAreaView>
  );
}


// =====================================================
// STYLES
// =====================================================

const styles = StyleSheet.create({

  // =====================================================
  // MAIN CONTAINER
  // =====================================================

  container: {
    flex: 1,
    backgroundColor: "#000",
  },


  // =====================================================
  // HEADER
  // =====================================================

  header: {
    height: 80,

    flexDirection: "row",

    alignItems: "center",

    justifyContent: "space-between",

    paddingHorizontal: 8,

    backgroundColor: "#000",

    borderBottomWidth: 1,

    borderBottomColor: "#222",
  },


  backButton: {
    width: 40,

    height: 20,
    justifyContent: "center",

    alignItems: "center",
  },


  headerTitle: {
    color: "#fff",

    fontSize: 20,
paddingTop: 22,
    fontWeight: "bold",

    textAlign: "center",
  },


  rightSpace: {
    width: 40,

    height: 40,
  },


  // =====================================================
  // CONTENT
  // =====================================================

  content: {
    flex: 1,

    backgroundColor: "#000",
  },


  // =====================================================
  // SETTINGS SECTION
  // =====================================================

  section: {
    marginTop: 18,

    backgroundColor: "#000",
  },


  sectionTitle: {
    color: "#888",

    fontSize: 14,

    fontWeight: "600",

    marginLeft: 20,

    marginBottom: 6,

    textTransform: "uppercase",
  },


  // =====================================================
  // SETTING ROW
  // =====================================================

  settingRow: {
    minHeight: 62,

    width: "100%",

    flexDirection: "row",

    alignItems: "center",

    paddingHorizontal: 20,

    backgroundColor: "#000",
  },


  // =====================================================
  // ICON
  // =====================================================

  iconContainer: {
    width: 40,

    height: 40,

    justifyContent: "center",

    alignItems: "center",

    marginRight: 16,
  },


  // =====================================================
  // SETTING TITLE
  // =====================================================

  settingTitle: {
    flex: 1,

    color: "#fff",

    fontSize: 17,

    fontWeight: "400",
  },


  // =====================================================
  // ARROW
  // =====================================================

  arrow: {
    marginLeft: 10,
  },


  // =====================================================
  // COMING SOON
  // =====================================================

  comingSoonContainer: {
    flex: 1,

    justifyContent: "center",

    alignItems: "center",

    paddingBottom: 80,
  },


  comingSoon: {
    color: "#FFD700",

    fontSize: 27,

    fontWeight: "bold",

    marginTop: 18,
  },


  description: {
    color: "#777",

    fontSize: 14,

    marginTop: 8,

    textAlign: "center",

    paddingHorizontal: 30,
  },

});

const delStyles = StyleSheet.create({
  bg: { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", justifyContent: "center", padding: 22 },
  box: { backgroundColor: "#1c1c1e", borderRadius: 14, padding: 18 },
  title: { color: "#FF3B30", fontSize: 18, fontWeight: "bold", marginBottom: 10 },
  text: { color: "#ddd", fontSize: 13.5, lineHeight: 20, marginBottom: 12 },
  input: { backgroundColor: "#2c2c2e", color: "#fff", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 10, fontSize: 14 },
  row: { flexDirection: "row", justifyContent: "space-between", marginTop: 4 },
  btn: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: "center", marginHorizontal: 4 },
  btnText: { color: "#fff", fontWeight: "bold", fontSize: 15 },
});
