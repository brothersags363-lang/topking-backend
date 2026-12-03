// utils/liveSocket.js
// =====================================================================
// LIVE REALTIME client (likes + viewer count). Server: backend/liveSocket.js
//
// Zaroori: npm i socket.io-client   (pure JS hai, naya APK build nahi chahiye sirf Metro bundle)
//
// Use:
//   const rt = createLiveSocket({ roomId, isHost, onLike: (n) => ..., onViewers: (n) => ..., onStatus: (up) => ... });
//   rt.sendLike(n)      -> true agar socket se gaya; false => caller Firestore fallback kare
//   rt.isConnected()
//   rt.close()
//
// Socket na lage (server so raha / net kharab) to onStatus(false) rehta hai aur app purane
// Firestore raste par chalti hai. Judte hi onStatus(true) aur socket ka raasta shuru.
// =====================================================================
import { getIdToken as fbIdToken } from '@react-native-firebase/auth';
import { io } from 'socket.io-client';
import { API_BASE } from './api';

// onMoved:  server ne bataya ki yahi ID doosre live me chali gayi (doosra phone) -> is room se bahar
// onRejoin: socket toot ke wapas juda (2 min se zyada band tha to server ne audience se hata diya hoga)
// fxOnly: sirf gift / join fx sunna-bhejna (party rooms) -> viewer ginti me nahi
// onFx:   { kind, d, from, roomId } aaya (gift / join turant dikhane ke liye)
export function createLiveSocket({ roomId, isHost = false, fxOnly = false, onLike, onViewers, onStatus, onMoved, onRejoin, onFx }) {
  let socket = null;
  let closed = false;
  let up = false;
  let joinedOnce = false;
  let movedAway = false; // doosre live me chale gaye -> reconnect par is room me wapas mat jao

  const setUp = (v) => {
    if (up === v) return;
    up = v;
    try { onStatus && onStatus(v); } catch (_) {}
  };

  try {
    const { auth } = require('../app/firebaseConfig');

    socket = io(API_BASE, {
      path: '/rt',
      transports: ['websocket'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
      timeout: 10000,
      // har (re)connect par taaza Firebase token
      auth: (cb) => {
        const u = auth && auth.currentUser;
        if (!u) return cb({});
        fbIdToken(u).then((t) => cb({ token: t })).catch(() => cb({}));
      },
    });

    socket.on('connect', () => {
      // reconnect par bhi dobara room join
      if (movedAway) return;
      socket.emit('join', { roomId, host: !!isHost, ...(fxOnly ? { fx: true } : {}) }, (ack) => {
        if (closed) return;
        // purana server fx-only nahi samajhta (viewer bana deta) -> chhod do, app Firestore par chalegi
        if (fxOnly && ack && ack.ok && !ack.fx) {
          try { socket.emit('leave', { roomId }); } catch (_) {}
          setUp(false);
          return;
        }
        if (ack && ack.ok) {
          setUp(true);
          if (joinedOnce) { try { onRejoin && onRejoin(); } catch (_) {} }
          joinedOnce = true;
          if (typeof ack.viewers === 'number') {
            try { onViewers && onViewers(ack.viewers); } catch (_) {}
          }
        } else {
          setUp(false);
        }
      });
    });

    socket.on('disconnect', () => setUp(false));
    socket.on('connect_error', () => setUp(false));

    socket.on('like', (m) => {
      const n = Math.floor(Number(m && m.n));
      if (n > 0) {
        try { onLike && onLike(n); } catch (_) {}
      }
    });

    socket.on('fx', (m) => {
      if (!m || m.roomId === undefined) return;
      try { onFx && onFx(m); } catch (_) {}
    });

    socket.on('moved', (m) => {
      if (closed) return;
      movedAway = true;
      setUp(false);
      try { onMoved && onMoved(m || {}); } catch (_) {}
    });

    socket.on('viewers', (m) => {
      const n = Math.floor(Number(m && m.n));
      if (n >= 0) {
        // u = online viewers ke uid (chhote room me). Purana server ho to null.
        const u = m && Array.isArray(m.u) ? m.u.filter((x) => typeof x === 'string') : null;
        try { onViewers && onViewers(n, u); } catch (_) {}
      }
    });
  } catch (_) {
    socket = null;
  }

  return {
    isConnected: () => !!(socket && socket.connected && up),
    sendLike: (n) => {
      if (!(socket && socket.connected && up)) return false;
      const c = Math.max(1, Math.min(30, Math.floor(Number(n) || 1)));
      socket.volatile.emit('like', { roomId, n: c });
      return true;
    },
    // gift / join turant baaki phones ko. false => socket nahi (Firestore raasta to chal hi raha hai)
    sendFx: (kind, d, also) => {
      if (!(socket && socket.connected && up)) return false;
      try {
        socket.emit('fx', { roomId, kind, d, ...(also ? { also } : {}) });
        return true;
      } catch (_) {
        return false;
      }
    },
    close: () => {
      closed = true;
      try {
        if (socket) {
          if (socket.connected) socket.emit('leave', { roomId });
          socket.removeAllListeners();
          socket.close();
        }
      } catch (_) {}
      socket = null;
      up = false;
    },
  };
}
