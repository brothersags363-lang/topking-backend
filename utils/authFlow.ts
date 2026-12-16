// Login ke common kaam — login, loginPhone, loginUsername, signup sab yahi use karte hain.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { signOut } from '@react-native-firebase/auth';
import { collection, doc, getDoc, getDocs, limit, query, setDoc, where } from '@react-native-firebase/firestore';
import { Alert } from 'react-native';
import { API_BASE, callApi, checkDeviceBanned, fetchT, registerDevice } from './api';
import { getDeviceId } from './deviceId';
import { auth, db, getFCMToken } from '../app/firebaseConfig';
import { claimSession, SESSION_MSG } from './session';

// Login chal raha ho to login.tsx ka auto-redirect ruke (warna user doc banne se pehle profile khul jaata)
export const loginLock = { busy: false };

export const OTP_PER_DAY = 2;

// ---------------------------------------------------------------
export const createUniqueUsername = async (seed: string) => {
  let base = (seed || 'user')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9._]/g, '')
    .replace(/^\.+|\.+$/g, '');
  if (base.length < 3) base = (base + 'user').slice(0, 8);
  base = base.slice(0, 18);

  let finalUsername = base;
  let count = 1;
  while (count < 50) {
    const snap = await getDocs(
      query(collection(db, 'users'), where('username', '==', finalUsername), limit(1))
    );
    if (snap.empty) break;
    finalUsername = `${base}${count === 1 ? Math.floor(10 + Math.random() * 89) : count}`;
    count++;
  }
  return finalUsername;
};

// Naya user (username / profile setup baaki) -> setupProfile, baaki -> profile
export const routeAfterLogin = async (router: any, uid: string) => {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    const d: any = snap.exists() ? snap.data() : null;
    // NAYA USER FIX: login ke waqt server (device register / session) users doc me pehle hi
    // 1-2 field likh deta hai -> doc "hai" par username nahi -> pehle seedha profile khul jaati thi.
    if (!d || !d.username || d.usernameSet === false || d.profileSetupDone === false) {
      router.replace('/setupProfile');
      return;
    }
  } catch (e) {}
  router.replace('/profile');
};

export const friendlyAuthError = (code?: string, fallback?: string) => {
  switch (code) {
    case 'auth/invalid-email':
      return 'Invalid email.';
    case 'auth/user-not-found':
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
      return 'Wrong email or password.';
    case 'auth/email-already-in-use':
      return 'This email is already in use. Log in, or if you signed up with Google, log in with Google.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please try again later.';
    case 'auth/network-request-failed':
      return 'Check your internet connection.';
    case 'auth/invalid-verification-code':
    case 'auth/code-expired':
    case 'auth/session-expired':
      return 'The OTP is wrong or has expired.';
    case 'auth/invalid-phone-number':
      return 'Invalid phone number.';
    case 'auth/quota-exceeded':
      return 'OTP service is busy. Please try again later.';
    case 'auth/missing-client-identifier':
    case 'auth/app-not-authorized':
      return 'Phone login is not available on this app build. Please use Google or Username.';
    case 'auth/user-disabled':
      return 'This account is disabled (banned, or scheduled for deletion). Contact TopKing support.';
    case 'auth/invalid-custom-token':
    case 'auth/custom-token-mismatch':
      return 'Login failed. Please try again.';
    default:
      return fallback || 'Something went wrong. Please try again.';
  }
};

export const guardBanned = async () => {
  if (await checkDeviceBanned()) {
    Alert.alert('Device Banned', 'This device has been banned. You cannot log in.');
    return true;
  }
  return false;
};

// Har login ke baad: device register + ban check, user doc (naya ho to), FCM, sahi page
export const finishLogin = async (router: any, user: any, usernameSeed: string) => {
  const uid = user.uid;

  let reg: any = await registerDevice();
  // Server so raha / deploy ho raha / net kamzor -> 2 baar aur koshish (pehle seedha "Update" aa jaata tha)
  for (let i = 0; i < 2 && !reg.ok && !reg.banned && !reg.unsupported; i++) {
    await new Promise((r) => setTimeout(r, 2500));
    reg = await registerDevice();
  }
  if (!reg.ok) {
    await signOut(auth).catch(() => {});
    await GoogleSignin.signOut().catch(() => {});
    if (reg.banned) Alert.alert('Device Banned', 'This device has been banned. You cannot log in.');
    else if (reg.unsupported) Alert.alert('Update Required', 'Please update the app to continue.');
    else Alert.alert('Server busy', 'Could not reach the server. Check your internet and try again in 1 minute.');
    return false;
  }

  // EK ID = EK PHONE: doosre phone me ye ID login hai -> yahan login nahi (wahan Logout ke baad hi)
  const ses = await claimSession();
  if (ses.blocked) {
    await signOut(auth).catch(() => {});
    await GoogleSignin.signOut().catch(() => {});
    Alert.alert('Already logged in', ses.message || SESSION_MSG);
    return false;
  }
  if ((ses as any).deleteCancelled) {
    Alert.alert('Welcome back', 'Your account delete request has been cancelled. Your ID is safe.');
  }

  await AsyncStorage.setItem('userId', uid);

  const userRef = doc(db, 'users', uid);
  const userSnap = await getDoc(userRef);
  // doc ho sakta hai pehle se bana ho (server ne sirf session / deviceRegistered likha) -> username
  // nahi hai to NAYA user hi maano (warna setup page skip ho jaata tha)
  const prev: any = userSnap.exists() ? userSnap.data() || {} : null;
  if (!prev || !prev.username) {
    const username = await createUniqueUsername(usernameSeed);
    // PERMISSION FIX: doc pehle se bana ho (server ne session likha) to rules ise "username badalna"
    // maante hain (14 din lock) -> pehle usernameSet:false likho, tab username (rules: pehli baar = allowed)
    if (prev && prev.usernameSet !== false) {
      await setDoc(userRef, { usernameSet: false, profileSetupDone: false }, { merge: true });
    }
    await setDoc(
      userRef,
      {
        name: user.displayName || '',
        username,
        // SEARCH: chhote akshar wali copy (Explore me "rohit" likho to "Rohit Patel" bhi mile)
        nameLower: String(user.displayName || '').trim().toLowerCase(),
        usernameLower: String(username || '').toLowerCase(),
        shortId: String(uid).slice(0, 8).toUpperCase(),
        profileImg: user.photoURL || '',
        bioText: 'bio.........',
        category: 'Video Creator',
        gender: 'Male',
        ...(user.email ? { email: String(user.email).toLowerCase() } : {}),
        ...(user.phoneNumber ? { phone: user.phoneNumber } : {}),
        profileSetupDone: false, // naya user -> setup page (photo, name, username, password)
        usernameSet: false,
      },
      { merge: true }
    );
  }

  getFCMToken()
    .then((t: any) => t && setDoc(doc(db, 'users', uid), { fcmToken: t }, { merge: true }))
    .catch(() => {});

  await routeAfterLogin(router, uid);
  return true;
};

// ---------- bina login wali API (login screens) ----------
export async function publicApi(path: string, body: any = {}, ms = 20000) {
  const deviceId = await getDeviceId();
  const res = await fetchT(
    API_BASE + path,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(deviceId ? { 'x-device-id': deviceId } : {}) },
      body: JSON.stringify({ ...body, deviceId }),
    },
    ms
  );
  let data: any = null;
  try {
    data = await res.json();
  } catch (e) {}
  if (!res.ok || !data || data.success === false) {
    const err: any = new Error((data && data.error) || 'Request failed');
    err.code = data && data.code;
    err.status = res.status;
    err.left = data && data.left;
    throw err;
  }
  return data;
}

// ---------- OTP limit: server pakka, phone ka counter backup (server so raha ho tab) ----------
const istDay = () => new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
const localKey = () => `otpUsed:${istDay()}`;

async function localUsed() {
  try {
    return Number((await AsyncStorage.getItem(localKey())) || 0);
  } catch (e) {
    return 0;
  }
}
async function bumpLocal() {
  try {
    await AsyncStorage.setItem(localKey(), String((await localUsed()) + 1));
  } catch (e) {}
}

// aaj kitne OTP bache (dikhane ke liye)
export async function otpLeft(): Promise<number> {
  const local = Math.max(0, OTP_PER_DAY - (await localUsed()));
  try {
    const d = await publicApi('/auth/otp-status', {}, 8000);
    return Math.min(local, Number(d.left));
  } catch (e) {
    return local;
  }
}

// OTP bhejne se PEHLE: ijazat lo. { ok, left, message }
export async function takeOtpSlot(phone10: string) {
  if ((await localUsed()) >= OTP_PER_DAY) {
    return { ok: false, left: 0, message: `You can request only ${OTP_PER_DAY} OTPs per day on this device. Try again tomorrow, or log in with Google / Username.` };
  }
  try {
    const d = await publicApi('/auth/otp-allow', { phone: phone10 }, 25000);
    await bumpLocal();
    return { ok: true, left: Number(d.left), message: '' };
  } catch (e: any) {
    if (e && (e.code === 'OTP_LIMIT' || e.code === 'BAD_PHONE' || e.code === 'DEVICE_BANNED' || e.code === 'NO_DEVICE')) {
      if (e.code === 'OTP_LIMIT') {
        try { await AsyncStorage.setItem(localKey(), String(OTP_PER_DAY)); } catch (x) {}
      }
      return { ok: false, left: Number(e.left || 0), message: e.message };
    }
    // server tak nahi pahunche (so raha / net) -> phone ka counter hi limit
    await bumpLocal();
    return { ok: true, left: Math.max(0, OTP_PER_DAY - (await localUsed())), message: '' };
  }
}

// Login ke baad password banao (username + password se login ke liye)
export async function setLoginPassword(password: string) {
  return callApi('/auth/set-password', { password });
}
