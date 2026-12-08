// =====================================================
// AGENCY PAYOUT (UPI ya Bank) - agency banate waqt / baad me agency panel se add-edit
//
// server.js me:
//   const agencyPayout = require("./agencyPayout")({ app, db, admin, verifyUser, generalLimiter, isAdminUser });
//
// Firestore: agencyPayouts/{agencyId}  (SIRF server padhta-likhta hai. Agency doc public hai,
//            isliye bank / UPI wahan NAHI rakhte.)
//   { method: "UPI"|"BANK", holderName, mobile, upiId, bankName, accountNumber, ifsc, updatedAt, updatedBy }
//
//  POST /agency/payout/get   { agencyId } -> { agency: {...}, payout | null }
//  POST /agency/payout/save  { agencyId, payout } -> payout save / badlo
//  Kaun: agency ka owner, us agency ka BD, admin, official.
// =====================================================
const UPI_RE = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;

function bad(message) {
  return Object.assign(new Error(message), { code: 400 });
}
const txt = (v, max) => String(v == null ? "" : v).trim().slice(0, max);

// Khali (method nahi) -> null (payout optional hai). Galat -> error (400).
function cleanPayout(p) {
  if (!p || typeof p !== "object") return null;
  const method = String(p.method || "").toUpperCase();
  if (method !== "UPI" && method !== "BANK") return null;
  const holderName = txt(p.holderName, 80);
  const mobile = txt(p.mobile, 15).replace(/\D/g, "");
  if (holderName.length < 3) throw bad("Enter the account holder name");
  if (mobile && !/^[6-9]\d{9}$/.test(mobile)) throw bad("Enter a valid 10-digit mobile number");
  if (method === "UPI") {
    const upiId = txt(p.upiId, 100);
    if (!UPI_RE.test(upiId)) throw bad("Enter a valid UPI ID (example: name@ybl)");
    return { method, holderName, mobile, upiId, bankName: "", accountNumber: "", ifsc: "" };
  }
  const bankName = txt(p.bankName, 80);
  const accountNumber = txt(p.accountNumber, 30).replace(/\s/g, "");
  const ifsc = txt(p.ifsc, 20).toUpperCase();
  if (bankName.length < 2) throw bad("Enter the bank name");
  if (!/^\d{9,18}$/.test(accountNumber)) throw bad("Enter a valid account number (9 to 18 digits)");
  if (!IFSC_RE.test(ifsc)) throw bad("Enter a valid IFSC code (example: SBIN0001234)");
  return { method, holderName, mobile, upiId: "", bankName, accountNumber, ifsc };
}

module.exports = function agencyPayout({ app, db, admin, verifyUser, generalLimiter, isAdminUser }) {
  const col = db.collection("agencyPayouts");

  async function savePayout(agencyId, payout, byUid) {
    if (!payout) return;
    await col.doc(agencyId).set({
      ...payout,
      agencyId,
      updatedBy: byUid || "",
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }

  // owner / BD / admin / official ?
  async function loadAllowed(req) {
    const agencyId = txt(req.body && req.body.agencyId, 128);
    if (!agencyId || agencyId.includes("/")) throw bad("Invalid agency");
    const agSnap = await db.collection("agencies").doc(agencyId).get();
    if (!agSnap.exists) throw Object.assign(new Error("Agency not found"), { code: 404 });
    const ag = agSnap.data() || {};
    const uid = req.user.uid;
    let ok = ag.ownerUserId === uid || (ag.bdUserId && ag.bdUserId === uid);
    if (!ok) ok = await isAdminUser(req.user);
    if (!ok) {
      const u = await db.collection("users").doc(uid).get();
      ok = u.exists && u.data().isOfficial === true;
    }
    if (!ok) throw Object.assign(new Error("Not allowed"), { code: 403 });
    return { agencyId, ag };
  }

  function sendErr(res, e, label) {
    if (e && Number.isInteger(e.code) && e.code >= 400 && e.code < 500) {
      return res.status(e.code).json({ success: false, error: e.message });
    }
    console.error(label, e);
    return res.status(500).json({ success: false, error: "Server error" });
  }

  app.post("/agency/payout/get", generalLimiter, verifyUser, async (req, res) => {
    try {
      const { agencyId, ag } = await loadAllowed(req);
      const s = await col.doc(agencyId).get();
      const p = s.exists ? s.data() || {} : null;
      const ms = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : 0);
      return res.json({
        success: true,
        agency: {
          id: agencyId,
          agencyName: ag.agencyName || "",
          ownerName: ag.ownerName || "",
          ownerUsername: ag.ownerUsername || "",
          logo: ag.logo || ag.agencyLogo || "",
          bdUsername: ag.bdUsername || "",
          totalMembers: Number(ag.totalMembers || 0),
          status: ag.status || "active",
          createdAt: ms(ag.createdAt),
        },
        payout: p
          ? {
              method: p.method,
              holderName: p.holderName || "",
              mobile: p.mobile || "",
              upiId: p.upiId || "",
              bankName: p.bankName || "",
              accountNumber: p.accountNumber || "",
              ifsc: p.ifsc || "",
              updatedAt: ms(p.updatedAt),
            }
          : null,
      });
    } catch (e) {
      return sendErr(res, e, "AGENCY PAYOUT GET ERROR:");
    }
  });

  app.post("/agency/payout/save", generalLimiter, verifyUser, async (req, res) => {
    try {
      const { agencyId } = await loadAllowed(req);
      const payout = cleanPayout(req.body && req.body.payout);
      if (!payout) throw bad("Choose UPI or Bank");
      await savePayout(agencyId, payout, req.user.uid);
      console.log(`AGENCY PAYOUT SAVED: agency=${agencyId} by=${req.user.uid} method=${payout.method}`);
      return res.json({ success: true });
    } catch (e) {
      return sendErr(res, e, "AGENCY PAYOUT SAVE ERROR:");
    }
  });

  return { cleanPayout, savePayout };
};
module.exports.cleanPayout = cleanPayout;
