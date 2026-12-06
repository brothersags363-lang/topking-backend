// =====================================================================
// hlsVideo.js — APNA HLS (YouTube / Instagram jaisa), R2 par, per-view bill NAHI
//
// Kaam:
//   1) App video post karti hai: doc me  hlsState: "pending"  +  feedAfter (ab + 10 min).
//      Video turant post (apni profile me dikhta hai), For You me abhi nahi.
//   2) Ye worker har 20 sec "pending" videos dhundhta hai (ek baar me EK -> server nahi atakta).
//   3) mp4 R2 se utha ke 360p / 540p / 720p / 1080p me badalta hai, har quality ke 4-4 sec ke
//      tukde (HLS) bana ke R2 par  hls/<videoId>/  me daal deta hai.
//   4) Doc me  hlsUrl + hlsReady: true + hlsState: "ready" + feedAfter: 0  -> For You me aa jata hai.
//      App har 4 sec me net dekh ke agla tukda sahi quality ka leti hai -> video rukta nahi.
//   5) Fail ho jaye (3 baar) to "failed" + feedAfter: 0 -> video mp4 se chalta hai, atakta nahi.
//      Server band / bahut der ho jaye to bhi app feedAfter ke baad (10 min) video dikha deti hai.
//
// Env (pehle se Render par): R2_BUCKET, R2_PUBLIC_URL (+ r2 client server.js se)
// Band karna ho to Render Environment me  HLS_OFF = 1
//
// 2 SERVER (behtar): HLS_ROLE
//   api    -> sirf /hls/queue (main server; video ka bhaari kaam NAHI karta -> app tez rehti hai)
//   worker -> sirf video tukde banata hai (alag Render "Background Worker": node hlsWorker.js)
//   (khali) -> dono ek hi server par (ek server wala setup)
// =====================================================================
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const { pipeline } = require("stream/promises");
const { GetObjectCommand, PutObjectCommand } = require("@aws-sdk/client-s3");

const POLL_MS = 20 * 1000;
const MAX_TRIES = 3;
const STUCK_MS = 25 * 60 * 1000; // "processing" itni der atka -> dobara
const MAX_SRC_BYTES = 200 * 1024 * 1024;
const JOB_TIMEOUT_MS = 15 * 60 * 1000;

// short side (px) -> video kbps
const LADDER = [
  [360, 500],
  [540, 1000],
  [720, 1800],
  [1080, 3200],
];

const R2_BASE = () => String(process.env.R2_PUBLIC_URL || "").replace(/\/+$/, "");
const OUR_HOSTS = /^https?:\/\/(pub-[a-z0-9]+\.r2\.dev|cdn\.topkingapp\.com)\//i;

function keyFromUrl(url) {
  if (typeof url !== "string") return null;
  const base = R2_BASE();
  let rest = null;
  if (base && url.startsWith(base + "/")) rest = url.slice(base.length + 1);
  else if (OUR_HOSTS.test(url)) rest = url.replace(OUR_HOSTS, "");
  if (!rest) return null;
  rest = rest.split("?")[0].split("#")[0];
  if (!/\.mp4$/i.test(rest)) return null;
  const key = decodeURIComponent(rest);
  return key.includes("..") ? null : key;
}

function run(bin, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => { err = (err + d).slice(-4000); });
    const t = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
    p.on("error", (e) => { clearTimeout(t); reject(e); });
    p.on("close", (code) => { clearTimeout(t); resolve({ code, err }); });
  });
}

// ffmpeg -i se video size + audio hai ya nahi
async function probe(ffmpegPath, file) {
  const { err } = await run(ffmpegPath, ["-hide_banner", "-i", file], 30 * 1000);
  const v = err.match(/Stream #[^\n]*Video:[^\n]*?\b(\d{2,5})x(\d{2,5})\b/);
  const w = v ? Number(v[1]) : 0;
  const h = v ? Number(v[2]) : 0;
  return { w, h, hasAudio: /Stream #[^\n]*Audio:/.test(err) };
}

async function encodeHls(ffmpegPath, input, outDir) {
  const info = await probe(ffmpegPath, input);
  if (!info.w || !info.h) throw new Error("video size nahi mila");
  const shortSide = Math.min(info.w, info.h);
  let rungs = LADDER.filter(([s]) => s <= shortSide);
  if (!rungs.length) rungs = [LADDER[0]];
  const n = rungs.length;

  // Ek hi ffmpeg: video ko n quality me (portrait / landscape dono sahi), sab keyframe 2 sec par
  let fc = `[0:v]split=${n}${rungs.map((_, i) => `[v${i}]`).join("")}`;
  rungs.forEach(([s], i) => {
    fc += `;[v${i}]scale=w='if(gt(iw\\,ih)\\,-2\\,${s})':h='if(gt(iw\\,ih)\\,${s}\\,-2)'[o${i}]`;
  });

  const args = ["-y", "-hide_banner", "-loglevel", "error", "-i", input, "-filter_complex", fc];
  rungs.forEach((_, i) => {
    args.push("-map", `[o${i}]`);
    if (info.hasAudio) args.push("-map", "0:a:0");
  });
  rungs.forEach(([, kb], i) => {
    args.push(
      `-c:v:${i}`, "libx264",
      `-b:v:${i}`, `${kb}k`,
      `-maxrate:v:${i}`, `${Math.round(kb * 1.2)}k`,
      `-bufsize:v:${i}`, `${kb * 2}k`
    );
  });
  args.push(
    "-preset", "veryfast",
    "-pix_fmt", "yuv420p",
    "-profile:v", "main",
    "-force_key_frames", "expr:gte(t,n_forced*2)",
    "-sc_threshold", "0"
  );
  if (info.hasAudio) args.push("-c:a", "aac", "-b:a", "96k", "-ac", "2");
  const vsm = rungs.map((_, i) => (info.hasAudio ? `v:${i},a:${i}` : `v:${i}`)).join(" ");
  args.push(
    "-f", "hls",
    "-hls_time", "4",
    "-hls_playlist_type", "vod",
    "-hls_segment_type", "mpegts",
    "-hls_segment_filename", path.join(outDir, "%v", "seg_%03d.ts"),
    "-master_pl_name", "master.m3u8",
    "-var_stream_map", vsm,
    path.join(outDir, "%v", "index.m3u8")
  );

  const r = await run(ffmpegPath, args, JOB_TIMEOUT_MS);
  if (r.code !== 0 || !fs.existsSync(path.join(outDir, "master.m3u8"))) {
    throw new Error("ffmpeg fail: " + r.err.split("\n").slice(-3).join(" "));
  }
  return n;
}

function listFiles(dir, base = dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) listFiles(full, base, out);
    else out.push(path.relative(base, full).split(path.sep).join("/"));
  }
  return out;
}

async function uploadDir(r2, dir, prefix) {
  const files = listFiles(dir);
  // playlists AAKHIR me (pehle tukde pahunch jaayein)
  files.sort((a, b) => Number(a.endsWith(".m3u8")) - Number(b.endsWith(".m3u8")));
  for (let i = 0; i < files.length; i += 6) {
    await Promise.all(
      files.slice(i, i + 6).map((rel) => {
        const full = path.join(dir, rel);
        const isPl = rel.endsWith(".m3u8");
        return r2.send(
          new PutObjectCommand({
            Bucket: process.env.R2_BUCKET,
            Key: `${prefix}/${rel}`,
            Body: fs.createReadStream(full),
            ContentLength: fs.statSync(full).size,
            ContentType: isPl ? "application/vnd.apple.mpegurl" : "video/mp2t",
            CacheControl: "public, max-age=31536000, immutable",
          })
        );
      })
    );
  }
  return files.length;
}

module.exports = function registerHls({ app, db, admin, r2, ffmpegPath, verifyUser, limiter }) {
  if (process.env.HLS_OFF === "1") {
    console.log("hlsVideo: HLS_OFF=1 -> band (videos mp4 se chalengi)");
    return;
  }
  if (!r2 || !ffmpegPath || !process.env.R2_BUCKET || !R2_BASE()) {
    console.warn("hlsVideo: R2 / ffmpeg set nahi -> band");
    return;
  }
  const FieldValue = admin.firestore.FieldValue;
  const ROLE = String(process.env.HLS_ROLE || "").toLowerCase(); // "", "api", "worker"
  let busy = false;

  // pending (ya bahut der se atka processing) EK video uthao -- transaction se, taaki do jagah na chale
  // BUDGET: khaali line par bhi har 20 sec 2 Firestore query chalti thi (~8,600 reads/din bina kaam).
  // Ab "processing me atki" wali query 5 min me ek baar; pending query khaali mile to
  // agla check dheere-dheere 20s -> 40s -> 80s -> max 2 min. Naya video aate hi (/hls/queue) turant.
  let lastStuckCheck = 0;
  let idleUntil = 0;
  let idleStep = 0;
  async function claimOne() {
    const snap = await db.collection("all_videos").where("hlsState", "==", "pending").limit(3).get();
    let docs = snap.docs;
    if (!docs.length && Date.now() - lastStuckCheck > 5 * 60 * 1000) {
      lastStuckCheck = Date.now();
      const stuck = await db.collection("all_videos").where("hlsState", "==", "processing").limit(3).get();
      docs = stuck.docs.filter((d) => Date.now() - Number(d.data().hlsStartedAt || 0) > STUCK_MS);
    }
    for (const d of docs) {
      const ok = await db.runTransaction(async (tx) => {
        const cur = await tx.get(d.ref);
        if (!cur.exists) return false;
        const st = cur.data().hlsState;
        const stuckOk = st === "processing" && Date.now() - Number(cur.data().hlsStartedAt || 0) > STUCK_MS;
        if (st !== "pending" && !stuckOk) return false;
        tx.update(d.ref, {
          hlsState: "processing",
          hlsStartedAt: Date.now(),
          hlsTries: FieldValue.increment(1),
        });
        return true;
      });
      if (ok) return await d.ref.get();
    }
    return null;
  }

  async function processDoc(docSnap) {
    const data = docSnap.data() || {};
    const id = docSnap.id;
    const key = keyFromUrl(data.videoUrl || data.video);
    if (!key) {
      // hamari R2 mp4 nahi (purana / bahar ka link) -> HLS nahi, bas feed me chhod do
      await docSnap.ref.update({ hlsState: "skip", feedAfter: 0 });
      return "skip";
    }

    const dir = path.join(os.tmpdir(), "hls-" + crypto.randomUUID());
    const out = path.join(dir, "out");
    fs.mkdirSync(out, { recursive: true });
    const src = path.join(dir, "in.mp4");
    const t0 = Date.now();
    try {
      const obj = await r2.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET, Key: key }));
      if (Number(obj.ContentLength) > MAX_SRC_BYTES) {
        await docSnap.ref.update({ hlsState: "skip", feedAfter: 0 });
        return "skip-big";
      }
      await pipeline(obj.Body, fs.createWriteStream(src));

      const n = await encodeHls(ffmpegPath, src, out);
      const prefix = `hls/${id}`;
      const files = await uploadDir(r2, out, prefix);

      await docSnap.ref.update({
        hlsUrl: `${R2_BASE()}/${prefix}/master.m3u8`,
        hlsReady: true,
        hlsState: "ready",
        hlsQualities: n,
        feedAfter: 0, // ab For You me
      });
      console.log(`hlsVideo: ${id} ready (${n} quality, ${files} files, ${Math.round((Date.now() - t0) / 1000)}s)`);
      return "ready";
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  async function tick(force) {
    if (busy) return;
    if (force !== true && Date.now() < idleUntil) return;
    busy = true;
    let docSnap = null;
    try {
      docSnap = await claimOne();
      if (docSnap) {
        idleStep = 0;
        idleUntil = 0;
      } else {
        idleStep = Math.min(idleStep + 1, 4);
        idleUntil = Date.now() + Math.min(POLL_MS * Math.pow(2, idleStep - 1), 2 * 60 * 1000) - 1000;
      }
      if (docSnap) await processDoc(docSnap);
    } catch (e) {
      console.error("hlsVideo error:", docSnap && docSnap.id, e && e.message);
      if (docSnap) {
        const tries = Number((docSnap.data() || {}).hlsTries || 0);
        // baar-baar fail -> chhod do, video mp4 se chalega aur feed me aa jayega
        await docSnap.ref
          .update(tries >= MAX_TRIES ? { hlsState: "failed", feedAfter: 0 } : { hlsState: "pending" })
          .catch(() => {});
      }
    } finally {
      busy = false;
      // ek ho gaya to agla turant (line me aur hon to)
      if (docSnap) setTimeout(() => tick(true), 1000);
    }
  }

  // POST /hls/queue { videoId }  -- app video post karte hi bulati hai.
  // Server (admin) khud hlsState + feedAfter likhta hai -> Firestore rules ka jhanjhat nahi,
  // aur ye fail ho jaye to bhi video normal (mp4) se turant feed me chalta hai.
  if (app && verifyUser && ROLE !== "worker") {
    const mw = limiter ? [limiter, verifyUser] : [verifyUser];
    app.post("/hls/queue", ...mw, async (req, res) => {
      try {
        const uid = req.user && req.user.uid;
        const videoId = String((req.body && req.body.videoId) || "");
        if (!uid || !/^[A-Za-z0-9_-]{1,200}$/.test(videoId)) {
          return res.status(400).json({ success: false, error: "Invalid video" });
        }
        const ref = db.collection("all_videos").doc(videoId);
        const snap = await ref.get();
        if (!snap.exists) return res.status(404).json({ success: false, error: "Video not found" });
        const d = snap.data() || {};
        if (d.userId !== uid) return res.status(403).json({ success: false, error: "Not your video" });
        if (d.hlsState || d.hlsReady === true) return res.json({ success: true, state: d.hlsState || "ready" });
        if (!keyFromUrl(d.videoUrl || d.video)) return res.json({ success: true, state: "skip" });
        await ref.update({ hlsState: "pending", feedAfter: Date.now() + 10 * 60 * 1000 });
        if (ROLE !== "api") setTimeout(() => tick(true), 500); // isi server par worker ho to turant shuru
        return res.json({ success: true, state: "pending" });
      } catch (e) {
        console.error("HLS QUEUE ERROR:", e && e.message);
        return res.status(500).json({ success: false, error: "Server error" });
      }
    });
  }

  if (ROLE === "api") {
    console.log("hlsVideo: API mode (sirf line me daalta hai; tukde alag worker server banata hai)");
    return;
  }
  setInterval(() => tick(false), POLL_MS);
  setTimeout(() => tick(true), 5000);
  console.log(`hlsVideo: ON${ROLE === "worker" ? " (WORKER)" : ""} (apna HLS -> R2, ek baar me ek video)`);
};
