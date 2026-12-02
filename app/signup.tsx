import { createUserWithEmailAndPassword } from '@react-native-firebase/auth';
import React, { useRef, useState } from 'react';
import { Alert, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { AuthScreen, Field, Heading, PrimaryButton, ui } from '../components/auth/AuthUI';
import { finishLogin, friendlyAuthError, guardBanned, loginLock, setLoginPassword } from '../utils/authFlow';
import { useRouter } from '../utils/safeRouter';
import { auth } from './firebaseConfig';

// Naya account: Email + Password -> agle page par photo, name, username (setupProfile)
export default function SignupScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const passRef = useRef<TextInput>(null);
  const confRef = useRef<TextInput>(null);

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());

  const signup = async () => {
    if (loading || loginLock.busy) return;
    const em = email.trim().toLowerCase();
    if (!emailOk) return Alert.alert('Email', 'Enter a valid email.');
    if (password.length < 6) return Alert.alert('Password', 'Password must be at least 6 characters.');
    if (password !== confirm) return Alert.alert('Password', 'Both passwords must match.');

    setLoading(true);
    loginLock.busy = true;
    try {
      if (await guardBanned()) return;
      const result = await createUserWithEmailAndPassword(auth, em, password);
      // Isi password se Username login bhi chale (background me, wait nahi)
      setLoginPassword(password).catch(() => {});
      await finishLogin(router, result.user, em.split('@')[0]); // -> setupProfile
    } catch (e: any) {
      Alert.alert('Sign Up Error', friendlyAuthError(e?.code, e?.message));
    } finally {
      setLoading(false);
      loginLock.busy = false;
    }
  };

  return (
    <AuthScreen onBack={() => router.back()} title="Create account">
      <Heading title="Create a new account" sub="Next you'll add your photo, name and username." />
      <Field
        icon="mail-outline"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        placeholder="Email"
        autoFocus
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
        placeholder="Password (min 6)"
        returnKeyType="next"
        onSubmitEditing={() => confRef.current?.focus()}
        textContentType="newPassword"
        autoComplete="password-new"
      />
      <Field
        ref={confRef}
        icon="lock-closed-outline"
        secure
        value={confirm}
        onChangeText={setConfirm}
        placeholder="Confirm password"
        returnKeyType="go"
        onSubmitEditing={signup}
        textContentType="newPassword"
        autoComplete="password-new"
      />
      {!!confirm && confirm !== password && (
        <Text style={[ui.note, { color: '#ff6b6b', marginTop: -6, marginBottom: 8 }]}>Passwords don't match</Text>
      )}
      <PrimaryButton title="Next" onPress={signup} loading={loading} disabled={!emailOk || password.length < 6 || password !== confirm} />

      <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: 24 }}>
        <Text style={{ color: '#aaa', fontSize: 15 }}>Already have an account? </Text>
        <TouchableOpacity onPress={() => router.back()} hitSlop={10}>
          <Text style={ui.linkY}>Log In</Text>
        </TouchableOpacity>
      </View>
    </AuthScreen>
  );
}
