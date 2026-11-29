import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  GoogleSignin,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from '../utils/safeRouter';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signOut,
} from '@react-native-firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  where,
} from '@react-native-firebase/firestore';
import React, { useEffect, useRef, useState } from 'react';
import useBackStep from '../utils/useBackStep';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import TopKingLogo from '../assets/images/topking-logo.webp';
import { checkDeviceBanned, registerDevice } from '../utils/api';
import { auth, db, getFCMToken } from './firebaseConfig';

const YELLOW = '#FFEB00';

// ---------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------
const createUniqueUsername = async (seed: string) => {
  let base = (seed || 'user')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '');
  if (!base) base = 'user';
  base = base.slice(0, 18);

  let finalUsername = base;
  let count = 1;
  while (true) {
    const snap = await getDocs(
      query(collection(db, 'users'), where('username', '==', finalUsername), limit(1))
    );
    if (snap.empty) break;
    finalUsername = `${base}${count}`;
    count++;
  }
  return finalUsername;
};

// Login ke baad: naya user (ya jisne profile setup nahi kiya) -> setupProfile, baaki -> profile
const routeAfterLogin = async (router: any, uid: string) => {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    // Naya user: username khud dalna zaroori hai -> jab tak na dale profile nahi khulegi
    if (snap.exists() && snap.data()?.usernameSet === false) {
      router.replace({ pathname: '/editProfile', params: { force: '1' } });
      return;
    }
    if (snap.exists() && snap.data()?.profileSetupDone === false) {
      router.replace('/setupProfile');
      return;
    }
  } catch (e) {}
  router.replace('/profile');
};

const friendlyAuthError = (code?: string, fallback?: string) => {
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
      return 'The OTP is wrong or has expired.';
    case 'auth/invalid-phone-number':
      return 'Invalid phone number.';
    case 'auth/user-disabled':
      return 'Your account has been banned by admin.';
    default:
      return fallback || 'Something went wrong. Please try again.';
  }
};

export default function LoginScreen() {
  const router = useRouter();
  const busy = useRef(false); // sign-in chal raha ho to auto-redirect mat karo

  const [loading, setLoading] = useState(false);

  // email
  const [emailSignup, setEmailSignup] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  useBackStep('/', () => false);

  useEffect(() => {
    GoogleSignin.configure({
      webClientId:
        '153552238196-0u22oecct9lgv1h2kk33ipin4n6bb435.apps.googleusercontent.com',
      offlineAccess: true,
    });
  }, []);

  // Pehle se login ho to seedha aage
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user && !busy.current) {
        routeAfterLogin(router, user.uid);
      }
    });
    return unsubscribe;
  }, []);

  // ---------------------------------------------------------------
  // Har login ke baad common kaam
  // ---------------------------------------------------------------
  const finishLogin = async (user: any, usernameSeed: string) => {
    const uid = user.uid;

    // device register + ban check (server naya account bhi band kar deta hai)
    const reg = await registerDevice();
    if (!reg.ok) {
      await signOut(auth).catch(() => {});
      await GoogleSignin.signOut().catch(() => {});
      if (reg.banned) {
        Alert.alert('Device Banned', 'This device has been banned. You cannot log in.');
      } else {
        Alert.alert('Update Required', 'Please update the app to continue.');
      }
      return;
    }

    await AsyncStorage.setItem('userId', uid);

    const userRef = doc(db, 'users', uid);
    const userSnap = await getDoc(userRef);

    if (!userSnap.exists()) {
      const username = await createUniqueUsername(usernameSeed);
      await setDoc(
        userRef,
        {
          name: user.displayName || '',
          username,
          profileImg: user.photoURL || '',
          bioText: 'bio.........',
          category: 'Video Creator',
          gender: 'Male',
          profileSetupDone: false, // naya user -> pehle name + photo setup
          usernameSet: false, // naya user -> username khud add karna zaroori (Edit Profile)
        },
        { merge: true }
      );
    }

    const fcmToken = await getFCMToken();
    if (fcmToken) {
      await setDoc(doc(db, 'users', uid), { fcmToken }, { merge: true });
    }

    await routeAfterLogin(router, uid);
  };

  const guardBanned = async () => {
    if (await checkDeviceBanned()) {
      Alert.alert('Device Banned', 'This device has been banned. You cannot log in.');
      return true;
    }
    return false;
  };

  // ---------------------------------------------------------------
  // EMAIL
  // ---------------------------------------------------------------
  const emailSubmit = async () => {
    if (loading) return;
    const em = email.trim().toLowerCase();
    if (!em || !password) {
      return Alert.alert('Email Login', 'Enter both email and password.');
    }
    setLoading(true);
    busy.current = true;
    try {
      if (await guardBanned()) return;
      const result = emailSignup
        ? await createUserWithEmailAndPassword(auth, em, password)
        : await signInWithEmailAndPassword(auth, em, password);
      await finishLogin(result.user, em.split('@')[0]);
    } catch (e: any) {
      Alert.alert(
        emailSignup ? 'Sign Up Error' : 'Login Error',
        friendlyAuthError(e?.code, e?.message)
      );
    } finally {
      setLoading(false);
      busy.current = false;
    }
  };

  const forgotPassword = async () => {
    const em = email.trim().toLowerCase();
    if (!em) return Alert.alert('Forgot Password', 'Enter your email first.');
    try {
      await sendPasswordResetEmail(auth, em);
      Alert.alert('Email Sent', 'A password reset link has been sent to your email.');
    } catch (e: any) {
      Alert.alert('Error', friendlyAuthError(e?.code, e?.message));
    }
  };

  // ---------------------------------------------------------------
  // GOOGLE
  // ---------------------------------------------------------------
  const googleSignIn = async () => {
    if (loading) return;
    setLoading(true);
    busy.current = true;
    try {
      if (await guardBanned()) return;
      await GoogleSignin.hasPlayServices();
      const userInfo: any = await GoogleSignin.signIn();
      const idToken = userInfo.data?.idToken || userInfo.idToken;
      if (!idToken) {
        Alert.alert('ID Token not found');
        return;
      }
      // NATIVE: Firebase native ko idToken ke saath accessToken bhi chahiye
      // (khaali ho to "accessToken cannot be empty" error aata tha)
      let accessToken = '';
      try {
        const tokens: any = await GoogleSignin.getTokens();
        accessToken = tokens?.accessToken || '';
      } catch (e) {}
      const result = await signInWithCredential(auth, GoogleAuthProvider.credential(idToken, accessToken));
      await finishLogin(result.user, result.user.displayName || 'user');
    } catch (error: any) {
      if (error.code === statusCodes.SIGN_IN_CANCELLED) {
        Alert.alert('Login Cancelled');
      } else if (error.code === statusCodes.IN_PROGRESS) {
        Alert.alert('Login In Progress');
      } else if (error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        Alert.alert('Google Play Services Not Available');
      } else if (error?.code === 'auth/user-disabled') {
        Alert.alert('Account Banned', 'Your account has been banned by admin.');
      } else {
        Alert.alert('Error', error?.message || 'Google Sign In Failed');
      }
    } finally {
      setLoading(false);
      busy.current = false;
    }
  };

  // ---------------------------------------------------------------
  // UI
  // ---------------------------------------------------------------
  const renderEmail = () => (
    <>
      <View style={styles.inputRow}>
        <Ionicons name="mail-outline" size={20} color="#888" style={{ marginRight: 10 }} />
        <TextInput
          style={styles.input}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Email"
          placeholderTextColor="#777"
        />
      </View>

      <View style={[styles.inputRow, { marginTop: 12 }]}>
        <Ionicons name="lock-closed-outline" size={20} color="#888" style={{ marginRight: 10 }} />
        <TextInput
          style={styles.input}
          value={password}
          onChangeText={setPassword}
          secureTextEntry={!showPass}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Password"
          placeholderTextColor="#777"
        />
        <TouchableOpacity onPress={() => setShowPass((s) => !s)} hitSlop={10}>
          <Ionicons name={showPass ? 'eye-off-outline' : 'eye-outline'} size={20} color="#888" />
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={styles.mainBtn}
        activeOpacity={0.85}
        onPress={emailSubmit}
        disabled={loading}
      >
        {loading ? (
          <ActivityIndicator color="#000" />
        ) : (
          <Text style={styles.mainBtnText}>{emailSignup ? 'Sign Up' : 'Log In'}</Text>
        )}
      </TouchableOpacity>

      <View style={styles.linkRow}>
        <TouchableOpacity onPress={() => setEmailSignup((s) => !s)}>
          <Text style={styles.link}>{emailSignup ? 'Already have an account? Log In' : 'Create a new account'}</Text>
        </TouchableOpacity>
        {!emailSignup && (
          <TouchableOpacity onPress={forgotPassword}>
            <Text style={styles.link}>Forgot password?</Text>
          </TouchableOpacity>
        )}
      </View>

    </>
  );

  return (
    <LinearGradient colors={['#2d2d2d', '#1b1b1b']} style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#2d2d2d" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.logoCircle}>
            <Image source={TopKingLogo} style={styles.logo} resizeMode="contain" />
          </View>

          <View style={styles.form}>
            <TouchableOpacity
              style={styles.googleBtn}
              activeOpacity={0.85}
              onPress={googleSignIn}
              disabled={loading}
            >
              <Ionicons name="logo-google" size={24} color="#DB4437" />
              <Text style={styles.googleBtnText}>Continue with Google</Text>
            </TouchableOpacity>

            <View style={styles.orRow}>
              <View style={styles.orLine} />
              <Text style={styles.orText}>or with email</Text>
              <View style={styles.orLine} />
            </View>

            {renderEmail()}
          </View>

          <View style={styles.bottom}>

            <Text style={styles.terms}>
              By using this app, you agree to <Text style={styles.termsBold}>Terms of Use</Text> and{' '}
              <Text style={styles.termsBold}>Privacy Policy</Text>
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: {
    flexGrow: 1,
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 40 : 70,
    paddingBottom: 30,
  },
  logoCircle: {
    width: 170,
    height: 170,
    borderRadius: 85,
    backgroundColor: YELLOW,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logo: { width: 150, height: 150 },
  form: { width: '100%', marginTop: 40 },
  heading: { color: '#fff', fontSize: 20, fontWeight: '500', marginBottom: 18 },
  sub: { color: '#bbb', fontSize: 14, marginBottom: 14 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#d9d9d9',
    borderRadius: 14,
    paddingHorizontal: 16,
    height: 62,
  },
  code: { color: '#fff', fontSize: 20, marginRight: 14 },
  input: { flex: 1, color: '#fff', fontSize: 20, paddingVertical: 0 },
  mainBtn: {
    backgroundColor: YELLOW,
    borderRadius: 12,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 18,
  },
  mainBtnText: { color: '#111', fontSize: 19, fontWeight: '800' },
  linkRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 16,
  },
  link: { color: '#ccc', fontSize: 14, fontWeight: '600' },
  switchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 26,
  },
  switchText: { color: YELLOW, fontSize: 15, fontWeight: '700' },
  bottom: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', width: '100%', paddingTop: 40 },
  googleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    backgroundColor: '#fff',
    borderRadius: 12,
    height: 60,
  },
  googleBtnText: { color: '#111', fontSize: 18, fontWeight: '800' },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 20 },
  orLine: { flex: 1, height: 1, backgroundColor: '#444' },
  orText: { color: '#aaa', fontSize: 13 },
  socialRow: { flexDirection: 'row', gap: 36, marginBottom: 22 },
  googleCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fbCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#1877F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  terms: { color: '#aaa', fontSize: 12, textAlign: 'center', lineHeight: 18 },
  termsBold: { color: '#fff', fontWeight: '700' },
});
