// =====================================================================
// hlsWorker.js — SERVER 2: sirf video ke tukde (HLS) banata hai
//
// Main server (server.js) login / gift / wallet / live / upload sambhalta hai.
// Ye alag server sirf bhaari video kaam karta hai -> main server kabhi dheema nahi hota.
//
// Render par:  New -> Background Worker -> isi GitHub repo se
//   Root Directory : backend
//   Build Command  : npm install
//   Start Command  : node hlsWorker.js
//   Plan           : Standard (2 GB RAM, 1 CPU)
//   Environment    : HLS_ROLE=worker, R2_ENDPOINT, R2_BUCKET, R2_PUBLIC_URL,
//                    R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY  (main server se copy)
// Main server ke Environment me:  HLS_ROLE=api
// =====================================================================
const admin = require("firebase-admin");
const { S3Client } = require("@aws-sdk/client-s3");
const ffmpegPath = require("ffmpeg-static");

process.env.HLS_ROLE = "worker";

admin.initializeApp({
  credential: admin.credential.cert(require("./serviceAccountKey.json")),
});
const db = admin.firestore();

const r2 = new S3Client({
  region: "auto",
  endpoint: process.env.R2_ENDPOINT,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
});

const missing = ["R2_ENDPOINT", "R2_BUCKET", "R2_PUBLIC_URL", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"].filter(
  (k) => !process.env[k]
);
if (missing.length) {
  console.error("hlsWorker: ye Environment me set karo:", missing.join(", "));
  process.exit(1);
}

require("./hlsVideo")({ app: null, db, admin, r2, ffmpegPath });

// zinda hai ka saboot (Render Logs me)
setInterval(() => console.log("hlsWorker: chal raha hai"), 10 * 60 * 1000);

process.on("unhandledRejection", (e) => console.error("hlsWorker unhandled:", e && e.message));
process.on("SIGTERM", () => {
  console.log("hlsWorker: band ho raha hai (jo video adhoori thi wo 25 min baad dobara banegi)");
  process.exit(0);
});
