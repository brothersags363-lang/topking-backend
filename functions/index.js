'use strict';

const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onDocumentCreated, onDocumentWritten } = require('firebase-functions/v2/firestore');
const { findProfanity } = require('./profanity');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { randomInt, createHash } = require('node:crypto');

initializeApp();

// PUSH NOTIFICATIONS (live start, share, like, comment, reply, follow) - notifications.js ke sab triggers yahan se deploy hote hain
Object.assign(exports, require('./notifications'));
// AUTO TICK (monthly, Tiki jaisa): is mahine 5 videos x 300 -> White, alag 5 x 3000 -> Grey V, locked video delete -> tick hatega
// Naam badla (Updated -> Written trigger): deploy par purana 'autoCreatorTick' delete karne ko bolega -> 'y' dabao
exports.creatorTickWatch = require('./creatorTicks').autoCreatorTick;
// GALI + GALAT PHOTO/VIDEO FILTER: profile (name/username/bio/DP) aur video post (caption/thumbnail)
Object.assign(exports, require('./contentModeration'));
// GUEST FEED: users/{uid} ki sirf safe copy -> publicProfiles/{uid} (bina login wale padh sakein)
exports.syncPublicProfile = require('./publicProfiles').syncPublicProfile;

const db = getFirestore();
const REGION = 'us-central1'; // user India me hai -> 'asia-south1' (Mumbai) se kam latency milegi; client me bhi same region set karna
const MAX_BET = 10000;
const ROUND_SECONDS = { greedy: 25, teenPatti: 34 }; // teenPatti = BET 26 + DEAL 2 + RESULT 6 (client TeenPattiGame.js se SAME)
const ROUND_PREFIX = { greedy: 'greedy', teenPatti: 'teen' };
const BET_MS = { greedy: 15000, teenPatti: 26000 }; // client ke BET_MS se SAME. Isse pehle result kisi ko nahi milta
const EARLY_GRACE_MS = 400; // client clock ki chhoti galti ke liye
const ROUND_TOLERANCE = 1; // client clock thoda aage/peeche ho ya network slow ho to bhi round accept ho
const PAYOUT_MULT = 2.9;
// Wheel (ring order, upar se clockwise). Client GreedyGame.js ke ITEMS se BILKUL SAME mult: [10,15,25,45,5,5,5,5]
// 0-3 = meat (Pizza group), 4-7 = veg (Salad group).
// ODDS: har khane ki probability = (1/mult) / sum(1/mult)  => har khane ka RTP ~97.2% (house edge ~2.8%),
// chahe user kisi bhi khane par bet lagaye. Bada mult (45x) apne aap bahut kam aata hai (~2.2% = lagbhag 46 round me 1 baar).
// Weights bet dekhkar kabhi nahi badalte. Winner crypto-secure randomInt se aata hai => andaza lagana possible nahi.
const ITEMS = [
  { mult: 10, weight: 0.09719, type: 'meat' },
  { mult: 15, weight: 0.06479, type: 'meat' },
  { mult: 25, weight: 0.03888, type: 'meat' },
  { mult: 45, weight: 0.02160, type: 'meat' },
  { mult: 5, weight: 0.19438, type: 'veg' },
  { mult: 5, weight: 0.19438, type: 'veg' },
  { mult: 5, weight: 0.19438, type: 'veg' },
  { mult: 5, weight: 0.19438, type: 'veg' },
];
// Group bets (client SALAD_MULT / PIZZA_MULT se SAME). Salad = veg jeete (77.7% chance) => 1.2x par RTP ~93%.
// Pehle 1.5x tha jo company ko loss karata (0.777*1.5 = 116%). Pizza = meat jeete (22.2%) => 2.3x par RTP ~51%.
const SALAD_MULT = 1.2;
const PIZZA_MULT = 2.3;
const SUITS = ['♠', '♥', '♣', '♦'];
const HAND_NAME = { 6: 'Trail', 5: 'Pure Seq', 4: 'Sequence', 3: 'Color', 2: 'Pair', 1: 'High Card' };

function validateBets(game, raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new HttpsError('invalid-argument', 'Invalid bets.');
  // Greedy: sirf wahi khane jinka mult > 0 (khali khane par bet nahi lagti) + salad(=Mix) / pizza(=Red) groups
  const allowed = game === 'greedy'
    ? new Set([...ITEMS.map((it, i) => (it.mult > 0 ? String(i) : null)).filter(Boolean), 'salad', 'pizza'])
    : new Set(['A','B','C']);
  const bets = {};
  let total = 0;
  for (const [key, value] of Object.entries(raw)) {
    if (!allowed.has(key) || !Number.isSafeInteger(value) || value < 0) throw new HttpsError('invalid-argument', 'Invalid bet value.');
    if (value > 0) bets[key] = value;
    total += value;
  }
  if (!Number.isSafeInteger(total) || total > MAX_BET) throw new HttpsError('failed-precondition', `Maximum bet per round is ${MAX_BET} Stars.`);
  return { bets, total };
}

function greedyResult(bets) {
  const r = randomInt(0, 100000000) / 100000000;
  let sum = 0, winner = ITEMS.length - 1;
  for (let i = 0; i < ITEMS.length; i++) { sum += ITEMS[i].weight; if (r < sum) { winner = i; break; } }
  const item = ITEMS[winner];
  let payout = (bets[String(winner)] || 0) * item.mult;
  if (item.type === 'veg') payout += (bets.salad || 0) * SALAD_MULT;
  else payout += (bets.pizza || 0) * PIZZA_MULT;
  return { winner, payout: Math.floor(payout), round: null };
}

function payoutFor(game, bets, winner) {
  if (game === 'teenPatti') return Math.round((bets[winner] || 0) * PAYOUT_MULT);
  const item = ITEMS[winner];
  let payout = (bets[String(winner)] || 0) * item.mult;
  if (item.type === 'veg') payout += (bets.salad || 0) * SALAD_MULT;
  else payout += (bets.pizza || 0) * PIZZA_MULT;
  return Math.floor(payout);
}

function shuffledDeck() {
  const deck = [];
  for (let suit = 0; suit < 4; suit++) for (let rank = 2; rank <= 14; rank++) deck.push({ r: rank, s: suit });
  for (let i = deck.length - 1; i > 0; i--) { const j = randomInt(i + 1); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  return deck;
}
function evalHand(cards) {
  const rs = cards.map(c => c.r).sort((a,b) => b-a);
  const trail = rs[0] === rs[1] && rs[1] === rs[2];
  const color = cards[0].s === cards[1].s && cards[1].s === cards[2].s;
  let seqHigh = 0;
  if (rs[0] === 14 && rs[1] === 3 && rs[2] === 2) seqHigh = 15;
  else if (rs[0]-1 === rs[1] && rs[1]-1 === rs[2]) seqHigh = rs[0];
  let cat = 1, tie = rs[0]*10000 + rs[1]*100 + rs[2];
  if (trail) { cat = 6; tie = rs[0]; }
  else if (seqHigh && color) { cat = 5; tie = seqHigh; }
  else if (seqHigh) { cat = 4; tie = seqHigh; }
  else if (color) cat = 3;
  else if (rs[0] === rs[1] || rs[1] === rs[2]) {
    cat = 2; const pair = rs[0] === rs[1] ? rs[0] : rs[1]; const kick = rs[0] === rs[1] ? rs[2] : rs[0]; tie = pair*100 + kick;
  }
  return { score: cat*1000000 + tie, name: HAND_NAME[cat] };
}
function teenPattiResult(bets) {
  let hands, ev, winner;
  for (let tries = 0; tries < 100; tries++) {
    const deck = shuffledDeck();
    hands = { A: deck.slice(0,3), B: deck.slice(3,6), C: deck.slice(6,9) };
    ev = { A: evalHand(hands.A), B: evalHand(hands.B), C: evalHand(hands.C) };
    const sorted = ['A','B','C'].sort((a,b) => ev[b].score - ev[a].score);
    if (ev[sorted[0]].score !== ev[sorted[1]].score) { winner = sorted[0]; break; }
  }
  if (!winner) throw new HttpsError('internal', 'Could not deal a valid round. Try again.');
  const payout = Math.round((bets[winner] || 0) * PAYOUT_MULT);
  // Return cards only after the betting window has closed.
  return { winner, payout, round: { hands, ev, winner } };
}


function generateRound(game) {
  if (game === 'greedy') {
    const g = greedyResult({});
    return { winner: g.winner, round: null };
  }
  const t = teenPattiResult({});
  return { winner: t.winner, round: t.round };
}

// Shared room-round ko transaction ke BAHAR create karte hain.
// Pehle sab players ek hi document par transaction karte the -> lock contention + retries = lag.
async function getOrCreateRound(ref, game, roomId, roundId) {
  let snap = await ref.get();
  if (snap.exists) return snap.data();
  const made = generateRound(game);
  try {
    await ref.create({ game, roomId, roundId, winner: made.winner, round: made.round, createdAt: FieldValue.serverTimestamp() });
    return made;
  } catch (e) {
    // kisi aur player ne pehle bana diya (gRPC ALREADY_EXISTS = 6)
    if (e && (e.code === 6 || e.code === 'already-exists')) {
      snap = await ref.get();
      if (snap.exists) return snap.data();
    }
    throw e;
  }
}

// GAME SWITCH (server se game band/chalu): Firestore me doc  config/games  { greedy: true/false, teenPatti: true/false }
// true = game chalu. false / field na ho / doc na ho = game BAND (button chhupta hai, bet settle nahi hoti).
// 60 sec cache -> har call par Firestore read nahi.
let gameSwitchCache = { at: 0, val: { greedy: false, teenPatti: false } }; // DEFAULT: BAND
async function getGameSwitch() {
  if (Date.now() - gameSwitchCache.at < 60 * 1000) return gameSwitchCache.val;
  try {
    const snap = await db.doc('config/games').get();
    const d = snap.exists ? snap.data() || {} : {};
    gameSwitchCache = { at: Date.now(), val: { greedy: d.greedy === true, teenPatti: d.teenPatti === true } };
  } catch (_) {
    gameSwitchCache.at = Date.now(); // read fail -> purana value, 1 min baad dobara
  }
  return gameSwitchCache.val;
}

exports.getServerTime = onCall({ region: REGION, maxInstances: 20 }, async () => ({ now: Date.now(), games: await getGameSwitch() }));

exports.settleLiveGame = onCall({ region: REGION, enforceAppCheck: false, maxInstances: 20, timeoutSeconds: 30 }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Please sign in before playing.');
  const uid = request.auth.uid;
  const { game, roundId, roomId } = request.data || {};
  if (!['greedy', 'teenPatti'].includes(game)) throw new HttpsError('invalid-argument', 'Unknown game.');
  if ((await getGameSwitch())[game] === false) throw new HttpsError('failed-precondition', 'This game is turned off right now.');
  if (typeof roundId !== 'string' || !/^[A-Za-z0-9_-]{8,160}$/.test(roundId)) throw new HttpsError('invalid-argument', 'Invalid round ID.');

  // Round ID = "<prefix>-<bucket>". Sirf current bucket +-1 accept (slow network / chhota clock difference).
  const prefix = ROUND_PREFIX[game];
  const m = new RegExp(`^${prefix}-(\\d{1,12})$`).exec(roundId);
  if (!m) throw new HttpsError('invalid-argument', 'Invalid round ID.');
  const cycleMs = ROUND_SECONDS[game] * 1000;
  const now = Date.now();
  const currentBucket = Math.floor(now / cycleMs);
  const bucket = Number(m[1]);
  // Sirf current ya pichla round. Aane wale (future) round ka result kabhi nahi milta -> koi pehle se jaan nahi sakta.
  if (bucket > currentBucket || currentBucket - bucket > ROUND_TOLERANCE) {
    throw new HttpsError('failed-precondition', 'This round has expired. Wait for the current round to finish.');
  }
  // Bet band hone se pehle result generate/return NAHI hota (modified app se pehle se jhaank nahi sakte).
  if (now < bucket * cycleMs + BET_MS[game] - EARLY_GRACE_MS) {
    throw new HttpsError('aborted', 'Betting is still open. Retry shortly.');
  }

  if (typeof roomId !== 'string' || !roomId.trim() || roomId.length > 256) throw new HttpsError('invalid-argument', 'Live room ID is required.');
  const { bets, total } = validateBets(game, request.data.bets);

  const roomRoundKey = createHash('sha256').update(`${game}|${roomId}|${roundId}`).digest('hex');
  const shared = await getOrCreateRound(db.doc(`gameRounds/${roomRoundKey}`), game, roomId, roundId);

  const settlementKey = createHash('sha256').update(`${uid}|${game}|${roomId}|${roundId}`).digest('hex');
  const settlementRef = db.doc(`gameSettlements/${settlementKey}`);

  // Bet nahi lagayi -> wallet touch nahi hota. Lekin "0 bet" bhi LOCK hoti hai: result dekhne ke baad
  // wahi account dobara bet lagakar jeet nahi sakta (pehle call = final bets).
  if (total === 0) {
    const prior0 = await settlementRef.get();
    if (prior0.exists) {
      const saved = prior0.data();
      return { winner: saved.winner, payout: saved.payout, round: saved.round || null, balance: saved.balanceAfter ?? null, stake: saved.stake, replayed: true, serverNow: Date.now() };
    }
    try {
      await settlementRef.create({ game, uid, roomId, roundId, bets: {}, stake: 0, winner: shared.winner, payout: 0, round: shared.round || null, balanceAfter: null, createdAt: FieldValue.serverTimestamp() });
    } catch (e) { if (!(e && (e.code === 6 || e.code === 'already-exists'))) throw e; }
    return { winner: shared.winner, payout: 0, round: shared.round || null, balance: null, replayed: false, serverNow: Date.now() };
  }

  const walletRef = db.doc(`wallets/${uid}`);

  return db.runTransaction(async (tx) => {
    const [prior, walletSnap] = await Promise.all([tx.get(settlementRef), tx.get(walletRef)]);
    if (prior.exists) {
      const saved = prior.data();
      return { winner: saved.winner, payout: saved.payout, round: saved.round || null, balance: saved.balanceAfter, stake: saved.stake, replayed: true, serverNow: Date.now() };
    }
    if (!walletSnap.exists) throw new HttpsError('failed-precondition', 'Wallet not found.');
    const balance = walletSnap.get('stars');
    if (!Number.isSafeInteger(balance) || balance < 0) throw new HttpsError('failed-precondition', 'Wallet balance is invalid.');
    if (balance < total) throw new HttpsError('failed-precondition', 'Not enough Stars for this bet.');
    const payout = payoutFor(game, bets, shared.winner);
    const balanceAfter = balance - total + payout;
    tx.update(walletRef, { stars: balanceAfter });
    tx.create(settlementRef, {
      game, uid, roomId, roundId, bets, stake: total,
      winner: shared.winner, payout, round: shared.round || null,
      balanceAfter, createdAt: FieldValue.serverTimestamp(),
    });
    return { winner: shared.winner, payout, round: shared.round || null, balance: balanceAfter, stake: total, replayed: false, serverNow: Date.now() };
  });
});

// =====================================================================
// GALI FILTER - SERVER BACKSTOP
// App ke andar gali wala message pehle hi ruk jata hai (utils/profanity.js).
// Ye functions un cases ke liye hain jahan koi modified/purani app se seedha Firestore me
// gali likh de: aisa message/comment bante hi DELETE ho jata hai.
//
// NOTE: REGION wahi rakho jo aapke Firestore database ki location hai (Firestore trigger ke
// liye zaroori). India (Mumbai) DB ho to REGION = 'asia-south1'.
// Deploy:  firebase deploy --only functions
// =====================================================================
const MOD_OPTS = { region: REGION, maxInstances: 20 };

async function removeIfProfane(event, field, { decrementVideoId } = {}) {
  const snap = event.data;
  if (!snap) return;
  const d = snap.data() || {};
  const text = d[field] || d.text || d.message || '';
  if (typeof text !== 'string' || !text) return;
  const hit = findProfanity(text);
  if (!hit.found) return;
  try {
    await snap.ref.delete();
    if (decrementVideoId) {
      await db.collection('all_videos').doc(decrementVideoId)
        .update({ commentsCount: FieldValue.increment(-1) }).catch(() => {});
    }
    if (d.senderId || d.userId) {
      const uid = d.senderId || d.userId;
      await db.collection('users').doc(uid)
        .set({ profanityStrikes: FieldValue.increment(1), lastProfanityAt: Date.now() }, { merge: true })
        .catch(() => {});
    }
    console.log('PROFANITY REMOVED:', snap.ref.path);
  } catch (e) {
    console.error('PROFANITY REMOVE FAILED:', snap.ref.path, e.message);
  }
}

// Live room chat
exports.moderateLiveChat = onDocumentCreated(
  { ...MOD_OPTS, document: 'rooms/{roomId}/chats/{msgId}' },
  (event) => removeIfProfane(event, 'message')
);

// Video comments
exports.moderateComment = onDocumentCreated(
  { ...MOD_OPTS, document: 'all_videos/{videoId}/comments/{commentId}' },
  (event) => removeIfProfane(event, 'text', { decrementVideoId: event.params.videoId })
);

// Comment replies
exports.moderateReply = onDocumentCreated(
  { ...MOD_OPTS, document: 'all_videos/{videoId}/comments/{commentId}/replies/{replyId}' },
  (event) => removeIfProfane(event, 'text', { decrementVideoId: event.params.videoId })
);

// Private chat (DM)
exports.moderatePrivateChat = onDocumentCreated(
  { ...MOD_OPTS, document: 'chats/{chatId}/messages/{msgId}' },
  (event) => removeIfProfane(event, 'text')
);

// =====================================================================
// LEVEL = KHARCH SE (wallets/{uid}.totalSpent)
//  - Stars add / recharge / admin ne diye  -> level NAHI badhta
//  - Stars kharch (gift, StarUp, etc.) hone par totalSpent badhta hai -> level badhta hai
//  - Admin ne manualLevel diya ho to level uske neeche nahi girta
// Client wallets.level likh nahi sakta (rules), sirf ye function likhta hai.
// =====================================================================
const LEVEL_STEPS = [10, 60, 100, 160, 200, 280, 360, 540, 670, 870, 1000, 1150, 1300, 1600, 1900, 2400, 2800, 3500, 4000, 8050, 12100, 19000, 25200, 29000, 31150, 42300, 54000, 67000, 79000, 83000, 92000, 100000, 123000, 131000, 157000, 188000, 199000, 220000, 239100, 250000, 285000, 325000, 349000, 380000, 410000, 470000, 499000, 575000, 640000, 799000]; // WALLET TABLE (app/wallet.tsx getLevel) se same. Pehle Lv50 = 499000 tha, ab 799000 // LEVEL_STEPS[i] = Level (i+1) ke liye kitna kharch chahiye

function levelFromSpent(spent) {
  const n = Number(spent) || 0;
  let lv = 0;
  for (let i = 0; i < LEVEL_STEPS.length; i++) {
    if (n >= LEVEL_STEPS[i]) lv = i + 1; else break;
  }
  return lv;
}

exports.syncWalletLevel = onDocumentWritten(
  { region: REGION, document: 'wallets/{uid}', maxInstances: 20 },
  async (event) => {
    const after = event.data && event.data.after;
    if (!after || !after.exists) return;
    const d = after.data() || {};
    const manual = Math.min(50, Math.max(0, Math.floor(Number(d.manualLevel) || 0)));
    let target = Math.max(levelFromSpent(d.totalSpent), manual);
    // LEVEL KABHI NA GIRE: naya (mehenga) table aane par purane users ka jo level zyada tha wahi rahe.
    // Ghatana ho to admin /admin/recalc-levels (force) chalaye.
    if (!d.manualLevel && (Number(d.level) || 0) > target) target = Number(d.level) || 0;
    if ((Number(d.level) || 0) === target) return; // koi change nahi -> dobara write nahi (loop nahi)
    await after.ref.update({ level: target });
  }
);
