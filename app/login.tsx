import { Ionicons } from '@expo/vector-icons';
import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';
import { useRouter } from '../utils/safeRouter';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithCustomToken,
  signInWithEmailAndPassword,
} from '@react-native-firebase/auth';
import { API_BASE, fetchT } from '../utils/api';
import React, { useEffect, useRef, useState } from 'react';
import useBackStep from '../utils/useBackStep';
import { Alert, Image, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import TopKingLogo from '../assets/images/topking-logo.webp';
import { AuthScreen, Field, OrDivider, PrimaryButton, YELLOW, ui } from '../components/auth/AuthUI';
import { finishLogin, friendlyAuthError, guardBanned, loginLock, routeAfterLogin } from '../utils/authFlow';
import { auth } from './firebaseConfig';

// Login page: Google | Email + Password | Phone Number (OTP) | Username + Password
// Naya account: "Create a new account" -> /signup  (phir photo, name, username, password setup)
export default function LoginScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState<'' | 'email' | 'google'>('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const passRef = useRef<TextInput>(null);

  useBackStep('/', () => false);

  useEffect(() => {
    GoogleSignin.configure({
      webClientId: '153552238196-0u22oecct9lgv1h2kk33ipin4n6bb435.apps.googleusercontent.com',
      offlineAccess: true,
    });
  }, []);

  // Pehle se login ho to seedha aage (koi login chal raha ho to nahi — wo khud bhejega)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user && !loginLock.busy) routeAfterLogin(router, user.uid);
    });
    return unsubscribe;
  }, []);

  const begin = (kind: 'email' | 'google') => {
    if (loading || loginLock.busy) return false;
    setLoading(kind);
    loginLock.busy = true;
    return true;
  };
  const end = () => {
    setLoading('');
    loginLock.busy = false;
  };

  // ---------------- EMAIL ----------------
  const emailLogin = async () => {
    const em = email.trim().toLowerCase();
    if (!em || !password) return Alert.alert('Log In', 'Enter both email and password.');
    if (!begin('email')) return;
    try {
      if (await guardBanned()) return;
      const result = await signInWithEmailAndPassword(auth, em, password);
      await finishLogin(router, result.user, em.split('@')[0]);
    } catch (e: any) {
      Alert.alert('Login Error', friendlyAuthError(e?.code, e?.message));
    } finally {
      end();
    }
  };

  const forgotPassword = async () => {
    const em = email.trim().toLowerCase();
    if (!em) {
      return Alert.alert('Forgot Password', 'Type your email above, then tap "Forgot password?" again. Username / phone users: log in with phone OTP or Google, then set a new password.');
    }
    try {
      await sendPasswordResetEmail(auth, em);
      Alert.alert('Email Sent', 'A password reset link has been sent to your email.');
    } catch (e: any) {
      Alert.alert('Error', friendlyAuthError(e?.code, e?.message));
    }
  };

  // ---------------- GOOGLE ----------------
  const googleSignIn = async () => {
    if (!begin('google')) return;
    try {
      if (await guardBanned()) return;
      await GoogleSignin.hasPlayServices();
      const userInfo: any = await GoogleSignin.signIn();
      const idToken = userInfo.data?.idToken || userInfo.idToken;
      if (!idToken) {
        if (userInfo?.type === 'cancelled') return;
        Alert.alert('ID Token not found');
        return;
      }
      let accessToken = '';
      try {
        const tokens: any = await GoogleSignin.getTokens();
        accessToken = tokens?.accessToken || '';
      } catch (e) {}
      let result: any;
      try {
        result = await signInWithCredential(auth, GoogleAuthProvider.credential(idToken, accessToken));
      } catch (e: any) {
        // Purana phone wala account jisme admin ne yahi email lagaya -> server se usi ID me login
        if (e?.code !== 'auth/account-exists-with-different-credential' && e?.code !== 'auth/credential-already-in-use') throw e;
        const r = await fetchT(`${API_BASE}/auth/google-bridge`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        });
        const j: any = await r.json().catch(() => ({}));
        if (!r.ok || !j?.token) throw Object.assign(new Error(j?.error || 'Google Sign In Failed'), { code: r.status === 403 ? 'auth/user-disabled' : 'bridge' });
        result = await signInWithCustomToken(auth, j.token);
      }
      await finishLogin(router, result.user, result.user.displayName || result.user.email?.split('@')[0] || 'user');
    } catch (error: any) {
      if (error.code === statusCodes.SIGN_IN_CANCELLED) {
        // user ne khud band kiya — kuch mat dikhao
      } else if (error.code === statusCodes.IN_PROGRESS) {
        Alert.alert('Login In Progress');
      } else if (error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        Alert.alert('Google Play Services Not Available');
      } else if (error?.code === 'auth/user-disabled') {
        Alert.alert('Account Disabled', 'This account is disabled (banned, or scheduled for deletion). Contact TopKing support.');
      } else {
        Alert.alert('Error', error?.message || 'Google Sign In Failed');
      }
    } finally {
      end();
    }
  };

  return (
    <AuthScreen center>
      <View style={s.logoCircle}>
        <Image source={TopKingLogo} style={s.logo} resizeMode="contain" />
      </View>

      <View style={s.form}>
        <TouchableOpacity style={s.googleBtn} activeOpacity={0.85} onPress={googleSignIn} disabled={!!loading}>
          <Ionicons name="logo-google" size={28} color="#DB4437" />
          <Text style={s.googleBtnText}>{loading === 'google' ? 'Please wait...' : 'Continue with Google'}</Text>
        </TouchableOpacity>

        <OrDivider text="or with email" />

        <Field
          icon="mail-outline"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          placeholder="Email"
          returnKeyType="next"
          onSubmitEditing={() => passRef.current?.focus()}
          textContentType="emailAddress"
          autoComplete="email"
        />
        <Field
          ref={passRef}
          icon="lock-closed-outline"
          secure
          value={password}
          onChangeText={setPassword}
          placeholder="Password"
          returnKeyType="go"
          onSubmitEditing={emailLogin}
          textContentType="password"
          autoComplete="password"
        />

        <PrimaryButton title="Log In" onPress={emailLogin} loading={loading === 'email'} disabled={!!loading} />

        <OrDivider text="or login with" />

        <View style={s.cardsRow}>
          {/* Phone OTP login band (Firebase me disable, SMS mehnga) */}
          <TouchableOpacity style={s.card} activeOpacity={0.8} onPress={() => router.push('/loginUsername')} disabled={!!loading}>
            <Ionicons name="person" size={34} color="#fff" />
            <View style={s.cardTextBox}>
              <Text style={s.cardTitle} numberOfLines={1}>Username</Text>
              <Text style={s.cardSub} numberOfLines={1}>Login with Username</Text>
            </View>
          </TouchableOpacity>
        </View>

        <View style={s.linkRow}>
          <TouchableOpacity onPress={() => router.push('/signup')} hitSlop={8}>
            <Text style={[ui.link, s.bigLink]}>Create a new account</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={forgotPassword} hitSlop={8}>
            <Text style={[ui.link, s.bigLink]}>Forgot password?</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={s.bottom}>
        <Text style={s.terms}>
          By using this app, you agree to <Text style={s.termsBold}>Terms of Use</Text> and{' '}
          <Text style={s.termsBold}>Privacy Policy</Text>
        </Text>
      </View>
    </AuthScreen>
  );
}

const s = StyleSheet.create({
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
  form: { width: '100%', marginTop: 28 },
  googleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    backgroundColor: '#fff',
    borderRadius: 14,
    height: 58,
  },
  googleBtnText: { color: '#111', fontSize: 20, fontWeight: '800' },
  cardsRow: { flexDirection: 'row', gap: 12 },
  card: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.2,
    borderColor: '#d9d9d9',
    borderRadius: 16,
    paddingHorizontal: 12,
    height: 72,
  },
  cardTextBox: { flex: 1, marginLeft: 10, alignItems: 'center' },
  cardTitle: { color: '#fff', fontSize: 17, fontWeight: '800' },
  cardSub: { color: '#ddd', fontSize: 11.5, marginTop: 3 },
  linkRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 24 },
  bigLink: { fontSize: 16 },
  bottom: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', width: '100%', paddingTop: 34 },
  terms: { color: '#aaa', fontSize: 12.5, textAlign: 'center', lineHeight: 18 },
  termsBold: { color: '#fff', fontWeight: '700' },
});
