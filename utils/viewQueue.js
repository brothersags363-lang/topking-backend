// utils/viewQueue.js
// Video views ab seedha Firestore me nahi likhte (1 view = 1 write tha).
// Views yahan jama hote hain aur ~10 sec me ek request me server (/videos/views) ko jaate hain;
// server sab users ke views jodkar har video par 3 min me ek hi write karta hai.
// Server purana ho (route nahi mila) ya guest ho to pehle jaisa seedha Firestore update.
import { AppState } from 'react-native';
import { doc, updateDoc, increment } from '@react-native-firebase/firestore';
import { callApi } from './api';

const FLUSH_MS = 10 * 1000; // pehle 45 sec -> views der se pahunchte the (request halki hai, Firestore 0)
const MAX_BATCH = 50;
const MAX_QUEUE = 300;

let queue = [];            // videoIds
let timer = null;
let sending = false;
let serverMissing = false; // backend par route deploy nahi hua -> direct mode
let appSub = null;

const directWrite = (id) => {
  try {
    const { db } = require('../app/firebaseConfig');
    updateDoc(doc(db, 'all_videos', id), { views: increment(1), engagementScore: increment(2) }).catch(() => {});
  } catch (_) {}
};

async function flush() {
  if (sending || !queue.length) return;
  const { auth } = require('../app/firebaseConfig');
  if (!auth?.currentUser) {
    // guest: server login maangta hai -> pehle jaisa direct
    queue.splice(0).forEach(directWrite);
    return;
  }
  sending = true;
  const ids = queue.slice(0, MAX_BATCH);
  try {
    await callApi('/videos/views', { ids });
    queue.splice(0, ids.length);
  } catch (e) {
    if (e && (e.status === 404 || e.status === 405)) {
      // naya backend abhi deploy nahi -> views mat khoo, direct likh do
      serverMissing = true;
      queue.splice(0).forEach(directWrite);
    }
    // baaki error (net / server so raha): queue me rehne do, agli baar
  } finally {
    sending = false;
    if (queue.length >= MAX_BATCH) setTimeout(flush, 2000);
  }
}

function ensureTimer() {
  if (timer) return;
  timer = setInterval(() => {
    if (AppState.currentState === 'active') flush();
  }, FLUSH_MS);
  appSub = AppState.addEventListener('change', (st) => {
    if (st !== 'active') flush(); // app band/background hone se pehle bhej do
  });
}

export function queueView(videoId) {
  if (!videoId || typeof videoId !== 'string') return;
  if (serverMissing) { directWrite(videoId); return; }
  ensureTimer();
  queue.push(videoId);
  if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
  if (queue.length >= MAX_BATCH) flush();
}
