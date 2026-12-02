// =====================================================
// LOGIN ROUTES (bina login wale) — server.js me:
//   require("./authRoutes")({ app, db, admin, verifyUser, deviceHash, isDeviceBanned });
//
//  POST /auth/otp-allow      { deviceId, phone }  -> phone OTP bhejne ki ijazat (1 device = 2 OTP / din)
//  POST /auth/otp-status     { deviceId }         -> aaj kitne OTP bache
//  POST /auth/username-login { username, password, deviceId } -> custom token (Instagram jaisa login)
//  POST /auth/set-password   { password }  (login zaroori) -> username + password se login ke liye
//
// Firestore (sirf server likhta/padhta hai — rules me client ke liye BAND rakho):
//   otpLimits/{deviceHash}_{YYYY-MM-DD}  { count, phones[], updatedAt }
//   authSecrets/{uid}                    { hash, salt, algo, updatedAt }  <- password hash
// =====================================================
const crypto = require("crypto");

const OTP_PER_DAY = 2;
const IST_MS = 330 * 60 * 1000;
const WEB_API_KEY = process.env.FIREBASE_WEB_API_KEY || "AIzaSyAF2unbaIHhAvB0ZbYL7Vb1kFXIdoH3ifA";

const istDay = (now = Date.now()) => new Date(now + IST_MS).toISOString().slice(0, 10);
const cleanPhone = (p) => String(p || "").replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
const validPhone = (p) => /^[6-9]\d{9}$/.test(p);
const cleanUsername = (u) => String(u || "").trim().replace(/^@+/, "").toLowerCase();
const validUsername = (u) => /^[a-z0-9._]{3,24}$/.test(u);

// ---------- password hash (scrypt, Node me built-in) ----------
function scrypt(password, salt) {
  return new Promise((resolve, reject) =>
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (e, key) => (e ? reject(e) : resolve(key)))
  );
}
async function makeHash(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const key = await scrypt(password, salt);
  return { hash: key.toString("hex"), salt, algo: "scrypt-16384-8-1" };
}
async function checkHash(password, rec) {
  if (!rec || !rec.hash || !rec.salt) return false;
  const key = await scrypt(password, rec.salt);
  const want = Buffer.from(rec.hash, "hex");
  return want.length === key.length && crypto.timingSafeEqual(want, key);
}

// ---------- chhota in-memory rate limiter ----------
function makeLimiter() {
  const m = new Map();
  return {
    // true = allowed
    hit(key, max, windowMs) {
      const now = Date.now();
      let e = m.get(key);
      if (!e || e.reset < now) e = { n: 0, reset: now + windowMs };
      e.n += 1;
      m.set(key, e);
      if (m.size > 100000) m.clear();
      return e.n <= max;
    },
    peek(key) {
      const e = m.get(key);
      return e && e.reset > Date.now() ? e.n : 0;
    },
    clear(key) {
      m.delete(key);
    },
  };
}

// Purane email+password users (jinka hash abhi nahi bana): Firebase se password check
async function firebasePasswordOk(email, password) {
  if (!email || typeof fetch !== "function") return false;
  try {
    const r = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${WEB_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, returnSecureToken: false }),
      }
    );
    return r.ok;
  } catch (e) {
    return false;
  }
}

module.exports = function authRoutes({ app, db, admin, verifyUser, deviceHash, isDeviceBanned }) {
  const lim = makeLimiter();
  const ipOf = (req) => String(req.ip || req.headers["x-forwarded-for"] || "ip");
  const bad = (res, status, error, extra = {}) => res.status(status).json({ success: false, error, ...extra });

  // ======================= PHONE OTP LIMIT =======================
  const otpRef = (dh) => db.collection("otpLimits").doc(`${dh}_${istDay()}`);

  app.post("/auth/otp-status", async (req, res) => {
    try {
      const dh = deviceHash(req.body && req.body.deviceId);
      if (!dh) return res.json({ success: true, left: OTP_PER_DAY, limit: OTP_PER_DAY });
      const s = await otpRef(dh).get();
      const used = s.exists ? Number(s.get("count") || 0) : 0;
      return res.json({ success: true, left: Math.max(0, OTP_PER_DAY - used), limit: OTP_PER_DAY });
    } catch (e) {
      return res.json({ success: true, left: OTP_PER_DAY, limit: OTP_PER_DAY });
    }
  });

  app.post("/auth/otp-allow", async (req, res) => {
    try {
      const dh = deviceHash(req.body && req.body.deviceId);
      if (!dh) return bad(res, 400, "Device not supported. Please update the app.", { code: "NO_DEVICE" });
      const phone = cleanPhone(req.body && req.body.phone);
      if (!validPhone(phone)) return bad(res, 400, "Enter a valid 10-digit mobile number.", { code: "BAD_PHONE" });

      // fake device-id bana ke limit todne se bachao: ek IP se ghante me 30
      if (!lim.hit("otpip:" + ipOf(req), 30, 60 * 60 * 1000)) {
        return bad(res, 429, "Too many OTP requests. Please try again later.", { code: "OTP_LIMIT", left: 0 });
      }
      if (await isDeviceBanned(dh)) {
        return bad(res, 403, "This device has been banned.", { code: "DEVICE_BANNED" });
      }

      const ref = otpRef(dh);
      const r = await db.runTransaction(async (tx) => {
        const s = await tx.get(ref);
        const used = s.exists ? Number(s.get("count") || 0) : 0;
        if (used >= OTP_PER_DAY) return { ok: false, left: 0 };
        tx.set(
          ref,
          {
            count: used + 1,
            day: istDay(),
            phones: admin.firestore.FieldValue.arrayUnion(phone.slice(-4)),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        return { ok: true, left: OTP_PER_DAY - used - 1 };
      });

      if (!r.ok) {
        return bad(
          res,
          429,
          `You can request only ${OTP_PER_DAY} OTPs per day on this device. Try again tomorrow, or log in with Google / Username.`,
          { code: "OTP_LIMIT", left: 0 }
        );
      }
      return res.json({ success: true, left: r.left, limit: OTP_PER_DAY });
    } catch (e) {
      console.error("OTP ALLOW ERROR:", e);
      return bad(res, 500, "Server error. Please try again.");
    }
  });

  // ======================= USERNAME + PASSWORD LOGIN =======================
  const WRONG = "Wrong username or password.";

  app.post("/auth/username-login", async (req, res) => {
    try {
      const username = cleanUsername(req.body && req.body.username);
      const password = String((req.body && req.body.password) || "");
      if (!validUsername(username) || password.length < 6 || password.length > 128) return bad(res, 401, WRONG);

      const ip = ipOf(req);
      if (!lim.hit("ulip:" + ip, 40, 15 * 60 * 1000)) {
        return bad(res, 429, "Too many attempts. Please try again after some time.");
      }
      if (lim.peek("ulfail:" + username) >= 8) {
        return bad(res, 429, "Too many wrong attempts on this account. Try again after 1 hour.");
      }

      const dh = deviceHash((req.body && req.body.deviceId) || req.headers["x-device-id"]);
      if (dh && (await isDeviceBanned(dh))) return bad(res, 403, "This device has been banned.", { code: "DEVICE_BANNED" });

      const q = await db.collection("users").where("username", "==", username).limit(2).get();
      if (q.empty) {
        lim.hit("ulfail:" + username, 1e9, 60 * 60 * 1000);
        return bad(res, 401, WRONG);
      }
      const uDoc = q.docs[0];
      const uid = uDoc.id;
      if (uDoc.get("banned") === true) return bad(res, 403, "Your account has been banned by admin.", { code: "BANNED" });

      const secRef = db.collection("authSecrets").doc(uid);
      const sec = await secRef.get();
      let ok = false;
      if (sec.exists) {
        ok = await checkHash(password, sec.data());
      } else {
        // purana email+password account: Firebase se check, sahi ho to hash bana do (agli baar fast)
        try {
          const au = await admin.auth().getUser(uid);
          const hasPw = (au.providerData || []).some((p) => p.providerId === "password");
          if (hasPw && au.email) ok = await firebasePasswordOk(au.email, password);
          if (ok) secRef.set({ ...(await makeHash(password)), updatedAt: Date.now(), from: "firebase" }).catch(() => {});
        } catch (e) {}
      }

      if (!ok) {
        lim.hit("ulfail:" + username, 1e9, 60 * 60 * 1000);
        if (!sec.exists) {
          return bad(res, 401, "Password not set for this username. Log in with Google / Phone / Email, then create a password.", {
            code: "NO_PASSWORD",
          });
        }
        return bad(res, 401, WRONG);
      }

      lim.clear("ulfail:" + username);
      const token = await admin.auth().createCustomToken(uid, { via: "username" });
      return res.json({ success: true, token });
    } catch (e) {
      console.error("USERNAME LOGIN ERROR:", e);
      return bad(res, 500, "Server error. Please try again.");
    }
  });

  // ======================= PASSWORD BANAO / BADLO (login ke baad) =======================
  app.post("/auth/set-password", verifyUser, async (req, res) => {
    try {
      const uid = req.user.uid;
      const password = String((req.body && req.body.password) || "");
      if (password.length < 6) return bad(res, 400, "Password must be at least 6 characters.");
      if (password.length > 64) return bad(res, 400, "Password is too long.");
      if (!lim.hit("setpw:" + uid, 10, 60 * 60 * 1000)) return bad(res, 429, "Too many tries. Please try later.");

      await db.collection("authSecrets").doc(uid).set({ ...(await makeHash(password)), updatedAt: Date.now() });

      // Email wala account (Google / email) -> email + isi password se bhi login ho jaye
      try {
        const au = await admin.auth().getUser(uid);
        if (au.email) await admin.auth().updateUser(uid, { password });
      } catch (e) {}

      await db.collection("users").doc(uid).set({ passwordSet: true }, { merge: true });
      return res.json({ success: true });
    } catch (e) {
      console.error("SET PASSWORD ERROR:", e);
      return bad(res, 500, "Server error. Please try again.");
    }
  });
};

module.exports._test = { makeHash, checkHash, istDay, cleanPhone, validPhone, cleanUsername, validUsername, makeLimiter };
