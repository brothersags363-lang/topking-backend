import { notifyLiveStarted } from "../utils/pushNotify";
import { callApi } from '../utils/api';
import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  
  TextInput,
  Alert,
  StatusBar,
  ScrollView,
  Dimensions,
  Platform,
  ActivityIndicator,
  BackHandler,
  Modal
} from 'react-native';
import Image from '../components/FastImage'; // MEMORY/CRASH FIX: expo-image (downsample + cache) instead of RN Image
import SafeAreaView from '../components/SafeView';
import { scopedBackHandler } from '../utils/scopedBack';
import * as ImagePicker from 'expo-image-picker';
import { launchImageLibraryAsync } from '../utils/pickMedia'; // purane Android par Play services me na atke
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from '../utils/safeRouter';
import { useLiveBanGuard } from '../utils/liveBan';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

let db = null;
let auth = null;
let storage = null;
try {
  const firebaseModule = require('./firebaseConfig');
  db = firebaseModule.db;
  auth = firebaseModule.auth; 
  storage = firebaseModule.storage;
} catch (e) {
  console.log("Firebase architecture fallback inside LiveStart.");
}

import { doc, setDoc, getDoc, collection, getDocs, writeBatch } from '@react-native-firebase/firestore';
import { ref, putFile, getDownloadURL } from '@react-native-firebase/storage';
import { uploadCoverToR2 } from '../utils/api';

const { width } = Dimensions.get('window');
// Video (camera) live start screen ka route. Agar file ka naam alag ho to sirf yahan badlo.
const VIDEO_LIVE_ROUTE = '/livevideostart';
const DEFAULT_AVATAR = 'https://cdn.topkingapp.com/static/default-avatar.png';

// Fixed room notice (TopKing rules). Hosts cannot edit or replace it.
const ROOM_NOTICE =
  "Welcome to TopKing! Please keep this room safe and respectful. As per TopKing app rules, abusive language, bad talk or any inappropriate behavior is strictly prohibited. Anyone who breaks these rules will have their live shut down.";

// Room layouts. 'chat' = purana audio chat room (8 seats).
// 'multiguest' = screenshot jaisa grid room: host + 8 guests, sab baith ke baat kar sakte hain.
const ROOM_LAYOUTS = [
  {
    key: 'chat',
    title: 'Chat Room',
    desc: 'Normal audio room with seats',
    icon: 'chatbubbles-outline',
    seats: 8,
  },
  {
    key: 'multiguest',
    title: 'Multi-Guest Room',
    desc: 'Grid room: host + 8 guests, everyone can sit and talk',
    icon: 'grid-outline',
    seats: 9,
  },
];

export default function LiveStart() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  useLiveBanGuard(true);

  const [roomPhoto, setRoomPhoto] = useState(null); // (ab use nahi: cover = profile DP)
  // COVER = APNI PROFILE DP (badal nahi sakte). Turant login wali photo, phir users record wali asli DP.
  const [myDp, setMyDp] = useState(() => auth?.currentUser?.photoURL || '');
  const [roomTitle, setRoomTitle] = useState('');
  const [roomDescription, setRoomDescription] = useState('');
  const [isUploading, setIsUploading] = useState(false); 
const [loadingButton, setLoadingButton] = useState(null);
  const [isPrivate, setIsPrivate] = useState(false);
  const [roomLayout, setRoomLayout] = useState('chat');
  const [showTypeModal, setShowTypeModal] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const startingRef = useRef(false);   // double-tap guard (state async hota hai)
  // FAMILY ROOM (Tiki jaisa): meri family ho to "Family Room" chun sakte hain
  const [myFamily, setMyFamily] = useState(null); // { id, name, logo }
  const [familyMode, setFamilyMode] = useState(false);
  useEffect(() => {
    const uid = auth?.currentUser?.uid;
    if (!db || !uid) return;
    getDoc(doc(db, 'users', uid))
      .then((sn) => {
        const u = sn.exists() ? sn.data() || {} : {};
        const dp = u.profileImg || u.photoURL || '';
        if (dp) setMyDp(dp);
        if (u.familyId) setMyFamily({ id: u.familyId, name: u.familyName || '', logo: u.familyLogo || '' });
      })
      .catch(() => {});
  }, []);

  // FIXED & ADDED: MOBILE HARDWARE BACK BUTTON LOGIC WITH MODERN CRASH PROTECTION
  useEffect(() => {
    const handleBackButton = () => {
      try {
        if (router.canGoBack()) {
          router.back(); // Jis screen se open kiya tha, wahi wapas pahuchega
        } else {
          router.replace('/'); // Safe fallback to root home screen
        }
      } catch (error) {
        console.log("Navigation Back Error: ", error);
        router.replace('/'); 
      }
      return true; // Smartphone default close action filter
    };

    const backHandlerSubscription = scopedBackHandler('/LiveStart', 
      'hardwareBackPress', 
      handleBackButton
    );

    return () => {
      // Safe remove method subscription unmount
      backHandlerSubscription.remove();
    };
  }, [router]);

  const pickImage = async () => {
    try {
      let result = await launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.6, 
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        setRoomPhoto(result.assets[0].uri);
      }
    } catch (error) {
      console.log("Image picker error:", error);
    }
  };

  const uploadImageAsync = async (uri, roomId) => {
    if (!uri) return null;
    // SPEED: pehle server (chhoti 720px photo, CDN) — All Live me cover turant. Fail ho to purana tareeka.
    try {
      const u = await uploadCoverToR2(uri);
      if (u) return u;
    } catch (e) {}
    if (!storage) return null;
    try {
      // NATIVE: phone ki file seedha upload (uploadBytes native me nahi chalta)
      const fileRef = ref(storage, `roomCovers/${roomId}_banner.jpg`);
      await putFile(fileRef, uri, { contentType: 'image/jpeg' });
      return await getDownloadURL(fileRef);
    } catch (err) {
      return null;
    }
  };

  // LIVE START TEZ: purana chat / audience ab SERVER saaf karta hai (phone se saare purane chats padh kar
  // delete karne me slow net par 10-30 sec lagte the = live start atakta tha). Max 4 sec ka wait.
  // Server purana ho / na mile to pehle wala tareeka.
  const clearOldSession = async (roomUniqueId) => {
    try {
      await callApi('/live/prepare', { roomId: roomUniqueId }, { timeoutMs: 6000 });
      return;
    } catch (e) {
      if (!(e && (e.status === 404 || e.status === 405))) return; // net / timeout: server khud saaf kar raha hai
    }
    try {
      const [oldChatsSnap, oldAudienceSnap] = await Promise.all([
        getDocs(collection(db, 'rooms', roomUniqueId, 'chats')),
        getDocs(collection(db, 'rooms', roomUniqueId, 'audience')),
      ]);
      const refs = [...oldChatsSnap.docs, ...oldAudienceSnap.docs].map(d => d.ref);
      for (let i = 0; i < refs.length; i += 400) {
        const batch = writeBatch(db);
        refs.slice(i, i + 400).forEach(r => batch.delete(r));
        await batch.commit();
      }
    } catch (cleanupErr) {
      console.log("Old session cleanup skipped:", cleanupErr);
    }
  };

  const handleStartLive = async (roomType = "public") => {
    if (startingRef.current) return;
    if (!roomTitle.trim()) {
      Alert.alert("Required", "Please provide a catchy room title first.");
      return;
    }
    startingRef.current = true;
    setLoadingButton(roomType);

    setIsUploading(true);
    const finalTitle = roomTitle.trim();
    const finalDescription = ROOM_NOTICE;

    const currentUser = auth?.currentUser;
    const currentUid = currentUser?.uid || "guest_host_" + Math.floor(Math.random() * 10000);

    let hostName = currentUser?.displayName || "AGS User"; 
    let hostAvatar = currentUser?.photoURL || DEFAULT_AVATAR;

    try {
      const roomUniqueId = currentUid.includes("guest_host") ? 'room_' + Date.now() : currentUid;

      // Teeno kaam ek saath: user profile read, purana session saaf, cover upload.
      // (Pehle ye ek ke baad ek chalte the -> live start hone me der lagti thi.)
      const userTask = (async () => {
        if (db && currentUser?.uid) {
          const userSnapshot = await getDoc(doc(db, "users", currentUser.uid));
          if (userSnapshot.exists()) {
            const userData = userSnapshot.data();
            hostName = userData.name || userData.username || hostName;
            hostAvatar = userData.profileImg || userData.photoURL || hostAvatar;
          }
        }
      })();
      const cleanupTask = db ? clearOldSession(roomUniqueId) : Promise.resolve();
      // Cover upload nahi: cover hamesha profile DP (tez start, sab live me apni DP)
      const uploadTask = Promise.resolve(null);

      const [, , cloudUrl] = await Promise.all([userTask, cleanupTask, uploadTask]);

      let finalCover = hostAvatar || myDp || DEFAULT_AVATAR;

      const isMultiGuest = roomLayout === 'multiguest';
      // Multi-guest: sirf 9 seats (host + 8 guests), sab khali -> koi bhi baith sakta hai.
      const totalSeats = isMultiGuest ? 9 : 14;
      const initialSeatsObject = {};
      for (let i = 1; i <= totalSeats; i++) {
        initialSeatsObject[`seat_${i}`] = {
          userId: i === 1 ? currentUid : null,
          userName: i === 1 ? hostName : null,
          userImg: i === 1 ? hostAvatar : null,
          isMuted: false,
          roleTag: i === 1 ? 'HOST' : isMultiGuest ? 'GUEST' : i === 2 ? 'CO-HOST' : 'SPEAKER'
        };
      }

      const newRoomPayload = {
        roomId: roomUniqueId,
        hostId: currentUid, 
        title: finalTitle,
        description: finalDescription,
        hostName: hostName,
        hostImg: hostAvatar, 
        status: 'active', 
        type: 'audio', 
        roomType: roomType,
        // FAMILY ROOM: sab dekh / sun sakte hain, seat par sirf isi family ke members (LiveRoom check karta hai)
        ...(familyMode && myFamily && roomType === 'family'
          ? { familyId: myFamily.id, familyName: myFamily.name, familyLogo: myFamily.logo, isFamily: true }
          : {}),
        // NOTE: chat + viewer presence now live in subcollections
        // (rooms/{roomId}/chats, rooms/{roomId}/audience) instead of
        // fields on this document — keeps this doc small and cheap to
        // sync at 200-300 concurrent viewers. See LiveRoom.js.
        invitationIncoming: null, 
        seatCount: isMultiGuest ? 9 : 8,
        // Room layout: 'chat' | 'multiguest'. LiveRoom + all-live isi field se grid dikhate hain.
        roomLayout: roomLayout,
        // Multi-guest: koi bhi khali seat par baith ke bol sakta hai (host approval nahi).
        freeSeat: isMultiGuest,
        openMic: isMultiGuest,
        seatsData: initialSeatsObject, 
        roomCover: finalCover, 
        createdAt: Date.now()
        
      };

      if (db) {
        await setDoc(doc(db, 'rooms', roomUniqueId), newRoomPayload);
        notifyLiveStarted(roomUniqueId); // followers ko push
      }

      setIsUploading(false);
      startingRef.current = false;
      // Wapas aane par button par spinner atka na rahe
      setTimeout(() => setLoadingButton(null), 600);

if (roomLayout === "multiguest") {

  // Multi-guest room alag screen (MultiGuestRoom.js) me chalta hai
  router.push({
    pathname: "/MultiGuestRoom",
    params: { id: roomUniqueId },
  });

} else if (roomType === "private") {

  router.push({
    pathname: "/LivePrivate",
    params: {
      id: roomUniqueId,
      hostName: hostName,
      hostProfilePic: hostAvatar,
      layout: roomLayout,
    },
  });

} else {

  router.push({
    pathname: "/LiveRoom",
    params: {
      id: roomUniqueId,
      hostName: hostName,
      hostProfilePic: hostAvatar,
      layout: roomLayout,
    },
  });

}

    } catch (error) {
      setIsUploading(false);
      startingRef.current = false;
      setLoadingButton(null);
      Alert.alert("Error", "Could not create structural audio engine stream.");
    }
  };

  const busy = isUploading || loadingButton !== null;

  const openVideoCamera = () => {
    if (busy) return;
    try {
      router.push(VIDEO_LIVE_ROUTE);
    } catch (e) {
      Alert.alert('Video', 'Could not open the camera page.');
    }
  };

  const closeScreen = () => {
    try {
      if (router.canGoBack()) router.back();
      else router.replace('/');
    } catch (e) {
      router.replace('/');
    }
  };

  // Tiki jaisa label
  const familyOn = familyMode && !!myFamily && !isPrivate;
  const multiOn = roomLayout === 'multiguest';
  // Tiki jaisa: Chat Room (multi-guest) = "GO CHAT"
  const startLabel = familyOn
    ? multiOn ? 'GO CHAT (Family)' : 'START (Family Room)'
    : multiOn ? 'GO CHAT'
    : isPrivate ? 'START (Private Room)' : 'START';

  return (
    <View style={styles.container}>
      <StatusBar translucent backgroundColor="transparent" barStyle="light-content" />

      {/* Background: dark purple night gradient (screenshot jaisa) */}
      <LinearGradient
        colors={['#1a0b2e', '#2a0f3d', '#4a1747', '#6b2438']}
        locations={[0, 0.4, 0.75, 1]}
        style={StyleSheet.absoluteFill}
      />

      <SafeAreaView style={{ flex: 1 }}>
        {/* ===== TOP: close + Video/Audio tabs ===== */}
        <View style={styles.topRow}>
          <TouchableOpacity onPress={closeScreen} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="close" size={30} color="#fff" />
          </TouchableOpacity>

          <View style={styles.modeTabs}>
            {/* Video tab: video live start screen par le jata hai.
                Agar aapka route naam alag ho to yahan badal dena. */}
            <TouchableOpacity onPress={openVideoCamera}>
              <Text style={styles.modeTabInactive}>Video</Text>
            </TouchableOpacity>
            <View style={{ alignItems: 'center', marginLeft: 26 }}>
              <Text style={styles.modeTabActive}>Chat</Text>
              <View style={styles.modeTabUnderline} />
            </View>
          </View>

          <View style={{ width: 30 }} />
        </View>

        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ flexGrow: 1 }}
        >
          {/* ===== Cover + Title ===== */}
          <View style={styles.coverTitleRow}>
            <View style={styles.coverBox}>
              {myDp ? (
                <Image source={{ uri: myDp }} style={styles.coverImg} resizeMode="cover" priority="high" />
              ) : null}
            </View>

            <View style={styles.titleWrap}>
              <TextInput
                style={styles.titleInput}
                placeholder="Enter the title get more viewers"
                placeholderTextColor="rgba(255,255,255,0.85)"
                value={roomTitle}
                onChangeText={setRoomTitle}
                maxLength={60}
              />
              <View style={styles.titleUnderline} />
            </View>
          </View>


        </ScrollView>

        {/* ===== FAMILY ROOM chuna: beech me family logo + naam (Tiki jaisa) ===== */}
        {familyOn && (
          <View style={styles.famCenter} pointerEvents="none">
            <View style={styles.famRing}>
              <Image source={{ uri: myFamily.logo || DEFAULT_AVATAR }} style={styles.famLogo} />
            </View>
            <Text style={styles.famName} numberOfLines={1}>{myFamily.name || 'My Family'}</Text>
          </View>
        )}

        {/* ===== Room Type / Privacy (Tiki jaisa) ===== */}
        <View style={styles.optionsRow}>
          <TouchableOpacity style={styles.optionItem} activeOpacity={0.8} onPress={() => setShowTypeModal(true)}>
            <Ionicons name="apps-outline" size={22} color="#fff" />
            <Text style={styles.optionText}>Room Type</Text>
          </TouchableOpacity>
          {/* MULTI-GUEST: chalu karke Family ya Normal dono me chala sakte ho */}
          <TouchableOpacity
            style={[styles.optionItem, { marginLeft: 40 }]}
            activeOpacity={0.8}
            onPress={() => setRoomLayout((l) => (l === 'multiguest' ? 'chat' : 'multiguest'))}
          >
            <Ionicons name={multiOn ? 'grid' : 'grid-outline'} size={22} color={multiOn ? YELLOW : '#fff'} />
            <Text style={[styles.optionText, multiOn && { color: YELLOW }]}>Multi-Guest</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.optionItem, { marginLeft: 40 }]} activeOpacity={0.8} onPress={() => setShowPrivacyModal(true)}>
            <Ionicons name={isPrivate ? 'lock-closed-outline' : 'lock-open-outline'} size={22} color="#fff" />
            <Text style={styles.optionText}>Privacy</Text>
          </TouchableOpacity>
        </View>

        {/* ===== START button ===== */}
        <TouchableOpacity
          style={[styles.startBtn, !roomTitle.trim() && styles.startBtnDim]}
          activeOpacity={0.85}
          disabled={busy}
          onPress={() => handleStartLive(isPrivate ? 'private' : familyOn ? 'family' : 'public')}
        >
          {busy ? (
            <ActivityIndicator size="small" color="#000" />
          ) : (
            <Text style={styles.startBtnText}>{startLabel}</Text>
          )}
        </TouchableOpacity>

        {/* ===== Bottom tabs: VIDEO / LIVE / CHAT ===== */}
        <View style={[styles.bottomTabs, { paddingBottom: Math.max(insets.bottom, 16) + 28 }]}>
          <TouchableOpacity onPress={openVideoCamera}>
            <Text style={styles.bottomTabInactive}>VIDEO</Text>
          </TouchableOpacity>
          <TouchableOpacity style={{ marginHorizontal: 34 }} onPress={openVideoCamera}>
            <Text style={styles.bottomTabInactive}>LIVE</Text>
          </TouchableOpacity>
          <View style={{ alignItems: 'center' }}>
            <Text style={styles.bottomTabActive}>CHAT</Text>
            <View style={styles.bottomTabDot} />
          </View>
        </View>
      </SafeAreaView>

      {/* ===== Room Type picker ===== */}
      <Modal
        visible={showTypeModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowTypeModal(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setShowTypeModal(false)}
        >
          <View style={styles.modalSheet} onStartShouldSetResponder={() => true}>
            <Text style={styles.modalTitle}>Room Type</Text>
            <View style={styles.choiceRow}>
              <Choice
                label="Common Room"
                active={!familyMode}
                onPress={() => { setFamilyMode(false); setShowTypeModal(false); }}
              />
              <Choice
                label="Family Room"
                active={familyMode && !!myFamily}
                onPress={() => {
                  if (!myFamily) {
                    Alert.alert('Family Room', 'Join a family first to start a Family Room.');
                    return;
                  }
                  setFamilyMode(true);
                  setIsPrivate(false);
                  setShowTypeModal(false);
                }}
              />
            </View>
            <TouchableOpacity style={styles.cancelRow} onPress={() => setShowTypeModal(false)}>
              <Text style={styles.cancelTxt}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ===== Privacy (Tiki jaisa) ===== */}
      <Modal visible={showPrivacyModal} transparent animationType="slide" onRequestClose={() => setShowPrivacyModal(false)}>
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setShowPrivacyModal(false)}>
          <View style={styles.modalSheet} onStartShouldSetResponder={() => true}>
            <Text style={styles.modalTitle}>Privacy</Text>
            <View style={styles.choiceRow}>
              <Choice label="Visible to everyone" active={!isPrivate} onPress={() => { setIsPrivate(false); setShowPrivacyModal(false); }} />
              <Choice
                label="Visible to invited users only"
                active={isPrivate}
                onPress={() => { setIsPrivate(true); setFamilyMode(false); setShowPrivacyModal(false); }}
              />
            </View>
            <TouchableOpacity style={styles.cancelRow} onPress={() => setShowPrivacyModal(false)}>
              <Text style={styles.cancelTxt}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

// Tiki jaisa choice card: chuna hua = peela border + kone me peela tick
function Choice({ label, active, onPress }) {
  return (
    <TouchableOpacity activeOpacity={0.85} onPress={onPress} style={[styles.choice, active && styles.choiceOn]}>
      {active && (
        <View style={styles.choiceCorner}>
          <Ionicons name="checkmark" size={10} color="#000" style={{ position: 'absolute', top: 1, left: 2 }} />
        </View>
      )}
      <Text style={styles.choiceTxt} numberOfLines={2}>{label}</Text>
    </TouchableOpacity>
  );
}

const YELLOW = '#fff200';

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1a0b2e' },

  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 6 : 8,
  },
  modeTabs: { flexDirection: 'row', alignItems: 'flex-start' },
  modeTabInactive: { color: 'rgba(255,255,255,0.65)', fontSize: 16, fontWeight: '600' },
  modeTabActive: { color: '#fff', fontSize: 16, fontWeight: '800' },
  modeTabUnderline: { width: 26, height: 3, borderRadius: 2, backgroundColor: '#fff', marginTop: 5 },

  coverTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 16,
    marginTop: 22,
  },
  coverBox: {
    width: 68,
    height: 82,
    borderRadius: 8,
    backgroundColor: '#8a8a8a',
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  coverImg: { ...StyleSheet.absoluteFillObject },
  coverLabelBar: { backgroundColor: 'rgba(0,0,0,0.45)', paddingVertical: 3, alignItems: 'center' },
  coverLabelText: { color: '#fff', fontSize: 9, fontWeight: '600' },

  titleWrap: { flex: 1, marginLeft: 14, marginTop: 8 },
  titleInput: { color: '#fff', fontSize: 16, fontWeight: '700', paddingVertical: 6, paddingHorizontal: 0 },
  titleUnderline: { height: 1, backgroundColor: 'rgba(255,255,255,0.35)', marginTop: 4 },

  brushBtn: {
    position: 'absolute',
    left: 0,
    top: 200,
    width: 34,
    height: 34,
    borderTopRightRadius: 17,
    borderBottomRightRadius: 17,
    backgroundColor: '#f2832b',
    justifyContent: 'center',
    alignItems: 'center',
  },

  optionsRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginBottom: 14 },
  optionItem: { alignItems: 'center' },
  optionText: { color: '#fff', fontSize: 11, fontWeight: '600', marginTop: 5 },

  startBtn: {
    alignSelf: 'center',
    width: width - 80,
    height: 46,
    borderRadius: 23,
    backgroundColor: YELLOW,
    justifyContent: 'center',
    alignItems: 'center',
  },
  startBtnDim: { opacity: 0.92 },
  startBtnText: { color: '#000', fontSize: 15, fontWeight: '800' },

  bottomTabs: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'flex-start',
    paddingTop: 18,
  },
  bottomTabInactive: { color: 'rgba(255,255,255,0.7)', fontSize: 13, fontWeight: '700' },
  bottomTabActive: { color: '#fff', fontSize: 14, fontWeight: '900' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: '#24102f',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 18,
    paddingBottom: 34,
  },
  modalTitle: { color: '#fff', fontSize: 17, fontWeight: '800', marginBottom: 14, textAlign: 'center' },
  typeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.06)',
    marginBottom: 10,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  typeRowActive: { borderColor: YELLOW },
  typeIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.12)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  typeTitle: { color: '#fff', fontSize: 15, fontWeight: '800' },
  typeDesc: { color: 'rgba(255,255,255,0.65)', fontSize: 12, marginTop: 2 },
  bottomTabDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: YELLOW, marginTop: 4 },
  // Tiki jaisa Room Type / Privacy cards
  choiceRow: { flexDirection: 'row', justifyContent: 'space-between' },
  choice: {
    flex: 1, marginHorizontal: 5, minHeight: 56, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.10)',
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, borderWidth: 1.5, borderColor: 'transparent', overflow: 'hidden',
  },
  choiceOn: { borderColor: YELLOW, backgroundColor: 'rgba(0,0,0,0.25)' },
  choiceTxt: { color: '#fff', fontSize: 14, fontWeight: '700', textAlign: 'center' },
  choiceCorner: {
    position: 'absolute', top: 0, left: 0, width: 0, height: 0,
    borderTopWidth: 22, borderRightWidth: 22, borderTopColor: YELLOW, borderRightColor: 'transparent',
  },
  cancelRow: { marginTop: 18, paddingTop: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.15)', alignItems: 'center' },
  cancelTxt: { color: '#fff', fontSize: 15, fontWeight: '600' },
  // Family Room chuna: beech me logo + naam
  famCenter: { position: 'absolute', left: 0, right: 0, top: '32%', alignItems: 'center' },
  famRing: {
    width: 110, height: 110, borderRadius: 30, borderWidth: 6, borderColor: 'rgba(200,60,60,0.45)',
    backgroundColor: 'rgba(0,0,0,0.25)', alignItems: 'center', justifyContent: 'center',
  },
  famLogo: { width: 86, height: 86, borderRadius: 24, backgroundColor: '#222' },
  famName: { color: 'rgba(255,255,255,0.85)', fontSize: 20, fontWeight: '900', fontStyle: 'italic', marginTop: 14, maxWidth: '80%' },
});
