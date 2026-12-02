import React, { useRef, useState } from 'react';
import { Alert, Text, TextInput } from 'react-native';
import { AuthScreen, Field, Heading, PrimaryButton, ui } from '../components/auth/AuthUI';
import { setLoginPassword } from '../utils/authFlow';
import { useRouter } from '../utils/safeRouter';
import { auth } from './firebaseConfig';

// Edit Profile -> Password: naya password banao / badlo (username + password login ke liye)
export default function SetPasswordScreen() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const confRef = useRef<TextInput>(null);

  const save = async () => {
    if (loading) return;
    if (!auth.currentUser) return router.replace('/login');
    if (password.length < 6) return Alert.alert('Password', 'Password must be at least 6 characters.');
    if (password !== confirm) return Alert.alert('Password', 'Both passwords must match.');
    setLoading(true);
    try {
      await setLoginPassword(password);
      Alert.alert('Done', 'Password saved. Now you can log in with your username and this password.', [
        { text: 'OK', onPress: () => router.back() },
      ]);
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not save the password. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthScreen onBack={() => router.back()} title="Password">
      <Heading title="Set password" sub="Use your username and this password to log in — like Instagram." />
      <Field
        icon="lock-closed-outline"
        secure
        value={password}
        onChangeText={setPassword}
        placeholder="New password (min 6)"
        autoFocus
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
        returnKeyType="done"
        onSubmitEditing={save}
        textContentType="newPassword"
        autoComplete="password-new"
      />
      {!!confirm && confirm !== password && (
        <Text style={[ui.note, { color: '#ff6b6b', marginTop: -6, marginBottom: 8 }]}>Passwords don't match</Text>
      )}
      <PrimaryButton title="Save Password" onPress={save} loading={loading} disabled={password.length < 6 || password !== confirm} />
    </AuthScreen>
  );
}
