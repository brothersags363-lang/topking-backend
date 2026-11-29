// SafeView: react-native ka SafeAreaView deprecate ho gaya (warning aata tha).
// Ye bilkul purane jaisa chalta hai: iOS par notch/home-bar ki safe padding,
// Android par plain View (react-native ka SafeAreaView bhi Android par kuch nahi karta tha),
// isliye kisi screen ka layout nahi khiskta.
import React from 'react';
import { Platform, View, ViewProps } from 'react-native';
import { SafeAreaView as CtxSafeAreaView } from 'react-native-safe-area-context';

export default function SafeView(props: ViewProps & { children?: React.ReactNode }) {
  if (Platform.OS === 'ios') return <CtxSafeAreaView edges={['top', 'left', 'right', 'bottom']} {...(props as any)} />;
  return <View {...props} />;
}
