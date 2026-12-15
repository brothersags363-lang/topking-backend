// utils/lkEngine.js
// =====================================================================
// APNA LIVE SERVER (LiveKit)  -  Agora jaisa "engine"
//
// LiveRoom ka poora code Agora engine ke functions bulata hai (joinChannel, setClientRole,
// muteLocalAudioStream, onAudioVolumeIndication ...). Use badle bina, ye file WAHI functions
// deti hai par andar LiveKit chalata hai. Isliye LiveRoom me sirf "kaunsa engine banana hai"
// badla hai, baaki seat / mic / mute / bolne ki chamak sab pehle jaisa.
//
// Agora ke numeric uid hi LiveKit identity hain (String(uid)) -> seat, mute, glow sab same.
// Music: phone ka gaana R2 par -> apne server ka music bot sabko bajata hai (startAudioMixing jaisa).
// =====================================================================
/* eslint-disable */

let globalsDone = false;
function libs() {
  // NIYAM: registerGlobals() livekit-client se PEHLE (WebRTC / polyfills taiyaar), warna connect fail
  const rn = require('@livekit/react-native');
  if (!globalsDone) {
    rn.registerGlobals();
    globalsDone = true;
  }
  const client = require('livekit-client');
  return { rn, client };
}

const BROADCASTER = 1; // ClientRoleType.ClientRoleBroadcaster

import * as FileSystem from 'expo-file-system/legacy';
import { callApi } from './api';

// ---- TEZ ENTRY: apne server ki chaabi room kholte hi pehle se (Render US me hai, ek call ~0.3-0.5 sec) ----
const tokCache = new Map(); // roomId -> { at, p }
export function prefetchLkToken(roomId) {
  const id = String(roomId || '');
  if (!id) return Promise.resolve(null);
  const c = tokCache.get(id);
  if (c && Date.now() - c.at < 4 * 60 * 1000) return c.p; // token 6 ghante chalta hai
  const p = callApi('/live/lk-token', { roomId: id }, { timeoutMs: 5000 })
    .then((r) => (r && r.use && r.url && r.token ? r : null))
    .catch(() => { tokCache.delete(id); return null; });
  tokCache.set(id, { at: Date.now(), p });
  if (tokCache.size > 30) tokCache.delete(tokCache.keys().next().value);
  return p;
}
export function dropLkToken(roomId) { tokCache.delete(String(roomId || '')); }

// phone ka gaana -> R2 (ek gaana ek hi baar upload; dobara bajane par turant)
const uploaded = new Map(); // local path -> https url
const TYPES = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg' };
async function uploadSong(path) {
  const key = String(path || '');
  if (!key) return null;
  if (uploaded.has(key)) return uploaded.get(key);
  const ext = (key.split('?')[0].split('.').pop() || '').toLowerCase();
  const contentType = TYPES[ext] || 'audio/mpeg';
  const r = await callApi('/upload-audio-url', { contentType }, { timeoutMs: 20000 });
  if (!r || !r.uploadUrl || !r.audioUrl) return null;
  const fileUri = /^[a-z]+:\/\//i.test(key) ? key : 'file://' + key.split('/').map((x) => encodeURIComponent(x)).join('/');
  const up = await FileSystem.uploadAsync(r.uploadUrl, fileUri, {
    httpMethod: 'PUT',
    headers: { 'Content-Type': contentType },
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
  });
  if (!up || up.status < 200 || up.status >= 300) return null;
  uploaded.set(key, r.audioUrl);
  if (uploaded.size > 60) uploaded.delete(uploaded.keys().next().value);
  return r.audioUrl;
}

export function createLkEngine({ url, token, uid }) {
  const { rn, client } = libs();
  const { Room, RoomEvent } = client;

  // Agora jaisa: kai handler ek saath (LiveRoom + RoomMusic). Pehle ek hi tha -> Music kholte hi
  // LiveRoom ka (bolne ki chamak / kaun aaya) handler mit jaata tha.
  let handlers = [];
  let room = null;
  let joined = false;
  let left = false;
  let volTimer = null;

  // mic tabhi chalu jab: broadcaster + local audio ON + publish ON + mute nahi
  let roleB = false;
  let localAudio = true;
  let publish = false;
  let micMuted = false;
  let remoteMuted = false;
  let micChain = Promise.resolve();

  const conn = { channelId: '', localUid: Number(uid) || 0 };
  const call = (name, ...a) => {
    handlers.slice().forEach((h) => {
      try { if (h && typeof h[name] === 'function') h[name](...a); } catch (_) {}
    });
  };
  const isBot = (p) => String((p && p.identity) || '').startsWith('music_');
  const numOf = (p) => {
    const n = Number(p && p.identity);
    return Number.isFinite(n) ? n : 0;
  };

  // AGORA JAISA: jisne song chalaya uska mic mute / seat chhodna -> song bhi doosron ke liye chup
  // (Agora me song mic ki awaaz ke saath hi jaata tha). Unmute -> wapas pehle wali awaaz.
  let musicSilenced = false;
  const syncMusicMute = (micOn) => {
    if (!iStartedMusic) return;
    const want = !micOn;
    if (want === musicSilenced) return;
    musicSilenced = want;
    music('volume', { volume: want ? 0 : mixVol });
  };

  const applyMic = () => {
    micChain = micChain.then(async () => {
      if (!room || !joined || left) return;
      const on = roleB && localAudio && publish && !micMuted;
      syncMusicMute(on);
      try {
        await room.localParticipant.setMicrophoneEnabled(on);
      } catch (e) {
        call('onError', 'mic: ' + String((e && e.message) || e));
      }
    }).catch(() => {});
    return micChain;
  };

  const applyRemote = () => {
    if (!room) return;
    try {
      room.remoteParticipants.forEach((p) => {
        p.audioTrackPublications.forEach((pub) => {
          try { pub.setSubscribed(!remoteMuted); } catch (_) {}
        });
      });
    } catch (_) {}
  };

  const stopVol = () => {
    if (volTimer) { clearInterval(volTimer); volTimer = null; }
  };

  // Agora jaisa har 500ms bolne walon ki list (volume 0-255). App >15 ko "bol raha" maanta hai.
  const startVol = () => {
    stopVol();
    volTimer = setInterval(() => {
      if (!room || left) return;
      try {
        const list = (room.activeSpeakers || []).filter((p) => !isBot(p)).map((p) => ({
          uid: p.isLocal ? 0 : numOf(p),
          volume: Math.max(40, Math.round((p.audioLevel || 0) * 255)),
        }));
        call('onAudioVolumeIndication', conn, list, list.length, 0);
      } catch (_) {}
    }, 500);
  };

  const wire = (r) => {
    r.on(RoomEvent.ParticipantConnected, (p) => { if (!isBot(p)) call('onUserJoined', conn, numOf(p), 0); });
    r.on(RoomEvent.ParticipantDisconnected, (p) => { if (!isBot(p)) call('onUserOffline', conn, numOf(p), 0); });
    // music bot: song khatam / fail -> RoomMusic ko Agora jaisa event (agla song wahi chalata hai)
    r.on(RoomEvent.DataReceived, (payload, p) => {
      if (!isBot(p)) return;
      try {
        const m = JSON.parse(typeof payload === 'string' ? payload : String.fromCharCode.apply(null, Array.from(payload)));
        if (!m || m.t !== 'music') return;
        if (m.e === 'end') call('onAudioMixingStateChanged', 713, 723); // STOPPED, ALL_LOOPS_COMPLETED
        else if (m.e === 'fail') call('onAudioMixingStateChanged', 714, 0); // FAILED
      } catch (_) {}
    });
    r.on(RoomEvent.TrackSubscribed, (track, pub) => {
      if (remoteMuted) { try { pub.setSubscribed(false); } catch (_) {} }
    });
    r.on(RoomEvent.Reconnecting, () => call('onConnectionStateChanged', conn, 4, 0));
    r.on(RoomEvent.Reconnected, () => {
      call('onConnectionStateChanged', conn, 3, 0);
      call('onRejoinChannelSuccess', conn, conn.localUid, 0);
      applyMic();
      applyRemote();
    });
    r.on(RoomEvent.Disconnected, (reason) => {
      joined = false;
      stopVol();
      if (!left) call('onConnectionStateChanged', conn, 5, Number(reason) || 0); // app khud dobara jodega
    });
  };

  // ---- music helpers ----
  let mixVol = 100;
  let iStartedMusic = false; // is phone ne song chalaya -> room chhodte waqt band karo (bot khaali room me na baje)
  const music = (action, extra) =>
    callApi('/live/music', { roomId: conn.channelId, action, ...(extra || {}) }, { timeoutMs: 20000 }).catch(() => null);
  let stateCache = { at: 0, v: { pos: 0, dur: 0 } };
  const musicState = async () => {
    if (Date.now() - stateCache.at < 900) return stateCache.v; // sheet ka poll halka
    const r = await music('state');
    stateCache = { at: Date.now(), v: r && r.success !== false ? r : { pos: 0, dur: 0 } };
    return stateCache.v;
  };

  const engine = {
    __isLivekit: true,

    // ---- setup (Agora wale; LiveKit me zaroorat nahi) ----
    initialize() { return 0; },
    registerEventHandler(x) { if (x && handlers.indexOf(x) < 0) handlers.push(x); return 0; },
    unregisterEventHandler(x) { handlers = x ? handlers.filter((y) => y !== x) : []; return 0; },
    enableAudio() { return 0; },
    setAudioProfile() { return 0; },
    setParameters() { return 0; },
    setAINSMode() { return 0; },
    enableAudioVolumeIndication() { return 0; },
    renewToken() { return 0; }, // LiveKit judne ke baad token khud taaza karta hai

    async setEnableSpeakerphone(on) {
      try {
        if (rn.AudioSession && rn.AudioSession.selectAudioOutput) {
          await rn.AudioSession.selectAudioOutput(on ? 'speaker' : 'earpiece');
        }
      } catch (_) {}
      return 0;
    },

    // ---- role / mic ----
    setClientRole(role) {
      roleB = Number(role) === BROADCASTER;
      if (roleB) publish = true;
      return applyMic();
    },
    enableLocalAudio(on) { localAudio = !!on; return applyMic(); },
    muteLocalAudioStream(m) { micMuted = !!m; return applyMic(); },
    updateChannelMediaOptions(o) {
      if (o && o.clientRoleType != null) roleB = Number(o.clientRoleType) === BROADCASTER;
      if (o && 'publishMicrophoneTrack' in o) publish = !!o.publishMicrophoneTrack;
      applyMic();
      return 0;
    },
    muteAllRemoteAudioStreams(m) { remoteMuted = !!m; applyRemote(); return 0; },

    // ---- join / leave ----
    async joinChannel(_agoraToken, channelId, localUid, opts) {
      conn.channelId = String(channelId || '');
      if (localUid) conn.localUid = Number(localUid);
      if (opts && opts.clientRoleType != null) roleB = Number(opts.clientRoleType) === BROADCASTER;
      if (opts && 'publishMicrophoneTrack' in opts) publish = !!opts.publishMicrophoneTrack;
      left = false;

      // TEZ: phone ka audio taiyaar karna aur server se judna EK SAATH (pehle ek ke baad ek tha)
      const audioReady = (async () => {
        try {
          await rn.AudioSession.configureAudio({
            android: {
              preferredOutputList: ['speaker'],
              audioTypeOptions: (rn.AndroidAudioTypePresets && rn.AndroidAudioTypePresets.communication) || undefined,
            },
          });
        } catch (_) {}
        try { await rn.AudioSession.startAudioSession(); } catch (_) {}
      })();

      const AP = client.AudioPresets || {};
      room = new Room({
        adaptiveStream: false,
        dynacast: false,
        // awaaz: Agora "MusicStandard" jaisi saaf (48 kbps), echo / shor / volume control ON
        audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        publishDefaults: { audioPreset: AP.music || undefined, dtx: true, red: true },
      });
      wire(room);
      await Promise.all([
        room.connect(url, token, { autoSubscribe: true, peerConnectionTimeout: 12000 }),
        audioReady,
      ]);
      if (left) { try { await room.disconnect(); } catch (_) {} return 0; }

      joined = true;
      call('onJoinChannelSuccess', conn, conn.localUid, 0);
      try {
        room.remoteParticipants.forEach((p) => { if (!isBot(p)) call('onUserJoined', conn, numOf(p), 0); });
      } catch (_) {}
      if (remoteMuted) applyRemote();
      await applyMic();
      startVol();
      return 0;
    },

    leaveChannel() {
      if (iStartedMusic && conn.channelId) { iStartedMusic = false; music('stop'); }
      left = true;
      joined = false;
      stopVol();
      const r = room;
      room = null;
      if (r) { try { r.disconnect(); } catch (_) {} }
      try { rn.AudioSession.stopAudioSession(); } catch (_) {}
      return 0;
    },
    release() {
      engine.leaveChannel();
      handlers = [];
      return 0;
    },

    // ---- MUSIC (apne server ka music bot) ----
    // Phone ka gaana R2 par upload -> bot room me sabko bajata hai (echo nahi, sab ek saath).
    async startAudioMixing(path) {
      try {
        if (!conn.channelId) return -1;
        const url = await uploadSong(path);
        if (!url) return -1;
        const micOn = roleB && localAudio && publish && !micMuted;
        musicSilenced = !micOn;
        const r = await music('play', { url, pos: 0, volume: micOn ? mixVol : 0 });
        if (r && r.success) { iStartedMusic = true; return 0; }
        return -1;
      } catch (_) {
        return -1;
      }
    },
    async stopAudioMixing() { iStartedMusic = false; await music('stop'); return 0; },
    async pauseAudioMixing() { await music('pause'); return 0; },
    async resumeAudioMixing() { await music('resume'); return 0; },
    async adjustAudioMixingVolume(v) {
      mixVol = Math.max(0, Math.min(100, Number(v) || 0));
      if (!musicSilenced) await music('volume', { volume: mixVol }); // mute me ho to sirf yaad rakho
      return 0;
    },
    async setAudioMixingPosition(ms) { await music('seek', { pos: (Number(ms) || 0) / 1000 }); return 0; },
    async getAudioMixingDuration() { const st = await musicState(); return Math.round((st.dur || 0) * 1000); },
    async getAudioMixingCurrentPosition() { const st = await musicState(); return Math.round((st.pos || 0) * 1000); },
  };

  return engine;
}
