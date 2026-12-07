// TopKing Event (10 Nov -> 10 Dec 2026) ka switch.
// 11 Dec 2026 raat 12 baje (IST) se event app me KAHIN nahi dikhega:
// live room / video live ka "TopKing Event" button, Settings row, Creator page banner, event page.
// Server bhi us time ke baad event ke liye ek bhi Firestore read nahi karta.
export const EVENT_HIDE_AT_MS = Date.parse("2026-12-11T00:00:00+05:30");

export function eventVisible() {
  return Date.now() < EVENT_HIDE_AT_MS;
}
