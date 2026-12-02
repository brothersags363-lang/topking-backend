// Login / Signup / Phone / Username pages ka common UI (ek jaisa look, screenshot wala design)
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { forwardRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TouchableOpacity,
  View,
} from 'react-native';

export const YELLOW = '#FFEB00';
const TOP = Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 44;

export function AuthScreen({
  children,
  onBack,
  title,
  center,
}: {
  children: React.ReactNode;
  onBack?: () => void;
  title?: string;
  center?: boolean;
}) {
  return (
    <LinearGradient colors={['#2d2d2d', '#1b1b1b']} style={{ flex: 1 }}>
      <StatusBar barStyle="light-content" backgroundColor="#2d2d2d" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {onBack ? (
          <View style={[ui.topBar, { paddingTop: TOP + 6 }]}>
            <TouchableOpacity onPress={onBack} hitSlop={14} style={ui.backBtn}>
              <Ionicons name="chevron-back" size={28} color="#fff" />
            </TouchableOpacity>
            {!!title && <Text style={ui.topTitle}>{title}</Text>}
            <View style={{ width: 40 }} />
          </View>
        ) : null}
        <ScrollView
          contentContainerStyle={[
            ui.scroll,
            { paddingTop: onBack ? 18 : TOP + 36 },
            center && { alignItems: 'center' },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}

type FieldProps = TextInputProps & { icon: any; secure?: boolean; right?: React.ReactNode; prefix?: string };

export const Field = forwardRef<TextInput, FieldProps>(function Field({ icon, secure, right, prefix, style, ...rest }, ref) {
  const [show, setShow] = useState(false);
  return (
    <View style={ui.inputRow}>
      <Ionicons name={icon} size={22} color="#9a9a9a" style={{ marginRight: 12 }} />
      {!!prefix && <Text style={ui.prefix}>{prefix}</Text>}
      <TextInput
        ref={ref}
        style={[ui.input, style]}
        placeholderTextColor="#777"
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry={secure ? !show : false}
        {...rest}
      />
      {secure ? (
        <TouchableOpacity onPress={() => setShow((s) => !s)} hitSlop={12}>
          <Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={24} color="#9a9a9a" />
        </TouchableOpacity>
      ) : (
        right
      )}
    </View>
  );
});

export function PrimaryButton({
  title,
  onPress,
  loading,
  disabled,
  style,
}: {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  style?: any;
}) {
  const off = disabled || loading;
  return (
    <TouchableOpacity
      style={[ui.mainBtn, off && !loading && { opacity: 0.5 }, style]}
      activeOpacity={0.85}
      onPress={onPress}
      disabled={off}
    >
      {loading ? <ActivityIndicator color="#000" /> : <Text style={ui.mainBtnText}>{title}</Text>}
    </TouchableOpacity>
  );
}

export function OrDivider({ text }: { text: string }) {
  return (
    <View style={ui.orRow}>
      <View style={ui.orLine} />
      <Text style={ui.orText}>{text}</Text>
      <View style={ui.orLine} />
    </View>
  );
}

export function Heading({ title, sub }: { title: string; sub?: string }) {
  return (
    <View style={{ marginBottom: 22 }}>
      <Text style={ui.h1}>{title}</Text>
      {!!sub && <Text style={ui.sub}>{sub}</Text>}
    </View>
  );
}

export const ui = StyleSheet.create({
  scroll: { flexGrow: 1, paddingHorizontal: 22, paddingBottom: 30 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10 },
  backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  topTitle: { color: '#fff', fontSize: 17, fontWeight: '700' },
  h1: { color: '#fff', fontSize: 26, fontWeight: '800' },
  sub: { color: '#aaa', fontSize: 14.5, marginTop: 8, lineHeight: 20 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.2,
    borderColor: '#d9d9d9',
    borderRadius: 14,
    paddingHorizontal: 18,
    height: 60,
    marginBottom: 14,
  },
  prefix: { color: '#fff', fontSize: 19, marginRight: 10, fontWeight: '600' },
  input: { flex: 1, color: '#fff', fontSize: 19, paddingVertical: 0 },
  mainBtn: {
    backgroundColor: YELLOW,
    borderRadius: 14,
    height: 58,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  mainBtnText: { color: '#111', fontSize: 20, fontWeight: '800' },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 20 },
  orLine: { flex: 1, height: 1, backgroundColor: '#555' },
  orText: { color: '#aaa', fontSize: 15 },
  link: { color: '#ddd', fontSize: 15, fontWeight: '700' },
  linkY: { color: YELLOW, fontSize: 15, fontWeight: '700' },
  note: { color: '#999', fontSize: 13, marginTop: 10, lineHeight: 18 },
});
