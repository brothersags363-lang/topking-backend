'use strict';
// =====================================================
// AUTO TICK (Cloud Function) — rule tickEngine.js me hai (har video ka apna 1 mahina, Tiki jaisa):
//   5 active videos x 300+ views      -> White tick
//   phir ALAG 5 videos x 3000+ views     -> Grey V
//   tick wali video delete / block       -> wo tick hat jata hai
//
// Sasta: all_videos ke har write par turant return, sirf in cases me kaam:
//   - video (apne 1 mahine ke andar) ke views 300 / 3000 cross hue
//   - video delete hui ya block/hide hui  (aur wo user ki locked video thi)
// =====================================================
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
const { WHITE_VIEWS, GREY_VIEWS, inWindow, createTickEngine } = require('./tickEngine');

const REGION = 'us-central1';
const db = getFirestore();
const engine = createTickEngine({ db, FV: FieldValue, TS: Timestamp });

const gone = (v) => !v || v.status === 'blocked' || v.hidden === true;

async function isLockedVideo(uid, videoId) {
  const u = await db.collection('users').doc(uid).get();
  const ct = (u.exists && u.get('creatorTick')) || {};
  const has = (t) => !!t && Array.isArray(t.videoIds) && t.videoIds.includes(videoId);
  return has(ct.white) || has(ct.grey);
}

exports.autoCreatorTick = onDocumentWritten(
  { region: REGION, document: 'all_videos/{videoId}', maxInstances: 10, memory: '256MiB' },
  async (event) => {
    const b = event.data && event.data.before && event.data.before.exists ? event.data.before.data() : null;
    const a = event.data && event.data.after && event.data.after.exists ? event.data.after.data() : null;
    const videoId = event.params.videoId;
    try {
      // 1) Delete / block / hide -> locked video thi to tick dobara jaancho (hat jayega)
      if (b && !gone(b) && gone(a)) {
        const uid = b.userId;
        if (uid && (await isLockedVideo(uid, videoId))) {
          await engine.evaluate(uid, { reason: a ? 'blocked' : 'deleted' });
        }
        return;
      }
      if (!b || !a) return; // naya video -> abhi 0 views

      // 2) Views threshold cross (sirf is mahine ki video)
      const bv = Number(b.views || 0);
      const av = Number(a.views || 0);
      const crossed = (t) => bv < t && av >= t;
      if (!crossed(WHITE_VIEWS) && !crossed(GREY_VIEWS)) return;
      if (!inWindow(a.createdAt)) return; // video ka 1 mahina khatam -> ab ginti nahi
      await engine.evaluate(a.userId, { reason: 'views' });
    } catch (e) {
      console.error('autoCreatorTick error', videoId, e);
    }
  }
);

exports._evaluate = engine.evaluate;
