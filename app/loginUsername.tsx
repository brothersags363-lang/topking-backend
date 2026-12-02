import { signInWithCustomToken } from '@react-native-firebase/auth';
import React, { useRef, useState } from 'react';
import { Alert, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { AuthScreen, Field, Heading, PrimaryButton, ui } from '../components/auth/AuthUI';
import { finishLogin, friendlyAuthError, guardBanned, loginLock, publicApi } from '../utils/authFlow';
import { useRouter } from '../utils/safeRouter';
import { auth } from './firebaseConfig';

// Instagram jaisa: Username + Password -> server password check karke custom token deta hai
export default function LoginUsernameScreen() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const passRef = useRef<TextInput>(null);

  const clean = (t: string) => t.replace(/^@+/, '').toLowerCase().replace(/[^a-z0-9._]/g, '').slice(0, 24);

  const login = async () => {
    if (loading || loginLock.busy) return;
    const u = clean(username);
    if (u.length < 3) return Alert.alert('Username', 'Enter your username.');
    if (password.length < 6) return Alert.alert('Password', 'Password must be at least 6 characters.');

    setLoading(true);
    loginLock.busy = true;
    try {
      if (await guardBanned()) return;
      const d = await publicApi('/auth/username-login', { username: u, password }, 30000);
      const cred = await signInWithCustomToken(auth, d.token);
      await finishLogin(router, cred.user, u);
    } catch (e: any) {
      const msg = e?.code && String(e.code).startsWith('auth/') ? friendlyAuthError(e.code, e.message) : e?.message;
      Alert.alert('Login Error', msg || 'Login failed. Please try again.');
    } finally {
      setLoading(false);
      loginLock.busy = false;
    }
  };

  return (
    <AuthScreen onBack={() => router.back()} title="Username">
      <Heading title="Login with Username" sub="Use the username and password you created in your profile." />
      <Field
        icon="person-outline"
        prefix="@"
        value={username}
        onChangeText={(t) => setUsername(clean(t))}
        placeholder="username"
        autoFocus
        returnKeyType="next"
        onSubmitEditing={() => passRef.current?.focus()}
        textContentType="username"
        autoComplete="username"
      />
      <Field
        ref={passRef}
        icon="lock-closed-outline"
        secure
        value={password}
        onChangeText={setPassword}
        placeholder="Password"
        returnKeyType="go"
        onSubmitEditing={login}
        textContentType="password"
        autoComplete="password"
      />
      <PrimaryButton title="Log In" onPress={login} loading={loading} disabled={username.length < 3 || password.length < 6} />

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 22 }}>
        <TouchableOpacity onPress={() => router.replace('/loginPhone')} hitSlop={10}>
          <Text style={ui.linkY}>Login with Phone</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() =>
            Alert.alert(
              'Forgot password?',
              'Log in with Google, Phone OTP or Email, then open Edit Profile and set a new password.'
            )
          }
          hitSlop={10}
        >
          <Text style={ui.link}>Forgot password?</Text>
        </TouchableOpacity>
      </View>
      <Text style={[ui.note, { textAlign: 'center', marginTop: 26 }]}>
        No password yet? Log in once with Google / Phone / Email and create one in the profile setup.
      </Text>
    </AuthScreen>
  );
}
