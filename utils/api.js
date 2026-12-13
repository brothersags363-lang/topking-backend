// Server (money.js) ko login-token ke saath call karne ka helper.
// Paise wale kaam (gift, recharge, withdraw, reward) sirf yahi se hote hain.
import { getIdToken as fbIdToken } from '@react-native-firebase/auth';
import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { getDeviceId, getDeviceIdKind, emitDeviceBanned } from "./deviceId";

export const API_BASE = "https://topking-backend.onrender.com";
// CLOUDFLARE EDGE: same server, lekin Cloudflare ke peeche (India / Saudi / har desh ke paas).
// /pub/* (sabke liye same data: For You pehli list, All Live list, banners) Cloudflare wahin se deta hai.
export const EDGE_BASE = "https://api.topkingapp.com";

// TIMEOUT: Render server so raha ho ya net kamzor ho to fetch hamesha ke liye latak jata tha
// (login / gift / wallet ka spinner ghoomta rehta tha). Ab ek had ke baad error milta hai.
export function fetchT(url, options = {}, ms = 25000) {
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
  return fetch(url, { ...options, signal: ctrl ? ctrl.signal : options.signal })
    .catch((e) => {
      if (e && e.name === "AbortError") {
        const err = new Error("The server is not responding. Please try again later.");
        err.code = "TIMEOUT";
        throw err;
      }
      throw e;
    })
    .finally(() => {
      if (timer) clearTimeout(timer);
    });
}

export async function callApi(path, body = {}, opts = {}) {
  const { auth } = require("../app/firebaseConfig");
  const user = auth.currentUser;
  if (!user) throw new Error("Please login first");

  const deviceId = await getDeviceId();
  const send = (token) => fetchT(API_BASE + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
      ...(deviceId ? { "x-device-id": deviceId } : {}),
    },
    body: JSON.stringify(body),
  }, opts && opts.timeoutMs ? opts.timeoutMs : path.indexOf("/face/") === 0 ? 60000 : 30000);

  let res = await send(await fbIdToken(user));
  // "Authentication failed" (401): login ka token purana pad gaya (aksar phone ki ghadi galat hone se
  // token apne aap naya nahi hota). Ek baar ZABARDASTI naya token le kar dobara bhejo.
  if (res.status === 401) {
    let fresh = null;
    try { fresh = await fbIdToken(user, true); } catch (e) {
      throw new Error("Your login has expired. Please log out and log in again.");
    }
    res = await send(fresh);
    if (res.status === 401) {
      const e2 = new Error("Your login has expired. Please log out and log in again.");
      e2.status = 401;
      throw e2;
    }
  }

  let data = null;
  try {
    data = await res.json();
  } catch (e) {}

  if (!res.ok || !data || data.success === false) {
    if (data && data.code === "DEVICE_BANNED") emitDeviceBanned();
    const err = new Error((data && data.error) || "Request failed");
    err.status = res.status;
    err.code = data && data.code;
    throw err;
  }

  return data;
}

// Login se pehle / app start par: kya ye device banned hai? (login ki zarurat nahi)
export async function checkDeviceBanned() {
  try {
    const deviceId = await getDeviceId();
    if (!deviceId) return false;
    // 7 sec me jawab na aaye to login mat roko (fail-open); server wapas ban-check baad me bhi karta hai
    const res = await fetchT(API_BASE + "/device/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId }),
    }, 7000);
    const data = await res.json();
    return !!(data && data.banned === true);
  } catch (e) {
    return false;
  }
}

// Login ke baad: is device ko user se jodo. Banned ho to { ok:false, banned:true }
export async function registerDevice() {
  try {
    const deviceId = await getDeviceId();
    if (!deviceId) return { ok: false, banned: false, unsupported: true };
    await callApi("/device/register", { deviceId, platform: Platform.OS, idKind: await getDeviceIdKind() });
    return { ok: true, banned: false };
  } catch (e) {
    return {
      ok: false,
      banned: !!(e && e.code === "DEVICE_BANNED"),
      unsupported: !!(e && e.code === "DEVICE_UNSUPPORTED"),
    };
  }
}

// DP (profile photo) -> server -> Cloudflare R2.
// Local file (file://...) bhejta hai, https URL wapas milta hai.
// Fail hone par Error throw karta hai (err.userMessage me user ko dikhane layak text).
// kind: 'dp' (default, 640px, purani DP saaf) | 'cover' (live cover, 720px, alag folder)
export async function uploadDpToR2(fileUri, kind = 'dp') {
  const { auth } = require("../app/firebaseConfig");
  const user = auth.currentUser;
  if (!user) {
    const e = new Error("Please login first");
    e.userMessage = "Please log in again.";
    throw e;
  }

  const token = await fbIdToken(user);
  const deviceId = await getDeviceId();

  const lower = String(fileUri).toLowerCase().split("?")[0];
  let mime = "image/jpeg";
  if (lower.endsWith(".png")) mime = "image/png";
  else if (lower.endsWith(".webp")) mime = "image/webp";

  // 60 sec me jawab na aaye to rukna band (Render server soya ho / deploy chal raha ho
  // to request latak jaati hai aur Save ka spinner hamesha ghoomta rehta tha)
  const UPLOAD_TIMEOUT_MS = 60000;
  let timer;
  let up;
  try {
    up = await Promise.race([
      FileSystem.uploadAsync(API_BASE + "/upload-dp" + (kind === "cover" ? "?kind=cover" : ""), fileUri, {
        httpMethod: "POST",
        uploadType: FileSystem.FileSystemUploadType.MULTIPART,
        fieldName: "media",
        mimeType: mime,
        headers: {
          Authorization: "Bearer " + token,
          ...(deviceId ? { "x-device-id": deviceId } : {}),
        },
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("DP_TIMEOUT")), UPLOAD_TIMEOUT_MS);
      }),
    ]);
  } catch (err) {
    console.log("DP upload failed:", err && err.message);
    const e = new Error("DP upload network error");
    e.userMessage =
      err && err.message === "DP_TIMEOUT"
        ? "The server is not responding. Please try again later."
        : "Check your internet, the photo was not uploaded.";
    throw e;
  } finally {
    clearTimeout(timer);
  }

  console.log("DP upload reply:", up.status, String(up.body).slice(0, 200));

  let data = null;
  try {
    data = JSON.parse(up.body);
  } catch (e) {}

  if (!data || up.status < 200 || up.status >= 300 || !data.success || !data.url) {
    if (data && data.code === "DEVICE_BANNED") emitDeviceBanned();
    const e = new Error((data && data.error) || "DP upload failed (" + up.status + ")");
    e.status = up.status;
    e.userMessage =
      up.status === 429
        ? "Please try again later."
        : (data && data.error) || "Photo not uploaded, please try again.";
    throw e;
  }

  return data.url;
}

// LIVE COVER: server par chhota (720px, ~60 KB) karke R2/CDN -> All Live me turant dikhe.
// (Pehle Firebase Storage me poori photo jaati thi -> 1-2 MB, list me der se aati thi)
export function uploadCoverToR2(fileUri) {
  return uploadDpToR2(fileUri, "cover");
}


// PUBLIC DATA (login nahi chahiye): pehle Cloudflare (paas wala, tez), na mile to seedha Render.
// Dono me same server -> data same; sirf raasta alag.
let edgeDownUntil = 0; // Cloudflare raasta fail hua to 5 min seedha Render (har baar wait nahi)
export async function fetchPub(path, ms = 8000, bucketMs = 30000) {
  // PURANI COPY FIX: phone (OkHttp) ki apni HTTP cache + Cloudflare purani list de dete the.
  // Har bucket (jaise 30 sec) ka alag address + "no-cache" -> hamesha taaza (Cloudflare bucket ke andar hi yaad rakhe).
  const b = Math.floor(Date.now() / Math.max(1000, bucketMs));
  const url = path + (path.indexOf("?") >= 0 ? "&" : "?") + "b=" + b;
  const tryOne = async (base, t) => {
    const r = await fetchT(base + url, { method: "GET", headers: { Accept: "application/json", "Cache-Control": "no-cache", Pragma: "no-cache" } }, t);
    if (!r.ok) { const e = new Error("http-" + r.status); e.status = r.status; throw e; }
    const j = await r.json();
    if (!j || j.success === false) throw new Error("bad-response");
    return j;
  };
  if (Date.now() > edgeDownUntil) {
    try {
      return await tryOne(EDGE_BASE, Math.min(ms, 6000));
    } catch (e) {
      if (!e || !e.status || e.status >= 500 || e.status === 404) edgeDownUntil = Date.now() + 5 * 60 * 1000;
    }
  }
  return tryOne(API_BASE, ms);
}
