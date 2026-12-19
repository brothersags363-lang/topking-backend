// components/ForceUpdate.js
// =====================================================================
// ZABARDASTI UPDATE (bajat + crash fix sab tak pahunche)
// App khulte hi server se poochhta hai: kam se kam kaunsa version chahiye.
//   Render env:  MIN_VERSION_CODE   (isse purana -> app band, sirf "Update" button)
//                LATEST_VERSION_CODE (isse purana -> "Naya update aaya" chhota popup, "Later" bhi)
// Firebase ka koi read / write nahi. Server na mile to app normal chalti hai (kabhi atke nahi).
// =====================================================================
import React, { useEffect, useState } from 'react';
import { Linking, Modal, Platform, Text, TouchableOpacity, View } from 'react-native';
import * as Application from 'expo-application';
import { API_BASE } from '../utils/api';

const PKG = 'com.gufran.topking';
const openStore = () => {
  Linking.openURL(`market://details?id=${PKG}`).catch(() =>
    Linking.openURL(`https://play.google.com/store/apps/details?id=${PKG}`).catch(() => {})
  );
};

export function myVersionCode() {
  return Number(Application.nativeBuildVersion || 0) || 0;
}

export default function ForceUpdate() {
  const [mode, setMode] = useState(null); // 'force' | 'soft' | null

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    let dead = false;
    const check = async () => {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 8000);
        const r = await fetch(API_BASE + '/app/config', { signal: ctrl.signal }).finally(() => clearTimeout(t));
        const j = await r.json();
        const mine = myVersionCode();
        if (dead || !mine) return;
        const min = Number(j && j.minVersionCode) || 0;
        const latest = Number(j && j.latestVersionCode) || 0;
        if (min && mine < min) setMode('force');
        else if (latest && mine < latest) setMode('soft');
      } catch (_) {}
    };
    const t = setTimeout(check, 2500); // app khulne ki raftaar par asar nahi
    return () => { dead = true; clearTimeout(t); };
  }, []);

  if (!mode) return null;
  const force = mode === 'force';
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => { if (!force) setMode(null); }}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center', padding: 28 }}>
        <View style={{ width: '100%', backgroundColor: '#1d1530', borderRadius: 18, padding: 22, alignItems: 'center' }}>
          <Text style={{ fontSize: 40 }}>🚀</Text>
          <Text style={{ color: '#fff', fontSize: 19, fontWeight: '800', marginTop: 8, textAlign: 'center' }}>
            {force ? 'Update zaroori hai' : 'Naya update aaya hai'}
          </Text>
          <Text style={{ color: '#cfc8e6', fontSize: 14, marginTop: 8, textAlign: 'center', lineHeight: 20 }}>
            {force
              ? 'TopKing ka naya version aa gaya hai. Live, video aur sab kuch smooth chalane ke liye abhi update karo.'
              : 'Naye version me live aur video aur bhi smooth hai. Update kar lo.'}
          </Text>
          <TouchableOpacity onPress={openStore} activeOpacity={0.85}
            style={{ marginTop: 18, backgroundColor: '#FF2D55', borderRadius: 24, paddingVertical: 12, width: '100%', alignItems: 'center' }}>
            <Text style={{ color: '#fff', fontSize: 16, fontWeight: '800' }}>Update</Text>
          </TouchableOpacity>
          {!force ? (
            <TouchableOpacity onPress={() => setMode(null)} style={{ marginTop: 12, padding: 6 }}>
              <Text style={{ color: '#9a90b8', fontSize: 14 }}>Later</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}
