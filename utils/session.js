// EK ID = EK PHONE
// claimSession(): login ke baad / app khulte waqt. Doosre phone par ye ID chal rahi ho -> { blocked: true }.
// releaseSession(): Logout se PEHLE (taaki doosre phone me login ho sake).
// Net / server ki gadbad par user ko kabhi bahar nahi nikalte (sirf saaf "blocked" par).
import { callApi } from './api';

export const SESSION_MSG =
  'This account is logged in on another phone. Log out there first, then try again.';

export async function claimSession() {
  try {
    const r = await callApi('/session/claim', {});
    return { blocked: false, deleteCancelled: !!(r && r.deleteCancelled) };
  } catch (e) {
    if (e && e.code === 'SESSION_ACTIVE_ELSEWHERE') return { blocked: true, message: e.message || SESSION_MSG };
    return { blocked: false, error: true };
  }
}

export async function releaseSession() {
  try {
    // logout atke nahi: max 4 sec
    await Promise.race([callApi('/session/release', {}), new Promise((r) => setTimeout(r, 4000))]);
  } catch (e) {}
}
