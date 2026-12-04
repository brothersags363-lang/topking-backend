// =====================================================
// PHOTO CHHOTI KARO (DP / live cover) — All Live me DP 9-10 sec me aati thi kyunki
// phone ki POORI photo (3000x3000, 1-3 MB) upload hoti thi aur list me 20-30 aisi ek saath.
// Ab: upload par 640px (DP) / 720px (cover) JPG (~40-90 KB) — 20-30x halki, turant dikhe.
// ffmpeg-static (pehle se backend me hai) se — koi naya package nahi.
// Fail ho to asli file hi (upload kabhi nahi rukta).
// =====================================================
const { spawn } = require("child_process");
const fs = require("fs");
const fsp = require("fs/promises");
const os = require("os");
const path = require("path");
const crypto = require("crypto");

function run(bin, args, timeoutMs) {
  return new Promise((resolve) => {
    let p;
    try { p = spawn(bin, args, { stdio: ["ignore", "ignore", "pipe"] }); } catch (e) { return resolve(1); }
    const t = setTimeout(() => { try { p.kill("SIGKILL"); } catch (e) {} }, timeoutMs);
    p.on("error", () => { clearTimeout(t); resolve(1); });
    p.on("close", (code) => { clearTimeout(t); resolve(code); });
  });
}

// inPath -> chhoti JPG (path) ya null. Pehle se chhoti (<= maxSide aur <= 150 KB) ho to null.
async function shrinkImage(ffmpegPath, inPath, maxSide = 640) {
  try {
    const st = await fsp.stat(inPath);
    if (st.size <= 150 * 1024) return null; // pehle se halki
    const out = path.join(os.tmpdir(), `shr_${Date.now()}_${crypto.randomUUID()}.jpg`);
    const vf = `scale='if(gt(iw,ih),min(${maxSide},iw),-2)':'if(gt(iw,ih),-2,min(${maxSide},ih))'`;
    const code = await run(ffmpegPath, ["-hide_banner", "-loglevel", "error", "-y", "-i", inPath, "-vf", vf, "-frames:v", "1", "-q:v", "4", out], 20000);
    if (code !== 0) { fsp.unlink(out).catch(() => {}); return null; }
    const o = await fsp.stat(out).catch(() => null);
    if (!o || o.size < 500 || o.size >= st.size) { fsp.unlink(out).catch(() => {}); return null; }
    return out;
  } catch (e) {
    return null;
  }
}

module.exports = { shrinkImage };
