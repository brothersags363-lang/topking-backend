// =====================================================
// WHATSAPP OTP LOGIN (Firebase SMS ki jagah - ~₹0.12 / OTP)
//
// server.js me:  require("./waOtp")({ app, db, admin, deviceHash, isDeviceBanned });
//
//  POST /auth/wa-otp/send    { phone, deviceId }        -> WhatsApp pe 6 digit OTP
//  POST /auth/wa-otp/verify  { phone, code, deviceId }  -> { token }  (app: signInWithCustomToken)
//
// Render -> Environment me ye daalo (Meta WhatsApp Cloud API):
//   WA_TOKEN      = Meta System User ka permanent access token
//   WA_PHONE_ID   = WhatsApp "Phone number ID" (Meta -> WhatsApp -> API Setup)
//   WA_TEMPLATE   = approved Authentication template ka naam   (default: topking_otp)
//   WA_LANG       = template ki language code                   (default: en)
//
// Purane phone wale users: usi Firebase account (same +91 number) me login hote hain - data nahi khota.
//
// Bot / kharcha bachav:
//   - sirf +91 ke 10 digit number
//   - ek number par din me 3 OTP, ek phone (device) par din me 3, ek IP se ghante me 20
//   - resend 60 sec baad hi
//   - OTP 5 min valid, 5 galat try ke baad naya OTP mangna padega
//
// Firestore (sirf server likhta/padhta hai - rules me client ke liye BAND rakho):
//   waOtp/{phone10}                   { h, exp, tries, lastAt, day, count }
//   waOtpDevice/{deviceHash}_{day}    { count }
// =====================================================
const crypto = require("crypto");

const PER_PHONE_DAY = 3;
const PER_DEVICE_DAY = 3;
const PER_IP_HOUR = 20;
const RESEND_MS = 60 * 1000;
const VALID_MS = 5 * 60 * 1000;
const MAX_TRIES = 5;
const IST_MS = 330 * 60 * 1000;
const GRAPH = "https://graph.facebook.com/v21.0";

const istDay = (now = Date.now()) => new Date(now + IST_MS).toISOString().slice(0, 10);
const cleanPhone = (p) => String(p || "").replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
const validPhone = (p) => /^[6-9]\d{9}$/.test(p);
const SECRET = process.env.WA_OTP_SECRET || process.env.WA_TOKEN || "topking-wa-otp";
const hashOf = (phone, code) => crypto.createHmac("sha256", SECRET).update(phone + ":" + code).digest("hex");

function makeLimiter() {
  const m = new Map();
  return {
    hit(key, max, windowMs) {
      const now = Date.now();
      let e = m.get(key);
      if (!e || e.reset < now) e = { n: 0, reset: now + windowMs };
      e.n += 1;
      m.set(key, e);
      if (m.size > 100000) m.clear();
      return e.n <= max;
    },
  };
}

async function sendWhatsApp(phone10, code) {
  const token = process.env.WA_TOKEN;
  const phoneId = process.env.WA_PHONE_ID;
  if (!token || !phoneId || typeof fetch !== "function") {
    const e = new Error("WhatsApp OTP is not set up yet.");
    e.code = "WA_OFF";
    throw e;
  }
  const body = {
    messaging_product: "whatsapp",
    to: "91" + phone10,
    type: "template",
    template: {
      name: process.env.WA_TEMPLATE || "topking_otp",
      language: { code: process.env.WA_LANG || "en" },
      components: [
        { type: "body", parameters: [{ type: "text", text: code }] },
        // Authentication template ka "Copy code" button
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
      ],
    },
  };
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  const t = ctrl ? setTimeout(() => ctrl.abort(), 15000) : null;
  try {
    const r = await fetch(`${GRAPH}/${phoneId}/messages`, {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl ? ctrl.signal : undefined,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = (data && data.error && (data.error.error_user_msg || data.error.message)) || "WhatsApp send failed";
      const e = new Error(msg);
      e.code = "WA_FAIL";
      e.metaCode = data && data.error && data.error.code;
      throw e;
    }
    return data;
  } finally {
    if (t) clearTimeout(t);
  }
}

module.exports = function waOtp({ app, db, admin, deviceHash, isDeviceBanned }) {
  const lim = makeLimiter();
  const ipOf = (req) => String(req.headers["x-forwarded-for"] || req.ip || "ip").split(",")[0].trim();
  const bad = (res, status, error, extra = {}) => res.status(status).json({ success: false, error, ...extra });

  // ---------------- SEND ----------------
  app.post("/auth/wa-otp/send", async (req, res) => {
    try {
      const phone = cleanPhone(req.body && req.body.phone);
      if (!validPhone(phone)) return bad(res, 400, "Enter a valid 10-digit mobile number.", { code: "BAD_PHONE" });
      const dh = deviceHash((req.body && req.body.deviceId) || req.headers["x-device-id"]);
      if (!dh) return bad(res, 400, "Device not supported. Please update the app.", { code: "NO_DEVICE" });
      if (!process.env.WA_TOKEN || !process.env.WA_PHONE_ID) {
        return bad(res, 503, "Phone login is not available right now. Please use Google.", { code: "WA_OFF" });
      }
      if (!lim.hit("waip:" + ipOf(req), PER_IP_HOUR, 60 * 60 * 1000)) {
        return bad(res, 429, "Too many OTP requests. Please try again later.", { code: "OTP_LIMIT", left: 0 });
      }
      if (await isDeviceBanned(dh)) return bad(res, 403, "This device has been banned.", { code: "DEVICE_BANNED" });

      const day = istDay();
      const now = Date.now();
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
      const pRef = db.collection("waOtp").doc(phone);
      const dRef = db.collection("waOtpDevice").doc(`${dh}_${day}`);

      const r = await db.runTransaction(async (tx) => {
        const [p, d] = await Promise.all([tx.get(pRef), tx.get(dRef)]);
        const pd = p.exists ? p.data() : {};
        const phoneCount = pd.day === day ? Number(pd.count || 0) : 0;
        const devCount = d.exists ? Number(d.get("count") || 0) : 0;
        if (pd.lastAt && now - Number(pd.lastAt) < RESEND_MS) {
          return { ok: false, why: "WAIT", wait: Math.ceil((RESEND_MS - (now - Number(pd.lastAt))) / 1000) };
        }
        if (phoneCount >= PER_PHONE_DAY) return { ok: false, why: "PHONE" };
        if (devCount >= PER_DEVICE_DAY) return { ok: false, why: "DEVICE" };
        tx.set(pRef, { h: hashOf(phone, code), exp: now + VALID_MS, tries: 0, lastAt: now, day, count: phoneCount + 1 });
        tx.set(dRef, { count: devCount + 1, day }, { merge: true });
        return { ok: true, left: Math.max(0, Math.min(PER_PHONE_DAY - phoneCount - 1, PER_DEVICE_DAY - devCount - 1)) };
      });

      if (!r.ok) {
        if (r.why === "WAIT") return bad(res, 429, `Please wait ${r.wait}s before asking for a new OTP.`, { code: "OTP_WAIT", wait: r.wait });
        return bad(res, 429, "OTP limit reached for today. Try again tomorrow or log in with Google.", { code: "OTP_LIMIT", left: 0 });
      }

      try {
        await sendWhatsApp(phone, code);
      } catch (e) {
        console.error("WA OTP SEND ERROR:", e && e.message, e && e.metaCode);
        // bheja hi nahi gaya -> resend turant ho sake
        pRef.update({ lastAt: 0, exp: 0 }).catch(() => {});
        // 131026 = is number par WhatsApp nahi hai / message deliver nahi ho sakta
        const noWa = e && (e.metaCode === 131026 || e.metaCode === 131030);
        return bad(
          res,
          502,
          noWa
            ? "This number is not on WhatsApp. Please use a WhatsApp number or log in with Google."
            : "Could not send OTP on WhatsApp. Please try again.",
          { code: noWa ? "NO_WHATSAPP" : "WA_FAIL" }
        );
      }
      return res.json({ success: true, left: r.left, resendIn: RESEND_MS / 1000 });
    } catch (e) {
      console.error("WA OTP SEND FATAL:", e);
      return bad(res, 500, "Server error. Please try again.");
    }
  });

  // ---------------- VERIFY ----------------
  app.post("/auth/wa-otp/verify", async (req, res) => {
    try {
      const phone = cleanPhone(req.body && req.body.phone);
      const code = String((req.body && req.body.code) || "").replace(/\D/g, "");
      if (!validPhone(phone) || code.length !== 6) return bad(res, 400, "Enter the 6-digit OTP.", { code: "BAD_CODE" });
      if (!lim.hit("wavip:" + ipOf(req), 60, 15 * 60 * 1000)) {
        return bad(res, 429, "Too many attempts. Please try again later.");
      }

      const pRef = db.collection("waOtp").doc(phone);
      const now = Date.now();
      const r = await db.runTransaction(async (tx) => {
        const p = await tx.get(pRef);
        if (!p.exists) return { ok: false, why: "NONE" };
        const d = p.data() || {};
        if (!d.h || !d.exp || now > Number(d.exp)) return { ok: false, why: "EXPIRED" };
        if (Number(d.tries || 0) >= MAX_TRIES) return { ok: false, why: "TRIES" };
        const want = Buffer.from(String(d.h), "hex");
        const got = Buffer.from(hashOf(phone, code), "hex");
        const match = want.length === got.length && crypto.timingSafeEqual(want, got);
        if (!match) {
          tx.update(pRef, { tries: Number(d.tries || 0) + 1 });
          return { ok: false, why: "WRONG", left: MAX_TRIES - Number(d.tries || 0) - 1 };
        }
        tx.update(pRef, { h: admin.firestore.FieldValue.delete(), exp: 0, tries: 0 }); // ek OTP ek hi baar
        return { ok: true };
      });

      if (!r.ok) {
        if (r.why === "WRONG") return bad(res, 401, r.left > 0 ? `Wrong OTP. ${r.left} tries left.` : "Wrong OTP. Please request a new one.", { code: "WRONG_OTP" });
        if (r.why === "TRIES") return bad(res, 429, "Too many wrong tries. Please request a new OTP.", { code: "WRONG_OTP" });
        return bad(res, 401, "OTP expired. Please request a new one.", { code: "EXPIRED" });
      }

      // Same +91 number wala purana account (pehle Firebase phone login se bana) -> wahi account
      const e164 = "+91" + phone;
      let user;
      try {
        user = await admin.auth().getUserByPhoneNumber(e164);
      } catch (e) {
        if (e && e.code === "auth/user-not-found") user = await admin.auth().createUser({ phoneNumber: e164 });
        else throw e;
      }
      if (user.disabled) return bad(res, 403, "Your account has been banned by admin.", { code: "BANNED" });

      const token = await admin.auth().createCustomToken(user.uid, { via: "whatsapp" });
      return res.json({ success: true, token });
    } catch (e) {
      console.error("WA OTP VERIFY ERROR:", e);
      return bad(res, 500, "Server error. Please try again.");
    }
  });

  console.log(`WHATSAPP OTP: ${process.env.WA_TOKEN && process.env.WA_PHONE_ID ? "ON" : "OFF (WA_TOKEN / WA_PHONE_ID set nahi)"}`);
};
