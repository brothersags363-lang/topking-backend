// BUDGET: onSnapshot ki jagah "har X sec ek baar" (ranking / leaderboard jaisi lists ke liye).
// onSnapshot me list ka KOI bhi doc badle (har gift par agency / family points) to page khule baithe
// HAR user ko read padta tha -> hazaaron reads per minute. Ranking 1 min purani bhi chalti hai.
// Same API: pollQuery(q, onNext(snapshot), onErr, everyMs) -> unsubscribe(). App background me ruka rehta hai.
import { AppState } from 'react-native';
import { getDocs } from '@react-native-firebase/firestore';

export default function pollQuery(q, onNext, onErr, everyMs = 60000) {
  let stopped = false;
  let timer = null;
  let busy = false;
  const run = async () => {
    if (stopped || busy) return;
    if (AppState.currentState !== 'active') { schedule(); return; }
    busy = true;
    try {
      const snap = await getDocs(q);
      if (!stopped) onNext && onNext(snap);
    } catch (e) {
      if (!stopped) onErr && onErr(e);
    } finally {
      busy = false;
      schedule();
    }
  };
  const schedule = () => {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(run, everyMs);
  };
  const sub = AppState.addEventListener('change', (st) => { if (st === 'active') run(); });
  run();
  return () => {
    stopped = true;
    clearTimeout(timer);
    try { sub.remove(); } catch (e) {}
  };
}
