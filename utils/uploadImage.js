// Shared logo/photo upload -> apna server -> Cloudflare R2.
// kind: "agency" | "family"  (server: POST /upload-logo?kind=...)
import { getIdToken as fbIdToken } from '@react-native-firebase/auth';
import * as FileSystem from "expo-file-system/legacy";
import { API_BASE } from "./api";
import { getDeviceId } from "./deviceId";

export async function uploadImage(uri, kind = "agency") {
  if (!uri) throw new Error("Select a photo");
  if (/^https?:\/\//i.test(uri)) return uri; // pehle se upload hai (R2 url)

  const { auth } = require("../app/firebaseConfig");
  const user = auth.currentUser;
  if (!user) throw new Error("Please log in again.");
  const token = await fbIdToken(user);
  const deviceId = await getDeviceId();

  const lower = String(uri).toLowerCase().split("?")[0];
  let mime = "image/jpeg";
  if (lower.endsWith(".png")) mime = "image/png";
  else if (lower.endsWith(".webp")) mime = "image/webp";

  let timer;
  let up;
  const doUpload = (tok) => Promise.race([
      FileSystem.uploadAsync(`${API_BASE}/upload-logo?kind=${encodeURIComponent(kind)}`, uri, {
        httpMethod: "POST",
        uploadType: FileSystem.FileSystemUploadType.MULTIPART,
        fieldName: "media",
        mimeType: mime,
        headers: {
          Authorization: "Bearer " + tok,
          ...(deviceId ? { "x-device-id": deviceId } : {}),
        },
      }),
      new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("TIMEOUT")), 60000); }),
    ]);
  try {
    up = await doUpload(token);
    if (up && up.status === 401) {
      // token purana -> ek baar naya le kar dobara
      clearTimeout(timer);
      up = await doUpload(await fbIdToken(user, true));
    }
  } catch (err) {
    throw new Error(
      err && err.message === "TIMEOUT"
        ? "The server is not responding. Please try again later."
        : "Check your internet, the photo was not uploaded."
    );
  } finally {
    clearTimeout(timer);
  }

  let data = null;
  try { data = JSON.parse(up.body); } catch (e) {}
  if (!data || up.status < 200 || up.status >= 300 || !data.success || !data.url) {
    throw new Error(
      up.status === 429 ? "Please try again later."
        : (data && data.error) || "Photo not uploaded (" + up.status + ")"
    );
  }
  return data.url;
}
