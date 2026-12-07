// =====================================================
// VIDEO OWNER KO NOTIFICATION (Messages -> Comments / Likes)
// Har jagah (Home, For You, profile video, comments page) se ek hi tarah.
// Fixed doc id -> kabhi duplicate nahi (Cloud Function bhi like ke liye yahi id likhta hai).
//   users/{owner}/notifications/comment_{commentId}
//   users/{owner}/notifications/like_{videoId}_{likerUid}
// Background me chalta hai, UI ko wait nahi karna padta. Fail ho to chupchaap.
// =====================================================
import { doc, getDoc, serverTimestamp, setDoc } from '@react-native-firebase/firestore';
import { db } from '../app/firebaseConfig';

const metaCache = new Map(); // videoId -> { userId, caption, thumb }

async function videoMeta(videoId, given) {
  if (given && given.userId) {
    const m = { userId: given.userId, caption: given.caption || '', thumb: given.thumbnail || given.videoThumbnail || '' };
    metaCache.set(videoId, m);
    return m;
  }
  if (metaCache.has(videoId)) return metaCache.get(videoId);
  const s = await getDoc(doc(db, 'all_videos', videoId));
  if (!s.exists()) return null;
  const v = s.data() || {};
  const m = { userId: v.userId, caption: v.caption || '', thumb: v.thumbnail || v.videoThumbnail || '' };
  metaCache.set(videoId, m);
  if (metaCache.size > 300) metaCache.clear();
  return m;
}

export function notifyComment({ videoId, commentId, text, me, video }) {
  if (!videoId || !commentId || !me?.uid) return;
  (async () => {
    try {
      const m = await videoMeta(videoId, video);
      if (!m || !m.userId || m.userId === me.uid) return;
      await setDoc(doc(db, 'users', m.userId, 'notifications', `comment_${commentId}`), {
        type: 'comment',
        isRead: false,
        senderId: me.uid,
        senderName: me.name || 'User',
        senderPhoto: me.photo || '',
        videoId,
        commentId,
        text: String(text || '').slice(0, 300),
        videoCaption: m.caption,
        videoThumbnail: m.thumb,
        createdAt: serverTimestamp(),
      });
    } catch (e) {
      __DEV__ && console.log('NOTIFY COMMENT ERROR', e);
    }
  })();
}

export function notifyLike({ videoId, me, video }) {
  if (!videoId || !me?.uid) return;
  (async () => {
    try {
      const m = await videoMeta(videoId, video);
      if (!m || !m.userId || m.userId === me.uid) return;
      await setDoc(
        doc(db, 'users', m.userId, 'notifications', `like_${videoId}_${me.uid}`),
        {
          type: 'like',
          isRead: false,
          senderId: me.uid,
          senderName: me.name || 'User',
          senderPhoto: me.photo || '',
          videoId,
          videoCaption: m.caption,
          videoThumbnail: m.thumb,
          createdAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (e) {
      __DEV__ && console.log('NOTIFY LIKE ERROR', e);
    }
  })();
}
