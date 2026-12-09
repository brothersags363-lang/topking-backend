// =====================================================
// PHONE USERS -> EMAIL (admin panel se)
// Phone (SMS) login band hai. Jin logon ne number se account banaya tha, admin unka
// number hata kar email laga sakta hai. Phir user us email se login kare -> WAHI purani ID.
//
// server.js me:
//   require("./phoneToEmail")({ app, db, admin, verifyUser, requireAdminDoc, generalLimiter });
//
//  POST /admin/phone-users      { q?, pageToken? }  (admin) -> phone wale accounts ki list / search
//  POST /admin/phone-to-email   { uid, email, password?, removePhone? } (admin)
//  POST /auth/google-bridge     { idToken }  (bina login) -> Google se login, usi email wale
//                                 purane account ka custom token (app: signInWithCustomToken)
// =====================================================
const GOOGLE_WEB_CLIENT_ID =
  process.env.GOOGLE_WEB_CLIENT_ID || "153552238196-0u22oecct9lgv1h2kk33ipin4n6bb435.apps.googleusercontent.com";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const bad = (code, message) => Object.assign(new Error(message), { code });
const ms = (s) => (s ? new Date(s).getTime() || 0 : 0);

module.exports = function phoneToEmail({ app, db, admin, verifyUser, requireAdminDoc, generalLimiter }) {
  const auth = admin.auth();

  function sendErr(res, e, label) {
    if (e && Number.isInteger(e.code) && e.code >= 400 && e.code < 500) {
      return res.status(e.code).json({ success: false, error: e.message });
    }
    console.error(label, e && (e.message || e));
    return res.status(500).json({ success: false, error: "Server error" });
  }

  // auth users + firestore profile (username / naam / DP)
  async function withProfiles(list) {
    const out = [];
    for (let i = 0; i < list.length; i += 100) {
      const part = list.slice(i, i + 100);
      const snaps = await db.getAll(...part.map((u) => db.collection("users").doc(u.uid)));
      snaps.forEach((s, k) => {
        const u = part[k];
        const d = s.exists ? s.data() || {} : {};
        out.push({
          uid: u.uid,
          phone: u.phoneNumber || "",
          email: u.email || "",
          disabled: !!u.disabled,
          providers: (u.providerData || []).map((p) => p.providerId),
          createdAt: ms(u.metadata && u.metadata.creationTime),
          lastLogin: ms(u.metadata && u.metadata.lastSignInTime),
          username: d.username || "",
          name: d.name || d.displayName || "",
          profileImg: d.profileImg || "",
        });
      });
    }
    return out;
  }

  // ---------- LIST / SEARCH ----------
  app.post("/admin/phone-users", generalLimiter, verifyUser, requireAdminDoc, async (req, res) => {
    try {
      const q = String((req.body && req.body.q) || "").trim().replace(/^@+/, "");
      if (q) {
        let found = [];
        const digits = q.replace(/\D/g, "");
        if (/^\d{10,13}$/.test(digits)) {
          const e164 = "+" + (digits.length === 10 ? "91" + digits : digits);
          try { found = [await auth.getUserByPhoneNumber(e164)]; } catch (e) {}
        }
        if (!found.length) {
          const s = await db.collection("users").where("username", "==", q.toLowerCase()).limit(1).get();
          const s2 = s.empty ? await db.collection("users").where("username", "==", q).limit(1).get() : s;
          if (!s2.empty) {
            try { found = [await auth.getUser(s2.docs[0].id)]; } catch (e) {}
          }
        }
        return res.json({ success: true, users: await withProfiles(found), nextPageToken: null });
      }

      // Auth ki list (Firestore reads sirf dikhaye gaye phone users ke)
      const pageToken = req.body && req.body.pageToken ? String(req.body.pageToken) : undefined;
      const r = await auth.listUsers(1000, pageToken);
      const phones = r.users
        .filter((u) => !!u.phoneNumber)
        .sort((a, b) => ms(b.metadata.lastSignInTime) - ms(a.metadata.lastSignInTime))
        .slice(0, 300);
      return res.json({
        success: true,
        users: await withProfiles(phones),
        nextPageToken: r.pageToken || null,
      });
    } catch (e) {
      return sendErr(res, e, "ADMIN PHONE USERS ERROR:");
    }
  });

  // ---------- NUMBER HATAO, EMAIL LAGAO ----------
  app.post("/admin/phone-to-email", generalLimiter, verifyUser, requireAdminDoc, async (req, res) => {
    try {
      const b = req.body || {};
      const uid = String(b.uid || "");
      const email = String(b.email || "").trim().toLowerCase();
      const password = String(b.password || "");
      const removePhone = b.removePhone !== false;
      if (!uid || uid.includes("/")) throw bad(400, "Invalid user");
      if (!EMAIL_RE.test(email)) throw bad(400, "Enter a valid email");
      if (password && password.length < 6) throw bad(400, "Password must be at least 6 characters");

      let user;
      try { user = await auth.getUser(uid); } catch (e) { throw bad(404, "User not found"); }

      // ye email kisi aur account par to nahi?
      try {
        const other = await auth.getUserByEmail(email);
        if (other && other.uid !== uid) {
          const od = await db.collection("users").doc(other.uid).get();
          const un = od.exists ? od.data().username : "";
          throw bad(400, `This email is already used by another account${un ? ` (@${un})` : ""}`);
        }
      } catch (e) {
        if (e && e.code === 400) throw e; // upar wala
        // auth/user-not-found -> theek, email khaali hai
      }

      const upd = { email, emailVerified: true };
      if (password) upd.password = password;
      if (removePhone && user.phoneNumber) upd.phoneNumber = null;
      await auth.updateUser(uid, upd);

      const FV = admin.firestore.FieldValue;
      await db.collection("users").doc(uid).set(
        {
          email,
          loginEmail: email,
          ...(removePhone ? { phone: FV.delete(), phoneNumber: FV.delete() } : {}),
          phoneToEmailAt: FV.serverTimestamp(),
          phoneToEmailBy: req.user.uid,
          oldPhone: user.phoneNumber || "",
        },
        { merge: true }
      );
      await db.collection("adminLogs").add({
        type: "phone_to_email",
        uid,
        email,
        oldPhone: user.phoneNumber || "",
        removedPhone: removePhone,
        passwordSet: !!password,
        by: req.user.uid,
        at: FV.serverTimestamp(),
      }).catch(() => {});

      console.log(`PHONE->EMAIL: uid=${uid} phone=${user.phoneNumber || "-"} email=${email} by=${req.user.uid}`);
      return res.json({ success: true });
    } catch (e) {
      if (e && e.code === "auth/email-already-exists") {
        return res.status(400).json({ success: false, error: "This email is already used by another account" });
      }
      if (e && e.code === "auth/invalid-email") {
        return res.status(400).json({ success: false, error: "Enter a valid email" });
      }
      return sendErr(res, e, "ADMIN PHONE TO EMAIL ERROR:");
    }
  });

  // ---------- GOOGLE LOGIN -> PURANA ACCOUNT ----------
  // Admin ne email lagaya, user "Continue with Google" dabata hai. Firebase kabhi-kabhi
  // "account-exists-with-different-credential" deta hai -> app ye route bulata hai.
  // Google token server par verify, phir usi email wale account ka custom token.
  const hits = new Map(); // ip -> { n, t }
  app.post("/auth/google-bridge", async (req, res) => {
    try {
      const ip = String(req.headers["x-forwarded-for"] || req.ip || "").split(",")[0].trim();
      const h = hits.get(ip) || { n: 0, t: Date.now() };
      if (Date.now() - h.t > 60 * 60 * 1000) { h.n = 0; h.t = Date.now(); }
      h.n += 1; hits.set(ip, h);
      if (h.n > 30) throw bad(429, "Too many attempts. Try again later.");

      const idToken = String((req.body && req.body.idToken) || "");
      if (!idToken || idToken.length > 5000) throw bad(400, "Invalid token");
      const r = await fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(idToken));
      if (!r.ok) throw bad(401, "Google sign in failed. Try again.");
      const t = await r.json();
      if (t.aud !== GOOGLE_WEB_CLIENT_ID) throw bad(401, "Google sign in failed.");
      if (!(t.email_verified === true || t.email_verified === "true")) throw bad(401, "Google email not verified.");
      if (Number(t.exp || 0) * 1000 < Date.now()) throw bad(401, "Google sign in expired. Try again.");
      const email = String(t.email || "").toLowerCase();

      let user;
      try { user = await auth.getUserByEmail(email); } catch (e) { throw bad(404, "No account with this email"); }
      if (user.disabled) throw bad(403, "Your account has been banned by admin.");

      // agli baar seedha Google se (bridge ki zarurat nahi)
      const hasGoogle = (user.providerData || []).some((p) => p.providerId === "google.com");
      if (!hasGoogle && t.sub) {
        await auth.updateUser(user.uid, {
          providerToLink: { providerId: "google.com", uid: String(t.sub), email, displayName: t.name || undefined },
        }).catch((e) => console.log("GOOGLE LINK SKIP:", e && e.message));
      }

      const token = await auth.createCustomToken(user.uid, { via: "google-bridge" });
      console.log(`GOOGLE BRIDGE LOGIN: uid=${user.uid} email=${email}`);
      return res.json({ success: true, token });
    } catch (e) {
      return sendErr(res, e, "GOOGLE BRIDGE ERROR:");
    }
  });
};
