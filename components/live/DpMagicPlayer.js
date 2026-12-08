// =====================================================
// DP MAGIC GIFT PLAYER (11 sec, full screen, touch ke beech nahi aata)
// Gift PANE WALE ki DP + naam: dhaara -> gola -> bhanwar -> dots se DP + naam -> asli photo
// Animation assets/giftDp.js (canvas) me hai; yahan sirf ek transparent WebView, sirf jab gift chale.
// Baaki time kuch render nahi hota (phone garam / hang nahi). Ek ke baad ek (max 3 line me).
// App root (_layout) me ek hi baar laga hai, isliye Live Room / Video Live / Private / Multi-Guest sab me chalta hai.
// =====================================================
import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { dpGiftHtml } from '../../assets/giftDp';
import { onDpMagic, DP_MAGIC_MS } from '../../utils/dpMagic';
import { getUserMini, peekUserMini } from '../../utils/userMini';

const MAX_QUEUE = 3;
const goodImg = (u) => (typeof u === 'string' && /^https:\/\//.test(u) && !/flaticon\.com|149071\.png/.test(u) ? u : '');

async function resolveTarget(d) {
  const uid = d.receiverId && d.receiverId !== 'all' ? String(d.receiverId) : '';
  let name = d.receiverName && d.receiverName !== 'All' && d.receiverName !== 'user' ? d.receiverName : '';
  let img = goodImg(d.receiverImg);
  if (uid && (!img || !name)) {
    const m = peekUserMini(uid) || (await getUserMini(uid));
    if (m) { if (!img) img = goodImg(m.img); if (!name) name = m.username || m.name || ''; }
  }
  // "All" ko gift / receiver pata nahi -> bhejne wale ki DP
  if (!name && !img) { name = d.senderName || 'TopKing'; img = goodImg(d.senderImg); }
  return { name: name || 'TopKing', img };
}

function DpMagicPlayer() {
  const [cur, setCur] = useState(null); // { key, html }
  const [shown, setShown] = useState(false);
  const queueRef = useRef([]);
  const busyRef = useRef(false);
  const timerRef = useRef(null);

  const next = useRef(null);
  next.current = async () => {
    if (busyRef.current) return;
    const d = queueRef.current.shift();
    if (!d) return;
    busyRef.current = true;
    let t = { name: 'TopKing', img: '' };
    try { t = await resolveTarget(d); } catch (_) {}
    setShown(false);
    setCur({ key: String(Date.now()), html: dpGiftHtml(t.name, t.img) });
    // WebView slow khule to bhi atke nahi: max 3 sec wait, phir 11 sec
    armTimer(DP_MAGIC_MS + 3000);
  };

  const finish = useRef(null);
  finish.current = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    setCur(null);
    setShown(false);
    busyRef.current = false;
    setTimeout(() => next.current && next.current(), 300);
  };
  function armTimer(ms) {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => finish.current(), ms);
  }

  const onMessage = useCallback((e) => {
    const m = e?.nativeEvent?.data;
    if (m === 'start') { setShown(true); armTimer(DP_MAGIC_MS + 300); }
    else if (m === 'end') finish.current();
  }, []);

  useEffect(() => {
    const off = onDpMagic((d) => {
      if (queueRef.current.length >= MAX_QUEUE) return;
      queueRef.current.push(d);
      next.current();
    });
    // app background me gaya -> chal raha gift band, line saaf (wapas aane par purane gift nahi)
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') return;
      queueRef.current = [];
      if (timerRef.current) clearTimeout(timerRef.current);
      busyRef.current = false;
      setCur(null);
      setShown(false);
    });
    return () => {
      off();
      sub.remove();
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (!cur) return null;
  return (
    <View pointerEvents="none" style={[styles.wrap, { opacity: shown ? 1 : 0 }]}>
      <WebView
        key={cur.key}
        source={{ html: cur.html }}
        originWhitelist={['*']}
        style={styles.web}
        containerStyle={styles.web}
        javaScriptEnabled
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        androidLayerType="hardware"
        setSupportMultipleWindows={false}
        mixedContentMode="never"
        cacheEnabled
        pointerEvents="none"
        onMessage={onMessage}
        onError={() => finish.current()}
        onRenderProcessGone={() => finish.current()}
        onContentProcessDidTerminate={() => finish.current()}
        textZoom={100}
        allowsInlineMediaPlayback={false}
        mediaPlaybackRequiresUserAction
      />
    </View>
  );
}

export default memo(DpMagicPlayer);

const styles = StyleSheet.create({
  wrap: { ...StyleSheet.absoluteFillObject, zIndex: 999999, elevation: 999999 },
  web: { flex: 1, backgroundColor: 'transparent' },
});
