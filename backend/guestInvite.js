// =====================================================================
// GUEST INVITE (Tiki Chat Room jaisa) - MultiGuest / Live Room / Video Live me host / mod kisi ko seat par bulaye:
//   Waiting (requests) | Viewers | Friends (dono ek-doosre ko follow) | Family (apni family ke members)
//
// Room me na ho (Friends / Family) to bhi invite pahunchta hai:
//   1) rooms/{roomId}.seatInvites.{uid}  -> room ke andar "Invitation to connect" popup
//   2) liveCalls/{uid}                   -> app me kahin bhi ho, wahi popup (Video join / Voice join / Refuse)
//   3) push notification                 -> app band ho to bhi (tap = live khule)
//
// server.js me:
//   require("./guestInvite")({ app, db, admin, verifyUser, generalLimiter });
//
// POST /live/guest-candidates { roomId, tab: "friends" | "family" } -> { list: [{uid,name,username,img,verified}] }
// POST /live/guest-invite     { roomId, toUid }                     -> { sent: true }
// POST /live/guest-call-clear {}                                    -> apna liveCalls doc hatao (Refuse / Join ke baad)
//
// Firestore rules me (sirf padhna, likhta server):
//   match /liveCalls/{uid} { allow read: if isOwner(uid); allow write: if false; }
// =====================================================================
module.exports = function guestInvite({ app, db, admin, verifyUser, generalLimiter }) {
  const okId = (v) => typeof v === "string" && v.length > 0 && v.length <= 128 && !v.includes("/");
  const INVITE_TTL_MS = 2 * 60 * 1000; // app band ho to push se aane ka time mile
  const str = (v, n = 200) => (typeof v === "string" ? v.slice(0, n) : "");

  const candCache = new Map(); // `${uid}:${tab}` -> { at, list }
  const pushGap = new Map();   // `${from}:${to}` -> at  (ek ko baar-baar push spam na ho)

  const canInvite = (room, roomId, uid) =>
    !!room && (room.hostId === uid || roomId === uid || (room.mods && room.mods[uid] === true));

  const userLite = (id, u) => ({
    uid: id,
    name: str(u.name, 60) || str(u.username, 40) || "User",
    username: str(u.username, 40),
    img: str(u.profileImg, 400) || str(u.photoURL, 400) || str(u.profile, 400),
    verified: u.verified === true,
  });

  async function getRoom(roomId) {
    const s = await db.collection("rooms").doc(roomId).get();
    return s.exists ? s.data() || {} : null;
  }

  // ---------------- Friends / Family list ----------------
  app.post("/live/guest-candidates", generalLimiter, verifyUser, async (req, res) => {
    try {
      const me = req.user && req.user.uid;
      const roomId = String((req.body && req.body.roomId) || "");
      const tab = String((req.body && req.body.tab) || "");
      if (!me || !okId(roomId) || !["friends", "family"].includes(tab)) {
        return res.status(400).json({ success: false, error: "Bad request" });
      }
      const room = await getRoom(roomId);
      if (!canInvite(room, roomId, me)) return res.status(403).json({ success: false, error: "Not allowed" });

      const ck = me + ":" + tab;
      const hit = candCache.get(ck);
      if (hit && Date.now() - hit.at < 3 * 60 * 1000) return res.json({ success: true, list: hit.list });

      let list = [];
      if (tab === "friends") {
        // FRIENDS = dono ek-doosre ko follow karte hain (Tiki / TikTok jaisa)
        // FIX: pehle wapas-follow sirf doc ID (`${x}_${me}`) se dhoondhta tha -> purane app ke
        // follow (doosri ID wale) nahi milte the => 100+ dost hone par bhi "No friends yet".
        // Ab FIELD se: followerId in [30 ids] + followingId == me (sirf jo mile unke hi reads).
        const fol = await db.collection("follows").where("followerId", "==", me).limit(500).get();
        const ids = Array.from(new Set(fol.docs.map((d) => String((d.data() || {}).followingId || "")).filter((x) => okId(x) && x !== me)));
        const mutualSet = new Set();
        for (let i = 0; i < ids.length && mutualSet.size < 150; i += 30) {
          const part = ids.slice(i, i + 30);
          try {
            const q = await db.collection("follows")
              .where("followingId", "==", me)
              .where("followerId", "in", part)
              .get();
            q.docs.forEach((d) => { const f = String((d.data() || {}).followerId || ""); if (okId(f)) mutualSet.add(f); });
          } catch (e) {
            // (index na ho to) purana tareeka: doc ID se
            console.error("GUEST FRIENDS IN-QUERY:", e && e.message);
            const back = await db.getAll(...part.map((x) => db.collection("follows").doc(`${x}_${me}`)));
            part.forEach((x, k) => { if (back[k] && back[k].exists) mutualSet.add(x); });
          }
        }
        const mutual = Array.from(mutualSet).slice(0, 150);
        if (mutual.length) {
          const us = await db.getAll(...mutual.map((x) => db.collection("users").doc(x)));
          list = us.filter((s) => s.exists).map((s) => userLite(s.id, s.data() || {}));
        }
        console.log(`GUEST FRIENDS: uid=${me} following=${ids.length} friends=${list.length}`);
      } else {
        const meDoc = await db.collection("users").doc(me).get();
        const fid = meDoc.exists ? String((meDoc.data() || {}).familyId || "") : "";
        if (okId(fid)) {
          const ms = await db.collection("families").doc(fid).collection("members").limit(150).get();
          list = ms.docs
            .filter((d) => d.id !== me)
            .map((d) => {
              const m = d.data() || {};
              return {
                uid: d.id,
                name: str(m.name, 60) || str(m.username, 40) || "Member",
                username: str(m.username, 40),
                img: str(m.photoURL, 400),
                verified: m.verified === true,
                role: str(m.role, 20),
              };
            });
        }
      }
      candCache.set(ck, { at: Date.now(), list });
      if (candCache.size > 500) candCache.delete(candCache.keys().next().value);
      return res.json({ success: true, list });
    } catch (e) {
      console.error("GUEST CANDIDATES ERROR:", e && e.message);
      return res.status(500).json({ success: false, error: "List failed" });
    }
  });

  // ---------------- Invite bhejo ----------------
  app.post("/live/guest-invite", generalLimiter, verifyUser, async (req, res) => {
    try {
      const me = req.user && req.user.uid;
      const roomId = String((req.body && req.body.roomId) || "");
      const to = String((req.body && req.body.toUid) || "");
      if (!me || !okId(roomId) || !okId(to) || to === me) {
        return res.status(400).json({ success: false, error: "Bad request" });
      }
      const room = await getRoom(roomId);
      if (!room || String(room.status || "").toLowerCase() === "ended") {
        return res.status(404).json({ success: false, error: "Live ended" });
      }
      if (!canInvite(room, roomId, me)) return res.status(403).json({ success: false, error: "Not allowed" });
      if (room.kicked && room.kicked[to]) return res.status(409).json({ success: false, error: "User is kicked" });

      // kaunsa live: multiguest (Chat Room) | video (Video Live, max 3 guest) | audio (Live Room)
      const kind = String(room.type || "").toLowerCase() === "video"
        ? "video"
        : String(room.layout || "") === "multiguest" ? "multiguest" : "audio";
      let freeSeat = null;
      if (kind === "video") {
        const guests = room.guests || {};
        if (guests[to]) return res.status(409).json({ success: false, error: "Already on a seat" });
        if (Object.keys(guests).length >= 3) return res.status(409).json({ success: false, error: "Room full" });
      } else {
        const seats = room.seatsData || {};
        const onSeat = Object.keys(seats).some((k) => seats[k] && seats[k].userId === to);
        if (onSeat) return res.status(409).json({ success: false, error: "Already on a seat" });
        freeSeat = Object.keys(seats)
          .filter((k) => k !== "seat_1" && seats[k] && !seats[k].userId)
          .sort((a, b) => Number(a.split("_")[1]) - Number(b.split("_")[1]))[0] || null;
        if (!freeSeat) return res.status(409).json({ success: false, error: "Room full" });
      }

      let fromName = str(room.hostName, 60) || "Host";
      let fromImg = str(room.hostImg, 400);
      if (room.hostId !== me && roomId !== me) {
        const u = await db.collection("users").doc(me).get();
        if (u.exists) {
          const d = u.data() || {};
          fromName = str(d.name, 60) || str(d.username, 40) || fromName;
          fromImg = str(d.profileImg, 400) || str(d.photoURL, 400) || fromImg;
        }
      }
      const at = Date.now();
      const layout = kind; // popup isi se sahi screen kholta hai

      // invite ka dhancha teeno screen samajhti hain (LiveRoom: hostName / invitedAt / seatKey)
      const inv = { uid: to, from: fromName, hostName: fromName, fromImg, at, invitedAt: at, ttl: INVITE_TTL_MS };
      if (freeSeat) inv.seatKey = freeSeat;
      await Promise.all([
        db.collection("rooms").doc(roomId).update({ [`seatInvites.${to}`]: inv }),
        db.collection("liveCalls").doc(to).set({
          roomId, layout, fromUid: me, fromName, fromImg,
          roomName: str(room.roomName || room.title, 60), at, ttl: INVITE_TTL_MS,
          isPrivate: room.isPrivate === true || String(room.roomType || "") === "private",
        }),
      ]);

      res.json({ success: true, sent: true });

      // push (best effort) - app band / background ho to bhi pata chale
      try {
        const k = me + ":" + to;
        if (Date.now() - (pushGap.get(k) || 0) < 60 * 1000) return;
        pushGap.set(k, Date.now());
        if (pushGap.size > 5000) pushGap.clear();
        const t = await db.collection("users").doc(to).get();
        const td = t.exists ? t.data() || {} : {};
        const token = td.fcmToken;
        if (!token || (td.pushSettings && td.pushSettings.live === false)) return;
        await admin.messaging().send({
          token,
          notification: { title: `${fromName} invited you 🎙️`, body: "Tap to join the live on a seat" },
          data: { type: "live", roomId: String(roomId), invite: "1" },
          android: {
            priority: "high",
            ttl: INVITE_TTL_MS,
            notification: { channelId: "live", sound: "default", tag: "invite_" + roomId, notificationPriority: "PRIORITY_MAX" },
          },
          apns: { headers: { "apns-priority": "10" }, payload: { aps: { sound: "default" } } },
        });
      } catch (e) {
        if (e && /registration-token-not-registered|invalid-registration-token/.test(String(e.code || ""))) {
          db.collection("users").doc(to).update({ fcmToken: admin.firestore.FieldValue.delete() }).catch(() => {});
        }
      }
    } catch (e) {
      console.error("GUEST INVITE ERROR:", e && e.message);
      if (!res.headersSent) res.status(500).json({ success: false, error: "Invite failed" });
    }
  });

  // ---------------- apna invite hatao (Refuse / Join ke baad) ----------------
  app.post("/live/guest-call-clear", generalLimiter, verifyUser, async (req, res) => {
    try {
      const me = req.user && req.user.uid;
      if (!me) return res.status(401).json({ success: false });
      await db.collection("liveCalls").doc(me).delete().catch(() => {});
      return res.json({ success: true });
    } catch (e) {
      return res.json({ success: true });
    }
  });
};
