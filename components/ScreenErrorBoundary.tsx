// components/ScreenErrorBoundary.tsx
// =====================================================================
// AUTO-RESET: koi ek screen crash ho to poori app band / safed nahi hogi.
//
// - Pehli baar error: screen chup-chap 0.3 sec me khud dobara ban jati hai (user ko pata bhi nahi chalta).
// - 10 sec ke andar dobara error: chhota page "Try again" / "Go back" ke saath.
// - Sirf wahi screen reset hoti hai; neeche ki screens, live mini box, audio sab chalte rehte hain.
//
// ScreenDepthGate har Stack screen ko isse wrap karta hai (alag se kuch lagana nahi padta).
// =====================================================================
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { router } from 'expo-router';

const AUTO_RETRY_GAP_MS = 10000;

type Props = { children: React.ReactNode; name?: string };
type State = { error: any; resetKey: number };

export default class ScreenErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null, resetKey: 0 };
  lastAutoReset = 0;
  timer: any = null;

  static getDerivedStateFromError(error: any) {
    return { error };
  }

  componentDidCatch(error: any) {
    try {
      // eslint-disable-next-line no-console
      console.warn('[ScreenErrorBoundary]', this.props.name, error?.message || error);
    } catch (_) {}
    const now = Date.now();
    if (now - this.lastAutoReset > AUTO_RETRY_GAP_MS) {
      this.lastAutoReset = now;
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(this.reset, 300);
    }
  }

  componentWillUnmount() {
    if (this.timer) clearTimeout(this.timer);
  }

  reset = () => {
    this.timer = null;
    this.setState((s) => ({ error: null, resetKey: s.resetKey + 1 }));
  };

  goBack = () => {
    try {
      if (router.canGoBack()) router.back();
      else router.replace('/' as any);
    } catch (_) {
      this.reset();
    }
  };

  render() {
    if (this.state.error) {
      // auto-retry chal raha hai: sirf kaala page (flash nahi)
      // (componentDidCatch render ke baad chalta hai, isliye yahi shart yahan bhi)
      if (this.timer || Date.now() - this.lastAutoReset > AUTO_RETRY_GAP_MS) return <View style={s.box} />;
      return (
        <View style={s.box}>
          <Text style={s.title}>Something went wrong</Text>
          <Text style={s.sub}>Please try again.</Text>
          <View style={s.row}>
            <TouchableOpacity onPress={this.reset} style={[s.btn, s.btnMain]}>
              <Text style={s.btnMainTxt}>Try again</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={this.goBack} style={[s.btn, s.btnAlt]}>
              <Text style={s.btnAltTxt}>Go back</Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    }
    return <React.Fragment key={this.state.resetKey}>{this.props.children}</React.Fragment>;
  }
}

const s = StyleSheet.create({
  box: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', padding: 24 },
  title: { color: '#fff', fontSize: 18, fontWeight: '700', marginBottom: 8 },
  sub: { color: '#aaa', fontSize: 14, textAlign: 'center', marginBottom: 20 },
  row: { flexDirection: 'row' },
  btn: { paddingHorizontal: 24, paddingVertical: 12, borderRadius: 24, marginHorizontal: 6 },
  btnMain: { backgroundColor: '#f1c40f' },
  btnMainTxt: { color: '#000', fontWeight: '700' },
  btnAlt: { borderWidth: 1, borderColor: '#555' },
  btnAltTxt: { color: '#fff', fontWeight: '600' },
});
