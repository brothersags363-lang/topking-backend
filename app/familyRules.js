import useBackStep from '../utils/useBackStep';
import React, { useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Alert, ActivityIndicator } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "../utils/safeRouter";
import { Ionicons } from "@expo/vector-icons";
import { doc, getDoc, getDocs, collection, query, where } from "@react-native-firebase/firestore";
import { auth, db } from "./firebaseConfig";
import { Y, REVIEW_HOURS, canCreateFamily } from "../utils/familyUtils";

const Section = ({ title, lines }) => (
  <View style={{ marginBottom: 22 }}>
    <Text style={s.h}>{title}</Text>
    {lines.map((l, i) => <Text key={i} style={s.p}>• {l}</Text>)}
  </View>
);

export default function FamilyRules() {
  const router = useRouter();
  useBackStep('/family');
  const insets = useSafeAreaInsets(); // navigation bar ke upar rakhne ke liye
  const [busy, setBusy] = useState(false);

  const start = async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) return Alert.alert("Login", "Please log in first");
    setBusy(true);
    try {
      const u = (await getDoc(doc(db, "users", uid))).data() || {};
      if (!canCreateFamily(u)) return Alert.alert("Not eligible", "Only Grey V creators can create a family. Get the Grey V tick first.");
      if (u.familyId) return Alert.alert("Already in a family", "Leave your current family to create a new one.");
      // ye check fail ho (jaise rules na ho) to bhi form khulne do; submit par dobara check hota hai
      let pending = false;
      try {
        const mine = await getDocs(query(collection(db, "families"), where("leaderId", "==", uid)));
        pending = mine.docs.some((d) => d.data().status === "pending");
      } catch (e) { console.log("family check:", e?.code || e?.message); }
      if (pending)
        return Alert.alert("Request pending", `Your family is under review (${REVIEW_HOURS} hours).`);
      router.push("/buildFamily");
    } catch (e) {
      Alert.alert("Error", (e?.code || e?.message || "Please try again") + "");
    } finally { setBusy(false); }
  };

  return (
    <SafeAreaView style={s.container} edges={["top", "left", "right"]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={{ padding: 6 }}>
          <Ionicons name="chevron-back" size={24} color="#fff" />
        </TouchableOpacity>
        <Text style={s.title}>Rules</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 120 + insets.bottom }}>
        <Section title="Why become a Family Guild Leader?" lines={["Exclusive privileges", "More rewards", "Build your own team"]} />
        <Section title="Who can create one?" lines={["Only Grey V creators (Grey V is given after 5 videos with 3000+ views)"]} />
        <Section title="How to create a family" lines={[
          "Fill in the family logo, name, slogan and contact (WhatsApp/email)",
          `The request goes to the admin — the review may take ${REVIEW_HOURS} hours`,
          "Once approved, the family appears in the ranking and people can join",
          "If rejected, you'll see the reason and can send a new request",
        ]} />
        <Section title="Ranking" lines={[
          "Family Points = Team stars received + Meetup points + Mission points",
          "Top 50 families ko tiered rewards milenge",
        ]} />
        <Section title="Dhyan rakho" lines={["Fake/copied names or wrong logos are not allowed", "A user can be in only one family"]} />
      </ScrollView>
      <View style={[s.footer, { paddingBottom: 14 + insets.bottom }]}>
        <TouchableOpacity style={s.cta} onPress={start} disabled={busy}>
          {busy ? <ActivityIndicator color="#000" /> : <Text style={s.ctaText}>Build your family now</Text>}
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0f0f0f" },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingVertical: 6 },
  title: { color: "#fff", fontSize: 18, fontWeight: "800", marginLeft: 6 },
  h: { color: Y, fontSize: 17, fontWeight: "800", marginBottom: 8 },
  p: { color: "#ccc", fontSize: 14, lineHeight: 22 },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, padding: 14, backgroundColor: "rgba(15,15,15,0.97)" },
  cta: { backgroundColor: Y, borderRadius: 14, paddingVertical: 14, alignItems: "center" },
  ctaText: { color: "#000", fontSize: 16, fontWeight: "800" },
});
