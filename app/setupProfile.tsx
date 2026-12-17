import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { launchImageLibraryAsync } from '../utils/pickMedia'; // purane Android par Play services me na atke
import { Stack } from 'expo-router';
import { signOut } from '@react-native-firebase/auth';
import { collection, doc, getDoc, getDocs, limit, query, setDoc, where } from '@react-native-firebase/firestore';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import Image from '../components/FastImage'; // MEMORY/CRASH FIX: expo-image (downsample + cache) instead of RN Image
import SafeAreaView from '../components/SafeView';
import { YELLOW } from '../components/auth/AuthUI';
import { uploadDpToR2 } from '../utils/api';
import { setLoginPassword } from '../utils/authFlow';
import { NAME_MAX, USERNAME_MAX, sanitizeName, sanitizeUsername, validateName, validateUsername } from '../utils/profileHelpers';
import { useRouter } from '../utils/safeRouter';
import { scopedBackHandler } from '../utils/scopedBack';
import { auth, db } from './firebaseConfig';
import { releaseSession } from '../utils/session';

type Avail = 'idle' | 'checking' | 'ok' | 'taken' | 'invalid';

// Naya account ke baad (Google / Phone / Email / Username sab): photo, name, username, password
// Username zaroori. Password: phone wale account me zaroori (warna sirf OTP se login), baaki me optional.
export default function SetupProfileScreen() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [photo, setPhoto] = useState('');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [avail, setAvail] = useState<Avail>('idle');
  const [availMsg, setAvailMsg] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [hasPassword, setHasPassword] = useState(true);
  const [phoneOnly, setPhoneOnly] = useState(false);
  const checkSeq = useRef(0);
  const nameRef = useRef<TextInput>(null);
  const passRef = useRef<TextInput>(null);

  // Back se setup band na ho
  useEffect(() => {
    const sub = scopedBackHandler('/setupProfile', 'hardwareBackPress', () => true);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const user = auth.currentUser;
    if (!user) {
      router.replace('/login');
      return;
    }
    const providers = (user.providerData || []).map((p: any) => p.providerId);
    setPhoneOnly(providers.length > 0 && providers.every((p: string) => p === 'phone'));

    getDoc(doc(db, 'users', user.uid))
      .then((snap) => {
        if (cancelled) return;
        const d: any = snap.exists() ? snap.data() : {};
        setUsername(sanitizeUsername(d.username || '')); // suggestion (badal sakte ho)
        setName(sanitizeName(d.name || user.displayName || ''));
        setPhoto(d.profileImg || user.photoURL || '');
        setHasPassword(d.passwordSet === true || providers.includes('password'));
        setReady(true);
      })
      .catch(() => !cancelled && setReady(true));
    return () => {
      cancelled = true;
    };
  }, []);

  // Username turant check: format + koi aur use to nahi kar raha (400ms ruk ke)
  useEffect(() => {
    if (!ready) return;
    const u = username;
    if (!u) {
      setAvail('idle');
      setAvailMsg('');
      return;
    }
    const err = validateUsername(u);
    if (err) {
      setAvail('invalid');
      setAvailMsg(err);
      return;
    }
    setAvail('checking');
    setAvailMsg('');
    const seq = ++checkSeq.current;
    const t = setTimeout(async () => {
      try {
        const snap = await getDocs(query(collection(db, 'users'), where('username', '==', u), limit(2)));
        if (seq !== checkSeq.current) return;
        const me = auth.currentUser?.uid;
        const taken = snap.docs.some((d) => d.id !== me);
        setAvail(taken ? 'taken' : 'ok');
        setAvailMsg(taken ? 'This username is already taken.' : 'Username available');
      } catch (e) {
        if (seq === checkSeq.current) setAvail('idle');
      }
    }, 400);
    return () => clearTimeout(t);
  }, [username, ready]);

  const pickImage = async () => {
    const result = await launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (!result.canceled) setPhoto(result.assets[0].uri);
  };

  const needPassword = !hasPassword && phoneOnly;

  const save = async () => {
    if (saving) return;
    const user = auth.currentUser;
    if (!user) return;

    const u = sanitizeUsername(username);
    const uErr = u ? validateUsername(u) : 'Choose a username.';
    if (uErr) return Alert.alert('Username', uErr);
    if (avail === 'taken') return Alert.alert('Username', 'This username is already taken. Try another.');

    const cleanName = sanitizeName(name).trim();
    if (cleanName) {
      const nErr = validateName(cleanName);
      if (nErr) return Alert.alert('Name', nErr);
    }

    if (!hasPassword) {
      if (needPassword && password.length < 6) {
        return Alert.alert('Password', 'Create a password (min 6 characters) so you can also log in with your username.');
      }
      if (password && password.length < 6) return Alert.alert('Password', 'Password must be at least 6 characters.');
    }

    setSaving(true);
    try {
      // username pakka free? (photo upload ke saath parallel)
      const [taken, imageUrl] = await Promise.all([
        getDocs(query(collection(db, 'users'), where('username', '==', u), limit(2))).then((s) =>
          s.docs.some((d) => d.id !== user.uid)
        ),
        photo && photo.startsWith('file://') ? uploadDpToR2(photo) : Promise.resolve(photo),
      ]);
      if (taken) {
        setAvail('taken');
        setAvailMsg('This username is already taken.');
        Alert.alert('Username', 'This username was just taken. Try another.');
        return;
      }

      if (!hasPassword && password) await setLoginPassword(password);

      // PERMISSION FIX: setup adhoora hai par doc me usernameSet:false nahi (server ne pehle doc banaya)
      // -> rules username ko "badalna" (14 din lock) maante the -> "permission denied". Pehle flag likho.
      try {
        const cur: any = (await getDoc(doc(db, 'users', user.uid))).data() || {};
        if (cur.usernameSet !== false && cur.profileSetupDone !== true && cur.username !== u) {
          await setDoc(doc(db, 'users', user.uid), { usernameSet: false }, { merge: true });
        }
      } catch (e) {}

      await setDoc(
        doc(db, 'users', user.uid),
        {
          username: u,
          name: cleanName || u,
          profileImg: imageUrl || '',
          usernameSet: true,
          profileSetupDone: true,
        },
        { merge: true }
      );
      router.replace('/profile');
    } catch (error: any) {
      Alert.alert('Error', error?.userMessage || error?.message || 'Could not save the profile. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const switchAccount = () =>
    Alert.alert('Use another account?', 'You will be logged out.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log out',
        style: 'destructive',
        onPress: async () => {
          await releaseSession(); // EK ID = EK PHONE: lock chhodo
          await signOut(auth).catch(() => {});
          router.replace('/login');
        },
      },
    ]);

  const availColor = avail === 'ok' ? '#2ecc71' : avail === 'taken' || avail === 'invalid' ? '#ff6b6b' : '#888';
  const canSave = ready && !saving && !!username && avail !== 'taken' && avail !== 'invalid' && (!needPassword || password.length >= 6);

  return (
    <SafeAreaView style={s.container}>
      <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
      <StatusBar backgroundColor="#111" barStyle="light-content" />

      {!ready ? (
        <View style={s.center}>
          <ActivityIndicator size="large" color={YELLOW} />
        </View>
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Text style={s.h1}>Create your profile</Text>
            <Text style={s.sub}>Add a photo, your name and a username. You can change these later.</Text>

            <TouchableOpacity activeOpacity={0.85} onPress={pickImage} style={s.avatarWrap}>
              {photo ? (
                <Image source={{ uri: photo }} style={s.avatar} />
              ) : (
                <View style={[s.avatar, s.avatarEmpty]}>
                  <Ionicons name="person" size={58} color="#555" />
                </View>
              )}
              <View style={s.camBadge}>
                <Ionicons name="camera" size={18} color="#000" />
              </View>
            </TouchableOpacity>
            <TouchableOpacity onPress={pickImage}>
              <Text style={s.photoLink}>{photo ? 'Change photo' : 'Add profile photo'}</Text>
            </TouchableOpacity>

            {/* USERNAME */}
            <Text style={s.label}>Username</Text>
            <View style={[s.inputRow, avail === 'ok' && { borderColor: '#2ecc71' }, (avail === 'taken' || avail === 'invalid') && { borderColor: '#ff6b6b' }]}>
              <Text style={s.at}>@</Text>
              <TextInput
                style={s.input}
                value={username}
                onChangeText={(t) => setUsername(sanitizeUsername(t))}
                maxLength={USERNAME_MAX}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="username"
                placeholderTextColor="#666"
                returnKeyType="next"
                onSubmitEditing={() => nameRef.current?.focus()}
              />
              {avail === 'checking' ? (
                <ActivityIndicator size="small" color="#888" />
              ) : avail === 'ok' ? (
                <Ionicons name="checkmark-circle" size={22} color="#2ecc71" />
              ) : avail === 'taken' || avail === 'invalid' ? (
                <Ionicons name="close-circle" size={22} color="#ff6b6b" />
              ) : null}
            </View>
            <Text style={[s.helper, { color: availColor }]}>
              {availMsg || 'Letters, numbers, dot (.) and underscore (_)'}
            </Text>

            {/* NAME */}
            <Text style={s.label}>Name</Text>
            <View style={s.inputRow}>
              <TextInput
                ref={nameRef}
                style={s.input}
                value={name}
                onChangeText={(t) => setName(sanitizeName(t))}
                maxLength={NAME_MAX}
                autoCorrect={false}
                placeholder="Your name"
                placeholderTextColor="#666"
                returnKeyType={hasPassword ? 'done' : 'next'}
                onSubmitEditing={() => (hasPassword ? save() : passRef.current?.focus())}
              />
              <Text style={s.count}>{name.length}/{NAME_MAX}</Text>
            </View>

            {/* PASSWORD (jinke paas abhi nahi) */}
            {!hasPassword && (
              <>
                <Text style={s.label}>Password {needPassword ? '' : '(optional)'}</Text>
                <View style={s.inputRow}>
                  <TextInput
                    ref={passRef}
                    style={s.input}
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry={!showPass}
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder="Create password (min 6)"
                    placeholderTextColor="#666"
                    returnKeyType="done"
                    onSubmitEditing={save}
                    textContentType="newPassword"
                    autoComplete="password-new"
                  />
                  <TouchableOpacity onPress={() => setShowPass((x) => !x)} hitSlop={12}>
                    <Ionicons name={showPass ? 'eye-off-outline' : 'eye-outline'} size={22} color="#888" />
                  </TouchableOpacity>
                </View>
                <Text style={s.helper}>With this password you can log in using your username — no OTP needed.</Text>
              </>
            )}

            <TouchableOpacity style={[s.saveBtn, !canSave && { opacity: 0.5 }]} onPress={save} disabled={!canSave} activeOpacity={0.85}>
              {saving ? <ActivityIndicator color="#000" /> : <Text style={s.saveText}>Done</Text>}
            </TouchableOpacity>

            <TouchableOpacity onPress={switchAccount} style={{ marginTop: 22 }} hitSlop={10}>
              <Text style={s.switchText}>Use another account</Text>
            </TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#111' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  scroll: {
    paddingHorizontal: 24,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 24 : 30,
    paddingBottom: 50,
  },
  h1: { color: '#fff', fontSize: 26, fontWeight: '800', textAlign: 'center' },
  sub: { color: '#999', fontSize: 14, textAlign: 'center', marginTop: 8, lineHeight: 20 },
  avatarWrap: { alignSelf: 'center', marginTop: 26 },
  avatar: { width: 120, height: 120, borderRadius: 60, backgroundColor: '#222' },
  avatarEmpty: { alignItems: 'center', justifyContent: 'center' },
  camBadge: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: YELLOW,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#111',
  },
  photoLink: { color: YELLOW, textAlign: 'center', fontWeight: '700', marginTop: 12, fontSize: 15 },
  label: { fontSize: 13, color: '#aaa', marginTop: 22, marginBottom: 8, fontWeight: '600' },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.2,
    borderColor: '#3a3a3a',
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 54,
    backgroundColor: '#1a1a1a',
  },
  at: { color: '#888', fontSize: 18, marginRight: 4, fontWeight: '700' },
  input: { flex: 1, color: '#fff', fontSize: 17, paddingVertical: 0 },
  count: { color: '#666', fontSize: 12 },
  helper: { fontSize: 12, color: '#777', marginTop: 6 },
  saveBtn: { backgroundColor: YELLOW, borderRadius: 14, height: 56, alignItems: 'center', justifyContent: 'center', marginTop: 32 },
  saveText: { color: '#000', fontSize: 18, fontWeight: '800' },
  switchText: { color: '#999', textAlign: 'center', fontSize: 14, fontWeight: '600' },
});
