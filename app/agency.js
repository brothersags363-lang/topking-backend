import { walletLevelOf } from '../utils/levelProgress';
import React, { useCallback, useEffect, useState, memo, useRef } from "react";


import {
View,
Text,
StyleSheet,
TouchableOpacity,
TextInput,
Alert,
ScrollView,
Modal,
ActivityIndicator,
 BackHandler,
} from "react-native";
import Image from "../components/FastImage"; // MEMORY/CRASH FIX: expo-image (downsample + cache) instead of RN Image
import { scopedBackHandler } from "../utils/scopedBack";

import { auth, db } from "./firebaseConfig";

import { useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "../utils/safeRouter";
import useIsAdmin from "./useIsAdmin";
import useIsOfficial from "./useIsOfficial";
import { callApi } from "../utils/api";
import { AgencyPayoutModal } from "../components/agency/AgencyPayout";
import { fmtRs, fmtTk, tkToRupees } from "../utils/withdrawMoney";
import { agencyFrameRecheck, refreshAdminFrameMap } from "../components/adminFrames";

import {
doc,
getDoc,
updateDoc,
collection,
query,
where,
getDocs,
increment,
setDoc,
serverTimestamp,
deleteField,
getCountFromServer,
} from "@react-native-firebase/firestore";
import { peekScreenCache, readScreenCache, writeScreenCache } from "../utils/screenCache";

import * as ImagePicker from "expo-image-picker";
import { launchImageLibraryAsync } from '../utils/pickMedia'; // purane Android par Play services me na atke
import { uploadImage } from "../utils/uploadImage";

import {
  Ionicons,
  MaterialCommunityIcons,
} from "@expo/vector-icons";
import UserTick from "../components/UserTick";
import { agencyMonthStars, monthlyActive } from "../utils/monthStars";


// PERF FIX: getLevelTheme koi component state use nahi karta, isliye ise
// component ke bahar nikaal diya -> ab ye har render par dobara nahi banta.
const getLevelTheme = (level) => {

  if(level>=50){
    return{
      bg:"#7B1FFF",
      border:"#FFD700",
      text:"#fff",
      icon:"#FFD700"
    };
  }

  if(level>=40){
    return{
      bg:"#00BFFF",
      border:"#9EF8FF",
      text:"#fff",
      icon:"#fff"
    };
  }

  if(level>=30){
    return{
      bg:"#FF0066",
      border:"#FFB6C1",
      text:"#fff",
      icon:"#fff"
    };
  }

  if(level>=20){
    return{
      bg:"#FFC107",
      border:"#FFE082",
      text:"#000",
      icon:"#fff"
    };
  }

  if(level>=10){
    return{
      bg:"#BDBDBD",
      border:"#fff",
      text:"#fff",
      icon:"#fff"
    };
  }

  return{
    bg:"#222",
    border:"#555",
    text:"#FFD700",
    icon:"#00E5FF"
  };

};

// PERF FIX: pehle ye pura card FlatList ke renderItem ke andar inline
// define tha (naya function har render par), aur FlatList khud ek
// scrollEnabled=false list the andar ek ScrollView ke - jo React Native me
// "VirtualizedList nested inside ScrollView" warning aur extra overhead
// deta hai. Ab simple memoized row hai jo sirf apne item/level change hone
// par re-render hoti hai.
const HostRow = memo(function HostRow({ item, onRemove }) {
  const theme = getLevelTheme(item.level);

  return (
    <View style={styles.hostCard}>
      <Image
        source={{
          uri:
            item.profileImg ||
            "https://cdn-icons-png.flaticon.com/512/3135/3135715.png",
        }}
        style={styles.hostImage}
      />

      <View style={{ flex: 1, marginLeft: 15, justifyContent: "center" }}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Text style={styles.hostName}>{item.username}</Text>

          <UserTick uid={item.uid || item.userId || item.id} verified={!!item.verified} verifiedColor={item.verifiedColor} size={18} style={{ marginLeft: 5 }} />

          <View
            style={{
              marginLeft: 8,
              backgroundColor: theme.bg,
              borderColor: theme.border,
              borderWidth: 1,
              borderRadius: 18,
              paddingHorizontal: 10,
              paddingVertical: 4,
              flexDirection: "row",
              alignItems: "center",
            }}
          >
            <MaterialCommunityIcons
              name="diamond-stone"
              size={13}
              color={theme.icon}
            />

            <Text
              style={{
                marginLeft: 4,
                fontWeight: "bold",
                fontSize: 12,
                color: theme.text,
              }}
            >
              LV {item.level}
            </Text>
          </View>
        </View>
      </View>

      <TouchableOpacity style={styles.removeBtn} onPress={() => onRemove(item)}>
        <Text style={styles.removeText}>Remove</Text>
      </TouchableOpacity>
    </View>
  );
});

// Join request ki ek row: user ka naam + Accept / Reject
const JoinRequestRow = memo(function JoinRequestRow({ item, busy, onAccept, onReject }) {
  return (
    <View style={styles.requestCard}>
      <Image
        source={{
          uri:
            item.profileImg ||
            "https://cdn-icons-png.flaticon.com/512/3135/3135715.png",
        }}
        style={styles.hostImage}
      />

      <Text numberOfLines={1} style={styles.requestName}>
        {item.username || "User"}
      </Text>

      {busy ? (
        <ActivityIndicator size="small" color="#FFD700" />
      ) : (
        <>
          <TouchableOpacity style={styles.acceptBtn} onPress={onAccept}>
            <Ionicons name="checkmark" size={18} color="#000" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.rejectBtn} onPress={onReject}>
            <Ionicons name="close" size={18} color="#fff" />
          </TouchableOpacity>
        </>
      )}
    </View>
  );
});

// =====================================================
// HOST WITHDRAWALS (sirf agency owner / admin): "mere host ne withdraw kiya"
// Server se aata hai (/agency/host-withdrawals) — sirf naam, TK, status, time.
// UPI / bank details owner ko kabhi nahi dikhti.
// =====================================================
const WD_COLORS = { Pending: "#FFB020", Success: "#16C784", Failed: "#FF5A6A" };
const wdWhen = (ms) => {
  if (!ms) return "";
  const d = Math.floor((Date.now() - ms) / 60000);
  if (d < 1) return "just now";
  if (d < 60) return `${d} min ago`;
  if (d < 1440) return `${Math.floor(d / 60)} h ago`;
  const dt = new Date(ms);
  return `${dt.getDate()}/${dt.getMonth() + 1}/${dt.getFullYear()}`;
};
const HostWithdrawalsModal = memo(function HostWithdrawalsModal({ visible, agencyId, onClose, onSeen }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!visible || !agencyId) return;
    let alive = true;
    setErr("");
    callApi("/agency/host-withdrawals", { agencyId, markSeen: true })
      .then((r) => { if (alive) { setRows(Array.isArray(r && r.rows) ? r.rows : []); onSeen && onSeen(); } })
      .catch((e) => { if (alive) { setErr((e && e.message) || "Could not load"); setRows((p) => p || []); } });
    return () => { alive = false; };
  }, [visible, agencyId]);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" }}>
        <View style={{ backgroundColor: "#141414", borderTopLeftRadius: 18, borderTopRightRadius: 18, maxHeight: "75%", paddingBottom: 20 }}>
          <View style={{ flexDirection: "row", alignItems: "center", padding: 16 }}>
            <Ionicons name="cash-outline" size={20} color="#FFD700" />
            <Text style={{ color: "#fff", fontSize: 17, fontWeight: "800", marginLeft: 8, flex: 1 }}>Host Withdrawals</Text>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close" size={24} color="#aaa" />
            </TouchableOpacity>
          </View>
          {rows === null ? (
            <ActivityIndicator color="#FFD700" style={{ marginVertical: 30 }} />
          ) : rows.length === 0 ? (
            <Text style={{ color: "#888", textAlign: "center", marginVertical: 30 }}>{err || "No withdrawals by your hosts yet"}</Text>
          ) : (
            <ScrollView contentContainerStyle={{ paddingHorizontal: 16 }}>
              {rows.map((r) => (
                <View key={r.id} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#2a2a2a" }}>
                  <Image
                    source={{ uri: r.img || "https://cdn-icons-png.flaticon.com/512/3135/3135715.png" }}
                    style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: "#222" }}
                  />
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={{ color: "#fff", fontWeight: "700" }} numberOfLines={1}>@{r.name || "host"}</Text>
                    <Text style={{ color: "#888", fontSize: 12, marginTop: 2 }}>{wdWhen(r.at)}</Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={{ color: "#FFD700", fontWeight: "800" }}>{fmtTk(r.tk)}</Text>
                    <Text style={{ color: "#00e676", fontSize: 12, fontWeight: "700", marginTop: 1 }}>{fmtRs(tkToRupees(r.tk))}</Text>
                    <Text style={{ color: WD_COLORS[r.status] || "#aaa", fontSize: 12, fontWeight: "700", marginTop: 2 }}>{r.status}</Text>
                  </View>
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
});

export default function Agency(){
// Mobile ke neeche wale (navigation) bar ke upar tak content - "Show more" bar ke neeche na chhupe
const insets = useSafeAreaInsets();

  const router = useRouter();
  // ADMIN: admin kisi bhi agency ke andar ja sakta hai (agencyPanel -> View -> agencyId param)
  const { agencyId: paramAgencyId } = useLocalSearchParams();
  const isAdmin = useIsAdmin(); // null = checking
  const isOfficial = useIsOfficial(); // null = checking
  // Admin ya Official dono kisi bhi agency ko view / host hata sakte hain
  const isStaff = isAdmin === true || isOfficial === true;
  const staffChecking = isAdmin === null || isOfficial === null;

  // =========================
  // MOBILE HARDWARE BACK
  // =========================

  useEffect(() => {

    const backAction = () => {

      router.back();

      return true;

    };


    const subscription =
      scopedBackHandler('/agency', 
        "hardwareBackPress",
        backAction
      );


    return () => {
      subscription.remove();
    };

  }, [router]);


  const [agency,setAgency]=useState(null);

// BUG FIX: pehle koi loading state nahi tha, isliye jab tak Firestore se
// agency load ho rahi thi, screen turant "No Agency Found" dikha deti thi
// (galat/flash message), phir data aane par sahi UI dikhti thi. Ab loading
// khatam hone tak spinner dikhega.
const [loadingAgency, setLoadingAgency] = useState(true);

const [hostUsername,setHostUsername]=useState("");

const [newAgencyName,setNewAgencyName]=useState("");

const [editVisible,setEditVisible]=useState(false);

const [hostVisible,setHostVisible]=useState(false);

const [newLogo,setNewLogo]=useState("");

const [hosts,setHosts]=useState([]);
// SPEED: 147 hosts ek saath render = hang. Pehle 30, "Show more" se aur.
const [hostLimit,setHostLimit]=useState(30);
const hostsPromiseRef=useRef(null);
const agencyOwnerRef=useRef(""); // owner ko members list / ginti me nahi

// JOIN REQUESTS (user -> agency)
const [requests,setRequests]=useState([]);
const [requestsVisible,setRequestsVisible]=useState(false);
const [wdVisible,setWdVisible]=useState(false); // Host Withdrawals list
const [payoutVisible,setPayoutVisible]=useState(false); // UPI / Bank popup
const [requestsLoading,setRequestsLoading]=useState(false);
const [busyRequestId,setBusyRequestId]=useState(null);



// INSTANT OPEN: pichli baar ki agency + hosts turant (owner mode), fresh data aate hi badal jaata hai
useEffect(()=>{
if (paramAgencyId) return;
const uid = auth.currentUser?.uid;
if (!uid) return;
const key = "agency_mine_" + uid;
const show = (c) => {
  if (!c || !c.agency) return;
  setAgency((a) => a || c.agency);
  setHosts((h) => (h.length ? h : Array.isArray(c.hosts) ? c.hosts : []));
  setLoadingAgency(false);
};
const p = peekScreenCache(key);
if (p) show(p); else readScreenCache(key).then(show).catch(() => {});
},[paramAgencyId]);

useEffect(()=>{

// admin check complete hone tak wait karo
if (staffChecking) return;

loadAgency();

},[isStaff, staffChecking, paramAgencyId]);






const pickLogo=async()=>{

const result=await launchImageLibraryAsync({

mediaTypes:["images"],

allowsEditing:true,

aspect:[1,1],

quality:0.5,

});

if(!result.canceled){

setNewLogo(result.assets[0].uri);

}

};



const loadAgency=async()=>{

try {

let data;

if (isStaff && paramAgencyId) {

// ADMIN MODE: agencyId se seedha koi bhi agency kholo
const agencySnap = await getDoc(doc(db,"agencies",String(paramAgencyId)));

if(!agencySnap.exists()){
return;
}

data = agencySnap;

} else {

const uid=auth.currentUser.uid;

const q=query(
collection(db,"agencies"),
where("ownerUserId","==",uid)
);

const snap=await getDocs(q);

if(snap.empty){
// ab owner nahi (admin ne owner badla) -> purani cache wali agency hatao
setAgency(null);
setHosts([]);
writeScreenCache("agency_mine_" + uid, null);
return;

}

data=snap.docs[0];

}

const agencyData = data.data();

setAgency({
  id: data.id,
  ...agencyData,
  logo: agencyData.logo || agencyData.agencyLogo || "",
});

agencyOwnerRef.current = agencyData.ownerUserId || "";
setLoadingAgency(false); // header turant, hosts peeche se aate hain
const hostsP = loadHosts(data.id);

calculateAgencyStars(data.id, agencyData, hostsP);

// admin view me requests nahi dikhti (sirf owner accept kar sakta hai)
if (!(isStaff && paramAgencyId)) {
  loadRequests(data.id);
}

} catch (e) {

  console.log("LOAD AGENCY ERROR =", e);

} finally {

  setLoadingAgency(false);

}

};



const loadHosts = (agencyId) => {
  const p = (async () => {
    // FIX "147 add kiye par 116 dikhe": jinka agencyId isi agency ka hai (owner chhod ke)
    const snap0 = await getDocs(query(collection(db,"users"), where("agencyId","==",agencyId)));
    const ownerUid = agencyOwnerRef.current;
    // Members counter bhi asli ginti se sahi (server par)
    callApi("/agency/sync-members", { agencyId })
      .then((r) => {
        if (r && typeof r.members === "number") setAgency((p) => (p ? { ...p, totalMembers: r.members } : p));
      })
      .catch(() => {});

    // SPEED: wallets EK hi baar parallel (pehle hosts + stars dono alag-alag 2 baar padhte the)
    const walletSnaps = await Promise.all(
      snap0.docs.map((d) => getDoc(doc(db, "wallets", d.id)).catch(() => null))
    );
    const walletMap = {};
    walletSnaps.forEach((w, i) => {
      walletMap[snap0.docs[i].id] = w && w.exists() ? w.data() : null;
    });

    const arr = [];
    snap0.docs.forEach((docItem) => {
      if (docItem.id === ownerUid) return;
      const docData = docItem.data();
      const w = walletMap[docItem.id];
      arr.push({
        id: docItem.id,
        username: docData.username || "",
        profileImg: docData.profileImg || "",
        verified: !!docData.verified,
        verifiedColor: docData.verifiedColor || "white",
        level: walletLevelOf(w) || 1,
      });
    });
    setHosts(arr);
    if (!paramAgencyId && auth.currentUser?.uid) {
      setAgency((a) => {
        if (a) writeScreenCache("agency_mine_" + auth.currentUser.uid, { agency: a, hosts: arr.slice(0, 60) });
        return a;
      });
    }
    return { docs: snap0.docs, walletMap };
  })();
  hostsPromiseRef.current = p;
  p.catch((e) => console.log("LOAD HOSTS ERROR =", e));
  return p;
};


const calculateAgencyStars = async (agencyId, agencyData, hostsP) => {

  try {

    // 1 JAN 2027 SE (naya): agency ke is mahine ke stars server gift ke waqt jodta hai (agencies/{id}.mStars).
    // Withdraw / convert se KABHI nahi ghat-te, har mahine 0 se. Phone kuch nahi likhta.
    if (monthlyActive()) {
      const agSnap = await getDoc(doc(db, "agencies", agencyId));
      const mStars = agencyMonthStars(agSnap.exists() ? agSnap.data() : agencyData);
      setAgency((prev) => (prev ? { ...prev, mStars, starsMonth: agSnap.exists() ? agSnap.data().starsMonth : prev.starsMonth } : prev));
      calculateAgencyRanking(mStars);
      return;
    }

    // ---- 1 Jan se pehle: purana tareeka (bilkul pehle jaisa) ----
    // SPEED: hosts wala hi data (users + wallets) dobara nahi padhte
    const hd = await (hostsP || loadHosts(agencyId));

    let totalStars = 0;

    for (const d of hd.docs) {
      const w = hd.walletMap[d.id];
      if (w) totalStars += w.receivedStars || 0;
    }


await updateDoc(
  doc(db, "agencies", agencyId),
  {
    totalStars,
    monthlyStars: totalStars,
  }
);


const now = new Date();

const month =
`${now.getFullYear()}-${now.getMonth()+1}`;

if (totalStars >= 300000) {

  const notifyRef = doc(
    db,
    "agencyNotifications",
    agencyId + "_" + month
  );

  const notifySnap =
    await getDoc(notifyRef);

  if (!notifySnap.exists()) {

    await setDoc(
      notifyRef,
      {
        agencyId,
        agencyName: agencyData?.agencyName || "",
        ownerUserId: agencyData?.ownerUserId || "",
        stars: totalStars,
        month,
        status: "pending",
        createdAt:
          serverTimestamp(),
      }
    );

  }

}


    // FIX: screen "monthlyStars" dikhata hai -> dono badlo (pehle purana number agli baar tak dikhta tha)
    setAgency(prev => (prev ? {
      ...prev,
      totalStars,
      monthlyStars: totalStars,
    } : prev));

calculateAgencyRanking(totalStars);

  } catch (e) {

    console.log(e);

  }

};




// SPEED: pehle SAARI agencies download karke rank nikalte the (aur purane state ki wajah se rank 0 aata tha).
// Ab sirf ginti: "kitni agencies ke stars mujhse zyada" + 1  => 1 read.
const calculateAgencyRanking = async (myStars) => {
  try {
    const field = monthlyActive() ? "mStars" : "totalStars";
    const c = await getCountFromServer(
      query(collection(db, "agencies"), where(field, ">", Number(myStars) || 0))
    );
    const ranking = (c.data().count || 0) + 1;
    setAgency((prev) => (prev ? { ...prev, ranking } : prev));
  } catch (e) {
    console.log("RANK ERROR", e);
  }
};



const saveAgencyChanges = async () => {
  try {
    const name = newAgencyName.trim();

    if (!name) {
      Alert.alert("Agency Name", "Please enter your agency name.");
      return;
    }

    if (!agency?.id) {
      Alert.alert("Error", "Agency not found.");
      return;
    }

    let logoUrl = agency.logo || agency.agencyLogo || "";

    if (newLogo) {
      try {
        logoUrl = await uploadImage(newLogo, "agency");
      } catch (err) {
        console.log("AGENCY LOGO UPLOAD ERROR =", err);
        Alert.alert("Upload Failed", err?.message || "Could not upload the agency photo.");
        return;
      }
    }

    await updateDoc(doc(db, "agencies", agency.id), {
      agencyName: name,
      logo: logoUrl,
      agencyLogo: logoUrl,
    });

    setAgency((prev) => ({
      ...prev,
      agencyName: name,
      logo: logoUrl,
      agencyLogo: logoUrl,
    }));

    setNewAgencyName("");
    setNewLogo("");
    setEditVisible(false);

    Alert.alert("Success", "Agency details successfully updated.");
  } catch (e) {
    console.log("AGENCY SAVE ERROR =", e);
    Alert.alert("Error", e?.message || "Could not update the agency.");
  }
};

const openEditAgency = () => {
  setNewAgencyName(agency?.agencyName || "");
  setNewLogo("");
  setEditVisible(true);
};

const loadRequests = async (agencyId) => {

  try {

    setRequestsLoading(true);

    const res = await callApi("/agency/join-requests", { agencyId });

    if (res && res.success === false) {
      throw new Error(res.error || "Could not load requests");
    }

    setRequests((res && res.requests) || []);

  } catch (e) {

    console.log("LOAD JOIN REQUESTS ERROR =", e);

  } finally {

    setRequestsLoading(false);

  }

};

const respondRequest = async (request, accept) => {

  if (busyRequestId) return;

  try {

    setBusyRequestId(request.id);

    const res = await callApi("/agency/respond-join-request", {
      requestId: request.id,
      accept,
    });

    if (res && res.success === false) {
      throw new Error(res.error || "Could not process the request");
    }

    setRequests((prev) => prev.filter((r) => r.id !== request.id));

    if (accept) {
      setAgency((prev) => ({
        ...prev,
        totalMembers: (prev?.totalMembers || 0) + 1,
      }));
      loadHosts(agency.id);
      refreshAdminFrameMap(true); // server ne ginti kar li -> agency frame turant dikhe
      Alert.alert("Joined", `${request.username} has joined your agency.`);
    }

  } catch (e) {

    Alert.alert("Error", e?.message || "Something went wrong");
    // list refresh: ho sakta hai request pehle hi handle ho chuki ho
    loadRequests(agency.id);

  } finally {

    setBusyRequestId(null);

  }

};

const removeHost = useCallback(async (host) => {

  try {

    if (!isStaff && agency.ownerUserId !== auth.currentUser?.uid) {
      Alert.alert("Access Denied");
      return;
    }

    // ADMIN: server route se hatao (kisi bhi agency ka user)
    if (isStaff) {
      await callApi("/admin/remove-agency-host", {
        agencyId: agency.id,
        userId: host.id,
      });
      loadAgency(); // hosts bhi isi me reload
      Alert.alert("Host Removed");
      return;
    }

    await updateDoc(
      doc(db,"users",host.id),
      {
        agencyId:"",
        agencyName:"",
        agencyHost:false,
        agencyJoinedAt:deleteField(),
      }
    );

    await updateDoc(
      doc(db,"agencies",agency.id),
      {
        totalMembers:increment(-1),
      }
    );

    // host kam hua -> 10 se niche ho to agency frame hat jaye
    agencyFrameRecheck(agency.id);

    loadAgency(); // hosts bhi isi me reload

    Alert.alert("Host Removed");

  } catch(e){

    Alert.alert("Error",e.message);

  }

}, [agency, isStaff]);




if(!agency){

return(

<View style={styles.center}>

{loadingAgency ? (
  <ActivityIndicator size="large" color="#FFD700" />
) : (
  <Text style={styles.text}>
  No Agency Found
  </Text>
)}

</View>

);

}




const addHost = async () => {

  try {

    if (hostUsername.trim() === "") {
      Alert.alert("Enter Host Username");
      return;
    }

    // Username se user dhundo
    const userQuery = query(
      collection(db, "users"),
      where("username", "==", hostUsername.trim())
    );

    const userSnap = await getDocs(userQuery);

    if (userSnap.empty) {
      Alert.alert("User Not Found");
      return;
    }

    const userDoc = userSnap.docs[0];
const requestQuery = query(
  collection(db, "agencyHostRequests"),
  where("agencyId", "==", agency.id),
  where("ownerUserId", "==", agency.ownerUserId),
  where("userId", "==", userDoc.id),
  where("status", "==", "pending")
);

const requestSnap = await getDocs(requestQuery);

if (!requestSnap.empty) {
  Alert.alert("Request already sent.");
  return;
}


    // Agar user pehle se kisi agency me hai
    if (userDoc.data().agencyId) {
      Alert.alert("This user is already in an agency");
      return;
    }

    // User update
   
await setDoc(
  doc(collection(db, "agencyHostRequests")),
  {
    agencyId: agency.id,

    agencyName: agency?.agencyName || "",

    agencyLogo: agency.logo || "",

    ownerUserId: agency.ownerUserId,

    ownerName: agency.ownerName || "",

    userId: userDoc.id,

    username: userDoc.data().username,

    profileImg: userDoc.data().profileImg || "",

    status: "pending",

    createdAt: serverTimestamp(),
  }
);



Alert.alert(
  "Success",
  "Host Request Sent Successfully"
);

setHostUsername("");
setHostVisible(false);

return;



  } catch (error) {

    console.log(error);

    Alert.alert("Error", error.message);

  }

};






return(

<View style={{flex:1}}>

<ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: (insets.bottom || 0) + 40 }}>

<Image
source={{
  uri:
    agency.logo ||
    agency.agencyLogo ||
    "https://cdn-icons-png.flaticon.com/512/3135/3135715.png",
}}
style={styles.logo}
/>

<Text style={styles.name}>
{agency.agencyName}
</Text>

<View style={styles.statsRow}>

<View style={styles.statBox}>
<Text style={styles.statNumber}>
#{agency.ranking || 0}
</Text>

<Text style={styles.statTitle}>
Ranking
</Text>
</View>

<View style={styles.statBox}>
<Text style={styles.statNumber}>
{agency.totalMembers || 0}
</Text>

<Text style={styles.statTitle}>
Members
</Text>
</View>

<View style={styles.statBox}>
<Text style={styles.statNumber}>
⭐ {agencyMonthStars(agency, "monthlyStars")}
</Text>

<Text style={styles.statTitle}>
Stars
</Text>
</View>

</View>

<View style={styles.buttonRow}>

<TouchableOpacity
style={styles.actionBtn}
onPress={openEditAgency}
>
<Text style={styles.btnText}>
Edit Agency
</Text>
</TouchableOpacity>

<TouchableOpacity
style={styles.actionBtn}
onPress={()=>setHostVisible(true)}
>
<Text style={styles.btnText}>
Add Host
</Text>
</TouchableOpacity>

</View>

{!(isStaff && paramAgencyId) && (
<TouchableOpacity
style={styles.requestsBtn}
onPress={()=>{ setRequestsVisible(true); loadRequests(agency.id); }}
activeOpacity={0.85}
>
<Ionicons name="person-add-outline" size={18} color="#FFD700" />
<Text style={styles.requestsBtnText}>Join Requests</Text>
{requests.length > 0 && (
  <View style={styles.requestsBadge}>
    <Text style={styles.requestsBadgeText}>{requests.length}</Text>
  </View>
)}
</TouchableOpacity>
)}

{/* HOST WITHDRAWALS: host ne withdraw kiya -> owner ko yahan dikhe (badge = naye) */}
<TouchableOpacity
style={styles.requestsBtn}
onPress={()=>setWdVisible(true)}
activeOpacity={0.85}
>
<Ionicons name="cash-outline" size={18} color="#FFD700" />
<Text style={styles.requestsBtnText}>Host Withdrawals</Text>
{Number(agency.hostWdUnread || 0) > 0 && (
  <View style={styles.requestsBadge}>
    <Text style={styles.requestsBadgeText}>{agency.hostWdUnread}</Text>
  </View>
)}
</TouchableOpacity>

{/* AGENCY KA UPI / BANK: owner khud add / edit kare (sirf owner + admin ko dikhta hai) */}
<TouchableOpacity
style={styles.requestsBtn}
onPress={()=>setPayoutVisible(true)}
activeOpacity={0.85}
>
<Ionicons name="card-outline" size={18} color="#FFD700" />
<Text style={styles.requestsBtnText}>UPI / Bank Details</Text>
</TouchableOpacity>

<Text
style={{
color:"#FFD700",
fontSize:20,
fontWeight:"bold",
marginTop:30,
marginBottom:15,
}}
>

Agency Hosts

</Text>

{hosts.length === 0 ? (
  <Text style={{ color: "#888", fontSize: 13, marginTop: 4 }}>
    No hosts yet. Add a new host with "Add Host".
  </Text>
) : (
  // PERF FIX: pehle yahan FlatList (scrollEnabled=false) tha, jo bahar
  // wali ScrollView ke andar nested VirtualizedList banata hai - React
  // Native isse warning deta hai aur ye extra overhead / scroll jerks
  // create karta hai. Yahan scrollEnabled false hone se FlatList ka
  // virtualization fayda vaise bhi mil nahi raha tha, isliye ab simple
  // .map() + memoized HostRow use ho raha hai.
  <>
  {hosts.slice(0, hostLimit).map((item) => (
    <HostRow key={item.id} item={item} onRemove={removeHost} />
  ))}
  {hosts.length > hostLimit && (
    <TouchableOpacity
      style={styles.requestsBtn}
      activeOpacity={0.85}
      onPress={() => setHostLimit((n) => n + 30)}
    >
      <Text style={styles.requestsBtnText}>Show more ({hosts.length - hostLimit})</Text>
    </TouchableOpacity>
  )}
  </>
)}





</ScrollView>

<AgencyPayoutModal
visible={payoutVisible}
agencyId={agency?.id}
canEdit
onClose={()=>setPayoutVisible(false)}
/>

<HostWithdrawalsModal
visible={wdVisible}
agencyId={agency?.id}
onClose={()=>setWdVisible(false)}
onSeen={()=>setAgency((p)=>(p ? { ...p, hostWdUnread: 0 } : p))}
/>

{/* Join Requests Popup */}

<Modal
visible={requestsVisible}
transparent={true}
animationType="fade"
onRequestClose={() => setRequestsVisible(false)}
>

<View style={styles.modalBg}>

<View style={styles.popup}>

<Text style={styles.popupTitle}>Join Requests</Text>

{requestsLoading && requests.length === 0 ? (
  <ActivityIndicator size="small" color="#FFD700" style={{ marginVertical: 20 }} />
) : requests.length === 0 ? (
  <Text style={styles.noRequestsText}>No pending requests.</Text>
) : (
  <ScrollView style={{ marginTop: 10 }}>
    {requests.map((r) => (
      <JoinRequestRow
        key={r.id}
        item={r}
        busy={busyRequestId === r.id}
        onAccept={() => respondRequest(r, true)}
        onReject={() => respondRequest(r, false)}
      />
    ))}
  </ScrollView>
)}

<TouchableOpacity
  style={styles.closeBtn}
  onPress={() => setRequestsVisible(false)}
  activeOpacity={0.8}
>
  <Text style={styles.closeBtnText}>Close</Text>
</TouchableOpacity>

</View>

</View>

</Modal>

{/* Edit Popup */}

<Modal
visible={editVisible}
transparent={true}
animationType="fade"
onRequestClose={() => setEditVisible(false)}
>

<View style={styles.modalBg}>

<View style={styles.popup}>

<View style={styles.editHeader}>
  <View style={styles.editIconCircle}>
    <Ionicons name="business-outline" size={22} color="#FFD700" />
  </View>
  <View style={{ flex: 1 }}>
    <Text style={styles.popupTitle}>Edit Agency</Text>
    <Text style={styles.popupSubTitle}>Change name or photo</Text>
  </View>
</View>

<Text style={styles.fieldLabel}>Agency Name</Text>

<TextInput
  placeholder="Enter Agency Name"
  placeholderTextColor="#777"
  value={newAgencyName}
  onChangeText={setNewAgencyName}
  style={styles.input}
/>

<Text style={styles.fieldLabel}>Agency Photo</Text>

<TouchableOpacity
  style={styles.photoPicker}
  onPress={pickLogo}
  activeOpacity={0.85}
>
  <Image
    source={{
      uri:
        newLogo ||
        agency.logo ||
        agency.agencyLogo ||
        "https://cdn-icons-png.flaticon.com/512/3135/3135715.png",
    }}
    style={styles.editLogoPreview}
  />

  <View style={styles.photoPickerTextBox}>
    <Text style={styles.photoPickerTitle}>
      {newLogo ? "New photo selected" : "Change Agency Photo"}
    </Text>
    <Text style={styles.photoPickerHint}>
      Tap here to select a photo
    </Text>
  </View>

  <Ionicons name="chevron-forward" size={20} color="#aaa" />
</TouchableOpacity>

<View style={styles.saveHint}>
  <Ionicons name="cloud-upload-outline" size={18} color="#FFD700" />
  <Text style={styles.saveHintText}>
    Tap Save Changes to save the photo. It will stay after refresh or reopening the app.
  </Text>
</View>

<TouchableOpacity
  style={styles.saveChangesBtn}
  onPress={saveAgencyChanges}
  activeOpacity={0.85}
>
  <Ionicons name="checkmark-circle" size={20} color="#000" />
  <Text style={styles.saveChangesText}>Save Changes</Text>
</TouchableOpacity>

<TouchableOpacity
  style={styles.closeBtn}
  onPress={() => setEditVisible(false)}
  activeOpacity={0.8}
>
  <Text style={styles.closeBtnText}>Cancel</Text>
</TouchableOpacity>

</View>

</View>

</Modal>

{/* Add Host Popup */}

<Modal
visible={hostVisible}
transparent={true}
animationType="fade"
onRequestClose={() => setHostVisible(false)}
>

<View style={styles.modalBg}>

<View style={styles.popup}>

<Text style={styles.popupTitle}>
Add Host
</Text>

<TextInput
placeholder="Host Username"
value={hostUsername}
onChangeText={setHostUsername}
style={styles.input}
/>

<TouchableOpacity
style={styles.btn}
onPress={addHost}
>
<Text style={styles.btnText}>
Add Host
</Text>
</TouchableOpacity>

<TouchableOpacity
style={styles.btn}
onPress={() => setHostVisible(false)}
>
<Text style={styles.btnText}>
Close
</Text>
</TouchableOpacity>

</View>

</View>

</Modal>

</View>

);


}

const styles=StyleSheet.create({

container:{
flex:1,
backgroundColor:"#111",
padding:20,
},


center:{
flex:1,
justifyContent:"center",
alignItems:"center",
backgroundColor:"#111"
},

text:{
color:"#fff",
fontSize:22
},

logo:{
width:120,
height:120,
borderRadius:60,
alignSelf:"center",
marginBottom:20
},

name:{
color:"#fff",
fontSize:26,
fontWeight:"bold",
textAlign:"center"
},

info:{
color:"#ccc",
marginTop:10,
fontSize:17
},

input:{
backgroundColor:"#222",
color:"#fff",
padding:15,
borderRadius:12,
marginTop:25
},

btn:{
backgroundColor:"#FFD700",
padding:15,
borderRadius:12,
marginTop:15
},

btnText:{
color:"#000",
fontWeight:"bold",
textAlign:"center"
},

statsRow:{
flexDirection:"row",
justifyContent:"space-between",
marginTop:25,
marginBottom:25,
},

statBox:{
flex:1,
alignItems:"center",
backgroundColor:"#1b1b1b",
paddingVertical:5,
borderRadius:4,
marginHorizontal:1,
},

statNumber:{
fontSize:15,
fontWeight:"bold",
color:"#FFD700",
},

statTitle:{
marginTop:0,
fontSize:14,
color:"#fff",
},

buttonRow:{
flexDirection:"row",
justifyContent:"space-between",
marginTop:25,
},

actionBtn:{
flex:1,
backgroundColor:"#FFD700",
padding:14,
borderRadius:10,
marginHorizontal:5,
},



popupTitle:{
fontSize:20,
fontWeight:"bold",
color:"#FFD700",
textAlign:"center",
marginBottom:10,
},

modalBg:{
flex:1,
backgroundColor:"rgba(0,0,0,0.7)",
justifyContent:"center",
alignItems:"center",
},

popup:{
width:"90%",
backgroundColor:"#1b1b1b",
padding:25,
borderRadius:20,
maxHeight:"85%",
},

editHeader:{
  flexDirection:"row",
  alignItems:"center",
  marginBottom:18,
},
editIconCircle:{
  width:44,
  height:44,
  borderRadius:22,
  backgroundColor:"#2a2400",
  borderWidth:1,
  borderColor:"#665500",
  alignItems:"center",
  justifyContent:"center",
  marginRight:12,
},
popupSubTitle:{
  color:"#aaa",
  fontSize:12,
  marginTop:3,
},
fieldLabel:{
  color:"#fff",
  fontSize:13,
  fontWeight:"700",
  marginTop:8,
  marginBottom:7,
},
photoPicker:{
  flexDirection:"row",
  alignItems:"center",
  backgroundColor:"#222",
  borderWidth:1,
  borderColor:"#333",
  borderRadius:14,
  padding:10,
  marginTop:2,
},
editLogoPreview:{
  width:58,
  height:58,
  borderRadius:29,
  backgroundColor:"#111",
},
photoPickerTextBox:{
  flex:1,
  marginLeft:12,
  marginRight:8,
},
photoPickerTitle:{
  color:"#fff",
  fontSize:14,
  fontWeight:"700",
},
photoPickerHint:{
  color:"#888",
  fontSize:11,
  marginTop:4,
  lineHeight:15,
},
saveHint:{
  flexDirection:"row",
  alignItems:"flex-start",
  backgroundColor:"#201e10",
  borderRadius:10,
  padding:10,
  marginTop:14,
},
saveHintText:{
  flex:1,
  color:"#c9c9c9",
  fontSize:11,
  lineHeight:16,
  marginLeft:8,
},
saveChangesBtn:{
  flexDirection:"row",
  alignItems:"center",
  justifyContent:"center",
  backgroundColor:"#FFD700",
  paddingVertical:13,
  borderRadius:12,
  marginTop:15,
},
saveChangesText:{
  color:"#000",
  fontWeight:"800",
  fontSize:15,
  marginLeft:7,
},
closeBtn:{
  alignItems:"center",
  justifyContent:"center",
  paddingVertical:11,
  marginTop:6,
},
closeBtnText:{
  color:"#aaa",
  fontSize:14,
  fontWeight:"600",
},
hostCard:{

flexDirection:"row",

alignItems:"center",

backgroundColor:"#222",

padding:10,

marginBottom:8,

borderRadius:10,

},

hostImage:{

width:40,

height:40,

borderRadius:20,

},

hostName:{

color:"#fff",

fontSize:18,

fontWeight:"bold",

},

removeBtn:{
backgroundColor:"#ff3b30",
paddingHorizontal:15,
paddingVertical:8,
borderRadius:8,
},

removeText:{
color:"#fff",
fontWeight:"bold",
fontSize:15,
},

requestsBtn:{
flexDirection:"row",
alignItems:"center",
justifyContent:"center",
backgroundColor:"#1b1b1b",
borderWidth:1,
borderColor:"#665500",
borderRadius:10,
paddingVertical:13,
marginTop:15,
marginHorizontal:5,
},
requestsBtnText:{
color:"#FFD700",
fontWeight:"bold",
fontSize:15,
marginLeft:8,
},
requestsBadge:{
minWidth:20,
height:20,
borderRadius:10,
backgroundColor:"#ff3b30",
alignItems:"center",
justifyContent:"center",
paddingHorizontal:5,
marginLeft:8,
},
requestsBadgeText:{
color:"#fff",
fontSize:11,
fontWeight:"bold",
},
noRequestsText:{
color:"#999",
textAlign:"center",
marginVertical:22,
fontSize:13,
},
requestCard:{
flexDirection:"row",
alignItems:"center",
backgroundColor:"#222",
padding:10,
borderRadius:10,
marginBottom:8,
},
requestName:{
flex:1,
color:"#fff",
fontSize:16,
fontWeight:"bold",
marginLeft:12,
},
acceptBtn:{
width:36,
height:36,
borderRadius:18,
backgroundColor:"#FFD700",
alignItems:"center",
justifyContent:"center",
marginLeft:8,
},
rejectBtn:{
width:36,
height:36,
borderRadius:18,
backgroundColor:"#ff3b30",
alignItems:"center",
justifyContent:"center",
marginLeft:8,
},


});