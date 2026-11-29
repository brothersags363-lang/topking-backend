import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import Image from "./FastImage"; // SPEED: cached image
import { useRouter } from "../utils/safeRouter";
import { Ionicons } from "@expo/vector-icons";
import { doc, onSnapshot } from "@react-native-firebase/firestore";
import { db } from "../app/firebaseConfig";

const Y = "#FFE500";

// Profile par "Family: <naam>" chip. Tap karo to family page khulta hai.
// data = users doc (agar pehle se hai to extra read nahi hota), warna userId se khud padhta hai.
export default function FamilyChip({ userId, data }) {
  const router = useRouter();
  const [own, setOwn] = useState(null);
  const [fam, setFam] = useState(null);

  useEffect(() => {
    if (data || !userId) return;
    return onSnapshot(doc(db, "users", userId), (s) => setOwn(s.data() || {}), () => {});
  }, [userId, data]);

  const u = data || own;
  const familyId = u && u.familyId;

  // Leader ne logo / naam badla to users doc me purana reh jata hai (har member ka doc alag) -> asli family doc live padho
  useEffect(() => {
    if (!familyId) { setFam(null); return; }
    return onSnapshot(doc(db, "families", familyId), (s) => setFam(s.exists() ? s.data() : null), () => {});
  }, [familyId]);

  if (!u || !u.familyId) return null;
  const logo = (fam && fam.logo) || u.familyLogo;
  const famName = (fam && fam.name) || u.familyName;

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      style={s.chip}
      onPress={() => router.push({ pathname: "/familyDetail", params: { id: u.familyId } })}
    >
      {!!logo && <Image source={{ uri: logo }} style={s.logo} />}
      <View style={{ flexShrink: 1 }}>
        <Text style={s.label}>
          Family{u.familyRole === "leader" ? " · Leader" : ""}
        </Text>
        <Text style={s.name} numberOfLines={1}>{famName}</Text>
      </View>
      <Ionicons name="chevron-forward" size={14} color={Y} />
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  chip: {
    flexDirection: "row", alignItems: "center", alignSelf: "flex-start",
    backgroundColor: "rgba(255,229,0,0.08)", borderWidth: 1, borderColor: "rgba(255,229,0,0.45)",
    borderRadius: 12, paddingHorizontal: 8, paddingVertical: 5, marginTop: 8, maxWidth: "90%",
  },
  logo: { width: 26, height: 26, borderRadius: 7, marginRight: 8, backgroundColor: "#222" },
  label: { color: "#aaa", fontSize: 10, fontWeight: "600" },
  name: { color: Y, fontSize: 13, fontWeight: "800" },
});
