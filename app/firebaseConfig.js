// =====================================================================
// NATIVE FIREBASE (Instagram jaisa turant khulna)
// Pehle Firebase ka WEB SDK tha: phone me data save nahi hota tha, har baar sab net se,
// aur long-polling ki wajah se page 30-40 sec atakte the. Ab Android ka asli (native)
// Firebase SDK: data phone me cache rehta hai -> app khulte hi pichla data turant dikhta hai,
// fir net se naya aata hai. Login bhi native (phone me apne aap yaad rehta hai).
// Config google-services.json se aata hai (alag se initializeApp ki zarurat nahi).
// =====================================================================
import { getAuth } from '@react-native-firebase/auth';
import { getFirestore } from '@react-native-firebase/firestore';
import { getStorage } from '@react-native-firebase/storage';
import { doc, setDoc, enableNetwork } from '@react-native-firebase/firestore';

import { getApp as getNativeApp } from '@react-native-firebase/app';
import {
  getMessaging,
  getToken,
  onTokenRefresh,
  requestPermission,
} from '@react-native-firebase/messaging';

const messagingInstance = getMessaging(getNativeApp());


import { GoogleSignin } from '@react-native-google-signin/google-signin';

GoogleSignin.configure({
  webClientId:
    '153552238196-0u22oecct9lgv1h2kk33ipin4n6bb435.apps.googleusercontent.com',
});

// Login: native (session phone me apne aap save rehta hai)
export const auth = getAuth();

// Firestore: native. Offline cache (phone me data) Android par default ON hai.
export const db = getFirestore();
// Kabhi pehle net band reh gaya ho (purana disable/enable, reload) to app khulte hi ON
enableNetwork(db).catch(() => {});
// SPEED: phone ke cache me (bahut saara purana data jama ho jaata hai) query bina index ke poora
// cache chhaan'ti thi -> profile / videos ki query kabhi 10+ sec. Ab SDK khud local index banata hai.
try {
  const fsMod = require('@react-native-firebase/firestore');
  const mgr = fsMod.getPersistentCacheIndexManager ? fsMod.getPersistentCacheIndexManager(db) : null;
  if (mgr && fsMod.enablePersistentCacheIndexAutoCreation) {
    Promise.resolve(fsMod.enablePersistentCacheIndexAutoCreation(mgr)).catch(() => {});
  } else if (mgr && typeof mgr.enableIndexAutoCreation === 'function') {
    Promise.resolve(mgr.enableIndexAutoCreation()).catch(() => {});
  }
} catch (e) {}

export const storage = getStorage();

export const getFCMToken = async () => {
  try {
    await requestPermission(messagingInstance);

    const token = await getToken(messagingInstance);

    console.log("FCM TOKEN =", token);

    return token;
  } catch (e) {
    console.log(e);
    return null;
  }
};


onTokenRefresh(messagingInstance, async (token) => {

  console.log("NEW FCM TOKEN =", token);

  const uid = auth.currentUser?.uid;

  if (!uid) return;

  try {

    await setDoc(
      doc(db, "users", uid),
      {
        fcmToken: token,
      },
      {
        merge: true,
      }
    );

    console.log("FCM TOKEN UPDATED");

  } catch (e) {

    console.log(e);

  }

});




export default getNativeApp();