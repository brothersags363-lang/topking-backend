// LIVE PREVIEW (TikTok jaisa turant entry)
// List / For You se live kholte waqt jo data PEHLE se haath me hai (host naam, DP, cover)
// yahan rakh do. Live screen khulte hi wahi dikhata hai (kaali screen / "Entering..." nahi),
// Firestore room doc aate hi asli data le leta hai. Sirf memory me, 2 min tak.
const MAX = 30;
const TTL = 2 * 60 * 1000;
const map = new Map();

const str = (v) => (typeof v === 'string' && v.trim() ? v : '');

export function setLivePreview(roomId, d) {
  if (!roomId || !d) return;
  const p = {
    hostId: str(d.hostId),
    hostName: str(d.hostName) || str(d.username) || str(d.name),
    hostImg: str(d.hostImg) || str(d.img) || str(d.profile),
    cover: str(d.roomCover) || str(d.cover) || str(d.thumbnail) || str(d.hostImg) || str(d.img),
    title: str(d.title) || str(d.roomName),
    at: Date.now(),
  };
  map.delete(roomId);
  map.set(roomId, p);
  if (map.size > MAX) map.delete(map.keys().next().value);
}

export function peekLivePreview(roomId) {
  const p = roomId ? map.get(roomId) : null;
  if (!p) return null;
  if (Date.now() - p.at > TTL) { map.delete(roomId); return null; }
  return p;
}
