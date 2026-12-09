// =====================================================
// USER SEARCH (server se) - Explore ka "Accounts" search
// Phone se seedha Firestore query kabhi fail / atak jaati thi ("No accounts found").
// Ab server (Admin SDK) dhoondhta hai: username / naam (chhote-bade akshar ka farak nahi),
// space / _ , TOPKING ID (8 akshar) aur poora user ID. 60 sec memory cache (same term = 0 reads).
//
// server.js me:
//   require("./userSearch")({ app, db, verifyUser, generalLimiter });
//
// POST /search/users { q } -> { users: [{ id, username, name, profileImg, verified, verifiedColor, faceVerified }] }
// =====================================================
module.exports = function userSearch({ app, db, verifyUser, generalLimiter }) {
  const cache = new Map(); // term -> { at, users }
  const TTL = 60 * 1000;

  const pick = (d) => {
    const x = d.data() || {};
    return {
      id: d.id,
      username: x.username || "",
      name: x.name || "",
      profileImg: x.profileImg || x.photoURL || "",
      verified: x.verified === true || x.verified === "true",
      verifiedColor: x.verifiedColor || null,
      faceVerified: x.faceStatus === "submitted" || x.faceStatus === "approved",
      shortId: x.shortId || "",
    };
  };

  const range = (field, value, n) =>
    db.collection("users")
      .where(field, ">=", value)
      .where(field, "<=", value + "")
      .limit(n)
      .get()
      .then((s) => s.docs)
      .catch((e) => { console.log("USER SEARCH QUERY ERR", field, e && e.code); return []; });

  app.post("/search/users", generalLimiter, verifyUser, async (req, res) => {
    try {
      const raw = String((req.body && req.body.q) || "").trim().replace(/^[@#]+/, "").slice(0, 40);
      if (!raw) return res.json({ success: true, users: [] });
      const term = raw.toLowerCase();
      const hit = cache.get(term);
      if (hit && Date.now() - hit.at < TTL) return res.json({ success: true, users: hit.users });

      const cap = term.charAt(0).toUpperCase() + term.slice(1);
      const jobs = [
        range("username", term, 30),
        range("usernameLower", term, 15),
        range("nameLower", term, 12),
        range("name", cap, 12),
      ];
      if (raw !== term && raw !== cap) jobs.push(range("username", raw, 15), range("name", raw, 10));
      const words = term.replace(/\s+/g, " ");
      if (words.includes(" ")) {
        const title = words.split(" ").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
        jobs.push(range("name", title, 10), range("username", words.replace(/ /g, "_"), 10), range("username", words.replace(/ /g, ""), 10));
      }
      const idRaw = raw.replace(/^id[:\s]*/i, "");
      if (/^[a-z0-9]{6,12}$/i.test(idRaw)) {
        jobs.push(db.collection("users").where("shortId", "==", idRaw.toUpperCase()).limit(3).get().then((s) => s.docs).catch(() => []));
      }
      if (/^[A-Za-z0-9]{20,40}$/.test(idRaw)) {
        jobs.push(db.collection("users").doc(idRaw).get().then((d) => (d.exists ? [d] : [])).catch(() => []));
      }

      const lists = await Promise.all(jobs);
      const map = new Map();
      lists.forEach((docs) => docs.forEach((d) => { if (!map.has(d.id)) map.set(d.id, pick(d)); }));
      const idUp = idRaw.toUpperCase();
      const users = Array.from(map.values())
        .filter((u) => u.username || u.name)
        .sort((a, b) => {
          const rank = (u) => {
            if (u.shortId === idUp || u.id === idRaw) return -1;
            const un = u.username.toLowerCase();
            const nm = u.name.toLowerCase();
            if (un === term) return 0;
            if (un.startsWith(term)) return 1;
            if (nm.startsWith(term)) return 2;
            return 3;
          };
          return rank(a) - rank(b);
        })
        .slice(0, 60);

      cache.set(term, { at: Date.now(), users });
      if (cache.size > 300) cache.delete(cache.keys().next().value);
      return res.json({ success: true, users });
    } catch (e) {
      console.error("USER SEARCH ERROR:", e && e.message);
      return res.status(500).json({ success: false, error: "Search failed" });
    }
  });
};
