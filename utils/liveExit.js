// =====================================================================
// LIVE EXIT: host ne live band kiya -> viewer ko ALL LIVE par bhejo (For You nahi).
// All Live pehle se stack me ho to wahi wapas (dismissTo), warna current live ki
// jagah All Live khulta hai. Kuch bhi fail ho to home.
// =====================================================================
export function exitToAllLive(router) {
  try {
    if (router && typeof router.dismissTo === 'function') { router.dismissTo('/all-live'); return; }
  } catch (_) {}
  try { router.replace('/all-live'); return; } catch (_) {}
  try { router.replace('/'); } catch (_) {}
}
