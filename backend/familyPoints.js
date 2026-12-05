// =====================================================
// FAMILY POINTS (Tiki jaisa)
// SIRF FAMILY ROOM (family live) me: room me KOI BHI gift bheje -> us family ke points (poora gift).
// Member ka yogdaan (contribution): family member ne jo bheja / paaya. Normal live / video / wallet se kuch nahi.
// adds entry: { familyId, amount, total:true }  -> family ke points
//             { familyId, uid, amount }         -> sirf us member ka yogdaan (asli member ho tab)
//   families/{id}.mPoints + mKey ("m202612")   -> is mahine (Monthly ranking, har mahine 1 tarikh 0)
//   families/{id}.wPoints + wKey ("w20261130")  -> is hafte  (Weekly ranking, har Monday 0, India time)
//   families/{id}.points                        -> is mahine ka hi (purani screens ke liye, = mPoints)
//   families/{id}.totalPoints                   -> shuru se ab tak (family level ke liye)
//   families/{id}/members/{uid}.mPts.{mKey} / wPts.{wKey} -> member ka yogdaan (contribution)
// Gift transaction ke andar: reads pehle (readFamilies), writes baad me (writeFamilies).
// =====================================================
const IST = 5.5 * 60 * 60 * 1000;

function monthKey(ts = Date.now()) {
  const d = new Date(ts + IST);
  return `m${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
// hafta Monday se (India time). key = us Monday ki date
function weekKey(ts = Date.now()) {
  const d = new Date(ts + IST);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  const mon = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
  return `w${mon.getUTCFullYear()}${String(mon.getUTCMonth() + 1).padStart(2, "0")}${String(mon.getUTCDate()).padStart(2, "0")}`;
}

// adds: [{ familyId, uid, amount }]  (ek gift me sender + receivers)
// Member doc bhi padhte hain: users.familyId purana ho (member hata diya gaya) to us family ko kuch nahi
async function readFamilies(tx, db, adds) {
  const all = (adds || []).filter((a) => a && typeof a.familyId === "string" && a.familyId);
  const list = all.filter((a) => a.uid && !a.total);
  const ids = [...new Set(all.map((a) => a.familyId))];
  const memKeys = [...new Set(list.map((a) => a.familyId + "|" + a.uid))];
  const [fSnaps, mSnaps] = await Promise.all([
    Promise.all(ids.map((id) => tx.get(db.collection("families").doc(id)))),
    Promise.all(memKeys.map((k) => { const [f, u] = k.split("|"); return tx.get(db.collection("families").doc(f).collection("members").doc(u)); })),
  ]);
  const map = new Map();
  ids.forEach((id, i) => map.set(id, fSnaps[i]));
  map.members = new Set(memKeys.filter((k, i) => mSnaps[i].exists));
  return map;
}

function writeFamilies(tx, db, FieldValue, famSnaps, adds) {
  const mk = monthKey();
  const wk = weekKey();
  const perFam = new Map(); // familyId -> total
  const perMem = new Map(); // familyId|uid -> amount
  (adds || []).forEach((a) => {
    const amt = Math.floor(Number(a && a.amount) || 0);
    if (!a || !a.familyId || amt <= 0) return;
    if (a.total) { perFam.set(a.familyId, (perFam.get(a.familyId) || 0) + amt); return; } // family ke points
    if (!a.uid || !famSnaps.members || !famSnaps.members.has(a.familyId + "|" + a.uid)) return; // asli member nahi
    perMem.set(a.familyId + "|" + a.uid, (perMem.get(a.familyId + "|" + a.uid) || 0) + amt);
  });
  perFam.forEach((amt, id) => {
    const sn = famSnaps.get(id);
    if (!sn || !sn.exists) return;
    const f = sn.data() || {};
    if (f.status && f.status !== "approved") return;
    const upd = {
      totalPoints: FieldValue.increment(amt),
      ptsUpdatedAt: FieldValue.serverTimestamp(),
    };
    if (f.mKey === mk) { upd.mPoints = FieldValue.increment(amt); upd.points = FieldValue.increment(amt); }
    else { upd.mPoints = amt; upd.points = amt; upd.mKey = mk; upd.lastMPoints = f.mKey ? Number(f.mPoints) || 0 : 0; }
    if (f.wKey === wk) upd.wPoints = FieldValue.increment(amt);
    else { upd.wPoints = amt; upd.wKey = wk; }
    tx.update(sn.ref, upd);
  });
  perMem.forEach((amt, k) => {
    const [fid, uid] = k.split("|");
    const sn = famSnaps.get(fid);
    if (!sn || !sn.exists) return;
    tx.update(db.collection("families").doc(fid).collection("members").doc(uid), {
      [`mPts.${mk}`]: FieldValue.increment(amt),
      [`wPts.${wk}`]: FieldValue.increment(amt),
    });
  });
}

module.exports = { monthKey, weekKey, readFamilies, writeFamilies };
