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
// Music (startAudioMixing) abhi nahi: -1 lautata hai, RoomMusic khud "fail" sambhal leta hai.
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

export function createLkEngine({ url, token, uid }) {
  const { rn, client } = libs();
  const { Room, RoomEvent } = client;

  let h = {};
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
    try { if (h && typeof h[name] === 'function') h[name](...a); } catch (_) {}
  };
  const numOf = (p) => {
    const n = Number(p && p.identity);
    return Number.isFinite(n) ? n : 0;
  };

  const applyMic = () => {
    micChain = micChain.then(async () => {
      if (!room || !joined || left) return;
      const on = roleB && localAudio && publish && !micMuted;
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
        const list = (room.activeSpeakers || []).map((p) => ({
          uid: p.isLocal ? 0 : numOf(p),
          volume: Math.max(40, Math.round((p.audioLevel || 0) * 255)),
        }));
        call('onAudioVolumeIndication', conn, list, list.length, 0);
      } catch (_) {}
    }, 500);
  };

  const wire = (r) => {
    r.on(RoomEvent.ParticipantConnected, (p) => call('onUserJoined', conn, numOf(p), 0));
    r.on(RoomEvent.ParticipantDisconnected, (p) => call('onUserOffline', conn, numOf(p), 0));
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

  const engine = {
    __isLivekit: true,

    // ---- setup (Agora wale; LiveKit me zaroorat nahi) ----
    initialize() { return 0; },
    registerEventHandler(x) { h = x || {}; return 0; },
    unregisterEventHandler() { h = {}; return 0; },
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

      try {
        await rn.AudioSession.configureAudio({
          android: {
            preferredOutputList: ['speaker'],
            audioTypeOptions: (rn.AndroidAudioTypePresets && rn.AndroidAudioTypePresets.communication) || undefined,
          },
        });
      } catch (_) {}
      try { await rn.AudioSession.startAudioSession(); } catch (_) {}

      room = new Room({ adaptiveStream: false, dynacast: false });
      wire(room);
      await room.connect(url, token, { autoSubscribe: true });
      if (left) { try { await room.disconnect(); } catch (_) {} return 0; }

      joined = true;
      call('onJoinChannelSuccess', conn, conn.localUid, 0);
      try {
        room.remoteParticipants.forEach((p) => call('onUserJoined', conn, numOf(p), 0));
      } catch (_) {}
      if (remoteMuted) applyRemote();
      await applyMic();
      startVol();
      return 0;
    },

    leaveChannel() {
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
      h = {};
      return 0;
    },

    // ---- MUSIC: abhi apne server par nahi (RoomMusic -1 dekh kar khud ruk jaata hai) ----
    startAudioMixing() { return -1; },
    stopAudioMixing() { return 0; },
    pauseAudioMixing() { return 0; },
    resumeAudioMixing() { return 0; },
    adjustAudioMixingVolume() { return 0; },
    setAudioMixingPosition() { return 0; },
    getAudioMixingDuration() { return 0; },
    getAudioMixingCurrentPosition() { return 0; },
  };

  return engine;
}
