// components/CoverPicker.tsx
// COVER PHOTO (thumbnail) chunne ki screen - YouTube / Instagram jaisa:
//   - Upar bada preview (jo cover chuna wo dikhta hai)
//   - Neeche video ki frame-strip: ungli se slide karo, video ka koi bhi hissa cover ban jata hai
//   - Done = ye cover lagao, X = kuch nahi badla (pehle jaisa default cover)
// Use: app/post.tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Modal,
  PanResponder,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const { width: SCREEN_W } = Dimensions.get('window');
const YELLOW = '#FFD60A';
const FRAMES = 8;                      // strip me kitne chhote frames
const STRIP_W = SCREEN_W - 32;
const FRAME_W = STRIP_W / FRAMES;
const STRIP_H = 64;
const BOX_W = 46;                      // chuna hua frame (safed dabba)
const BOX_H = STRIP_H + 10;

export type CoverResult = {
  uri: string;                         // local jpg/png file
  timeMs: number;                      // video ka kaunsa second
  source: 'video';
};

type Props = {
  visible: boolean;
  videoUri: string;
  durationSec: number;                 // video ki lambai (seconds)
  initial?: CoverResult | null;
  onClose: () => void;
  onDone: (c: CoverResult) => void;
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

async function frameAt(uri: string, timeMs: number, quality: number) {
  try {
    const t = await VideoThumbnails.getThumbnailAsync(uri, { time: Math.max(0, Math.round(timeMs)), quality });
    return t?.uri || null;
  } catch (e) {
    return null;
  }
}

export default function CoverPicker({ visible, videoUri, durationSec, initial, onClose, onDone }: Props) {
  const insets = useSafeAreaInsets();
  const durMs = Math.max(1000, Math.round((durationSec > 0 ? durationSec : 15) * 1000));
  // video ke bilkul aakhri frame par kuch phones me thumbnail fail hota hai -> thoda pehle tak
  const maxMs = Math.max(0, durMs - 150);

  const [strip, setStrip] = useState<(string | null)[]>([]);
  const [stripLoading, setStripLoading] = useState(false);
  const [timeMs, setTimeMs] = useState(0);
  const [preview, setPreview] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const reqId = useRef(0);

  // ---- khulte hi: purani choice wapas + frame-strip banao ----
  useEffect(() => {
    if (!visible || !videoUri) return;
    let alive = true;
    setTimeMs(initial ? clamp(initial.timeMs, 0, maxMs) : 0);
    setPreview(initial ? initial.uri : null);
    setStripLoading(true);
    (async () => {
      // frame-strip: chhoti quality, ek ke baad ek (sab saath me banane se purane phone atakte hain)
      const out: (string | null)[] = new Array(FRAMES).fill(null);
      for (let i = 0; i < FRAMES; i++) {
        if (!alive) return;
        const t = (maxMs * (i + 0.5)) / FRAMES;
        out[i] = await frameAt(videoUri, t, 0.25);
        if (alive) setStrip(out.slice());
      }
      if (alive) setStripLoading(false);
    })();
    if (!initial) {
      // default: pehla frame preview me
      setPreviewBusy(true);
      frameAt(videoUri, 0, 0.85).then((u) => {
        if (alive) { setPreview(u); setPreviewBusy(false); }
      });
    }
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, videoUri]);

  // ---- chune hue second ka saaf (HD) frame ----
  const loadPreview = useCallback(async (t: number) => {
    const id = ++reqId.current;
    setPreviewBusy(true);
    const u = await frameAt(videoUri, t, 0.85);
    if (id !== reqId.current) return;      // beech me user ne aur slide kar diya
    if (u) setPreview(u);
    setPreviewBusy(false);
  }, [videoUri]);

  // ---- slide karte waqt: turant strip ka nazdeeki frame dikhao, chhodne par HD frame ----
  const stripRef = useRef(strip);
  stripRef.current = strip;
  const setFromX = useCallback((x: number, final: boolean) => {
    const t = clamp((x / STRIP_W) * maxMs, 0, maxMs);
    setTimeMs(t);
    const idx = clamp(Math.floor((x / STRIP_W) * FRAMES), 0, FRAMES - 1);
    const quick = stripRef.current[idx];
    if (!final && quick) setPreview(quick);
    if (final) loadPreview(t);
  }, [maxMs, loadPreview]);

  // strip screen par kahan hai (pageX se nikalte hain - locationX kabhi child ke hisaab se aata hai)
  const stripViewRef = useRef<View>(null);
  const stripX = useRef(16);
  const measureStrip = useCallback(() => {
    stripViewRef.current?.measureInWindow((x) => { if (typeof x === 'number') stripX.current = x; });
  }, []);
  const xOf = (e: any) => clamp(e.nativeEvent.pageX - stripX.current, 0, STRIP_W);
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => { measureStrip(); setFromX(xOf(e), false); },
    onPanResponderMove: (e) => setFromX(xOf(e), false),
    onPanResponderRelease: (e) => setFromX(xOf(e), true),
    onPanResponderTerminate: (e) => setFromX(xOf(e), true),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [setFromX, measureStrip]);

  const done = useCallback(async () => {
    // slide khatam hote hi Done dabaya ho to HD frame abhi bana lo
    let u = previewBusy ? null : preview;
    if (!u) u = await frameAt(videoUri, timeMs, 0.85);
    if (!u) {
      Alert.alert('Cover', 'Could not take this frame, please pick another spot.');
      return;
    }
    onDone({ uri: u, timeMs: Math.round(timeMs), source: 'video' });
  }, [preview, previewBusy, timeMs, videoUri, onDone]);

  const boxLeft = clamp((timeMs / maxMs || 0) * STRIP_W - BOX_W / 2, 0, STRIP_W - BOX_W);
  const boxIdx = clamp(Math.floor(((timeMs / maxMs) || 0) * FRAMES), 0, FRAMES - 1);
  const fmt = (ms: number) => {
    const s = Math.floor(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <StatusBar backgroundColor="#000" barStyle="light-content" />
      <View style={[s.root, { paddingTop: insets.top + 6, paddingBottom: insets.bottom + 14 }]}>
        {/* HEADER */}
        <View style={s.header}>
          <TouchableOpacity onPress={onClose} hitSlop={12} style={s.hBtn}>
            <Ionicons name="close" size={28} color="#fff" />
          </TouchableOpacity>
          <Text style={s.title}>Select cover</Text>
          <TouchableOpacity onPress={done} hitSlop={12} style={[s.hBtn, { alignItems: 'flex-end' }]}>
            <Text style={s.doneTxt}>Done</Text>
          </TouchableOpacity>
        </View>

        {/* BADA PREVIEW */}
        <View style={s.previewWrap}>
          <View style={s.preview}>
            {preview ? (
              <ExpoImage source={{ uri: preview }} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} />
            ) : null}
            {previewBusy && !preview ? <ActivityIndicator color="#fff" style={StyleSheet.absoluteFill} /> : null}
            <View style={s.badge}>
              <Text style={s.badgeTxt}>{fmt(timeMs)}</Text>
            </View>
          </View>
        </View>

        {/* FRAME STRIP (slide karke chuno) */}
        <Text style={s.hint}>Slide to choose any part of your video as the cover</Text>
        <View style={s.stripOuter}>
          <View ref={stripViewRef} onLayout={measureStrip} style={s.strip} {...pan.panHandlers}>
            {Array.from({ length: FRAMES }).map((_, i) => (
              <View key={i} style={s.frame} pointerEvents="none">
                {strip[i] ? (
                  <ExpoImage source={{ uri: strip[i] as string }} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} />
                ) : null}
              </View>
            ))}
            {(
              <View pointerEvents="none" style={[s.box, { left: boxLeft }]}>
                {strip[boxIdx] || preview ? (
                  <ExpoImage source={{ uri: (strip[boxIdx] || preview) as string }} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} />
                ) : null}
              </View>
            )}
          </View>
          {stripLoading && strip.every((x) => !x) ? (
            <ActivityIndicator color="#fff" style={s.stripLoader} />
          ) : null}
        </View>

      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  header: { height: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 },
  hBtn: { width: 64 },
  title: { flex: 1, textAlign: 'center', color: '#fff', fontSize: 17, fontWeight: '700' },
  doneTxt: { color: YELLOW, fontSize: 16, fontWeight: '800' },
  previewWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 12 },
  preview: {
    height: '100%', aspectRatio: 9 / 16, maxWidth: SCREEN_W - 60, borderRadius: 12,
    overflow: 'hidden', backgroundColor: '#151515', justifyContent: 'center',
  },
  badge: {
    position: 'absolute', bottom: 10, alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10,
  },
  badgeTxt: { color: '#fff', fontSize: 12, fontWeight: '600' },
  hint: { color: '#aaa', fontSize: 13, textAlign: 'center', marginTop: 4, marginBottom: 12 },
  stripOuter: { alignItems: 'center', justifyContent: 'center', height: BOX_H + 4 },
  strip: {
    width: STRIP_W, height: STRIP_H, flexDirection: 'row', borderRadius: 6,
    overflow: 'visible', backgroundColor: '#1c1c1c',
  },
  frame: { width: FRAME_W, height: STRIP_H, overflow: 'hidden', backgroundColor: '#222' },
  box: {
    position: 'absolute', top: -5, width: BOX_W, height: BOX_H, borderRadius: 6,
    borderWidth: 3, borderColor: '#fff', overflow: 'hidden', backgroundColor: '#333',
  },
  stripLoader: { position: 'absolute' },
});
