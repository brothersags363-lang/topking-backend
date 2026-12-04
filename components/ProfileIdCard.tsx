// TopKing ID CARD: profile photo dabane par khulta hai, neeche "Download" se gallery me save hota hai
// Zaroori packages (ek baar) + phir app ka NAYA build (npx expo run:android):
//   npx expo install react-native-view-shot expo-media-library react-native-qrcode-svg react-native-svg
import React, { memo, useEffect, useRef, useState } from 'react';
import * as FileSystem from 'expo-file-system/legacy';
import { fixCdn } from '../utils/videoSource';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Image,
  Modal,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
// Native packages SAFE tareeke se load: agar app ka build purana hai (module nahi mila)
// to profile crash nahi hoga, bas Download / QR kaam nahi karega
let captureRef: any = null;
let MediaLibrary: any = null;
let QRCode: any = null;
try { captureRef = require('react-native-view-shot').captureRef; } catch (e) {}
try { MediaLibrary = require('expo-media-library'); } catch (e) {}
try { QRCode = require('react-native-qrcode-svg').default; } catch (e) {}
import TopKingLogo from '../assets/images/topking-logo.webp';
import { profileLink } from '../utils/shareLinks';
import { AVATAR_FALLBACK, formatCount } from '../utils/profileHelpers';
import UserTick from './UserTick';

const { width: SW, height: SH } = Dimensions.get('window');

// Poster ka size: screenshot jaisa ratio (0.6), har phone par screen me fit (neeche button ki jagah chhod ke)
const POSTER_W = Math.min(SW, (SH - 170) * 0.6);
const POSTER_H = POSTER_W / 0.6;
const k = POSTER_W / 576; // screenshot 576px chauda tha => usi hisaab se sab scale
const p = (n) => Math.round(n * k);

const YELLOW = '#FFD400';
const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });

type Props = {
  visible: boolean;
  onClose: () => void;
  uid?: string;
  username: string;
  profileImg?: string;
  fans: string | number;
  publicId?: string;
  joinedAt?: number; // ms
  // Profile wala hi tick (White V / Grey V / Creator / face) -> card par bhi wahi
  verified?: boolean;
  verifiedColor?: string;
  faceVerified?: boolean;
};

function ProfileIdCard({ visible, onClose, uid, username, profileImg, fans, publicId, joinedAt, verified, verifiedColor, faceVerified }: Props) {
  const posterRef = useRef<View>(null);
  const [saving, setSaving] = useState(false);

  const days = joinedAt ? Math.max(1, Math.floor((Date.now() - joinedAt) / 86400000)) : 1;
  const idText = publicId || (uid ? uid.slice(0, 8).toUpperCase() : '--');
  const remotePhoto = fixCdn(profileImg || AVATAR_FALLBACK);
  const link = uid ? profileLink(uid) : 'https://topking.app';

  // DP FIX: download me photo kaali aati thi. Internet wali photo capture ke waqt taiyar / drawable
  // nahi hoti thi (Android par fade-in bhi). Ab card khulte hi photo phone me copy hoti hai, wahi
  // local file dikhti hai, aur Download tab tak rukta hai jab tak photo sach me load na ho jaye.
  const [photo, setPhoto] = useState<string>(remotePhoto);
  const [photoReady, setPhotoReady] = useState(false);
  const photoReadyRef = useRef(false);
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    photoReadyRef.current = false;
    setPhotoReady(false);
    setPhoto(remotePhoto);
    (async () => {
      try {
        if (!/^https?:/i.test(remotePhoto) || !FileSystem.cacheDirectory) return;
        const name = 'idcard_' + String(remotePhoto).replace(/[^a-z0-9]/gi, '').slice(-40) + '.img';
        const target = FileSystem.cacheDirectory + name;
        const info = await FileSystem.getInfoAsync(target);
        const local = info.exists && (info as any).size > 0 ? target : (await FileSystem.downloadAsync(remotePhoto, target)).uri;
        if (alive && local) setPhoto(local);
      } catch (e) {
        // download na ho to internet wali photo hi (Download phir bhi load ka wait karega)
      }
    })();
    return () => { alive = false; };
  }, [visible, remotePhoto]);

  const onPhotoLoad = () => { photoReadyRef.current = true; setPhotoReady(true); };

  // Photo load hone tak ruko (max ~6 sec), phir ek frame aur, taaki capture me photo pakka ho
  const waitForPhoto = async () => {
    const t0 = Date.now();
    while (!photoReadyRef.current && Date.now() - t0 < 6000) {
      await new Promise((r) => setTimeout(r, 150));
    }
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 120)));
  };

  const onDownload = async () => {
    if (saving) return;
    if (!captureRef || !MediaLibrary) {
      Alert.alert('Update needed', 'A new build of the app is needed to download.');
      return;
    }
    setSaving(true);
    try {
      const perm = await MediaLibrary.requestPermissionsAsync(true); // sirf save ki permission
      if (!perm.granted) {
        Alert.alert('Permission', 'Allow gallery permission to save the ID card.');
        return;
      }
      await waitForPhoto();
      const uri = await captureRef(posterRef, { format: 'png', quality: 1, result: 'tmpfile' });
      await MediaLibrary.saveToLibraryAsync(uri);
      Alert.alert('Saved', 'ID card saved to the gallery.');
    } catch (e) {
      if (__DEV__) console.log('ID card save error', e);
      Alert.alert('Error', 'Could not save the ID card.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="fade" transparent={false} onRequestClose={onClose} statusBarTranslucent>
      <StatusBar backgroundColor="#000" barStyle="light-content" />
      <View style={styles.screen}>
        <TouchableOpacity style={styles.closeBtn} onPress={onClose} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Ionicons name="close" size={28} color="#fff" />
        </TouchableOpacity>

        {/* ===== Ye pura hissa image ban kar save hota hai ===== */}
        <View ref={posterRef} collapsable={false} style={styles.poster}>
          {/* Peeche bade "TopKing" letters */}
          <View style={styles.bgWords} pointerEvents="none">
            {[0, 1, 2].map((i) => (
              <Text key={i} numberOfLines={1} style={styles.bgWord}>TopKing</Text>
            ))}
          </View>

          {/* Card */}
          <View style={styles.card}>
            <View style={styles.slot} />

            {/* Tirchi "TOPKING ID CARD" patti (upar right) */}
            <View style={styles.watermark} pointerEvents="none">
              <Text numberOfLines={1} style={styles.watermarkText}>
                TOPKING ID CARD  TOPKING ID CARD  TOPKING ID CARD
              </Text>
            </View>

            <View style={styles.nameRow}>
              <Text style={styles.name} numberOfLines={1} ellipsizeMode="tail">
                {(username || 'user').toUpperCase()}
              </Text>
              {/* Jo tick user ko laga hai (White V / Grey V / Creator) wahi. Koi tick nahi -> kuch nahi */}
              <UserTick
                verified={verified}
                verifiedColor={verifiedColor}
                faceVerified={faceVerified}
                size={p(30)}
                style={{ marginLeft: p(8) }}
              />
            </View>

            <View style={styles.fansRow}>
              <Text style={styles.fansNum}>{formatCount(fans)}</Text>
              <Text style={styles.fansLab}>FANS</Text>
            </View>

            {/* Photo + peeli patti */}
            <View style={styles.photoWrap}>
              <Image
                key={photo}
                source={{ uri: photo }}
                style={styles.photo}
                fadeDuration={0}
                resizeMode="cover"
                onLoad={onPhotoLoad}
                onError={() => { if (photo !== remotePhoto) setPhoto(remotePhoto); else onPhotoLoad(); }}
              />
              <View style={styles.tape}>
                <Text style={styles.tapeText} numberOfLines={1}>{days} DAYS WITH TOPKING</Text>
              </View>
            </View>

            {/* Neeche: text + QR */}
            <View style={styles.bottomRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.mono}>FOLLOW ME ON TOPKING</Text>
                <Text style={[styles.mono, { marginTop: p(6) }]}>TOPKING ID: {idText}</Text>
                <View style={styles.brandRow}>
                  <Image source={TopKingLogo} style={styles.brandLogo} />
                  <Text style={styles.brandText}>TopKing</Text>
                </View>
              </View>
              {!!QRCode && (
                <View style={styles.qrBox}>
                  <QRCode
                    value={link}
                    size={p(92)}
                    backgroundColor="#fff"
                    color="#000"
                    logo={TopKingLogo}
                    logoSize={p(24)}
                    logoBackgroundColor="#fff"
                  />
                </View>
              )}
            </View>
          </View>

          {/* Safed footer patti */}
          <View style={styles.footer}>
            <Image source={TopKingLogo} style={styles.footerLogo} />
            <Text style={styles.footerText}>TopKing</Text>
            <Text style={styles.footerDot}>•</Text>
            <Text style={styles.footerText}>ID CARD</Text>
          </View>
        </View>

        {/* Download button (image me nahi aata) */}
        <TouchableOpacity style={styles.downloadBtn} activeOpacity={0.85} onPress={onDownload} disabled={saving}>
          {saving ? (
            <ActivityIndicator color="#000" />
          ) : (
            <>
              <Ionicons name="download-outline" size={22} color="#000" />
              <Text style={styles.downloadText}>Download</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

export default memo(ProfileIdCard);

const CARD_W = p(456);
const CARD_PAD = p(30);

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  closeBtn: { position: 'absolute', top: Platform.OS === 'ios' ? 54 : 36, right: 18, zIndex: 5 },

  poster: { width: POSTER_W, height: POSTER_H, backgroundColor: YELLOW, overflow: 'hidden', alignItems: 'center' },
  bgWords: { position: 'absolute', top: p(10), left: -p(20), right: -p(20), bottom: p(90), justifyContent: 'space-around' },
  bgWord: { color: '#fff', fontSize: p(210), fontWeight: '900', letterSpacing: -p(6), includeFontPadding: false, lineHeight: p(240) },

  card: {
    marginTop: p(110),
    width: CARD_W,
    backgroundColor: '#262626',
    borderRadius: p(16),
    paddingHorizontal: CARD_PAD,
    paddingTop: p(46),
    paddingBottom: p(26),
    overflow: 'hidden',
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  slot: { position: 'absolute', top: p(26), alignSelf: 'center', width: p(100), height: p(8), borderRadius: p(4), backgroundColor: '#fff' },
  watermark: {
    position: 'absolute',
    top: p(70),
    right: -p(120),
    width: p(420),
    height: p(36),
    backgroundColor: 'rgba(255,255,255,0.05)',
    justifyContent: 'center',
    transform: [{ rotate: '35deg' }],
  },
  watermarkText: { color: 'rgba(255,255,255,0.12)', fontSize: p(18), fontWeight: '900', letterSpacing: p(2) },

  nameRow: { flexDirection: 'row', alignItems: 'center', gap: p(8) },
  name: { flexShrink: 1, color: '#fff', fontSize: p(40), fontWeight: '900' },
  fansRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: p(4) },
  fansNum: { color: YELLOW, fontSize: p(32), fontWeight: '900' },
  fansLab: { color: '#ddd', fontSize: p(15), fontFamily: MONO, marginLeft: p(10), letterSpacing: p(1) },

  photoWrap: { marginTop: p(18), alignItems: 'center' },
  photo: { width: p(320), height: p(320), backgroundColor: '#111' },
  tape: {
    position: 'absolute',
    bottom: p(10),
    left: -CARD_PAD - p(10),
    right: -CARD_PAD - p(10),
    height: p(58),
    backgroundColor: '#FFE600',
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ rotate: '-6deg' }],
  },
  tapeText: { color: '#111', fontSize: p(28), fontWeight: '900' },

  bottomRow: { flexDirection: 'row', alignItems: 'center', marginTop: p(40) },
  mono: { color: '#bbb', fontSize: p(15), fontFamily: MONO, letterSpacing: p(1) },
  brandRow: { flexDirection: 'row', alignItems: 'center', marginTop: p(30) },
  brandLogo: { width: p(28), height: p(28), resizeMode: 'contain' },
  brandText: { color: '#fff', fontSize: p(22), fontWeight: '900', marginLeft: p(6) },
  qrBox: { backgroundColor: '#fff', padding: p(5), borderRadius: p(4) },

  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: p(90),
    backgroundColor: '#fff',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerLogo: { width: p(30), height: p(30), resizeMode: 'contain', marginRight: p(6) },
  footerText: { color: '#111', fontSize: p(24), fontWeight: '900' },
  footerDot: { color: '#111', fontSize: p(24), fontWeight: '900', marginHorizontal: p(14) },

  downloadBtn: {
    marginTop: 18,
    width: Math.min(POSTER_W, SW - 40),
    height: 50,
    borderRadius: 12,
    backgroundColor: YELLOW,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  downloadText: { color: '#000', fontSize: 17, fontWeight: '800' },
});
