import React, { useEffect, useState } from "react";

import {
View,
Text,
FlatList,
TouchableOpacity,
StyleSheet,
TextInput,
ActivityIndicator,
Modal,
BackHandler,
Alert,
ScrollView,
} from "react-native";
import Image from "../components/FastImage"; // MEMORY/CRASH FIX: expo-image (downsample + cache) instead of RN Image
import { scopedBackHandler } from "../utils/scopedBack";

import { useRouter } from "../utils/safeRouter";

import {
collection,
onSnapshot,
query,
orderBy,
doc,
getDoc,
addDoc,
updateDoc,
deleteDoc,
serverTimestamp,
 where,
 getDocs,
} from "@react-native-firebase/firestore";

import { getAuth } from "@react-native-firebase/auth";

import { db, auth } from "./firebaseConfig";

import { callApi } from "../utils/api";
import { AgencyPayoutModal, EMPTY_PAYOUT, PayoutForm, checkPayout, saveAgencyPayout } from "../components/agency/AgencyPayout";

import { Ionicons } from "@expo/vector-icons";

import * as ImagePicker from "expo-image-picker";
import { launchImageLibraryAsync } from '../utils/pickMedia'; // purane Android par Play services me na atke
import { uploadImage } from "../utils/uploadImage";

import useIsAdmin from "./useIsAdmin";

import useIsOfficial from "./useIsOfficial";


export default function AgencyPanel(){

const router = useRouter();

// auth: firebaseConfig se (initializeApp ke baad bana hua). Top par getAuth() "No Firebase App" crash deta tha.

const [loading,setLoading]=useState(true);

const isAdmin = useIsAdmin();

const isOfficial = useIsOfficial();

const allowed = isAdmin === true || isOfficial === true;

const checking = isAdmin === null || isOfficial === null;

const [agencies,setAgencies]=useState([]);

const [search,setSearch]=useState("");


const [showCreate,setShowCreate]=useState(false);

const [editingAgency,setEditingAgency]=useState(null);

const [agencyName,setAgencyName]=useState("");

const [ownerName,setOwnerName]=useState("");

const [ownerUsername, setOwnerUsername] = useState("");

const [logo,setLogo]=useState("");
const [payout, setPayout] = useState(EMPTY_PAYOUT); // UPI / Bank (optional, naye agency par)
const [payoutFor, setPayoutFor] = useState(null); // agency id -> UPI/Bank popup

// ---- ADMIN: agency ka owner badlo ----
const [newOwner, setNewOwner] = useState("");
const [keepOldOwner, setKeepOldOwner] = useState(true);
const [changingOwner, setChangingOwner] = useState(false);

const changeOwner = () => {
  const u = newOwner.trim().replace(/^@+/, "");
  if (!editingAgency || !u) { Alert.alert("Change owner", "Enter the new owner's username"); return; }
  Alert.alert(
    "Change agency owner?",
    `${editingAgency.agencyName || "This agency"} will move to @${u}. Hosts, stars and ranking stay the same.\n\nOld owner: ${keepOldOwner ? "stays in the agency as a host" : "is removed from the agency"}.`,
    [
      { text: "Cancel", style: "cancel" },
      {
        text: "Change",
        style: "destructive",
        onPress: async () => {
          setChangingOwner(true);
          try {
            const r = await callApi("/admin/agency/change-owner", { agencyId: editingAgency.id, newUsername: u, keepOldAsHost: keepOldOwner });
            setOwnerName(r.ownerName || ownerName);
            setEditingAgency((a) => (a ? { ...a, ownerUserId: r.ownerUserId, ownerName: r.ownerName, ownerUsername: r.ownerUsername } : a));
            setNewOwner("");
            Alert.alert("Owner changed ✅", `The agency now opens on @${r.ownerUsername}'s ID.`);
          } catch (e) {
            Alert.alert("Error", e.message || "Could not change the owner");
          }
          setChangingOwner(false);
        },
      },
    ]
  );
};

const pickLogo = async () => {

const result = await launchImageLibraryAsync({

mediaTypes: ["images"],

allowsEditing: true,

aspect: [1,1],

quality: 0.8,

});

if (!result.canceled) {

setLogo(result.assets[0].uri);

}

};







useEffect(() => {

const backAction = () => {

if (showCreate) {

setShowCreate(false);

return true;

}

return false;

};

const backHandler = scopedBackHandler('/agencyPanel', 
"hardwareBackPress",
backAction
);

return () => backHandler.remove();

}, [showCreate]);




useEffect(()=>{

const q=query(
collection(db,"agencies"),
orderBy("agencyName")
);

const unsubscribe=onSnapshot(q,(snapshot)=>{

let arr=[];

snapshot.forEach((docItem)=>{

arr.push({

id:docItem.id,

...docItem.data()

});

});

setAgencies(arr);

setLoading(false);

});

return()=>unsubscribe();

},[]);

const filteredAgency=agencies.filter(item=>

(item.agencyName || "")
.toLowerCase()
.includes(search.toLowerCase())

);

if(!allowed){

return(

<View style={styles.center}>

<Text style={styles.denied}>
{checking ? "Checking..." : "Access Denied"}
</Text>

</View>

);

}

if(loading){

return(

<View style={styles.center}>

<ActivityIndicator
size="large"
color="#FFD700"
/>

</View>

);

}

return(

<View style={styles.container}>

<Text style={styles.title}>
Agency Panel
</Text>

<TextInput

placeholder="Search Agency"

placeholderTextColor="#777"

value={search}

onChangeText={setSearch}

style={styles.search}

/>


<TouchableOpacity
style={styles.createBtn}
onPress={()=>{
setEditingAgency(null);

setAgencyName("");

setOwnerName("");

setOwnerUsername("");

setLogo("");

setPayout(EMPTY_PAYOUT);

setShowCreate(true);
}}

>

<Text style={styles.createText}>
+ Create Agency
</Text>

</TouchableOpacity>


<Modal
  visible={showCreate}
  animationType="fade"
  transparent={true}
  onRequestClose={() => setShowCreate(false)}
>
  <View style={styles.modalBackground}>

    <View style={[styles.popup, { maxHeight: "90%" }]}>
      <ScrollView keyboardShouldPersistTaps="handled">

      <Text style={styles.popupTitle}>
        {editingAgency ? "Edit Agency" : "Create Agency"}
      </Text>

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

      {!editingAgency && (
        <TextInput
          placeholder="Owner Username"
          placeholderTextColor="#999"
          value={ownerUsername}
          onChangeText={setOwnerUsername}
          style={styles.input}
        />
      )}

      {editingAgency && isAdmin === true && (
        <View style={styles.ownerBox}>
          <Text style={styles.ownerTitle}>Change owner</Text>
          <Text style={styles.ownerSub}>
            Current owner: {editingAgency.ownerName || "-"}{editingAgency.ownerUsername ? ` (@${editingAgency.ownerUsername})` : ""}
          </Text>
          <TextInput
            placeholder="New owner username"
            placeholderTextColor="#999"
            value={newOwner}
            onChangeText={setNewOwner}
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.input}
          />
          <TouchableOpacity style={styles.ownerRow} onPress={() => setKeepOldOwner((v) => !v)} activeOpacity={0.8}>
            <Ionicons name={keepOldOwner ? "checkbox" : "square-outline"} size={20} color="#FFD700" />
            <Text style={styles.ownerRowTxt}>Keep old owner in the agency as a host</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.ownerBtn, changingOwner && { opacity: 0.6 }]} onPress={changeOwner} disabled={changingOwner}>
            <Text style={styles.btnText}>{changingOwner ? "Changing..." : "Change owner"}</Text>
          </TouchableOpacity>
        </View>
      )}

      <TouchableOpacity
        style={styles.selectLogoBtn}
        onPress={pickLogo}
      >
        <Text style={styles.btnText}>
          Select Logo
        </Text>
      </TouchableOpacity>

      {logo !== "" && (
        <Image
          source={{ uri: logo }}
          style={styles.logoPreview}
        />
      )}

      {!editingAgency && <PayoutForm value={payout} onChange={setPayout} optional />}
      {!!editingAgency && (
        <TouchableOpacity style={[styles.saveBtn, { backgroundColor: "#2563eb" }]} onPress={() => setPayoutFor(editingAgency.id)}>
          <Text style={styles.btnText}>💳 UPI / Bank details</Text>
        </TouchableOpacity>
      )}

      <TouchableOpacity
        style={styles.saveBtn}
        onPress={async () => {

          try {

            let cleanPayout = null;
            if (!editingAgency) {
              try { cleanPayout = checkPayout(payout); } catch (pe) { alert(pe.message); return; }
            }

            let logoUrl = logo;
            if (logoUrl && !/^https?:\/\//i.test(logoUrl)) {
              logoUrl = await uploadImage(logoUrl, "agency");
            }

            if (editingAgency) {

              await updateDoc(
                doc(db, "agencies", editingAgency.id),
                {
                  agencyName,
                  ownerName,
                  logo: logoUrl,
                  agencyLogo: logoUrl,
                }
              );

              alert("Agency Updated");

            } else {

              const q = query(
                collection(db, "users"),
                where(
 "username",
 "==",
 ownerUsername.trim()
)
              );

              const snap = await getDocs(q);

              if (snap.empty) {
                alert("Owner Username Not Found");
                return;
              }

              const ownerUserId = snap.docs[0].id;

              const agencyRef = await addDoc(
                collection(db, "agencies"),
                {
                  agencyName,
                  ownerName,
                  ownerUsername,
                  ownerUserId,
                  logo: logoUrl,
                  agencyLogo: logoUrl,
                  totalMembers: 0,
                  totalStars: 0,
                  status: "active",
                  createdAt: serverTimestamp(),
                }
              );

            await updateDoc(
  doc(db, "users", ownerUserId),
  {
    agencyId: agencyRef.id,
    agencyName,
    isAgencyOwner: true,
    agencyApproved: true,
  }
);

              if (cleanPayout) {
                try { await saveAgencyPayout(agencyRef.id, cleanPayout); }
                catch (pe) { alert("Agency created, but UPI / Bank not saved: " + (pe.message || "") + "\nAdd it again from Edit."); }
              }

              alert("Agency Created");
            }

            setAgencyName("");
            setOwnerName("");
            setOwnerUsername("");
            setLogo("");
            setPayout(EMPTY_PAYOUT);
            setEditingAgency(null);
            setShowCreate(false);

          } catch (e) {

            console.log(e);
            alert(e.message);

          }

        }}
      >
        <Text style={styles.btnText}>
          {editingAgency ? "Update Agency" : "Save Agency"}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.cancelBtn}
        onPress={() => {
          setShowCreate(false);
          setEditingAgency(null);
        }}
      >
        <Text style={styles.btnText}>
          Close
        </Text>
      </TouchableOpacity>

      </ScrollView>
    </View>

  </View>
</Modal>

<AgencyPayoutModal visible={!!payoutFor} agencyId={payoutFor} canEdit onClose={() => setPayoutFor(null)} />



<FlatList initialNumToRender={8} maxToRenderPerBatch={8} windowSize={7}

data={filteredAgency}

keyExtractor={(item)=>item.id}

renderItem={({item})=>(

<View style={styles.card}>

<Image

source={{

uri:item.logo ||

"https://cdn-icons-png.flaticon.com/512/3135/3135715.png"

}}

style={styles.logo}

/>

<View style={{flex:1}}>

<Text style={styles.name}>
{item.agencyName}
</Text>

<Text style={styles.info}>
Owner : {item.ownerName}
</Text>

{!!item.bdUsername && (
<Text style={styles.info}>
BD : {item.bdUsername}
</Text>
)}

<Text style={styles.info}>
Members : {item.totalMembers || 0}
</Text>

<Text style={styles.info}>
Stars : {item.totalStars || 0} ⭐
</Text>

<Text
style={{
color:
item.status==="blocked"
?"red"
:"#00ff66",
marginTop:4
}}
>

{item.status==="blocked"
?"🔴 Blocked"
:"🟢 Active"}

</Text>

</View>


<View style={styles.actionBox}>

<TouchableOpacity
style={styles.viewBtn}
onPress={()=>{
router.push({
pathname:"/agency",
params:{
agencyId:item.id
}
});
}}
>

<Text style={styles.btnText}>
View
</Text>

</TouchableOpacity>

<TouchableOpacity
style={styles.editBtn}


onPress={()=>{

setEditingAgency(item);

setAgencyName(item.agencyName);

setOwnerName(item.ownerName);

setOwnerUsername(item.ownerUsername);

setLogo(item.logo);

setShowCreate(true);

}}


>

<Text style={styles.btnText}>
Edit
</Text>

</TouchableOpacity>

<TouchableOpacity
style={styles.blockBtn}
onPress={async()=>{

await updateDoc(
doc(db,"agencies",item.id),
{
status:
item.status==="blocked"
?
"active"
:
"blocked"
}
);

}}
>

<Text style={styles.btnText}>
{item.status==="blocked" ? "Unblock" : "Block"}
</Text>

</TouchableOpacity>

<TouchableOpacity
style={styles.deleteBtn}
onPress={()=>{

Alert.alert(
"Delete the agency?",
`${item.agencyName || "Agency"} will be deleted. Owner access and all hosts will be removed from the agency. This cannot be undone.`,
[
{ text:"Cancel", style:"cancel" },
{
text:"Delete",
style:"destructive",
onPress: async()=>{
try{
await callApi("/admin/delete-agency",{ agencyId:item.id });
Alert.alert("Agency Deleted");
}catch(e){
Alert.alert("Error", e.message || "Could not delete");
}
}
}
]
);

}}
>

<Text style={styles.btnText}>
Delete
</Text>

</TouchableOpacity>

</View>


</View>

)}

/>

</View>

);

}

const styles=StyleSheet.create({
  ownerBox: { backgroundColor: "#1a1a22", borderRadius: 12, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: "#333" },
  ownerTitle: { color: "#FFD700", fontSize: 15, fontWeight: "800" },
  ownerSub: { color: "#aaa", fontSize: 12, marginTop: 2, marginBottom: 8 },
  ownerRow: { flexDirection: "row", alignItems: "center", marginBottom: 10 },
  ownerRowTxt: { color: "#ddd", fontSize: 13, marginLeft: 8, flex: 1 },
  ownerBtn: { backgroundColor: "#7C3AED", borderRadius: 10, paddingVertical: 11, alignItems: "center" },

container:{
flex:1,
backgroundColor:"#111",
paddingTop:50,
paddingHorizontal:15,
},

center:{
flex:1,
justifyContent:"center",
alignItems:"center",
backgroundColor:"#111",
},

denied:{
color:"red",
fontSize:22,
fontWeight:"bold",
},

title:{
color:"#fff",
fontSize:28,
fontWeight:"bold",
marginBottom:20,
},

search:{
backgroundColor:"#222",
color:"#fff",
padding:12,
borderRadius:10,
marginBottom:15,
},

createBtn:{
backgroundColor:"#FFD700",
padding:14,
borderRadius:10,
alignItems:"center",
marginBottom:15,
},

createText:{
fontWeight:"bold",
fontSize:17,
color:"#000",
},

card:{
backgroundColor:"#1d1d1d",
padding:15,
borderRadius:12,
marginBottom:12,
flexDirection:"row",
alignItems:"center",
},

logo:{
width:60,
height:60,
borderRadius:30,
marginRight:15,
},

name:{
color:"#fff",
fontSize:18,
fontWeight:"bold",
},

info:{
color:"#ccc",
marginTop:2,
},

viewBtn:{
backgroundColor:"#0099ff",
paddingHorizontal:15,
paddingVertical:8,
borderRadius:8,
},

btnText:{
color:"#fff",
fontWeight:"bold",
},

popupTitle:{
fontSize:22,
fontWeight:"bold",
color:"#fff",
marginBottom:15,
},

input:{
backgroundColor:"#333",
color:"#fff",
padding:12,
borderRadius:10,
marginBottom:10,
},

saveBtn:{
backgroundColor:"#00aa55",
padding:14,
borderRadius:10,
alignItems:"center",
marginTop:10,
},

cancelBtn:{
backgroundColor:"#ff3333",
padding:14,
borderRadius:10,
alignItems:"center",
marginTop:10,
},

actionBox:{
justifyContent:"space-between",
height:150,
},

editBtn:{
backgroundColor:"#ff9800",
paddingHorizontal:15,
paddingVertical:8,
borderRadius:8,
marginTop:5,
},

blockBtn:{
backgroundColor:"#ff4444",
paddingHorizontal:15,
paddingVertical:8,
borderRadius:8,
marginTop:5,
},

deleteBtn:{
backgroundColor:"#990000",
paddingHorizontal:15,
paddingVertical:8,
borderRadius:8,
marginTop:5,
},

logoPreview:{

width:100,

height:100,

borderRadius:50,

alignSelf:"center",

marginTop:15,

marginBottom:10,

},

selectLogoBtn:{
backgroundColor:"#bd2d81",
padding:14,
borderRadius:10,
alignItems:"center",
marginTop:10,
marginBottom:10,
},



modalBackground:{
flex:1,
backgroundColor:"rgba(0,0,0,0.6)",
justifyContent:"center",
alignItems:"center",
},

popup:{
width:"90%",
backgroundColor:"#222",
borderRadius:20,
padding:20,
}


});