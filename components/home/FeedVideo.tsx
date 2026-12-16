import PERF from '../../utils/devicePerf';
import { isHlsUri, fixCdn } from '../../utils/videoSource';
import { setFeedBusy } from '../../utils/videoCache';
import { getWarmedUri } from '../../utils/videoWarm';
import { memo, useRef, useState, useEffect, useMemo } from 'react';
import { StyleSheet, AppState, Text, Platform } from 'react-native';
import { VideoView, useVideoPlayer } from 'expo-video';
import { Image as ExpoImage } from 'expo-image';
import { useEvent } from 'expo';
import { videoPositions } from './feedStorage';
import { seekTarget, setSeekTarget, setFeedLoading } from './seekRegistry';
import { feedPlayers, feedFocused, isAppActive, feedDebug } from './playerRegistry';
import { styles } from './feedStyles';

const DBG: any = { position: 'absolute', top: 120, left: 8, color: '#0f0', backgroundColor: 'rgba(0,0,0,0.6)', fontSize: 11, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, zIndex: 50 };

export const FeedVideo = memo(
function FeedVideo({ uri, fallbackUri, active, thumbnail, near, videoId, isCurrent }) {

  // Thumbnail tab tak dikhta hai jab tak video ka pehla frame na aa jaye
  const [ready, setReady] = useState(false);

  // useCaching: video phone me cache hota hai -> loop / dubara dekhne par
  // dobara download nahi, loop point par atakna nahi.
  // HLS (.m3u8) par disk-cache nahi lagta (sirf mp4 par); HLS khud segment cache karta hai.
  // ANDROID: HLS bhi cache me (videoWarm ne jo shuru pehle se bhara wahi se TURANT). iOS HLS cache nahi karta.
  const source = useMemo(() => ({ uri, useCaching: Platform.OS === 'android' || !isHlsUri(uri) }), [uri]);

  // Pichli baar jaha roka tha (seconds) -> wahi se start
  const resumeAtRef = useRef(videoPositions[videoId] || 0);

  const player = useVideoPlayer(source, (p) => {
    p.loop = true;
    p.bufferOptions = PERF.cfg().buffers.preload;
    if (resumeAtRef.current > 0.5) {
      try { p.currentTime = resumeAtRef.current; } catch (e) {}
    }
  });

  // Registry me daalo / hatao
  useEffect(() => {
    if (!videoId) return;
    feedPlayers.set(videoId, player);
    return () => {
      try { player.muted = true; } catch (e) {}
      try { player.pause(); } catch (e) {}
      if (feedPlayers.get(videoId) === player) feedPlayers.delete(videoId);
    };
  }, [player, videoId]);

  // Agar player ready hone par position set nahi hui to ek baar aur seek
  useEffect(() => {
    const target = resumeAtRef.current;
    if (!(target > 0.5)) return;

    const trySeek = () => {
      try {
        if (Math.abs(player.currentTime - target) > 1) {
          player.currentTime = target;
        }
      } catch (e) {}
      resumeAtRef.current = 0;
    };

    if (player.status === 'readyToPlay') {
      trySeek();
      return;
    }

    const sub = player.addListener('statusChange', ({ status }) => {
      if (status === 'readyToPlay' && resumeAtRef.current > 0.5) {
        trySeek();
      }
    });
    return () => sub.remove();
  }, [player]);

  // Niche wali seek bar ko batao ki abhi kaunsa video current hai
  useEffect(() => {
    if (!isCurrent) return;
    setSeekTarget({ player, videoId });
    return () => {
      if (seekTarget && seekTarget.player === player) setSeekTarget(null);
    };
  }, [isCurrent, player, videoId]);

  // Chalte waqt har 1 sec me position yaad rakho (band/pause/screen change par bhi save)
  useEffect(() => {
    if (!active || !videoId) return;
    const save = () => {
      try {
        const c = player.currentTime;
        if (c > 0) videoPositions[videoId] = c;
      } catch (e) {}
    };
    // WATCHDOG: active video data ready hone ke baad bhi ruka ho (audio focus /
    // decoder hiccup / rebuffer ke baad) to khud dobara play karo.
    // Tap se pause hone par `active` false hota hai, isliye wo yahan nahi chhedta.
    const nudge = () => {
      try {
        // BACKGROUND FIX: app saamne khula ho tabhi (pehle screen band hone par bhi play kar deta tha)
        if (!feedFocused || !isAppActive()) return;
        if (player.status === 'readyToPlay' && !player.playing) player.play();
      } catch (e) {}
    };
    const t = setInterval(() => {
      save();
      nudge();
    }, 1000);
    return () => {
      clearInterval(t);
      save();
    };
  }, [active, player, videoId]);

  // App background se wapas aane par video khud dobara chale
  useEffect(() => {
    if (!active) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && feedFocused) {
        // AWAAZ FIX: background me jaate waqt mute kiya tha -> wapas aate hi awaaz bhi wapas
        // (YouTube / Instagram / TikTok jaisa: wahin se, awaaz ke saath)
        try { player.muted = false; } catch (e) {}
        try { player.play(); } catch (e) {}
      }
    });
    return () => sub.remove();
  }, [active, player]);

  // Buffer settings alag effect me: sirf buffer badalna hai, play/pause/seek nahi.
  useEffect(() => {
    const B = PERF.cfg().buffers;
    player.bufferOptions = active ? B.active : near ? B.near : B.preload;
  }, [active, near, player]);

  // SPEED FIX: pehle har baar (even preload hote waqt) currentTime = 0 seek
  // hota tha, jisse buffer reset ho sakta tha. Ab sirf tab reset hota hai
  // jab video pehle chal chuka ho aur ab scroll karke nikal gaya ho.
  // Sirf play / pause. (Pehle yahan pause hote hi video 0 par chala jata tha -
  // isi wajah se screen badalne / tap-pause ke baad video shuru se start hota tha.)
  useEffect(() => {
    if (active && feedFocused && isAppActive()) { // background me feed badle to bhi awaaz nahi
      try { player.muted = false; } catch (e) {}
      player.play();
    } else {
      // inactive: pehle mute (turant), phir pause
      try { player.muted = true; } catch (e) {}
      player.pause();
    }
  }, [active, player]);

  // Video 0 par TABHI jaye jab user usse scroll karke aage/peeche nikal jaye
  // SMOOTH: seek(0) swipe animation ke BEECH me nahi hota (decoder ka kaam
  // scroll se ladta tha) -> swipe settle hone ke baad hota hai.
  const wasCurrentRef = useRef(false);
  useEffect(() => {
    if (isCurrent) {
      wasCurrentRef.current = true;
      return;
    }
    if (!wasCurrentRef.current) return;
    wasCurrentRef.current = false;
    delete videoPositions[videoId];
    const t = setTimeout(() => {
      try { player.currentTime = 0; } catch (e) {}
    }, 400);
    return () => clearTimeout(t); // user turant wapas aaya to reset nahi
  }, [isCurrent, player, videoId]);

  // NET METER: active hone ke baad pehla frame aane me kitna time laga.
  // Bar-bar 2.5 sec se zyada laga to net kamzor maana jata hai -> agle videos halki quality me.
  const activeAtRef = useRef(0);
  const readyRef = useRef(false);
  useEffect(() => {
    if (active && !readyRef.current) activeAtRef.current = Date.now();
    else if (!active) activeAtRef.current = 0;
  }, [active]);
  const firstMsRef = useRef(0);
  const onFirstFrame = () => {
    readyRef.current = true;
    if (activeAtRef.current) firstMsRef.current = Date.now() - activeAtRef.current;
    if (activeAtRef.current) {
      try { PERF.reportStartup(Date.now() - activeAtRef.current); } catch (e) {}
      activeAtRef.current = 0;
    }
    setReady(true);
  };

  // Samne wali video abhi shuru nahi hui -> background downloads ruko (poora net isko)
  useEffect(() => {
    if (!active) return undefined;
    setFeedBusy(!ready);
    return () => setFeedBusy(false);
  }, [active, ready]);

  // Buffering ho rahi ho to chhota spinner dikhao (frozen frame nahi lagega)
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  // chalte-chalte ruka (pehla frame aa chuka tha) = asli "atakna"
  const isBuffering = active && ready && status === 'loading';

  // Atakna ginte hain: bar-bar ho to net "kamzor" maana jata hai -> agle videos halki quality.
  useEffect(() => {
    if (isBuffering) PERF.reportStall();
  }, [isBuffering]);

  // ERROR SE JALDI WAPSI: pehle 1.5s, 3s, 6s, 8s ruk ke wahi source dobara (= ~18 sec spinner).
  // Ab: 0.3s me bina cache, 0.8s me backup mp4, phir 1.5s, 3s, har 5s (net gaya ho tab).
  const retryRef = useRef(0);
  useEffect(() => {
    if (status === 'readyToPlay') retryRef.current = 0;
    if (status !== 'error' || !active) return;
    const n = retryRef.current++;
    const delay = [300, 800, 1500, 3000][n] ?? 5000;
    let next = source;
    if (n === 0 && !String(uri || '').startsWith('file:')) {
      next = { uri, useCaching: false };
    } else if (n >= 1 && fallbackUri && fallbackUri !== uri) {
      next = { uri: fallbackUri, useCaching: false };
    }
    const t = setTimeout(() => {
      try {
        const r = typeof player.replaceAsync === 'function'
          ? player.replaceAsync(next)
          : player.replace(next);
        Promise.resolve(r)
          .then(() => { if (feedFocused && isAppActive()) { try { player.muted = false; player.play(); } catch (e) {} } })
          .catch(() => {});
      } catch (e) {}
    }, delay);
    return () => clearTimeout(t);
  }, [status, active, player, source, uri, fallbackUri]);

  // ATKI VIDEO KA ILAAJ (Instagram jaisa): pehle sirf "error" par retry hota tha. Lekin video kabhi
  // bina error ke atak jaati thi (thumbnail dikhta raha, 9+ sec) -> koi kuch nahi karta tha.
  // Ab: chalti (active) video ka samay ~3 sec tak na badhe to
  //   1) backup mp4 (doosra raasta), 2) phir bhi na chale to naye sire se (bina cache). Bas 2 baar.
  const stuckRef = useRef({ last: -1, same: 0, stage: 0 });
  useEffect(() => {
    stuckRef.current = { last: -1, same: 0, stage: 0 };
    if (!active) return undefined;
    const t = setInterval(() => {
      if (!feedFocused || !isAppActive()) return;
      let ct = -1;
      try { ct = Number(player.currentTime) || 0; } catch (e) {}
      const st = stuckRef.current;
      if (Math.abs(ct - st.last) > 0.05) { st.last = ct; st.same = 0; return; } // chal rahi hai (loop bhi)
      st.same += 1;
      // ~3 sec bina progress. PEHLE 2 koshish ke baad haar (video 15+ sec atki rehti thi).
      // Ab 6 baar tak, har ~4 sec, backup mp4 aur asli link baari-baari.
      if (st.same < (st.stage === 0 ? 2 : 4) || st.stage >= 6) return;
      st.same = 0;
      st.stage += 1;
      const next = st.stage % 2 === 1 && fallbackUri && fallbackUri !== uri
        ? { uri: fallbackUri, useCaching: false }
        : { uri, useCaching: false };
      try {
        const r = typeof player.replaceAsync === 'function' ? player.replaceAsync(next) : player.replace(next);
        Promise.resolve(r)
          .then(() => { if (feedFocused && isAppActive()) { try { player.muted = false; player.play(); } catch (e) {} } })
          .catch(() => {});
      } catch (e) {}
    }, 1000);
    return () => clearInterval(t);
  }, [active, player, uri, fallbackUri]);

  // LOADING (TikTok jaisa): beech me gol spinner NAHI. Niche seek line par
  // chamakti line chalti hai (VideoSeekBar). 350ms ruk ke -> jaldi load ho jaye to flash nahi.
  const wantSpin = isCurrent && active && (status === 'loading' || status === 'error');
  useEffect(() => {
    if (!videoId) return;
    if (!wantSpin) { setFeedLoading(videoId, false); return; }
    const t = setTimeout(() => setFeedLoading(videoId, true), 350);
    return () => clearTimeout(t);
  }, [wantSpin, videoId]);
  useEffect(() => () => { if (videoId) setFeedLoading(videoId, false); }, [videoId]);

  return (
    <>
      <VideoView
        style={styles.video}
        player={player}
        nativeControls={false}
        allowsFullscreen={false}
        allowsPictureInPicture={false}
        contentFit="cover"
        // Android: SurfaceView scroll me black flash deta hai -> TextureView
        surfaceType="textureView"
        useExoShutter={false}
        onFirstFrameRender={onFirstFrame}
      />
      {feedDebug && isCurrent ? (
        <Text pointerEvents="none" style={DBG}>
          {(String(uri || '').startsWith('file:') ? 'PHONE' : isHlsUri(uri) ? 'HLS' : 'MP4') + (getWarmedUri(videoId) === uri ? '+3s' : '') +
            ' | ' + status + (ready ? ' | start ' + firstMsRef.current + 'ms' : ' | wait') +
            (stuckRef.current.stage ? ' | fix' + stuckRef.current.stage : '')}
        </Text>
      ) : null}
      {!ready && thumbnail ? (
        <ExpoImage source={fixCdn(thumbnail)} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" priority="high" transition={0} pointerEvents="none" />
      ) : null}
    </>
  );
},

(prevProps, nextProps) => {
  return (
    prevProps.uri === nextProps.uri &&
    prevProps.fallbackUri === nextProps.fallbackUri &&
    prevProps.active === nextProps.active &&
    prevProps.near === nextProps.near &&
    prevProps.isCurrent === nextProps.isCurrent &&
    prevProps.videoId === nextProps.videoId &&
    prevProps.thumbnail === nextProps.thumbnail
  );
}

);


