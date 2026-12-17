import { uploadImage } from "../utils/uploadImage";
import React, { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  TextInput,
  ActivityIndicator,
  Modal,
  Alert,
  BackHandler,
  ScrollView,
} from "react-native";
import Image from "../components/FastImage"; // MEMORY/CRASH FIX: expo-image (downsample + cache) instead of RN Image
import { scopedBackHandler } from "../utils/scopedBack";
import { useRouter } from "../utils/safeRouter";
import * as ImagePicker from "expo-image-picker";
import { launchImageLibraryAsync } from '../utils/pickMedia'; // purane Android par Play services me na atke
import { callApi } from "../utils/api";
import { fmtRs, fmtTk, wdRupees, wdTk } from "../utils/withdrawMoney";
import { AgencyPayoutModal, EMPTY_PAYOUT, PayoutForm, checkPayout } from "../components/agency/AgencyPayout";

const PLACEHOLDER = "https://cdn-icons-png.flaticon.com/512/3135/3135715.png";

// BD page: BD sirf apni banayi hui agencies dekh / bana / edit / block / delete kar sakta hai.
// Access server check karta hai (/bd/* routes) - BD nahi hai to "Access Denied".
export default function BDPage() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [agencies, setAgencies] = useState([]);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);

  // create / edit popup
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [agencyName, setAgencyName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [ownerUsername, setOwnerUsername] = useState("");
  const [logo, setLogo] = useState(""); // https url ya naya local file://
  const [payout, setPayout] = useState(EMPTY_PAYOUT); // UPI / Bank (optional, sirf naye par)
  const [payoutFor, setPayoutFor] = useState(null); // agency id -> UPI/Bank popup

  // agencies ke withdrawals (sirf dekhne ke liye)
  const [withdrawals, setWithdrawals] = useState([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [showW, setShowW] = useState(false);

  // view popup
  const [viewing, setViewing] = useState(null);
  const [hosts, setHosts] = useState([]);
  const [hostsLoading, setHostsLoading] = useState(false);

  useEffect(() => {
    const sub = scopedBackHandler('/bd', "hardwareBackPress", () => {
      if (showForm) {
        setShowForm(false);
        return true;
      }
      if (showW) {
        setShowW(false);
        return true;
      }
      if (viewing) {
        setViewing(null);
        return true;
      }
      router.back();
      return true;
    });
    return () => sub.remove();
  }, [router, showForm, viewing, showW]);

  const load = useCallback(async () => {
    try {
      const res = await callApi("/bd/my-agencies", {});
      setAgencies(res.agencies || []);
      setDenied(false);
      // withdrawals alag se (fail ho to agencies list na ruke)
      callApi("/bd/withdrawals", {})
        .then((w) => {
          setWithdrawals(w.withdrawals || []);
          setPendingCount(w.pendingCount || 0);
        })
        .catch(() => {});
    } catch (e) {
      const msg = String(e?.message || "");
      if (/BD access|403|Forbidden/i.test(msg)) setDenied(true);
      else Alert.alert("Error", msg || "Could not load agencies");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = agencies.filter((a) =>
    (a.agencyName || "").toLowerCase().includes(search.toLowerCase())
  );

  const pickLogo = async () => {
    const result = await launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (!result.canceled) setLogo(result.assets[0].uri);
  };

  // Logo R2 par upload (apne server se) -> https url
  const uploadLogoIfNeeded = async () => {
    if (!logo || /^https?:\/\//i.test(logo)) return logo;
    return await uploadImage(logo, "agency");
  };

  const openCreate = () => {
    setEditing(null);
    setAgencyName("");
    setOwnerName("");
    setOwnerUsername("");
    setLogo("");
    setPayout(EMPTY_PAYOUT);
    setShowForm(true);
  };

  const openEdit = (item) => {
    setEditing(item);
    setAgencyName(item.agencyName);
    setOwnerName(item.ownerName);
    setOwnerUsername(item.ownerUsername);
    setLogo(item.logo || "");
    setShowForm(true);
  };

  const save = async () => {
    if (busy) return;
    if (!agencyName.trim() || !ownerName.trim() || (!editing && !ownerUsername.trim())) {
      Alert.alert("Sab fields bharo");
      return;
    }
    let cleanPayout = null;
    if (!editing) {
      try { cleanPayout = checkPayout(payout); } catch (e) { Alert.alert("Payout details", e.message); return; }
    }
    setBusy(true);
    try {
      const logoUrl = await uploadLogoIfNeeded();
      if (editing) {
        await callApi("/bd/update-agency", {
          agencyId: editing.id,
          agencyName: agencyName.trim(),
          ownerName: ownerName.trim(),
          logo: logoUrl,
        });
        Alert.alert("Agency Updated");
      } else {
        await callApi("/bd/create-agency", {
          agencyName: agencyName.trim(),
          ownerName: ownerName.trim(),
          ownerUsername: ownerUsername.trim(),
          logo: logoUrl,
          ...(cleanPayout ? { payout: cleanPayout } : {}),
        });
        Alert.alert("Agency Created");
      }
      setShowForm(false);
      setEditing(null);
      load();
    } catch (e) {
      Alert.alert("Error", e.message || "Could not save");
    } finally {
      setBusy(false);
    }
  };

  const toggleBlock = async (item) => {
    try {
      await callApi("/bd/block-agency", {
        agencyId: item.id,
        block: item.status !== "blocked",
      });
      load();
    } catch (e) {
      Alert.alert("Error", e.message || "Request failed");
    }
  };

  const remove = (item) =>
    Alert.alert(
      "Delete the agency?",
      "The agency, its owner access and all hosts will be removed. This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              await callApi("/bd/delete-agency", { agencyId: item.id });
              load();
            } catch (e) {
              Alert.alert("Error", e.message || "Could not delete");
            }
          },
        },
      ]
    );

  const openView = async (item) => {
    setViewing(item);
    setHosts([]);
    setHostsLoading(true);
    try {
      const res = await callApi("/bd/agency-hosts", { agencyId: item.id });
      setHosts(res.hosts || []);
    } catch (e) {
      Alert.alert("Error", e.message || "Could not load hosts");
    } finally {
      setHostsLoading(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#FFD700" />
      </View>
    );
  }

  if (denied) {
    return (
      <View style={styles.center}>
        <Text style={styles.denied}>Access Denied</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>BD Panel</Text>

      <TextInput
        placeholder="Search Agency"
        placeholderTextColor="#777"
        value={search}
        onChangeText={setSearch}
        style={styles.search}
      />

      <TouchableOpacity style={styles.createBtn} onPress={openCreate}>
        <Text style={styles.createText}>+ Create Agency</Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.wBtn} onPress={() => setShowW(true)}>
        <Text style={styles.wBtnText}>
          💸 Agency Withdrawals{pendingCount > 0 ? `  (${pendingCount} pending)` : ""}
        </Text>
      </TouchableOpacity>

      <FlatList initialNumToRender={8} maxToRenderPerBatch={8} windowSize={7}
        data={filtered}
        keyExtractor={(i) => i.id}
        ListEmptyComponent={<Text style={styles.empty}>No agencies yet</Text>}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Image source={{ uri: item.logo || PLACEHOLDER }} style={styles.logo} />

            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{item.agencyName}</Text>
              <Text style={styles.info}>Owner : {item.ownerName}</Text>
              <Text style={styles.info}>Members : {item.totalMembers}</Text>
              <Text style={styles.info}>Stars : {item.totalStars} ⭐</Text>
              <Text style={{ color: item.status === "blocked" ? "red" : "#00ff66", marginTop: 4 }}>
                {item.status === "blocked" ? "🔴 Blocked" : "🟢 Active"}
              </Text>
              {withdrawals.some((w) => w.agencyId === item.id && w.status === "Pending") && (
                <Text style={{ color: "#FFD700", marginTop: 4, fontWeight: "bold" }}>
                  💸 Withdrawal request pending
                </Text>
              )}
            </View>

            <View style={styles.actionBox}>
              <TouchableOpacity style={styles.viewBtn} onPress={() => openView(item)}>
                <Text style={styles.btnText}>View</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.editBtn} onPress={() => openEdit(item)}>
                <Text style={styles.btnText}>Edit</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.blockBtn} onPress={() => toggleBlock(item)}>
                <Text style={styles.btnText}>{item.status === "blocked" ? "Unblock" : "Block"}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.deleteBtn} onPress={() => remove(item)}>
                <Text style={styles.btnText}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      />

      {/* CREATE / EDIT */}
      <Modal visible={showForm} transparent animationType="fade" onRequestClose={() => setShowForm(false)}>
        <View style={styles.modalBg}>
          <View style={[styles.popup, { maxHeight: "90%" }]}>
            <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={styles.popupTitle}>{editing ? "Edit Agency" : "Create Agency"}</Text>

            <TextInput
              placeholder="Agency Name"
              placeholderTextColor="#999"
              value={agencyName}
              onChangeText={setAgencyName}
              style={styles.input}
            />
            <TextInput
              placeholder="Owner Name"
              placeholderTextColor="#999"
              value={ownerName}
              onChangeText={setOwnerName}
              style={styles.input}
            />
            {!editing && (
              <TextInput
                placeholder="Owner Username"
                placeholderTextColor="#999"
                value={ownerUsername}
                onChangeText={setOwnerUsername}
                autoCapitalize="none"
                style={styles.input}
              />
            )}

            <TouchableOpacity style={styles.selectLogoBtn} onPress={pickLogo}>
              <Text style={styles.btnText}>Select Logo</Text>
            </TouchableOpacity>

            {logo !== "" && <Image source={{ uri: logo }} style={styles.logoPreview} />}

            {!editing && <PayoutForm value={payout} onChange={setPayout} optional />}
            {editing && (
              <TouchableOpacity style={styles.selectLogoBtn} onPress={() => setPayoutFor(editing.id)}>
                <Text style={styles.btnText}>💳 UPI / Bank details</Text>
              </TouchableOpacity>
            )}
            </ScrollView>

            <TouchableOpacity style={[styles.saveBtn, busy && { opacity: 0.6 }]} disabled={busy} onPress={save}>
              <Text style={styles.btnText}>
                {busy ? "Please wait..." : editing ? "Update Agency" : "Save Agency"}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={() => {
                setShowForm(false);
                setEditing(null);
              }}
            >
              <Text style={styles.btnText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <AgencyPayoutModal visible={!!payoutFor} agencyId={payoutFor} canEdit onClose={() => setPayoutFor(null)} />

      {/* WITHDRAWALS (sirf dekhne ke liye) */}
      <Modal visible={showW} transparent animationType="fade" onRequestClose={() => setShowW(false)}>
        <View style={styles.modalBg}>
          <View style={[styles.popup, { maxHeight: "85%" }]}>
            <Text style={styles.popupTitle}>Agency Withdrawals</Text>

            <FlatList
              initialNumToRender={8}
              maxToRenderPerBatch={8}
              windowSize={7}
              data={withdrawals}
              keyExtractor={(w) => w.id}
              ListEmptyComponent={<Text style={styles.empty}>No agency has made a withdrawal yet</Text>}
              renderItem={({ item }) => (
                <View style={styles.wRow}>
                  <Text style={styles.name}>🏢 {item.agencyName || "Agency"}</Text>
                  <Text style={styles.info}>👤 {item.userName || "User"}</Text>
                  <Text style={styles.info}>
                    {fmtTk(wdTk(item))}  •  {fmtRs(wdRupees(item))}
                  </Text>
                  <View style={styles.wBottom}>
                    <Text
                      style={{
                        fontWeight: "bold",
                        color:
                          item.status === "Success" ? "#00ff66" : item.status === "Failed" ? "#ff3b30" : "#FFD700",
                      }}
                    >
                      {item.status}
                    </Text>
                    {!!item.createdAt && (
                      <Text style={styles.wDate}>{new Date(item.createdAt).toLocaleDateString()}</Text>
                    )}
                  </View>
                </View>
              )}
            />

            <TouchableOpacity style={styles.cancelBtn} onPress={() => setShowW(false)}>
              <Text style={styles.btnText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* VIEW */}
      <Modal visible={!!viewing} transparent animationType="fade" onRequestClose={() => setViewing(null)}>
        <View style={styles.modalBg}>
          <View style={[styles.popup, { maxHeight: "85%" }]}>
            {viewing && (
              <>
                <Image source={{ uri: viewing.logo || PLACEHOLDER }} style={styles.logoPreview} />
                <Text style={[styles.popupTitle, { textAlign: "center" }]}>{viewing.agencyName}</Text>
                <Text style={styles.info}>Owner : {viewing.ownerName} (@{viewing.ownerUsername})</Text>
                <Text style={styles.info}>Members : {viewing.totalMembers}</Text>
                <Text style={styles.info}>Stars : {viewing.totalStars} ⭐</Text>

                <Text style={styles.hostsTitle}>Hosts</Text>
                {hostsLoading ? (
                  <ActivityIndicator color="#FFD700" />
                ) : hosts.length === 0 ? (
                  <Text style={styles.info}>No hosts yet</Text>
                ) : (
                  <FlatList initialNumToRender={8} maxToRenderPerBatch={8} windowSize={7}
                    data={hosts}
                    keyExtractor={(h) => h.id}
                    renderItem={({ item }) => (
                      <View style={styles.hostRow}>
                        <Image source={{ uri: item.profileImg || PLACEHOLDER }} style={styles.hostImg} />
                        <Text style={styles.name}>{item.username}</Text>
                      </View>
                    )}
                  />
                )}
              </>
            )}

            <TouchableOpacity style={styles.cancelBtn} onPress={() => setViewing(null)}>
              <Text style={styles.btnText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#111", paddingTop: 50, paddingHorizontal: 15 },
  center: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#111" },
  denied: { color: "red", fontSize: 22, fontWeight: "bold" },
  title: { color: "#fff", fontSize: 28, fontWeight: "bold", marginBottom: 20 },
  search: { backgroundColor: "#222", color: "#fff", padding: 12, borderRadius: 10, marginBottom: 15 },
  createBtn: { backgroundColor: "#FFD700", padding: 14, borderRadius: 10, alignItems: "center", marginBottom: 15 },
  createText: { fontWeight: "bold", fontSize: 17, color: "#000" },
  wBtn: { backgroundColor: "#1d1d1d", borderColor: "#FFD700", borderWidth: 1, padding: 14, borderRadius: 10, alignItems: "center", marginBottom: 15 },
  wBtnText: { fontWeight: "bold", fontSize: 16, color: "#FFD700" },
  wRow: { backgroundColor: "#2b2b2b", padding: 12, borderRadius: 12, marginBottom: 10 },
  wBottom: { flexDirection: "row", justifyContent: "space-between", marginTop: 6 },
  wDate: { color: "#999" },
  empty: { color: "#888", textAlign: "center", marginTop: 40 },
  card: {
    backgroundColor: "#1d1d1d",
    padding: 15,
    borderRadius: 12,
    marginBottom: 12,
    flexDirection: "row",
    alignItems: "center",
  },
  logo: { width: 60, height: 60, borderRadius: 30, marginRight: 15, backgroundColor: "#333" },
  name: { color: "#fff", fontSize: 18, fontWeight: "bold" },
  info: { color: "#ccc", marginTop: 2 },
  actionBox: { justifyContent: "space-between", height: 150 },
  viewBtn: { backgroundColor: "#0099ff", paddingHorizontal: 15, paddingVertical: 8, borderRadius: 8 },
  editBtn: { backgroundColor: "#ff9800", paddingHorizontal: 15, paddingVertical: 8, borderRadius: 8, marginTop: 5 },
  blockBtn: { backgroundColor: "#ff4444", paddingHorizontal: 15, paddingVertical: 8, borderRadius: 8, marginTop: 5 },
  deleteBtn: { backgroundColor: "#990000", paddingHorizontal: 15, paddingVertical: 8, borderRadius: 8, marginTop: 5 },
  btnText: { color: "#fff", fontWeight: "bold" },
  modalBg: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "center", alignItems: "center" },
  popup: { width: "90%", backgroundColor: "#222", borderRadius: 20, padding: 20 },
  popupTitle: { fontSize: 22, fontWeight: "bold", color: "#fff", marginBottom: 15 },
  input: { backgroundColor: "#333", color: "#fff", padding: 12, borderRadius: 10, marginBottom: 10 },
  selectLogoBtn: { backgroundColor: "#bd2d81", padding: 14, borderRadius: 10, alignItems: "center", marginVertical: 10 },
  logoPreview: { width: 100, height: 100, borderRadius: 50, alignSelf: "center", marginVertical: 10, backgroundColor: "#333" },
  saveBtn: { backgroundColor: "#00aa55", padding: 14, borderRadius: 10, alignItems: "center", marginTop: 10 },
  cancelBtn: { backgroundColor: "#ff3333", padding: 14, borderRadius: 10, alignItems: "center", marginTop: 10 },
  hostsTitle: { color: "#FFD700", fontSize: 18, fontWeight: "bold", marginTop: 16, marginBottom: 8 },
  hostRow: { flexDirection: "row", alignItems: "center", marginBottom: 8 },
  hostImg: { width: 36, height: 36, borderRadius: 18, marginRight: 10, backgroundColor: "#333" },
});
