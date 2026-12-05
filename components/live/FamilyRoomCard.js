// FAMILY ROOM CARD (Tiki jaisa, room ke upar daayein): family logo + naam + rank (is mahine) + is live ke points
// Tap -> family page. Rank: approved families is mahine ke points se (60 sec cache, sab rooms me ek hi baar)
import React, { memo, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { getFirestore, collection, query, where, getDocs } from '@react-native-firebase/firestore';
import { famPoints, fmtPoints, DEFAULT_AVATAR } from '../../utils/familyUtils';

let rankCache = { at: 0, list: null, p: null };
async function loadRanks() {
  if (rankCache.list && Date.now() - rankCache.at < 60000) return rankCache.list;
  if (rankCache.p) return rankCache.p;
  rankCache.p = getDocs(query(collection(getFirestore(), 'families'), where('status', '==', 'approved')))
    .then((s) => {
      const list = s.docs.map((d) => ({ id: d.id, pts: famPoints(d.data(), 'month') })).sort((a, b) => b.pts - a.pts);
      rankCache = { at: Date.now(), list, p: null };
      return list;
    })
    .catch(() => { rankCache.p = null; return rankCache.list || []; });
  return rankCache.p;
}

function FamilyRoomCard({ familyId, familyName, familyLogo, livePoints, onPress }) {
  const [rank, setRank] = useState(null);
  useEffect(() => {
    if (!familyId) return;
    let alive = true;
    loadRanks().then((list) => {
      if (!alive) return;
      const i = list.findIndex((f) => f.id === familyId);
      setRank(i >= 0 && list[i].pts > 0 ? i + 1 : null);
    });
    return () => { alive = false; };
  }, [familyId, livePoints]);
  if (!familyId) return null;
  const rankTxt = rank ? (rank > 500 ? 'No.500+' : `No.${rank}`) : 'No.500+';
  return (
    <TouchableOpacity activeOpacity={0.85} onPress={onPress}>
      <LinearGradient
        colors={['#FF6F91', '#FF9671']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 10, paddingVertical: 4, paddingLeft: 4, paddingRight: 10, maxWidth: 190 }}
      >
        <ExpoImage
          source={{ uri: familyLogo || DEFAULT_AVATAR }}
          style={{ width: 34, height: 34, borderRadius: 6, backgroundColor: '#222' }}
          cachePolicy="memory-disk"
          transition={0}
        />
        <View style={{ marginLeft: 6, flexShrink: 1 }}>
          <Text allowFontScaling={false} numberOfLines={1} style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>
            {familyName || 'Family'}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 1 }}>
            <Ionicons name="stats-chart" size={9} color="#fff" />
            <Text allowFontScaling={false} numberOfLines={1} style={{ color: '#fff', fontSize: 10, fontWeight: '600', marginLeft: 3 }}>
              {rankTxt}{'  🔥+'}{fmtPoints(livePoints || 0)}
            </Text>
          </View>
        </View>
      </LinearGradient>
    </TouchableOpacity>
  );
}

export default memo(FamilyRoomCard);
