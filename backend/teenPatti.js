// =====================================================
// TEEN PATTI (FREE CHIPS) - Live Room me 3 log aapas me
//
// KANOON + PLAY STORE: daav sirf FREE "game chips" ka. Chips na khareed sakte, na gift,
// na star / TK me badalte. Jeetne par pot ka 7% chips commission (sirf CHIPS kat'te hain -
// koi paisa nahi, kisi ko nahi milte; game ki chips-economy ke liye). 150 -> 140.
// (Star / paise ka daav = online money game = India me band, Play Store se app hat sakti hai.)
//
// server.js me:
//   require("./teenPatti")({ app, db, admin, verifyUser, generalLimiter });
//
// Firestore (sab server likhta hai):
//   tpGames/{roomId}        table ka public haal (sab padh sakte - rules: signedIn read)
//   tpHands/{roomId_uid}    har player ke 3 patte (SIRF server; app /tp/my-cards se apne hi)
//   gameChips/{uid}         { chips, day }  roz 1000 tak muft
//   tpStats/{uid}           { wins, played, chipsWon }
//
// POST /tp/chips    {}                    -> mere chips (roz ka refill)
// POST /tp/join     { roomId }            -> table par baitho (max 3)
// POST /tp/leave    { roomId }            -> uthho (khel ke beech = pack)
// POST /tp/start    { roomId }            -> boot 50 sabse, patte baanto (2-3 players)
// POST /tp/action   { roomId, action }    -> see | blind | chaal | raise | pack | show | sideshow
//   ASLI NIYAM: blind = stake, chaal (patte dekh liye) = 2x stake, raise = stake double karke chalo,
//   show = sirf 2 bache hon, side show = 3 bache hon + dono ne patte dekhe hon (pichle player se).
// POST /tp/tick     { roomId }            -> time khatam ho gaya to us player ko pack
// POST /tp/my-cards { roomId }            -> sirf mere patte
// =====================================================
const crypto = require("crypto");

const BOOT = 50;              // har round ki entry
const STAKE = 50;             // shuru ka blind daav (stake)
const MAX_STAKE = 400;        // blind daav isse upar nahi (chaal = 2x = 800 tak)
const MAX_PLAYERS = 3;
const DAILY_CHIPS = 1000;     // roz kam se kam itne
const TURN_MS = 25 * 1000;    // har chaal ke liye 25 sec
const AUTO_START_MS = 5000;   // 3 log baithte hi 5 sec me khel apne aap shuru
const NEXT_ROUND_MS = 8000;   // round khatam -> 3 log baithe hon to 8 sec me agla round
const POT_LIMIT = 5000;       // pot itna ho jaye to sabke patte khulenge (auto show)
const COMMISSION_PCT = 7;     // jeetne par pot ka 7% chips katenge (150 -> 10 kata -> 140 mile)
const commissionOf = (pot) => Math.floor((Number(pot) || 0) * COMMISSION_PCT / 100);
const IST_MS = 330 * 60 * 1000;

const SUITS = ["S", "H", "D", "C"];
const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];

const istDay = (t = Date.now()) => new Date(t + IST_MS).toISOString().slice(0, 10);
const bad = (code, message) => Object.assign(new Error(message), { code });
const okId = (s) => typeof s === "string" && s.length > 0 && s.length <= 128 && !s.includes("/");

function newDeck() {
  const d = [];
  SUITS.forEach((s) => RANKS.forEach((r, i) => d.push({ r, s, v: i + 2 })));
  for (let i = d.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

// Trail > Pure sequence > Sequence > Color > Pair > High card. A-K-Q sabse bada, A-2-3 doosra.
function scoreHand(h) {
  const v = h.map((c) => c.v).sort((a, b) => b - a);
  const flush = h.every((c) => c.s === h[0].s);
  let seq = v[0] - v[1] === 1 && v[1] - v[2] === 1;
  let top = v[0];
  if (v[0] === 14 && v[1] === 3 && v[2] === 2) { seq = true; top = 13.5; }
  if (v[0] === 14 && v[1] === 13 && v[2] === 12) top = 15;
  const trail = v[0] === v[2];
  const pair = v[0] === v[1] || v[1] === v[2];
  let k, name;
  if (trail) { k = 6; name = "Trail"; }
  else if (seq && flush) { k = 5; name = "Pure Sequence"; }
  else if (seq) { k = 4; name = "Sequence"; }
  else if (flush) { k = 3; name = "Color"; }
  else if (pair) { k = 2; name = "Pair"; }
  else { k = 1; name = "High Card"; }
  let t = v;
  if (pair && !trail) { const p = v[0] === v[1] ? v[0] : v[1]; t = [p, p, v.find((x) => x !== p)]; }
  if (seq) t = [top, 0, 0];
  return { s: k * 1e6 + t[0] * 225 + t[1] * 15 + t[2], name };
}

module.exports = function teenPatti({ app, db, admin, verifyUser, generalLimiter }) {
  const FV = admin.firestore.FieldValue;
  const gameRef = (roomId) => db.collection("tpGames").doc(roomId);
  const handRef = (roomId, uid) => db.collection("tpHands").doc(`${roomId}_${uid}`);
  const chipsRef = (uid) => db.collection("gameChips").doc(uid);
  const statsRef = (uid) => db.collection("tpStats").doc(uid);

  // roz ka refill: aaj pehli baar -> kam se kam DAILY_CHIPS
  const chipsOf = (snap) => {
    const d = snap && snap.exists ? snap.data() || {} : {};
    let chips = Number(d.chips || 0);
    if (d.day !== istDay()) chips = Math.max(chips, DAILY_CHIPS);
    return chips;
  };

  const active = (g) => (g.players || []).filter((p) => !p.packed);
  function nextTurn(g, fromUid) {
    const ps = g.players || [];
    const i = ps.findIndex((p) => p.uid === fromUid);
    for (let k = 1; k <= ps.length; k++) {
      const p = ps[(i + k) % ps.length];
      if (p && !p.packed) return p.uid;
    }
    return null;
  }

  // Khel khatam: winner ko pot - 7% commission (sirf chips)
  function finishWrites(tx, g, hands, chipsMap, reason) {
    const alive = active(g);
    let best = null;
    const reveal = {};
    alive.forEach((p) => {
      const h = hands[p.uid];
      if (!h) return;
      reveal[p.uid] = h;
      const sc = scoreHand(h);
      if (!best || sc.s > best.sc.s) best = { p, sc };
    });
    if (!best) best = { p: alive[0], sc: { name: "" } };
    const w = best.p;
    const commission = commissionOf(g.pot);
    const amount = g.pot - commission;
    tx.set(chipsRef(w.uid), { chips: (chipsMap[w.uid] ?? 0) + amount, day: istDay() }, { merge: true });
    (g.players || []).forEach((p) => {
      tx.set(statsRef(p.uid), {
        played: FV.increment(1),
        ...(p.uid === w.uid ? { wins: FV.increment(1), chipsWon: FV.increment(Math.max(0, amount - (p.bet || 0))) } : {}),
        name: p.name || "",
        img: p.img || "",
        updatedAt: FV.serverTimestamp(),
      }, { merge: true });
    });
    return {
      status: "done",
      turn: null,
      turnEndsAt: 0,
      winner: { uid: w.uid, name: w.name || "", amount, commission, pot: g.pot, hand: alive.length > 1 ? best.sc.name : "" },
      reveal: alive.length > 1 ? reveal : {},
      log: alive.length > 1 ? `${w.name} wins ${amount} chips (${best.sc.name})` : `${w.name} wins ${amount} chips`,
      reason: reason || "",
      // 3 log baithe hain -> agla round 8 sec me apne aap
      autoStartAt: (g.players || []).length >= MAX_PLAYERS ? Date.now() + NEXT_ROUND_MS : 0,
    };
  }

  function sendErr(res, e, label) {
    if (e && Number.isInteger(e.code) && e.code >= 400 && e.code < 500) {
      return res.status(e.code).json({ success: false, error: e.message });
    }
    console.error(label, e && (e.message || e));
    return res.status(500).json({ success: false, error: "Server error" });
  }

  // apna naam / DP (table par dikhane ke liye)
  async function me(uid) {
    const s = await db.collection("users").doc(uid).get();
    const d = s.exists ? s.data() || {} : {};
    return { name: d.username || d.name || "Player", img: d.profileImg || d.photoURL || "" };
  }

  // ---------- chips ----------
  app.post("/tp/chips", generalLimiter, verifyUser, async (req, res) => {
    try {
      const uid = req.user.uid;
      const ref = chipsRef(uid);
      const chips = await db.runTransaction(async (tx) => {
        const s = await tx.get(ref);
        const c = chipsOf(s);
        if (!s.exists || s.data().day !== istDay()) tx.set(ref, { chips: c, day: istDay() }, { merge: true });
        return c;
      });
      const st = await statsRef(uid).get();
      return res.json({ success: true, chips, daily: DAILY_CHIPS, stats: st.exists ? st.data() : { wins: 0, played: 0 } });
    } catch (e) {
      return sendErr(res, e, "TP CHIPS ERROR:");
    }
  });

  // ---------- join ----------
  app.post("/tp/join", generalLimiter, verifyUser, async (req, res) => {
    try {
      const roomId = String((req.body && req.body.roomId) || "");
      if (!okId(roomId)) throw bad(400, "Invalid room");
      const uid = req.user.uid;
      const roomSnap = await db.collection("rooms").doc(roomId).get();
      if (!roomSnap.exists) throw bad(404, "Live not found");
      const prof = await me(uid);
      await db.runTransaction(async (tx) => {
        const [gs, cs] = await Promise.all([tx.get(gameRef(roomId)), tx.get(chipsRef(uid))]);
        const g = gs.exists ? gs.data() : { roomId, status: "waiting", players: [], pot: 0, round: 0 };
        if ((g.players || []).some((p) => p.uid === uid)) return;
        if (g.status === "playing") throw bad(400, "A round is going on. Join after it ends.");
        if ((g.players || []).length >= MAX_PLAYERS) throw bad(400, "Table is full (3 players)");
        if (chipsOf(cs) < BOOT) throw bad(400, `You need at least ${BOOT} chips. Free chips refill tomorrow.`);
        const players = [...(g.players || []), { uid, name: prof.name, img: prof.img, packed: false, seen: false, bet: 0 }];
        const full = players.length >= MAX_PLAYERS;
        tx.set(gameRef(roomId), {
          ...g, roomId, players,
          status: g.status === "done" ? "done" : "waiting",
          // 3 log poore -> 5 sec me apne aap shuru (koi bhi phone /tp/start bulata hai)
          autoStartAt: full ? Date.now() + AUTO_START_MS : 0,
          log: full ? `Table full! Game starts in ${AUTO_START_MS / 1000} sec` : `${prof.name} joined the table`,
          updatedAt: FV.serverTimestamp(),
        });
      });
      return res.json({ success: true });
    } catch (e) {
      return sendErr(res, e, "TP JOIN ERROR:");
    }
  });

  // ---------- leave ----------
  app.post("/tp/leave", generalLimiter, verifyUser, async (req, res) => {
    try {
      const roomId = String((req.body && req.body.roomId) || "");
      if (!okId(roomId)) throw bad(400, "Invalid room");
      const uid = req.user.uid;
      await db.runTransaction(async (tx) => {
        const gs = await tx.get(gameRef(roomId));
        if (!gs.exists) return;
        const g = gs.data();
        const meP = (g.players || []).find((p) => p.uid === uid);
        if (!meP) return;
        if (g.status === "playing" && !meP.packed) {
          // khel ke beech utha = pack (uske lagaye chips pot me hi rahenge)
          const ps = g.players.map((p) => (p.uid === uid ? { ...p, packed: true } : p));
          const g2 = { ...g, players: ps };
          if (active(g2).length <= 1) {
            const alive = active(g2);
            const hands = {};
            const chipsMap = {};
            const wc = await tx.get(chipsRef(alive[0].uid));
            chipsMap[alive[0].uid] = chipsOf(wc);
            const fin = finishWrites(tx, g2, hands, chipsMap, "left");
            tx.set(gameRef(roomId), { ...g2, ...fin, autoStartAt: 0, players: ps.filter((p) => p.uid !== uid), updatedAt: FV.serverTimestamp() });
          } else {
            const turn = g.turn === uid ? nextTurn(g2, uid) : g.turn;
            tx.set(gameRef(roomId), {
              ...g2, turn, turnEndsAt: g.turn === uid ? Date.now() + TURN_MS : g.turnEndsAt,
              log: `${meP.name} left (packed)`, updatedAt: FV.serverTimestamp(),
            });
          }
          return;
        }
        tx.set(gameRef(roomId), {
          ...g, players: g.players.filter((p) => p.uid !== uid),
          autoStartAt: 0, // 3 se kam -> auto start ruk gaya
          log: `${meP.name} left the table`, updatedAt: FV.serverTimestamp(),
        });
      });
      return res.json({ success: true });
    } catch (e) {
      return sendErr(res, e, "TP LEAVE ERROR:");
    }
  });

  // ---------- start ----------
  app.post("/tp/start", generalLimiter, verifyUser, async (req, res) => {
    try {
      const roomId = String((req.body && req.body.roomId) || "");
      if (!okId(roomId)) throw bad(400, "Invalid room");
      const uid = req.user.uid;
      await db.runTransaction(async (tx) => {
        const gs = await tx.get(gameRef(roomId));
        if (!gs.exists) throw bad(400, "Join the table first");
        const g = gs.data();
        if (g.status === "playing") throw bad(400, "Round already started");
        const ps = g.players || [];
        if (!ps.some((p) => p.uid === uid)) throw bad(403, "Only players can start");
        if (ps.length < 2) throw bad(400, "Need at least 2 players");
        const cSnaps = await Promise.all(ps.map((p) => tx.get(chipsRef(p.uid))));
        const chips = cSnaps.map(chipsOf);
        const poor = ps.filter((p, i) => chips[i] < BOOT);
        if (poor.length) throw bad(400, `${poor.map((p) => p.name).join(", ")} has less than ${BOOT} chips`);

        const deck = newDeck();
        const players = ps.map((p) => ({ uid: p.uid, name: p.name, img: p.img, packed: false, seen: false, bet: BOOT }));
        players.forEach((p, i) => {
          tx.set(chipsRef(p.uid), { chips: chips[i] - BOOT, day: istDay() }, { merge: true });
          tx.set(handRef(roomId, p.uid), { cards: [deck.pop(), deck.pop(), deck.pop()], round: (g.round || 0) + 1 });
        });
        const first = players[((g.round || 0) + 1) % players.length].uid; // har round alag se shuru
        tx.set(gameRef(roomId), {
          roomId,
          status: "playing",
          round: (g.round || 0) + 1,
          boot: BOOT,
          stake: STAKE,
          players,
          pot: BOOT * players.length,
          turn: first,
          turnEndsAt: Date.now() + TURN_MS,
          actions: 0,
          winner: null,
          reveal: {},
          commissionPct: COMMISSION_PCT,
          autoStartAt: 0,
          log: `Boot ${BOOT} each. Pot ${BOOT * players.length}`,
          updatedAt: FV.serverTimestamp(),
        });
      });
      return res.json({ success: true });
    } catch (e) {
      return sendErr(res, e, "TP START ERROR:");
    }
  });

  // ---------- action (aur timeout) ----------
  async function act(roomId, uid, action) {
    await db.runTransaction(async (tx) => {
      const gs = await tx.get(gameRef(roomId));
      if (!gs.exists) throw bad(400, "No game");
      const g = gs.data();
      if (g.status !== "playing") throw bad(400, "Round is not running");
      const ps = g.players || [];

      // sab padhna pehle (Firestore transaction: reads before writes)
      const handSnaps = await Promise.all(ps.map((p) => tx.get(handRef(roomId, p.uid))));
      const chipSnaps = await Promise.all(ps.map((p) => tx.get(chipsRef(p.uid))));
      const hands = {};
      const chipsMap = {};
      ps.forEach((p, i) => {
        hands[p.uid] = handSnaps[i].exists ? handSnaps[i].data().cards : null;
        chipsMap[p.uid] = chipsOf(chipSnaps[i]);
      });

      let g2 = { ...g, players: ps.map((p) => ({ ...p })) };
      const now = Date.now();

      if (action === "tick") {
        if (!(g.turnEndsAt && now > g.turnEndsAt + 1500)) return; // abhi time baaki
        const cur = g2.players.find((p) => p.uid === g.turn);
        if (cur) cur.packed = true;
        g2.log = `${cur ? cur.name : "Player"} ran out of time (packed)`;
      } else {
        const meP = g2.players.find((p) => p.uid === uid);
        if (!meP || meP.packed) throw bad(403, "You are not playing this round");
        if (action === "see") {
          if (meP.seen) return;
          meP.seen = true;
          g2.log = `${meP.name} saw cards`;
          tx.set(gameRef(roomId), { ...g2, updatedAt: FV.serverTimestamp() });
          return; // dekhna = chaal nahi (baari wahi rehti hai)
        }
        if (g.turn !== uid) throw bad(400, "Wait for your turn");
        if (action === "pack") {
          meP.packed = true;
          g2.log = `${meP.name} packed`;
        } else if (action === "blind" || action === "chaal" || action === "raise") {
          if (action === "blind" && meP.seen) throw bad(400, "You have seen your cards. Use Chaal.");
          if (action === "chaal" && !meP.seen) throw bad(400, "See your cards first, or play Blind.");
          let stake = Number(g2.stake || STAKE);
          if (action === "raise") {
            if (stake >= MAX_STAKE) throw bad(400, "Maximum bet reached. Use " + (meP.seen ? "Chaal" : "Blind") + ".");
            stake = Math.min(MAX_STAKE, stake * 2);
          }
          const amt = meP.seen ? stake * 2 : stake; // dekhne wala double deta hai (asli Teen Patti)
          if (chipsMap[uid] < amt) throw bad(400, `You need ${amt} chips. Pack or Show.`);
          chipsMap[uid] -= amt;
          tx.set(chipsRef(uid), { chips: chipsMap[uid], day: istDay() }, { merge: true });
          meP.bet = (meP.bet || 0) + amt;
          g2.pot = (g2.pot || 0) + amt;
          g2.stake = stake;
          g2.log = action === "raise"
            ? `${meP.name} raised to ${amt}`
            : `${meP.name} ${meP.seen ? "chaal" : "blind"} ${amt}`;
        } else if (action === "show") {
          if (active(g2).length !== 2) throw bad(400, "Show is allowed when only 2 players are left");
          const stake = Number(g2.stake || STAKE);
          const amt = meP.seen ? stake * 2 : stake;
          if (chipsMap[uid] >= amt) {
            chipsMap[uid] -= amt;
            tx.set(chipsRef(uid), { chips: chipsMap[uid], day: istDay() }, { merge: true });
            meP.bet = (meP.bet || 0) + amt;
            g2.pot = (g2.pot || 0) + amt;
          }
          const fin = finishWrites(tx, g2, hands, chipsMap, "show");
          tx.set(gameRef(roomId), { ...g2, ...fin, updatedAt: FV.serverTimestamp() });
          return;
        } else if (action === "sideshow") {
          // 3 bache hon, maine patte dekhe hon, aur mujhse pehle wale ne bhi -> dono ke patte milao,
          // haarne wala pack (barabar ho to maangne wala haarta hai - asli niyam)
          if (active(g2).length < 3) throw bad(400, "Side show is for 3 players. Use Show.");
          if (!meP.seen) throw bad(400, "See your cards first");
          const ps2 = g2.players;
          const i = ps2.findIndex((p) => p.uid === uid);
          let prev = null;
          for (let k = 1; k < ps2.length; k++) {
            const p = ps2[(i - k + ps2.length) % ps2.length];
            if (!p.packed) { prev = p; break; }
          }
          if (!prev || !prev.seen) throw bad(400, "Side show needs the previous player to have seen cards");
          const stake = Number(g2.stake || STAKE);
          const amt = stake * 2;
          if (chipsMap[uid] < amt) throw bad(400, `You need ${amt} chips`);
          chipsMap[uid] -= amt;
          tx.set(chipsRef(uid), { chips: chipsMap[uid], day: istDay() }, { merge: true });
          meP.bet = (meP.bet || 0) + amt;
          g2.pot = (g2.pot || 0) + amt;
          const mine = hands[uid] ? scoreHand(hands[uid]).s : 0;
          const theirs = hands[prev.uid] ? scoreHand(hands[prev.uid]).s : 0;
          const loser = mine > theirs ? prev : meP;
          loser.packed = true;
          g2.lastSideShow = { a: uid, b: prev.uid, loser: loser.uid, at: Date.now() };
          g2.log = `Side show: ${loser.uid === uid ? meP.name : prev.name} lost to ${loser.uid === uid ? prev.name : meP.name}`;
        } else {
          throw bad(400, "Unknown action");
        }
      }

      g2.actions = (g2.actions || 0) + 1;
      if (active(g2).length <= 1 || g2.pot >= POT_LIMIT) {
        const fin = finishWrites(tx, g2, hands, chipsMap, g2.pot >= POT_LIMIT ? "pot_limit" : "last");
        tx.set(gameRef(roomId), { ...g2, ...fin, updatedAt: FV.serverTimestamp() });
        return;
      }
      g2.turn = nextTurn(g2, g.turn);
      g2.turnEndsAt = now + TURN_MS;
      tx.set(gameRef(roomId), { ...g2, updatedAt: FV.serverTimestamp() });
    });
  }

  const ACTIONS = new Set(["see", "blind", "chaal", "raise", "pack", "show", "sideshow"]);
  app.post("/tp/action", generalLimiter, verifyUser, async (req, res) => {
    try {
      const roomId = String((req.body && req.body.roomId) || "");
      const action = String((req.body && req.body.action) || "");
      if (!okId(roomId)) throw bad(400, "Invalid room");
      if (!ACTIONS.has(action)) throw bad(400, "Unknown action");
      await act(roomId, req.user.uid, action);
      return res.json({ success: true });
    } catch (e) {
      return sendErr(res, e, "TP ACTION ERROR:");
    }
  });

  app.post("/tp/tick", generalLimiter, verifyUser, async (req, res) => {
    try {
      const roomId = String((req.body && req.body.roomId) || "");
      if (!okId(roomId)) throw bad(400, "Invalid room");
      await act(roomId, req.user.uid, "tick").catch((e) => { if (e && e.code === 400) return; throw e; });
      return res.json({ success: true });
    } catch (e) {
      return sendErr(res, e, "TP TICK ERROR:");
    }
  });

  app.post("/tp/my-cards", generalLimiter, verifyUser, async (req, res) => {
    try {
      const roomId = String((req.body && req.body.roomId) || "");
      if (!okId(roomId)) throw bad(400, "Invalid room");
      const s = await handRef(roomId, req.user.uid).get();
      if (!s.exists) return res.json({ success: true, cards: null });
      const sc = scoreHand(s.data().cards);
      return res.json({ success: true, cards: s.data().cards, round: s.data().round, hand: sc.name });
    } catch (e) {
      return sendErr(res, e, "TP MY CARDS ERROR:");
    }
  });
};

module.exports.scoreHand = scoreHand;
