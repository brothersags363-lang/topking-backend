// Category verification description (Tiki jaisa: 01 / 02 / 03 khulne-band hone wale sawal)
import React, { useState } from 'react';
import { Platform, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from '../utils/safeRouter';
import CategoryHeaderBg from '../components/CategoryHeaderBg';
// @ts-ignore (JS file)
import { CREATOR_CATEGORIES } from '../constants/creatorCategories';

const YELLOW = '#FFE600';

const QA = [
  {
    q: 'What is category verification?',
    a:
      'Category verification is TopKing\'s way of recognising good creators in their special category. ' +
      'It helps your profile reach more people and gives you new chances to grow. ' +
      'If you regularly make good, original videos in one category, be sure to get category verification.',
  },
  { q: 'What are the verification requirements in each category?', list: true },
  {
    q: 'How do I get the official badge?',
    a:
      '1. First get the White tick (Creator Verification). ' +
      '2. Choose your category here and tap Save. ' +
      '3. An admin reviews your videos. When more than 60% of your videos are in that category and of good quality, ' +
      'an official category badge (🛡 category) is added to your profile. Your tick stays the same.',
  },
  {
    q: 'Can I change my category?',
    a:
      'Yes, once every 24 hours. Changing the category removes the old badge and the new category is reviewed again.',
  },
];

export default function CategoryDescription() {
  const router = useRouter();
  const [open, setOpen] = useState<Record<number, boolean>>({ 0: true, 1: true });

  return (
    <View style={st.container}>
      <StatusBar barStyle="light-content" backgroundColor="#141414" />
      <CategoryHeaderBg />
      <TouchableOpacity style={st.back} onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
        <Ionicons name="arrow-back" size={26} color="#fff" />
      </TouchableOpacity>

      <ScrollView contentContainerStyle={{ paddingBottom: 50 }} showsVerticalScrollIndicator={false}>
        <Text style={st.bigTitle}>Category verification{'\n'}description</Text>

        {QA.map((item, i) => (
          <View key={i} style={[st.block, i > 0 && st.blockLine]}>
            <TouchableOpacity style={st.qRow} activeOpacity={0.8} onPress={() => setOpen((o) => ({ ...o, [i]: !o[i] }))}>
              <Text style={st.qNum}>{String(i + 1).padStart(2, '0')}</Text>
              <Text style={st.q}>{item.q}</Text>
              <Ionicons name={open[i] ? 'chevron-up' : 'chevron-down'} size={18} color="#fff" />
            </TouchableOpacity>
            {open[i] &&
              (item.list ? (
                <View style={{ marginTop: 8 }}>
                  {CREATOR_CATEGORIES.map((c: any) => (
                    <View key={c.key} style={{ marginBottom: 10 }}>
                      <Text style={st.liHead}>• {c.label}</Text>
                      <Text style={st.liTxt}>• TopKing {c.label} creators: {c.desc}</Text>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={st.a}>{item.a}</Text>
              ))}
          </View>
        ))}
      </ScrollView>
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
    marginBottom: 30,
  },
  block: { marginHorizontal: 20, paddingVertical: 16 },
  blockLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#333' },
  qRow: { flexDirection: 'row', alignItems: 'flex-start' },
  qNum: { color: YELLOW, fontSize: 15, fontWeight: '800', marginRight: 6 },
  q: { color: '#fff', fontSize: 15, fontWeight: '700', flex: 1, lineHeight: 21 },
  a: { color: '#bbb', fontSize: 14, lineHeight: 22, marginTop: 10, marginLeft: 20 },
  liHead: { color: '#ccc', fontSize: 14, marginLeft: 10 },
  liTxt: { color: '#aaa', fontSize: 14, lineHeight: 21, marginLeft: 24, marginTop: 4 },
});
