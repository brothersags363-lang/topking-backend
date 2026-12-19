// =====================================================================
// FIRESTORE READ METER (bajat ki jaanch)
//
// Firebase console sirf server wali queries dikhata hai; phone ke reads (feed, chat, listeners,
// getDoc) kahan ja rahe hain ye nahi dikhta. Ye file '@react-native-firebase/firestore' ki jagah
// lagti hai (metro.config.js) - SAB kuch asli module ka hi chalta hai, bas getDoc / getDocs /
// onSnapshot ke reads gine jaate hain: kaunsi screen + kaunsa collection.
//
// Sirf ~20% users (uid ke hisaab se) ka data 3 min me ek baar server (/debug/reads) jaata hai.
// Server sab jodkar Render Logs me "READMETER" likhta hai. Firebase ka koi extra read / write nahi.
// Band karna ho: METER_ON = false.
// =====================================================================
/* eslint-disable */
const real = require('@react-native-firebase/firestore');

const METER_ON = true;
const SAMPLE_PCT = 20;
const SEND_MS = 3 * 60 * 1000;

let route = '/';
let counts = {};
let timer = null;
let sampledFor = null; // uid -> true/false

function setMeterRoute(p) {
  route = String(p || '/').replace(/\/[A-Za-z0-9_-]{15,}/g, '/:id').slice(0, 40);
}

const collOf = (path) => {
  try {
    const seg = String(path || '').split('/').filter(Boolean);
    const out = [];
    for (let i = 0; i < seg.length; i += 2) out.push(seg[i]);
    return out.join('/*/') || '?';
  } catch (e) {
    return '?';
  }
};

function sampled() {
  try {
    const { getAuth } = require('@react-native-firebase/auth');
    const uid = getAuth().currentUser && getAuth().currentUser.uid;
    if (!uid) return false;
    if (sampledFor && sampledFor.uid === uid) return sampledFor.on;
    let h = 0;
    for (let i = 0; i < uid.length; i++) h = (h * 31 + uid.charCodeAt(i)) >>> 0;
    sampledFor = { uid, on: h % 100 < SAMPLE_PCT };
    return sampledFor.on;
  } catch (e) {
    return false;
  }
}

function add(kind, path, n) {
  if (!METER_ON || !n || n < 0) return;
  try {
    if (!sampled()) return;
    const k = route + ' | ' + kind + ' ' + collOf(path);
    counts[k] = (counts[k] || 0) + n;
    if (!timer) timer = setTimeout(send, SEND_MS);
  } catch (e) {}
}

function send() {
  timer = null;
  const body = counts;
  counts = {};
  if (!Object.keys(body).length) return;
  try {
    const { callApi } = require('./api');
    let v = 0;
    try { v = Number(require('expo-application').nativeBuildVersion || 0) || 0; } catch (e) {}
    callApi('/debug/reads', { counts: body, v }).catch(() => {});
  } catch (e) {}
}

// ---------- wrappers (asli function hi chalta hai) ----------
const qPath = (snap) => {
  try {
    const d = (snap.docs && snap.docs[0]) || null;
    if (d && d.ref) return d.ref.path;
  } catch (e) {}
  return '?';
};
const fromServer = (snap) => !(snap && snap.metadata && snap.metadata.fromCache);

function getDocs(q) {
  return real.getDocs.apply(null, arguments).then((snap) => {
    try { if (fromServer(snap)) add('get', qPath(snap), Math.max(1, snap.size || 0)); } catch (e) {}
    return snap;
  });
}
function getDocsFromServer(q) {
  return real.getDocsFromServer.apply(null, arguments).then((snap) => {
    try { add('get', qPath(snap), Math.max(1, snap.size || 0)); } catch (e) {}
    return snap;
  });
}
function getDoc(ref) {
  return real.getDoc.apply(null, arguments).then((snap) => {
    try { if (fromServer(snap)) add('doc', ref && ref.path, 1); } catch (e) {}
    return snap;
  });
}
function getDocFromServer(ref) {
  return real.getDocFromServer.apply(null, arguments).then((snap) => {
    try { add('doc', ref && ref.path, 1); } catch (e) {}
    return snap;
  });
}
function getCountFromServer(q) {
  return real.getCountFromServer.apply(null, arguments).then((r) => {
    try { add('count', '?', 1); } catch (e) {}
    return r;
  });
}

function countSnap(snap, refPath) {
  try {
    if (!fromServer(snap)) return;
    if (typeof snap.docChanges === 'function') {
      const ch = snap.docChanges();
      if (ch && ch.length) {
        let p = '?';
        try { p = ch[0].doc.ref.path; } catch (e) {}
        add('listen', p, ch.length);
      }
    } else if (snap && !(snap.metadata && snap.metadata.hasPendingWrites)) {
      add('listen', (snap.ref && snap.ref.path) || refPath, 1);
    }
  } catch (e) {}
}

function onSnapshot(target) {
  const args = Array.prototype.slice.call(arguments);
  const refPath = target && target.path;
  for (let i = 1; i < args.length; i++) {
    const a = args[i];
    if (typeof a === 'function') {
      const orig = a;
      args[i] = function (snap) {
        countSnap(snap, refPath);
        return orig.apply(this, arguments);
      };
      break;
    }
    if (a && typeof a === 'object' && typeof a.next === 'function') {
      const obs = a;
      args[i] = Object.assign({}, obs, {
        next: function (snap) {
          countSnap(snap, refPath);
          return obs.next.apply(obs, arguments);
        },
      });
      break;
    }
  }
  return real.onSnapshot.apply(null, args);
}

const out = Object.assign({}, real, {
  getDocs,
  getDocsFromServer,
  getDoc,
  getDocFromServer,
  getCountFromServer,
  onSnapshot,
  setMeterRoute,
});
if (real.default !== undefined) out.default = real.default;
Object.defineProperty(out, '__esModule', { value: true });
module.exports = out;
