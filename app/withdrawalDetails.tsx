import { getIdToken as fbIdToken } from '@react-native-firebase/auth';
import useBackStep from '../utils/useBackStep';
import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  ScrollView,
} from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useRouter } from "../utils/safeRouter";
import { doc, getDoc } from "@react-native-firebase/firestore";

import { auth, db } from "./firebaseConfig";
import { fetchT } from '../utils/api';
import { fmtRs, fmtTk, wdRupees, wdTk } from '../utils/withdrawMoney';
// @ts-ignore (JS file)
import { AgencyPayoutModal } from '../components/agency/AgencyPayout';

const BACKEND = "https://topking-backend.onrender.com";

async function adminUpdateWithdrawal({ withdrawId, status }: { withdrawId: string; status: string }) {
  const token = await (auth.currentUser ? fbIdToken(auth.currentUser) : undefined);
  const res = await fetchT(`${BACKEND}/admin/withdrawal-status`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ withdrawId, status }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) throw new Error(json.error || "Try again");
  return json;
}

const statusColor = (s: string) =>
  s === "Success" ? "#00ff66" : s === "Failed" ? "#ff3b30" : "#FFD700";

function Row({ label, value }: { label: string; value: any }) {
  return (
    <>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </>
  );
}

export default function WithdrawalDetails() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  useBackStep('/profile');

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<any>(null);
  const [agencyOpen, setAgencyOpen] = useState(false); // Agency details (UPI / Bank) popup

  useEffect(() => {
    (async () => {
      try {
        const snap = await getDoc(doc(db, "withdrawals", id as string));
        if (snap.exists()) {
          const w: any = { id: snap.id, ...snap.data() };
          // purani withdrawals me bdName nahi hota -> agency se nikal lo
          if (!w.bdName && w.agencyId) {
            try {
              const ag = await getDoc(doc(db, "agencies", w.agencyId));
              if (ag.exists()) {
                const a: any = ag.data();
                w.bdName = a.bdUsername || "";
                if (!w.agencyName) w.agencyName = a.agencyName || "";
                if (!w.bdName && a.bdUserId) {
                  const bu = await getDoc(doc(db, "users", a.bdUserId));
                  if (bu.exists()) w.bdName = (bu.data() as any).username || (bu.data() as any).name || "";
                }
              }
            } catch (e) {}
          }
          setData(w);
        }
      } catch (e) {
        console.log(e);
      }
      setLoading(false);
    })();
  }, [id]);

  const update = (status: "Success" | "Failed") => {
    if (busy) return;

    Alert.alert(
      "Confirm",
      status === "Success"
        ? `Sent ${fmtRs(wdRupees(data))} to the ${data.method === "BANK" ? "bank account" : "UPI"}?\nTapping Success will deduct the user's ${data.giftStars} Gift Stars (${fmtTk(wdTk(data))}).`
        : "Mark the payment as Failed? The user's stars will not be deducted.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Yes",
          onPress: async () => {
            setBusy(true);
            try {
              const r: any = await adminUpdateWithdrawal({ withdrawId: data.id, status });
              Alert.alert(
                "Done",
                status === "Success"
                  ? `Withdrawal Success. ${r.starsDeducted} Gift Stars deducted from the user.`
                  : "Withdrawal Failed. The user's stars were not deducted."
              );
              router.back();
            } catch (e: any) {
              Alert.alert("Error", e?.message || "Try again");
              setBusy(false);
            }
          },
        },
      ]
    );
  };

  if (loading) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator size="large" color="#FFD700" />
      </View>
    );
  }

  if (!data) {
    return (
      <View style={styles.loader}>
        <Text style={{ color: "#fff" }}>Data Not Found</Text>
      </View>
    );
  }

  const status = data.status || "Pending";
  const pending = status === "Pending";

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 40 }}>
      <Text style={styles.title}>Withdrawal Details</Text>

      {data.flags?.length > 0 && (
        <View style={styles.flagBox}>
          {data.flags.includes("PAYOUT_SHARED_WITH_OTHER_USER") && (
            <Text style={styles.flagText}>
              ⚠️ Same payout account has been used by another user. Check before paying.
            </Text>
          )}
          {data.flags.includes("FEW_GIFTERS") && (
            <Text style={styles.flagText}>
              ⚠️ Stars came from very few different users (possible self-gifting). Check before paying.
            </Text>
          )}
        </View>
      )}

      <View style={styles.card}>
        <Row label="User Name" value={data.name || data.username} />
        {data.agencyId ? (
          <TouchableOpacity activeOpacity={0.8} onPress={() => setAgencyOpen(true)}>
            <Text style={styles.label}>Agency</Text>
            <View style={styles.agencyRow}>
              <Text style={[styles.value, { flex: 1 }]} numberOfLines={1}>{data.agencyName || "Agency"}</Text>
              <Text style={styles.agencyLink}>Agency details ›</Text>
            </View>
          </TouchableOpacity>
        ) : (
          <Row label="Agency" value="No Agency" />
        )}
        <Row label="BD" value={data.bdName || (data.agencyId ? "—" : "No BD")} />
        <Row label="Method" value={data.method === "BANK" ? "Bank Account" : "UPI"} />
        <Row label="Account Holder" value={data.accountName} />
        <Row label="Mobile" value={data.mobileNumber || data.mobile} />

        {data.method === "BANK" ? (
          <>
            <Row label="Account Number" value={data.payout?.accountNumber} />
            <Row label="IFSC" value={data.payout?.ifsc} />
          </>
        ) : (
          <Row label="UPI ID" value={data.payout?.upiId} />
        )}

        <Row label="Withdrawal TK" value={fmtTk(wdTk(data))} />
        <Row label="Amount to Pay (1 TK = ₹37)" value={fmtRs(wdRupees(data))} />
        <Row label="Gift Stars (deducted on Success)" value={`⭐ ${data.giftStars}`} />

        <Text style={styles.label}>Status</Text>
        <Text style={{ color: statusColor(status), fontSize: 18, fontWeight: "bold", marginTop: 5 }}>
          {status}
        </Text>
      </View>

      {pending && (
        <>
          <TouchableOpacity
            style={[styles.successBtn, busy && { opacity: 0.5 }]}
            disabled={busy}
            onPress={() => update("Success")}
          >
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>Payment Success</Text>}
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.failedBtn, busy && { opacity: 0.5 }]}
            disabled={busy}
            onPress={() => update("Failed")}
          >
            <Text style={styles.btnText}>Payment Failed</Text>
          </TouchableOpacity>
        </>
      )}

      {!!data.agencyId && (
        <AgencyPayoutModal visible={agencyOpen} agencyId={data.agencyId} canEdit onClose={() => setAgencyOpen(false)} />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#000", padding: 20 },
  loader: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#000" },
  title: { fontSize: 28, fontWeight: "bold", color: "#FFD700", textAlign: "center", marginBottom: 25 },

  flagBox: {
    backgroundColor: "#2a1c00",
    borderColor: "#ff9500",
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginBottom: 15,
  },
  flagText: { color: "#ff9500", fontSize: 14 },

  card: {
    backgroundColor: "#111",
    borderRadius: 15,
    padding: 20,
    marginBottom: 30,
    borderWidth: 1,
    borderColor: "#222",
  },
  label: { color: "#777", fontSize: 14, marginTop: 15 },
  value: { color: "#fff", fontSize: 20, fontWeight: "bold", marginTop: 5 },
  agencyRow: { flexDirection: "row", alignItems: "center" },
  agencyLink: {
    color: "#000",
    backgroundColor: "#FFD700",
    fontWeight: "bold",
    fontSize: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    marginLeft: 8,
    marginTop: 5,
    overflow: "hidden",
  },

  successBtn: { backgroundColor: "#00aa44", padding: 18, borderRadius: 15, marginBottom: 15 },
  failedBtn: { backgroundColor: "#ff3b30", padding: 18, borderRadius: 15 },
  btnText: { color: "#fff", fontSize: 18, fontWeight: "bold", textAlign: "center" },
});
