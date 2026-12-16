import useIsAdmin from "./useIsAdmin";
import useIsOfficial from "./useIsOfficial";

// Admin YA Official -> true. Dono me se koi bhi abhi check ho raha ho (aur doosra false) -> null.
// Official Panel se khulne wali admin screens (Family Requests, Star History, Verified Tick, ...)
export default function useIsStaff() {
  const a = useIsAdmin();
  const o = useIsOfficial();
  if (a === true || o === true) return true;
  if (a === null || o === null) return null;
  return false;
}
