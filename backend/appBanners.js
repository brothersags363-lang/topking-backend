// =====================================================
// APP BANNERS (sirf ADMIN banner jode / badle / hataye - bina app update ke)
//
// server.js me:  require("./appBanners")({ app, db, verifyUser, requireAdminDoc });
//
//  POST /banners              (app)    -> { list: [{ id, url | builtin, from, to, where }] }  jo abhi / aage chalne wale
//  POST /admin/banners/list   (admin)  -> poori list (band wale bhi)
//  POST /admin/banners/save   (admin)  { list } -> poori list ek saath save
//
// from / to = IST "YYYY-MM-DD HH:mm" (ya sirf "YYYY-MM-DD": from = 00:00, to = 23:59). Khali = hamesha.
// builtin: 1..6 = app ke andar ke purane banner (admin unhe bhi band / delete kar sakta hai).
// Photo upload: POST /upload-logo?kind=banner  (admin only, 1280px tak chhota)
// Firestore: appConfig/banners { list, updatedAt }  (sirf server). Memory cache 5 min = max 1 read.
// =====================================================
const DOC = "appConfig/banners";
const TTL_MS = 5 * 60 * 1000;
const MAX = 30;
const WHERE = ["explore", "live"];
const BUILTIN_COUNT = 6;
const whenRe = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])( ([01]\d|2[0-3]):[0-5]\d)?$/;

// IST string -> ms. end=true par sirf date ho to din ka aakhri second.
function toMs(s, end) {
  if (!s) return end ? Infinity : -Infinity;
  const [d, t] = String(s).split(" ");
  const ms = Date.parse(`${d}T${t || (end ? "23:59" : "00:00")}:${end ? "59" : "00"}+05:30`);
  return Number.isFinite(ms) ? ms : end ? Infinity : -Infinity;
}
const defaultList = () =>
  Array.from({ length: BUILTIN_COUNT }, (_, i) => ({ id: "builtin_" + (i + 1), builtin: i + 1, from: "", to: "", where: WHERE, on: true }));

module.exports = function appBanners({ app, db, verifyUser, requireAdminDoc }) {
  const ref = db.doc(DOC);
  let cache = { list: null, at: 0, v: 0, pending: null };

  async function load(force) {
    if (!force && cache.list && Date.now() - cache.at < TTL_MS) return cache;
    if (cache.pending) return cache.pending;
    cache.pending = ref
      .get()
      .then((s) => {
        const d = s.exists ? s.data() || {} : null;
        cache = { list: d && Array.isArray(d.list) ? d.list : defaultList(), at: Date.now(), v: (d && Number(d.updatedAt)) || 0, pending: null };
        return cache;
      })
      .catch((e) => {
        console.error("BANNERS LOAD ERROR:", e && e.message);
        cache.pending = null;
        if (!cache.list) cache.list = defaultList();
        return cache;
      });
    return cache.pending;
  }

  // CLOUDFLARE EDGE: banners sabke liye same -> 60 sec Cloudflare par
  app.get("/pub/banners", async (req, res) => {
    try {
      const c = await load(false);
      const now = Date.now();
      const list = (c.list || [])
        .filter((b) => b && b.on !== false && (b.url || b.builtin) && toMs(b.to, true) >= now)
        .map((b) => ({ id: b.id, url: b.url || "", builtin: b.builtin || 0, from: b.from || "", to: b.to || "", where: b.where || WHERE }));
      res.set("Cache-Control", "public, max-age=0, s-maxage=60");
      return res.json({ success: true, v: c.v, list });
    } catch (e) {
      res.set("Cache-Control", "no-store");
      return res.status(500).json({ success: false });
    }
  });

  app.post("/banners", async (req, res) => {
    try {
      const c = await load(false);
      const now = Date.now();
      const list = (c.list || [])
        .filter((b) => b && b.on !== false && (b.url || b.builtin) && toMs(b.to, true) >= now)
        .map((b) => ({ id: b.id, url: b.url || "", builtin: b.builtin || 0, from: b.from || "", to: b.to || "", where: b.where || WHERE }));
      return res.json({ success: true, v: c.v, list });
    } catch (e) {
      return res.status(500).json({ success: false });
    }
  });

  app.post("/admin/banners/list", verifyUser, requireAdminDoc, async (req, res) => {
    const c = await load(true);
    return res.json({ success: true, list: c.list || [] });
  });

  app.post("/admin/banners/save", verifyUser, requireAdminDoc, async (req, res) => {
    try {
      const raw = Array.isArray(req.body && req.body.list) ? req.body.list : null;
      if (!raw) return res.status(400).json({ success: false, error: "List missing" });
      if (raw.length > MAX) return res.status(400).json({ success: false, error: `Max ${MAX} banners` });
      const base = String(process.env.R2_PUBLIC_URL || "").replace(/\/+$/, "");
      const list = [];
      for (const b of raw) {
        const builtin = Math.floor(Number(b && b.builtin) || 0);
        const url = String((b && b.url) || "");
        if (url) {
          if (!/^https:\/\//.test(url) || (base && !url.startsWith(base + "/"))) {
            return res.status(400).json({ success: false, error: "Banner photo must be uploaded from the app" });
          }
        } else if (!(builtin >= 1 && builtin <= BUILTIN_COUNT)) {
          return res.status(400).json({ success: false, error: "Banner photo missing" });
        }
        const from = String(b.from || "").trim();
        const to = String(b.to || "").trim();
        if ((from && !whenRe.test(from)) || (to && !whenRe.test(to))) {
          return res.status(400).json({ success: false, error: "Date / time format: YYYY-MM-DD HH:mm" });
        }
        if (from && to && toMs(to, true) < toMs(from, false)) {
          return res.status(400).json({ success: false, error: "End time is before start time" });
        }
        const where = (Array.isArray(b.where) ? b.where : WHERE).filter((w) => WHERE.includes(w));
        list.push({
          id: String(b.id || Date.now() + "_" + Math.random().toString(36).slice(2, 8)).slice(0, 40),
          ...(url ? { url } : { builtin }),
          from,
          to,
          where: where.length ? where : WHERE,
          on: b.on !== false,
        });
      }
      const updatedAt = Date.now();
      await ref.set({ list, updatedAt, by: req.user.uid });
      cache = { list, at: Date.now(), v: updatedAt, pending: null };
      return res.json({ success: true, list });
    } catch (e) {
      console.error("BANNERS SAVE ERROR:", e);
      return res.status(500).json({ success: false, error: "Server error" });
    }
  });

  console.log("APP BANNERS ready (/banners)");
};
module.exports.toMs = toMs;
