import { onAuthStateChanged, signInWithPhoneNumber } from '@react-native-firebase/auth';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { AuthScreen, Field, Heading, PrimaryButton, YELLOW, ui } from '../components/auth/AuthUI';
import {
  OTP_PER_DAY,
  finishLogin,
  friendlyAuthError,
  guardBanned,
  loginLock,
  otpLeft,
  takeOtpSlot,
} from '../utils/authFlow';
import { useRouter } from '../utils/safeRouter';
import { auth } from './firebaseConfig';

const RESEND_SEC = 60;

// Phone Number login (+91). Ek device se ek din me sirf 2 OTP (server + phone dono jagah limit).
export default function LoginPhoneScreen() {
  const router = useRouter();
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'' | 'send' | 'verify'>('');
  const [left, setLeft] = useState<number | null>(null);
  const [timer, setTimer] = useState(0);
  const confirmRef = useRef<any>(null);
  const otpRef = useRef<TextInput>(null);
  const doneRef = useRef(false);

  useEffect(() => {
    otpLeft().then(setLeft).catch(() => {});
  }, []);

  // resend countdown
  useEffect(() => {
    if (timer <= 0) return;
    const t = setTimeout(() => setTimer((x) => x - 1), 1000);
    return () => clearTimeout(t);
  }, [timer]);

  // Android kabhi SMS khud padh ke seedha login kar deta hai (OTP likhne ki zarurat nahi)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      if (user && user.phoneNumber && confirmRef.current && !doneRef.current) {
        doneRef.current = true;
        loginLock.busy = true;
        setBusy('verify');
        finishLogin(router, user, 'user' + String(user.phoneNumber).slice(-4))
          .catch(() => {})
          .finally(() => setBusy(''));
      }
    });
    return unsub;
  }, []);

  // OTP screen par rehne tak lock band (warna auto-login par login page bhi redirect karta). Page chhodte hi khol do.
  useEffect(() => () => { loginLock.busy = false; }, []);

  const backToPhone = () => {
    confirmRef.current = null;
    loginLock.busy = false;
    setStep('phone');
    setCode('');
  };

  const sendOtp = async () => {
    if (busy) return;
    if (!/^[6-9]\d{9}$/.test(phone)) return Alert.alert('Phone Number', 'Enter a valid 10-digit mobile number.');
    if (left === 0) return Alert.alert('OTP Limit', `You can request only ${OTP_PER_DAY} OTPs per day on this device. Try again tomorrow, or log in with Google / Username.`);

    setBusy('send');
    loginLock.busy = true;
    try {
      if (await guardBanned()) return;
      const slot = await takeOtpSlot(phone);
      setLeft(slot.left);
      if (!slot.ok) {
        Alert.alert('OTP Limit', slot.message);
        return;
      }
      confirmRef.current = await signInWithPhoneNumber(auth, `+91${phone}`);
      setCode('');
      setStep('otp');
      setTimer(RESEND_SEC);
      setTimeout(() => otpRef.current?.focus(), 300);
    } catch (e: any) {
      Alert.alert('OTP Error', friendlyAuthError(e?.code, e?.message));
    } finally {
      setBusy('');
      if (!confirmRef.current) loginLock.busy = false; // OTP gaya to lock rehne do
    }
  };

  const verify = async (c = code) => {
    if (busy || doneRef.current) return;
    if (c.length !== 6) return Alert.alert('OTP', 'Enter the 6-digit OTP.');
    if (!confirmRef.current) return backToPhone();
    setBusy('verify');
    loginLock.busy = true;
    try {
      const cred = await confirmRef.current.confirm(c);
      const user = (cred && cred.user) || auth.currentUser;
      if (!user) throw new Error('Login failed. Please try again.');
      if (doneRef.current) return; // auto-verify pehle hi kar chuka
      doneRef.current = true;
      await finishLogin(router, user, 'user' + phone.slice(-4));
    } catch (e: any) {
      doneRef.current = false;
      setCode('');
      Alert.alert('OTP Error', friendlyAuthError(e?.code, e?.message));
    } finally {
      setBusy('');
    }
  };

  const onCode = (t: string) => {
    const c = t.replace(/\D/g, '').slice(0, 6);
    setCode(c);
    if (c.length === 6) verify(c); // 6 digit hote hi khud verify
  };

  const leftText =
    left === null ? '' : left === 0 ? 'No OTP left today on this device' : `${left} of ${OTP_PER_DAY} OTPs left today`;

  if (step === 'otp') {
    return (
      <AuthScreen onBack={backToPhone} title="Verify">
        <Heading title="Enter OTP" sub={`We sent a 6-digit code to +91 ${phone}`} />

        <Pressable onPress={() => otpRef.current?.focus()} style={s.boxes}>
          {Array.from({ length: 6 }).map((_, i) => {
            const ch = code[i] || '';
            const active = i === code.length && !busy;
            return (
              <View key={i} style={[s.box, active && s.boxActive, !!ch && s.boxFilled]}>
                <Text style={s.boxText}>{ch}</Text>
              </View>
            );
          })}
        </Pressable>
        <TextInput
          ref={otpRef}
          value={code}
          onChangeText={onCode}
          keyboardType="number-pad"
          maxLength={6}
          textContentType="oneTimeCode"
          autoComplete="sms-otp"
          style={s.hidden}
          caretHidden
        />

        <PrimaryButton title="Verify & Log In" onPress={() => verify()} loading={busy === 'verify'} disabled={code.length !== 6} />

        <View style={s.resendRow}>
          {timer > 0 ? (
            <Text style={ui.note}>Resend OTP in {timer}s</Text>
          ) : left === 0 ? (
            <Text style={ui.note}>No OTP left today. Try tomorrow or use Google / Username.</Text>
          ) : (
            <TouchableOpacity onPress={sendOtp} disabled={!!busy} hitSlop={10}>
              <Text style={ui.linkY}>Resend OTP</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={backToPhone} hitSlop={10}>
            <Text style={ui.link}>Change number</Text>
          </TouchableOpacity>
        </View>
        {!!leftText && <Text style={[ui.note, { textAlign: 'center', marginTop: 18 }]}>{leftText}</Text>}
      </AuthScreen>
    );
  }

  return (
    <AuthScreen onBack={() => router.back()} title="Phone Number">
      <Heading title="Login with Mobile Number" sub="We'll send you a 6-digit OTP by SMS." />
      <Field
        icon="call-outline"
        prefix="+91"
        value={phone}
        onChangeText={(t) => setPhone(t.replace(/\D/g, '').slice(0, 10))}
        keyboardType="number-pad"
        maxLength={10}
        placeholder="Mobile number"
        autoFocus
        returnKeyType="done"
        onSubmitEditing={sendOtp}
        textContentType="telephoneNumber"
        autoComplete="tel"
      />
      <PrimaryButton title="Send OTP" onPress={sendOtp} loading={busy === 'send'} disabled={phone.length !== 10 || left === 0} />
      <Text style={[ui.note, { textAlign: 'center', marginTop: 16 }]}>
        {leftText ? `${leftText}. ` : ''}Max {OTP_PER_DAY} OTPs per day on one device.
      </Text>
      <TouchableOpacity onPress={() => router.replace('/loginUsername')} style={{ marginTop: 26, alignSelf: 'center' }} hitSlop={10}>
        <Text style={ui.linkY}>Login with Username instead</Text>
      </TouchableOpacity>
    </AuthScreen>
  );
}

const s = StyleSheet.create({
  boxes: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 22 },
  box: {
    width: 48,
    height: 58,
    borderRadius: 12,
    borderWidth: 1.2,
    borderColor: '#666',
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxActive: { borderColor: YELLOW, borderWidth: 2 },
  boxFilled: { borderColor: '#d9d9d9' },
  boxText: { color: '#fff', fontSize: 24, fontWeight: '800' },
  hidden: { position: 'absolute', opacity: 0, width: 1, height: 1 },
  resendRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 20 },
});
