import { walletLevelOf } from '../utils/levelProgress';
import React, { useEffect, useState, useRef } from "react";


import {
View,
Text,
StyleSheet,
TouchableOpacity,
TextInput,
Alert,
ScrollView,
Modal,
FlatList,
ActivityIndicator,
BackHandler,
} from "react-native";
import Image from "../components/FastImage"; // MEMORY/CRASH FIX: expo-image (downsample + cache) instead of RN Image
import { scopedBackHandler } from "../utils/scopedBack";

import { useRouter } from "../utils/safeRouter";

import { auth, db } from "./firebaseConfig";
import { agencyFrameRecheck } from "../components/adminFrames";

import {
doc,
getDoc,
updateDoc,
collection,
query,
where,
getDocs,
increment,
serverTimestamp,
} from "@react-native-firebase/firestore";



import {
  Ionicons,
  MaterialCommunityIcons,
} from "@expo/vector-icons";
import UserTick from "../components/UserTick";
import { agencyMonthStars, monthlyActive } from "../utils/monthStars";
import { peekScreenCache, readScreenCache, writeScreenCache } from "../utils/screenCache";
import { callApi } from "../utils/api";

// Agency join ke 3 mahine baad hi chhod sakte hain (server bhi yahi check karta hai)
const LOCK_MONTHS = 3;
const addMonths = (ms, m) => { const d = new Date(ms); const day = d.getDate(); d.setMonth(d.getMonth() + m); if (d.getDate() < day) d.setDate(0); return d.getTime(); };
const fmtDate = (ms) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const tsMs = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : typeof t === "number" ? t : t && typeof t.seconds === "number" ? t.seconds * 1000 : 0);


export default function Agency(){

const router = useRouter();

// Phone ka back button: profile pe wapas jao.
// (Profile tab ka apna handler "/" pe bhejta hai, isliye yaha alag handler zaroori hai)
// NOTE: ye early return (if(!agency) return null) se pehle hona chahiye.
useEffect(() => {
  const sub = scopedBackHandler('/useragency', "hardwareBackPress", () => {
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/profile");
    return true;
  });
  return () => sub.remove();
}, [router]);

const [agency,setAgency]=useState(null);

const [hosts,setHosts]=useState([]);

const [loading, setLoading] = useState(true);
const [joinedAt, setJoinedAt] = useState(0); // agency join ka time (ms), 0 = pata nahi
const [leaving, setLeaving] = useState(false);

const [newAgencyName,setNewAgencyName]=useState("");
const [hostUsername,setHostUsername]=useState("");
const [hostVisible,setHostVisible]=useState(false);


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




const getVerifiedColor = (color) => {

  switch (color) {

    case "yellow":
      return "#FFD700";

    case "red":
      return "#ff1744";

    case "green":
      return "#00E676";

    case "purple":
      return "#B388FF";

    default:
      return "#2196F3";
  }

};




useEffect(()=>{

// INSTANT OPEN (slow net me bhi): pichli baar ki agency + hosts turant, fresh data aate hi badal jaata hai
const uid0 = auth.currentUser?.uid;
if (uid0) {
  const show = (c) => {
    if (!c || !c.agency) return;
    setAgency((a) => a || c.agency);
    setHosts((h) => (h.length ? h : Array.isArray(c.hosts) ? c.hosts : []));
    setLoading(false);
  };
  const p = peekScreenCache("useragency_" + uid0);
  if (p) show(p); else readScreenCache("useragency_" + uid0).then(show).catch(() => {});
}

loadAgency();

},[]);










const loadAgency = async () => {

  try {

// cache se pehle hi dikh raha ho to spinner wapas mat lao
setLoading((l) => (peekScreenCache("useragency_" + (auth.currentUser?.uid || "")) ? false : true));

    const uid = auth.currentUser.uid;

    // User document
    const userSnap = await getDoc(
      doc(db, "users", uid)
    );

    if (!userSnap.exists()) {
      return;
    }

    const userData = userSnap.data();
    setJoinedAt(tsMs(userData.agencyJoinedAt));

    // User kisi agency me join nahi hai
    if (!userData.agencyId) {
      return;
    }

    // Agency document
    const agencySnap = await getDoc(
      doc(db, "agencies", userData.agencyId)
    );

    if (!agencySnap.exists()) {
      return;
    }


setAgency({
  id: agencySnap.id,
  ...agencySnap.data(),
});
agencyOwnerRef.current = agencySnap.data().ownerUserId || "";

setLoading(false); // UI turant open hogi

loadHosts(userData.agencyId);

// Background me calculate hoga
calculateAgencyStars(userData.agencyId);


  } 
catch (e) {

  console.log(e);

  setLoading(false);

}


};



const agencyOwnerRef = useRef(""); // owner ko members ginti / list me nahi

const loadHosts = async (agencyId) => {

// FIX: sirf agencyHost == true wale aate the (kuch members ke paas flag nahi tha -> gayab).
// Ab jinka agencyId isi agency ka hai, owner chhod ke. Members ginti bhi wahi (asli).
const q = query(
collection(db,"users"),
where("agencyId","==",agencyId)
);

const snap0 = await getDocs(q);
const ownerUid = agencyOwnerRef.current;
const snap = { docs: snap0.docs.filter((d) => d.id !== ownerUid) };
setAgency((p) => (p ? { ...p, totalMembers: snap.docs.length } : p));





const arr = await Promise.all(

  snap.docs.map(async (docItem) => {

    const walletSnap = await getDoc(
      doc(db, "wallets", docItem.id)
    );


    return {
  id: docItem.id,
  ...docItem.data(),

  level: walletSnap.exists()
    ? walletLevelOf(walletSnap.data()) || 1
    : 1,

  verified: docItem.data().verified || false,

  verifiedColor:
    docItem.data().verifiedColor || "blue",
};

  })

);

setHosts(arr);
// agli baar turant khule (slow net)
setAgency((a) => {
  const u = auth.currentUser?.uid;
  if (a && u) writeScreenCache("useragency_" + u, { agency: a, hosts: arr.slice(0, 60) });
  return a;
});

};




const calculateAgencyStars = async (agencyId) => {

  try {

    // Server gift milte hi agency ke stars TURANT jodta hai (31 Dec tak totalStars, 1 Jan se mStars).
    // BUDGET + SPEED: pehle har host ke liye saare members ke wallets ek-ek karke padhte the
    // (100 host = 100 reads har baar page kholne par) aur number purana rehta tha. Ab sirf 1 read.
    const agSnap = await getDoc(doc(db, "agencies", agencyId));
    const totalStars = agencyMonthStars(agSnap.exists() ? agSnap.data() : null);
    setAgency(prev => ({ ...prev, totalStars }));

await calculateAgencyRanking(agencyId);

  } catch (e) {

    console.log(e);

  }

};



const calculateAgencyRanking = async (agencyId) => {

  try {

    const snap = await getDocs(
      collection(db, "agencies")
    );

    let agencies = [];

    snap.forEach((docItem) => {

      agencies.push({
        id: docItem.id,
        ...docItem.data(),
      });

    });

    // Stars ke hisab se sort
    agencies.sort((a, b) => {

      return agencyMonthStars(b) - agencyMonthStars(a);

    });

    // Apni agency ka index
    const rank =
      agencies.findIndex(
        item => item.id === agencyId
      ) + 1;

    setAgency(prev => ({
      ...prev,
      ranking: rank,
    }));

  } catch (e) {

    console.log(e);

  }

};


const updateAgencyName=async()=>{

if(newAgencyName===""){

Alert.alert("Enter Agency Name");

return;

}

await updateDoc(

doc(db,"agencies",agency.id),

{

agencyName:newAgencyName

}

);

setAgency({

...agency,

agencyName:newAgencyName

});

Alert.alert("Agency Updated");

};


if (!agency) {
  return null;
}


if (loading) {

  return (

    <View
      style={{
        flex: 1,
        backgroundColor: "#000",
        justifyContent: "center",
        alignItems: "center",
      }}
    >

      <ActivityIndicator
        size="large"
        color="#FFD700"
      />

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

    // Agar user pehle se kisi agency me hai
    if (userDoc.data().agencyId) {
      Alert.alert("This user is already in an agency");
      return;
    }

    // User update
    await updateDoc(userDoc.ref, {
      agencyId: agency.id,
      agencyName: agency.agencyName,
      agencyHost: true,
      agencyJoinedAt: serverTimestamp(), // 3 mahine baad hi agency chhod sakta hai
    });

    // Agency member +1
    await updateDoc(
      doc(db, "agencies", agency.id),
      {
        totalMembers: increment(1),
      }
    );

    // 10 host pure hue to agency owner ko agency frame turant
    agencyFrameRecheck(agency.id);

    // Screen refresh
    loadAgency();

loadHosts(agency.id);

    setHostUsername("");

    setHostVisible(false);

    Alert.alert("Success", "Host Added Successfully");

  } catch (error) {

    console.log(error);

    Alert.alert("Error", error.message);

  }

};



console.log("Agency Logo:", agency?.logo);


return(

<View style={{flex:1}}>

<ScrollView style={styles.container}>

<Image
source={{uri:agency.logo}}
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
⭐ {agency.totalStars || 0}
</Text>

<Text style={styles.statTitle}>
Stars
</Text>
</View>

</View>







{agency.ownerUserId !== auth.currentUser?.uid && (() => {
  const until = joinedAt ? addMonths(joinedAt, LOCK_MONTHS) : 0;
  const locked = until > Date.now();
  return (
    <View style={styles.leaveCard}>
      {joinedAt ? (
        <Text style={styles.leaveInfo}>
          Joined: {fmtDate(joinedAt)}{"\n"}
          {locked ? `🔒 You can leave this agency after ${fmtDate(until)}` : "✅ You can leave this agency now"}
        </Text>
      ) : (
        <Text style={styles.leaveInfo}>You can leave an agency {LOCK_MONTHS} months after joining.</Text>
      )}
      <TouchableOpacity
        style={[styles.leaveBtn, (locked || leaving) && { opacity: 0.5 }]}
        disabled={leaving}
        onPress={() => {
          if (locked) {
            Alert.alert("Agency locked", `You joined on ${fmtDate(joinedAt)}. You can leave after ${fmtDate(until)} (${LOCK_MONTHS} months).`);
            return;
          }
          Alert.alert("Leave agency?", `Do you want to leave ${agency.agencyName || "this agency"}?`, [
            { text: "Cancel", style: "cancel" },
            {
              text: "Leave",
              style: "destructive",
              onPress: async () => {
                setLeaving(true);
                try {
                  await callApi("/agency/leave", {});
                  const u = auth.currentUser?.uid;
                  if (u) writeScreenCache("useragency_" + u, null);
                  Alert.alert("Done", "You have left the agency.");
                  if (router.canGoBack()) router.back(); else router.replace("/(tabs)/profile");
                } catch (e) {
                  Alert.alert("Cannot leave", e?.message || "Try again");
                  // server ne asli join date bata di ho to wahi dikhao
                  callApi("/agency/leave-info", {}).then((r) => r?.joinedAt && setJoinedAt(r.joinedAt)).catch(() => {});
                }
                setLeaving(false);
              },
            },
          ]);
        }}
      >
        <Text style={styles.leaveBtnText}>{leaving ? "Please wait..." : locked ? "🔒 Leave Agency" : "Leave Agency"}</Text>
      </TouchableOpacity>
    </View>
  );
})()}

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

<FlatList initialNumToRender={8} maxToRenderPerBatch={8} windowSize={7}

data={hosts}

scrollEnabled={false}

keyExtractor={(item)=>item.id}

renderItem={({item})=>(



<View style={styles.hostCard}>

<Image
source={{
uri:
item.profileImg ||
"https://cdn-icons-png.flaticon.com/512/3135/3135715.png"
}}
style={styles.hostImage}
/>

<View
style={{
flex:1,
marginLeft:15,
justifyContent:"center",
}}
>

<View
  style={{
    flexDirection: "row",
    alignItems: "center",
  }}
>

  <Text style={styles.hostName}>
    {item.username}
  </Text>

  <UserTick uid={item.uid || item.userId || item.id} verified={!!item.verified} verifiedColor={item.verifiedColor} size={18} style={{ marginLeft: 5 }} />




<View
  style={{
    marginLeft:8,
    backgroundColor:getLevelTheme(item.level).bg,
    borderColor:getLevelTheme(item.level).border,
    borderWidth:1,
    borderRadius:18,
    paddingHorizontal:10,
    paddingVertical:4,
    flexDirection:"row",
    alignItems:"center",
  }}
>

  <MaterialCommunityIcons
    name="diamond-stone"
    size={13}
    color={getLevelTheme(item.level).icon}
  />

  <Text
    style={{
      color:getLevelTheme(item.level).text,
      fontWeight:"bold",
      marginLeft:4,
      fontSize:12,
    }}
  >
    LV {item.level}
  </Text>

</View>





</View>

</View>



</View>




)}

/>



</ScrollView>

{/* Edit Popup */}


{/* Add Host Popup */}


</View>

);


}

const styles=StyleSheet.create({
leaveCard:{ backgroundColor:"#151515", borderRadius:14, padding:14, marginTop:20, borderWidth:1, borderColor:"#2a2a2a" },
leaveInfo:{ color:"#ccc", fontSize:13, lineHeight:20 },
leaveBtn:{ marginTop:10, backgroundColor:"#ff3b30", borderRadius:10, paddingVertical:11, alignItems:"center" },
leaveBtnText:{ color:"#fff", fontWeight:"bold", fontSize:15 },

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


});