// Creator category verification (Tiki jaisa)
//  - Sirf WHITE tick (ya grey / blue) wale users category chun sakte hain
//  - Save -> server (/creator/category-apply) -> admin panel me review ke liye
//  - Admin approve kare -> profile par "🛡 Category" badge (tick jaisa hai waisa hi rehta hai)
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { doc, onSnapshot } from 'firebase/firestore';
import { useRouter } from '../utils/safeRouter';
import CategoryHeaderBg from '../components/CategoryHeaderBg';
import { callApi } from '../utils/api';
import { auth, db } from './firebaseConfig';
// @ts-ignore (JS file)
import { CREATOR_CATEGORIES, categoryOf } from '../constants/creatorCategories';

const YELLOW = '#FFE600';

const RIGHTS = [
  { icon: <Ionicons name="shield-checkmark" size={22} color="#F6E7B4" />, label: 'Verification\nBadge' },
  { icon: <Ionicons name="flame" size={22} color="#F6E7B4" />, label: 'Exclusive\nTraffic' },
  { icon: <MaterialCommunityIcons name="handshake" size={22} color="#F6E7B4" />, label: 'Official\nCooperation' },
  { icon: <Ionicons name="search" size={22} color="#F6E7B4" />, label: 'Search\nPriority' },
];

export default function CreatorCategoryScreen() {
  const router = useRouter();
  const uid = auth.currentUser?.uid;
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [picked, setPicked] = useState<string | null>(null); // abhi chuni (save nahi hui)
  const [sheet, setSheet] = useState(false);
  const [sheetPick, setSheetPick] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [congrats, setCongrats] = useState(false);

  useEffect(() => {
    if (!uid) return;
    const unsub = onSnapshot(
      doc(db, 'users', uid),
      (s) => {
        setUser(s.exists() ? s.data() : {});
        setLoading(false);
      },
      () => setLoading(false)
    );
    return () => unsub();
  }, [uid]);

  const hasTick = user?.verified === true; // white / grey / blue
  const saved: string | null = user?.creatorCategory || null;
  const current = picked || saved;
  const cat = categoryOf(current);
  const status: string = user?.categoryStatus || '';
  const changed = !!picked && picked !== saved;
  const canSave = hasTick && !!current && (changed || (!!saved && status === 'rejected'));

  const openSheet = () => {
    if (!hasTick) return;
    setSheetPick(current);
    setSheet(true);
  };

  const save = async () => {
    if (!canSave || saving) return;
    setSaving(true);
    try {
      await callApi('/creator/category-apply', { category: current });
      setPicked(null);
      setCongrats(true);
    } catch (e: any) {
      Alert.alert('Category', e?.message || 'Save nahi hua, dobara try karo');
    } finally {
      setSaving(false);
    }
  };

  const statusLine = useMemo(() => {
    if (!saved || changed) return null;
    if (user?.categoryVerified === true)
      return { color: '#2EE6A6', icon: 'checkmark-circle', text: 'Verified - aapke profile par official badge laga hai' };
    if (status === 'pending') return { color: '#FFC94D', icon: 'time', text: 'Admin review me hai - achha content banate raho' };
    if (status === 'rejected')
      return { color: '#FF6B6B', icon: 'close-circle', text: `Approve nahi hua: ${user?.categoryNote || 'content category se match nahi karta'}` };
    return null;
  }, [saved, changed, status, user?.categoryVerified, user?.categoryNote]);

  return (
    <View style={st.container}>
      <StatusBar barStyle="light-content" backgroundColor="#141414" />
      <CategoryHeaderBg />

      <TouchableOpacity style={st.back} onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
        <Ionicons name="arrow-back" size={26} color="#fff" />
      </TouchableOpacity>

      <ScrollView contentContainerStyle={{ paddingBottom: 150 }} showsVerticalScrollIndicator={false}>
        <Text style={st.bigTitle}>Creator category{'\n'}verification</Text>

        {loading ? (
          <ActivityIndicator color={YELLOW} style={{ marginTop: 40 }} />
        ) : (
          <>
            <View style={st.secRow}>
              <View style={st.secBar} />
              <Text style={st.secTitle}>Verified information</Text>
            </View>

            {hasTick ? (
              <TouchableOpacity style={st.catCard} activeOpacity={0.8} onPress={openSheet}>
                <Text style={st.catCardLabel}>Creator category</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={st.catCardValue}>{cat ? cat.label : 'Select'}</Text>
                  <Ionicons name="chevron-forward" size={16} color="#bbb" />
                </View>
              </TouchableOpacity>
            ) : (
              // WHITE tick ke bina band
              <View style={[st.catCard, st.lockCard]}>
                <Ionicons name="lock-closed" size={22} color={YELLOW} />
                <Text style={st.lockTitle}>Pehle White tick lo</Text>
                <Text style={st.lockTxt}>
                  White tick milne ke baad hi aap apni creator category chun sakte ho. Tick ke liye Creator Verification
                  ke steps pure karo.
                </Text>
                <TouchableOpacity style={st.lockBtn} onPress={() => router.push('/creator-verification' as any)}>
                  <Text style={st.lockBtnTxt}>Tick kaise milega</Text>
                </TouchableOpacity>
              </View>
            )}

            {!!statusLine && (
              <View style={st.statusRow}>
                <Ionicons name={statusLine.icon as any} size={15} color={statusLine.color} />
                <Text style={[st.statusTxt, { color: statusLine.color }]}>{statusLine.text}</Text>
              </View>
            )}

            <View style={st.rulesWrap}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={st.rulesTitle}>New rules</Text>
                <Ionicons name="help-circle-outline" size={14} color="#888" style={{ marginLeft: 4 }} />
              </View>
              <Text style={st.rulesTxt}>
                Apni category chuno aur Save karo. Hamari team aapke videos dekhegi - jab aapke 60% se zyada videos is
                category se match karenge, aapke profile par official category badge lag jayega.
              </Text>
            </View>

            <View style={st.secRow}>
              <View style={st.secBar} />
              <Text style={st.secTitle}>Verified rights and interests</Text>
            </View>
            <View style={st.rightsCard}>
              {RIGHTS.map((r) => (
                <View key={r.label} style={st.rightItem}>
                  <View style={st.rightIcon}>{r.icon}</View>
                  <Text style={st.rightLabel}>{r.label}</Text>
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>

      {/* Neeche: Save + description */}
      <View style={st.bottom}>
        <TouchableOpacity
          style={[st.saveBtn, !canSave && st.saveBtnOff]}
          activeOpacity={0.85}
          disabled={!canSave || saving}
          onPress={save}
        >
          {saving ? <ActivityIndicator color="#111" /> : <Text style={[st.saveTxt, !canSave && { color: '#3a3a10' }]}>Save</Text>}
        </TouchableOpacity>
        <TouchableOpacity style={st.descLink} onPress={() => router.push('/categoryDescription' as any)}>
          <Text style={st.descLinkTxt}>Category verification description</Text>
          <Ionicons name="chevron-forward" size={15} color="#ddd" />
        </TouchableOpacity>
      </View>

      {/* ===== Select Category sheet ===== */}
      <Modal visible={sheet} transparent animationType="slide" onRequestClose={() => setSheet(false)}>
        <Pressable style={st.sheetBg} onPress={() => setSheet(false)} />
        <View style={st.sheet}>
          <View style={st.sheetHead}>
            <View style={{ width: 40 }} />
            <Text style={st.sheetTitle}>Select Category</Text>
            <TouchableOpacity
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              onPress={() => {
                if (sheetPick) setPicked(sheetPick === saved ? null : sheetPick);
                setSheet(false);
              }}
            >
              <Text style={st.ok}>OK</Text>
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
            <Text style={st.sheetHelp}>
              Wo category chuno jo aapke videos se sabse zyada match karti ho. Galat category chunne par badge nahi milega.
            </Text>
            <TouchableOpacity
              style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10 }}
              onPress={() => {
                setSheet(false);
                router.push('/categoryDescription' as any);
              }}
            >
              <Text style={st.defLink}>Check the definition of each category</Text>
              <Ionicons name="chevron-forward" size={14} color="#fff" />
            </TouchableOpacity>
            <View style={st.sheetDivider} />
            <View style={st.grid}>
              {CREATOR_CATEGORIES.map((c: any) => {
                const on = sheetPick === c.key;
                return (
                  <TouchableOpacity
                    key={c.key}
                    style={[st.cell, on && st.cellOn]}
                    activeOpacity={0.8}
                    onPress={() => setSheetPick(c.key)}
                  >
                    <Text style={st.cellEmoji}>{c.emoji}</Text>
                    <Text style={st.cellTxt} numberOfLines={2}>{c.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* ===== Congratulations ===== */}
      <Modal visible={congrats} transparent animationType="fade" onRequestClose={() => setCongrats(false)}>
        <View style={st.cBg}>
          <View style={st.cBox}>
            <TouchableOpacity style={st.cClose} onPress={() => setCongrats(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close" size={20} color="#aaa" />
            </TouchableOpacity>
            <View style={st.cIcons}>
              <View style={st.cCheck}>
                <Ionicons name="checkmark" size={20} color="#fff" />
              </View>
              <Ionicons name="arrow-forward" size={30} color="#FFA726" style={{ marginHorizontal: 12, transform: [{ rotate: '-20deg' }] }} />
              <View style={st.cShield}>
                <Ionicons name="shield-checkmark" size={58} color="#FFE600" />
              </View>
            </View>
            <View style={st.cLine}>
              <View style={st.cDotOn} />
              <View style={st.cBar} />
              <View style={st.cDotOff} />
            </View>
            <View style={st.cLabels}>
              <Text style={st.cNow}>Now</Text>
              <Text style={st.cNext}>Next</Text>
            </View>
            <Text style={st.cTxt}>
              Congratulations! Aapne category verification ka pehla step pura kar liya. Is category ke aur achhe videos
              banao - admin review ke baad aapko official badge milega jisse zyada traffic aayega.
            </Text>
            <TouchableOpacity style={st.cOk} onPress={() => setCongrats(false)}>
              <Text style={st.cOkTxt}>OK</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const st = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#141414' },
  back: { position: 'absolute', top: Platform.OS === 'android' ? 40 : 54, left: 16, zIndex: 5 },
  bigTitle: {
    color: YELLOW,
    fontSize: 30,
    fontWeight: '900',
    fontStyle: 'italic',
    lineHeight: 36,
    marginTop: Platform.OS === 'android' ? 84 : 98,
    marginHorizontal: 20,
  },
  secRow: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 20, marginTop: 30 },
  secBar: { width: 3, height: 14, backgroundColor: YELLOW, borderRadius: 1, marginRight: 6 },
  secTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  catCard: {
    marginHorizontal: 20,
    marginTop: 14,
    backgroundColor: '#2a2a2a',
    borderWidth: 1,
    borderColor: '#4a4a4a',
    borderRadius: 8,
    height: 60,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  catCardLabel: { color: '#fff', fontSize: 15, fontWeight: '700' },
  catCardValue: { color: '#bbb', fontSize: 15, marginRight: 4 },
  lockCard: { height: undefined, flexDirection: 'column', alignItems: 'center', paddingVertical: 18 },
  lockTitle: { color: '#fff', fontSize: 16, fontWeight: '800', marginTop: 8 },
  lockTxt: { color: '#aaa', fontSize: 13, textAlign: 'center', lineHeight: 19, marginTop: 6 },
  lockBtn: { marginTop: 12, backgroundColor: YELLOW, borderRadius: 8, paddingHorizontal: 18, paddingVertical: 9 },
  lockBtnTxt: { color: '#111', fontWeight: '800' },
  statusRow: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 20, marginTop: 10 },
  statusTxt: { fontSize: 13, marginLeft: 6, flex: 1 },
  rulesWrap: { marginHorizontal: 20, marginTop: 18 },
  rulesTitle: { color: '#D4F23A', fontSize: 14, fontWeight: '600' },
  rulesTxt: { color: '#a5a5a5', fontSize: 13, lineHeight: 19, marginTop: 4 },
  rightsCard: {
    marginHorizontal: 20,
    marginTop: 14,
    backgroundColor: '#222',
    borderRadius: 8,
    paddingVertical: 18,
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  rightItem: { alignItems: 'center', width: '24%' },
  rightIcon: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#333', alignItems: 'center', justifyContent: 'center' },
  rightLabel: { color: '#a5a5a5', fontSize: 11, textAlign: 'center', marginTop: 8, lineHeight: 15 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingBottom: Platform.OS === 'ios' ? 30 : 16, backgroundColor: '#141414' },
  saveBtn: { height: 48, borderRadius: 8, backgroundColor: YELLOW, alignItems: 'center', justifyContent: 'center' },
  saveBtnOff: { backgroundColor: '#7c7a12' },
  saveTxt: { color: '#111', fontSize: 16, fontWeight: '700' },
  descLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 14, marginBottom: 4 },
  descLinkTxt: { color: '#ddd', fontSize: 14, marginRight: 4 },

  sheetBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { height: '82%', backgroundColor: '#1c1c1c', borderTopLeftRadius: 14, borderTopRightRadius: 14, paddingHorizontal: 16 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 54 },
  sheetTitle: { color: '#fff', fontSize: 17, fontWeight: '700' },
  ok: { color: YELLOW, fontSize: 16, fontWeight: '800', width: 40, textAlign: 'right' },
  sheetHelp: { color: '#9a9a9a', fontSize: 13, lineHeight: 19, marginTop: 6 },
  defLink: { color: '#fff', fontSize: 14, marginRight: 4 },
  sheetDivider: { height: StyleSheet.hairlineWidth, backgroundColor: '#333', marginVertical: 16 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  cell: {
    width: '48%',
    height: 64,
    borderRadius: 8,
    backgroundColor: '#2c2c2c',
    borderWidth: 1.5,
    borderColor: 'transparent',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    marginBottom: 14,
  },
  cellOn: { borderColor: YELLOW, backgroundColor: '#3a3720' },
  cellEmoji: { fontSize: 24, marginRight: 10 },
  cellTxt: { color: '#fff', fontSize: 15, fontWeight: '600', flex: 1 },

  cBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 34 },
  cBox: { backgroundColor: '#fff', borderRadius: 12, padding: 22, paddingTop: 30 },
  cClose: { position: 'absolute', top: 10, right: 12 },
  cIcons: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  cCheck: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#22D3D3', alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  cShield: { transform: [{ rotate: '-10deg' }] },
  cLine: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 30, marginTop: 12 },
  cDotOn: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#22D3D3' },
  cBar: { flex: 1, height: 2, backgroundColor: '#e5e5e5' },
  cDotOff: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#ddd' },
  cLabels: { flexDirection: 'row', justifyContent: 'space-between', marginHorizontal: 20, marginTop: 6 },
  cNow: { color: '#333', fontSize: 12, fontWeight: '700' },
  cNext: { color: '#aaa', fontSize: 12 },
  cTxt: { color: '#222', fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: 22 },
  cOk: { backgroundColor: '#111', borderRadius: 8, height: 44, alignItems: 'center', justifyContent: 'center', marginTop: 22 },
  cOkTxt: { color: YELLOW, fontSize: 15, fontWeight: '800' },
});
