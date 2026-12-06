import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Keyboard,
  Modal,
} from "react-native";
import Image from "../components/FastImage"; // MEMORY/CRASH FIX: expo-image (downsample + cache) instead of RN Image
import {
  collection,
  query,
  where,
  limit,
  getDocs,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
} from "@react-native-firebase/firestore";
import { Ionicons } from "@expo/vector-icons";

import { auth, db } from "./firebaseConfig";
import useIsAdmin from "./useIsAdmin";
import { callApi } from "../utils/api";

// Stars server se add hote hain (/admin/add-stars) taaki wallet.levelStars bhi sahi update ho.
// Admin ke diye stars "level wale" hain: user jaise jaise unhe kharch (send) karega level badhega.
// level: admin ne manual level likha ho to wahi lagega.
async function grantStars({ uid, username, stars, amount, level: manualLevel }) {
  const body = { uid, stars, amount };
  if (!(manualLevel === null || manualLevel === undefined)) body.level = manualLevel;
  const res = await callApi("/admin/add-stars", body);
  if (res && res.success === false) throw new Error(res.error || "Stars not added");
  return res;
}

const PLACEHOLDER = "https://cdn-icons-png.flaticon.com/512/3135/3135715.png";

export default function AddStars() {
  const isAdmin = useIsAdmin();

  const [search, setSearch] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);

  const [selected, setSelected] = useState(null);
  const [currentStars, setCurrentStars] = useState(null);
  const [currentLevel, setCurrentLevel] = useState(null);
  const [wallet, setWallet] = useState(null);
  const [showInfo, setShowInfo] = useState(false);
  const [rupees, setRupees] = useState("");
  const [stars, setStars] = useState("");
  const [levelInput, setLevelInput] = useState("");
  const [busy, setBusy] = useState(false);

  // search: username ke shuru ke akshar (chhote/bade dono try hote hain)
  const runSearch = async () => {
    const t = search.trim().replace(/^@/, "");
    if (!t) return;

    Keyboard.dismiss();
    setSearching(true);
    setSearched(false);

    try {
      const variants = Array.from(new Set([t, t.toLowerCase()]));
      const found = new Map();

      for (const v of variants) {
        const q = query(
          collection(db, "users"),
          where("username", ">=", v),
          where("username", "<=", v + "\uf8ff"),
          limit(15)
        );
        const snap = await getDocs(q);
        snap.docs.forEach((d) => found.set(d.id, { id: d.id, ...d.data() }));
      }

      setResults(Array.from(found.values()));
    } catch (e) {
      console.log(e);
      Alert.alert("Error", "Search failed, please try again");
    } finally {
      setSearching(false);
      setSearched(true);
    }
  };

  // chuna hua user ka abhi ka Star balance
  useEffect(() => {
    if (!selected) return;
    setCurrentStars(null);
    setCurrentLevel(null);
    setWallet(null);
    return onSnapshot(
      doc(db, "wallets", selected.id),
      (snap) => {
        setWallet(snap.exists() ? snap.data() : {});
        setCurrentStars(snap.exists() ? Number(snap.data().stars || 0) : 0);
        setCurrentLevel(snap.exists() ? Number(snap.data().level || 0) : 0);
      },
      () => {
        setWallet({});
        setCurrentStars(0);
        setCurrentLevel(0);
      }
    );
  }, [selected]);

  const pick = (u) => {
    setSelected(u);
    setShowInfo(false);
    setRupees("");
    setStars("");
    setLevelInput("");
  };

  const submit = () => {
    const s = Math.floor(Number(stars));
    const r = Number(rupees) || 0;

    if (!selected) return;

    if (!s || s < 1) {
      Alert.alert("Enter Stars", "Enter how many Stars to give");
      return;
    }

    // Level optional hai: khali chhodo to stars ke hisaab se auto lagega
    let lvl = null;
    if (levelInput !== "") {
      lvl = Math.floor(Number(levelInput));
      if (!Number.isFinite(lvl) || lvl < 0 || lvl > 50) {
        Alert.alert("Invalid level", "Enter a level between 0 and 50");
        return;
      }
    }

    Alert.alert(
      "Confirm",
      `Give ${s} Stars to ${selected.username}?${r ? `\n(₹${r} received)` : ""}${lvl !== null ? `\nLevel: ${lvl}` : "\nLevel: unchanged (it increases with spending)"}`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Submit",
          onPress: async () => {
            if (busy) return;
            setBusy(true);
            try {
              const res = await grantStars({
                uid: selected.id,
                username: selected.username,
                stars: s,
                amount: r,
                level: lvl,
              });
              Alert.alert(
                "Done ✅",
                `${s} Stars added to ${selected.username}'s wallet.\nNew total: ${res.total}\nLevel: ${res.level}`
              );
              setRupees("");
              setStars("");
              setLevelInput("");
            } catch (e) {
              console.log("ADD STARS ERROR", e?.code, e?.message);
              Alert.alert(
                "Error",
                String(e?.code || "").endsWith("permission-denied")
                  ? "Permission denied. Publish the Firestore Rules (v3.4) and check that admins/{your uid} has role: \"admin\"."
                  : e?.message || "Stars not added, please try again"
              );
            } finally {
              setBusy(false);
            }
          },
        },
      ]
    );
  };

  if (!isAdmin) {
    return (
      <View style={[styles.container, { justifyContent: "center", alignItems: "center" }]}>
        <Text style={{ color: "red", fontSize: 22 }}>
          {isAdmin === null ? "Checking..." : "Access Denied"}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Add Stars</Text>

      <View style={styles.searchBox}>
        <Ionicons name="search" size={20} color="#aaa" />
        <TextInput
          style={styles.searchInput}
          placeholder="Enter the user's username..."
          placeholderTextColor="#777"
          value={search}
          onChangeText={setSearch}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={runSearch}
        />
        <TouchableOpacity onPress={runSearch}>
          <Text style={{ color: "#FFD700", fontWeight: "bold" }}>Search</Text>
        </TouchableOpacity>
      </View>

      {selected && (
        <View style={styles.selectedCard}>
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <Image
              source={{ uri: selected.profileImg || PLACEHOLDER }}
              style={styles.avatar}
            />
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{selected.username}</Text>
              <Text style={styles.sub}>
                Current Stars:{" "}
                {currentStars === null ? "..." : `⭐ ${currentStars}`}
                {"   "}Level:{" "}
                {currentLevel === null ? "..." : currentLevel}
              </Text>
            </View>
            <TouchableOpacity onPress={() => setSelected(null)}>
              <Ionicons name="close-circle" size={24} color="#888" />
            </TouchableOpacity>
          </View>

          <TouchableOpacity style={styles.infoBtn} onPress={() => setShowInfo(true)}>
            <Ionicons name="information-circle-outline" size={18} color="#FFD700" />
            <Text style={styles.infoBtnText}>Wallet Info</Text>
          </TouchableOpacity>

          <TextInput
            placeholder="Rupees received (e.g. 15)"
            placeholderTextColor="#777"
            keyboardType="numeric"
            style={styles.input}
            value={rupees}
            onChangeText={(t) => setRupees(t.replace(/[^0-9.]/g, ""))}
          />

          <TextInput
            placeholder="How many Stars to give (e.g. 120)"
            placeholderTextColor="#777"
            keyboardType="numeric"
            style={styles.input}
            value={stars}
            onChangeText={(t) => setStars(t.replace(/[^0-9]/g, ""))}
          />

          <TextInput
            placeholder="Level (0-50) — khali = same rahega"
            placeholderTextColor="#777"
            keyboardType="numeric"
            maxLength={2}
            style={styles.input}
            value={levelInput}
            onChangeText={(t) => setLevelInput(t.replace(/[^0-9]/g, ""))}
          />

          <TouchableOpacity
            style={[styles.submitBtn, busy && { opacity: 0.6 }]}
            disabled={busy}
            onPress={submit}
          >
            {busy ? (
              <ActivityIndicator color="#000" />
            ) : (
              <Text style={styles.submitText}>Submit</Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      {searching ? (
        <ActivityIndicator color="#FFD700" style={{ marginTop: 30 }} />
      ) : (
        <FlatList initialNumToRender={8} maxToRenderPerBatch={8} windowSize={7}
          data={results}
          keyExtractor={(i) => i.id}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            searched ? <Text style={styles.empty}>No user found</Text> : null
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              style={[styles.row, selected?.id === item.id && styles.rowActive]}
              onPress={() => pick(item)}
            >
              <Image
                source={{ uri: item.profileImg || PLACEHOLDER }}
                style={styles.avatar}
              />
              <Text style={styles.name} numberOfLines={1}>
                {item.username || "No name"}
              </Text>
              {item.banned && <Text style={styles.banned}>BANNED</Text>}
            </TouchableOpacity>
          )}
        />
      )}
      <Modal visible={showInfo} transparent animationType="fade" onRequestClose={() => setShowInfo(false)}>
        <View style={styles.modalBg}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{selected?.username || "User"}</Text>
            {wallet === null ? (
              <ActivityIndicator color="#FFD700" style={{ marginVertical: 20 }} />
            ) : (
              <>
                <View style={styles.dRow}>
                  <Text style={styles.dLabel}>⭐ Stars in wallet</Text>
                  <Text style={styles.dValue}>{Number(wallet.stars || 0).toLocaleString("en-IN")}</Text>
                </View>
                <View style={styles.dRow}>
                  <Text style={styles.dLabel}>📤 Sending Total</Text>
                  <Text style={styles.dValue}>{Number(wallet.totalSpent || 0).toLocaleString("en-IN")}</Text>
                </View>
                <View style={styles.dRow}>
                  <Text style={styles.dLabel}>📥 Receiving Stars</Text>
                  <Text style={styles.dValue}>{Number(wallet.receivedStars || 0).toLocaleString("en-IN")}</Text>
                </View>
              </>
            )}
            <TouchableOpacity style={styles.closeBtn} onPress={() => setShowInfo(false)}>
              <Text style={styles.submitText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#000", padding: 15, paddingTop: 40 },
  title: { color: "#FFD700", fontSize: 26, fontWeight: "bold", textAlign: "center", marginBottom: 15 },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#1a1a1a",
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  searchInput: { flex: 1, color: "#fff", paddingVertical: 12, marginLeft: 8, fontSize: 16 },
  selectedCard: {
    backgroundColor: "#111",
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: "#FFD700",
  },
  input: {
    backgroundColor: "#1d1d1d",
    color: "#fff",
    borderRadius: 10,
    paddingHorizontal: 15,
    height: 48,
    marginTop: 12,
  },
  submitBtn: {
    backgroundColor: "#FFD700",
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 14,
  },
  submitText: { color: "#000", fontWeight: "bold", fontSize: 16 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#111",
    padding: 12,
    borderRadius: 12,
    marginBottom: 8,
  },
  rowActive: { borderWidth: 1, borderColor: "#FFD700" },
  avatar: { width: 44, height: 44, borderRadius: 22, marginRight: 12, backgroundColor: "#333" },
  name: { flex: 1, color: "#fff", fontSize: 16, fontWeight: "600" },
  sub: { color: "#aaa", marginTop: 3 },
  banned: { color: "red", fontWeight: "bold", fontSize: 12 },
  empty: { color: "#888", textAlign: "center", marginTop: 40 },
  infoBtn: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    marginTop: 12,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#FFD700",
  },
  infoBtnText: { color: "#FFD700", fontWeight: "bold", marginLeft: 6 },
  modalBg: { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", justifyContent: "center", padding: 24 },
  modalCard: { backgroundColor: "#111", borderRadius: 16, padding: 18, borderWidth: 1, borderColor: "#FFD700" },
  modalTitle: { color: "#FFD700", fontSize: 20, fontWeight: "bold", textAlign: "center", marginBottom: 12 },
  dRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 8 },
  dLabel: { color: "#ccc", fontSize: 15 },
  dValue: { color: "#fff", fontSize: 15, fontWeight: "700" },
  closeBtn: { backgroundColor: "#FFD700", borderRadius: 12, paddingVertical: 12, alignItems: "center", marginTop: 14 },
});
