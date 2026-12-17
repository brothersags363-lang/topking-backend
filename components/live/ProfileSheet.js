// ProfileSheet - sab live rooms ka SAME profile popup (bottom sheet)
// avatar, naam, Followers/Following/Likes, Level card, FAMILY card (agar family me ho), Profile + Follow
// Use: LiveRoom, LivePrivate, MultiGuestRoom, videolive
import { getProfileStats, peekProfileStats, bumpProfileFollowers } from "../../utils/profileStats";
import React, { useEffect, useRef, useState } from "react";
import { View, Text, TouchableOpacity, Modal, StyleSheet, Platform } from "react-native";
import { Image as ExpoImage } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Image from "../FastImage"; // SPEED: cached image
import { useRouter } from "../../utils/safeRouter";
import { Ionicons } from "@expo/vector-icons";
import { doc, getDoc } from "@react-native-firebase/firestore";
import UserTick from "../UserTick";
import { fmtPoints } from "../../utils/familyUtils";

// children (fragments ke andar bhi) ko flat list banao
const flatten = (nodes) => {
  const out = [];
  React.Children.forEach(nodes, (c) => {
    if (!c) return;
    if (c.type === React.Fragment) out.push(...flatten(c.props.children));
    else out.push(c);
  });
  return out;
};

const AVATAR = "https://cdn.topkingapp.com/static/default-avatar.png";
const PC_AVA = 104;

// 3300 -> 3.3K, 2290000 -> 2.29M (video live jaisa)
const fmtShort = (n) => {
  const v = Number(n) || 0;
  const t = (x) => String(Number(x.toFixed(2)));
  if (v >= 1e6) return t(v / 1e6) + "M";
  if (v >= 1e3) return t(v / 1e3) + "K";
  return String(Math.floor(v));
};

/**
 * Props
 *  db, visible, onClose
 *  user: { uid, name, img, level, verified, verifiedColor }
 *  levelTheme: { bg, border, text, icon }   (getLevelTheme(level))
 *  avatar?: ReactNode            (custom avatar, e.g. <ProfileAvatar/>) - nahi diya to Image + LevelFrame
 *  tags?: ReactNode              (HOST / MOD badges, naam ke saath)
 *  stats?: { followers, following, likes, loading }  (nahi diya to users doc se khud laata hai)
 *  isMe, following, followBack, followBusy, onFollow
 *  onProfile()                   (Profile button / Level card)
 *  topRight?: ReactNode          (extra)
 *  ModalComponent?               (LiveRoom/LivePrivate me SafeModal pass karo)
 *  bottomInset, children         (children = extra action chips)
 */
export default function ProfileSheet({
  db, visible, onClose, user, levelTheme, avatar, tags, stats, isMe, following, followBack,
  followBusy, onFollow, onProfile, bottomInset = 0, ModalComponent = Modal, children,
  seatControls, // Tiki jaisa (host): { micOff, onMic, camOff, onCam, onHangup } -> mic | camera | laal phone
}) {
  // DESIGN: video live (components/videolive/LiveModals.tsx ProfileCardModal) jaisa hi popup:
  // upar user ki photo blur, neeche dark card, gol-kona photo aadhi bahar, naam + tick, bio,
  // Followers / Following / Likes, family card, [Profile] [+ Follow]. Extra actions (Mute, Remove,
  // Report, Block...) card ke neeche chips me.
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const uid = user?.uid;
  const [info, setInfo] = useState(null);
  const [manageOpen, setManageOpen] = useState(false);
  useEffect(() => { setManageOpen(false); }, [visible, uid]);

  useEffect(() => {
    setInfo(null);
    if (!visible || !uid || !db) return;
    let alive = true;
    (async () => {
      try {
        // ASLI GINTI (profile page jaisi) - users doc ke purane counters nahi
        const cached = peekProfileStats(uid);
        const statsP = cached ? Promise.resolve(cached) : getProfileStats(uid);
        const u = (await getDoc(doc(db, "users", uid))).data() || {};
        const base = {
          ...(cached || { statsLoading: true }),
          bio: String(u.bioText || "").trim(),
          familyId: u.familyId || "", familyName: u.familyName || "", familyLogo: u.familyLogo || "",
          familyPoints: 0, familyMembers: 0,
        };
        if (alive) setInfo(base);
        statsP.then((st) => {
          if (!alive || !st) return;
          setInfo((p) => ({ ...(p || base), statsLoading: false,
            followers: st.followers ?? 0, following: st.following ?? 0, likes: st.likes ?? 0 }));
        }).catch(() => { if (alive) setInfo((p) => ({ ...(p || base), statsLoading: false })); });
        if (base.familyId) {
          const f = (await getDoc(doc(db, "families", base.familyId))).data();
          if (!alive) return;
          if (f && f.status === "approved") {
            setInfo((p) => ({ ...(p || base), familyName: f.name || base.familyName, familyLogo: f.logo || base.familyLogo,
              familyPoints: Number(f.points || 0), familyMembers: Number(f.memberCount || 1) }));
          } else {
            setInfo((p) => ({ ...(p || base), familyId: "" })); // family band / reject -> card nahi
          }
        }
      } catch (e) {}
    })();
    return () => { alive = false; };
  }, [visible, uid, db]);

  // Follow / Unfollow dabaya -> Followers turant +1 / -1 (sirf jab ginti yahin se aayi ho)
  const prevFollowRef = useRef(null);
  useEffect(() => { prevFollowRef.current = null; }, [uid, visible]);
  useEffect(() => {
    const prev = prevFollowRef.current;
    prevFollowRef.current = !!following;
    if (prev === null || prev === !!following || stats) return;
    const d = following ? 1 : -1;
    bumpProfileFollowers(uid, d);
    setInfo((p) => (p && p.followers != null ? { ...p, followers: Math.max(0, p.followers + d) } : p));
  }, [following]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) return null;
  const loading = stats ? !!stats.loading : !info || !!info.statsLoading;
  const num = (k) => {
    if (loading) return "—";
    return fmtShort(stats ? stats[k] ?? 0 : info?.[k] ?? 0);
  };
  const goFamily = () => {
    const fid = info?.familyId;
    if (!fid) return;
    onClose && onClose();
    router.push({ pathname: "/familyDetail", params: { id: fid } });
  };
  const items = flatten(children);
  // LAYOUT: "Report" upar LEFT, baaki sab actions (Mute / Remove / Admin / Like / Block / Gift...)
  // upar RIGHT wale "Manage" ke andar - host aur normal user dono ke liye.
  const labelOf = (c) => (c && c.props && typeof c.props.label === 'string' ? c.props.label : '');
  const isReport = (c) => /report/i.test(labelOf(c));
  const reportItem = items.find(isReport);
  const manageItems = items.filter((c) => !isReport(c));
  // NAV BAR FIX: Android par popup pehle hi phone ke navigation bar ke UPAR khatam hota hai,
  // isliye wahan nav-bar ki jagah dobara nahi jodte (pehle card ke neeche faltu khaali patti thi).
  // iOS par home-indicator ki safe jagah chahiye.
  const navPad = Platform.OS === 'ios' ? Math.max(bottomInset || 0, insets.bottom || 0) : 0;
  const bottomPad = 14 + navPad;

  return (
    <ModalComponent transparent visible={!!visible} animationType="fade" statusBarTranslucent hardwareAccelerated onRequestClose={onClose}>
      <View style={s.screen}>
        {/* BLUR FIX: pehle yahan user ki photo blur karke poori screen dhak di jaati thi, isliye
            peeche ka live room dikhna band ho jata tha. Ab upar ka hissa transparent hai -
            live room (seats, video, chat) saaf dikhta rahega. Tap = band. */}
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPressIn={onClose} />
        <TouchableOpacity style={[s.close, { top: (insets.top || 24) + 16 }]} hitSlop={12} onPress={onClose}>
          <Ionicons name="close" size={30} color="#fff" />
        </TouchableOpacity>

        <View style={[s.sheet, { paddingBottom: bottomPad }]}>
          {/* Report (left)  |  Manage (right) */}
          <View style={s.topLinks}>
            {reportItem && !isMe ? (
              <TouchableOpacity hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} onPress={() => reportItem.props.onPress && reportItem.props.onPress()}>
                <Text style={s.link}>Report</Text>
              </TouchableOpacity>
            ) : <View />}
            {manageItems.length > 0 ? (
              <TouchableOpacity hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} onPress={() => setManageOpen(true)}>
                <Text style={s.link}>Manage</Text>
              </TouchableOpacity>
            ) : <View />}
          </View>

          {/* Gol-kona photo, card ke upar aadhi bahar */}
          <TouchableOpacity activeOpacity={0.85} style={s.avaWrap} onPress={onProfile}>
            <ExpoImage source={{ uri: user.img || AVATAR }} style={s.ava} cachePolicy="memory-disk" transition={0} />
          </TouchableOpacity>

          <View style={s.nameRow}>
            <Text style={s.name} numberOfLines={1}>{user.name || user.username || "User"}</Text>
            <UserTick uid={uid} verified={!!user.verified} verifiedColor={user.verifiedColor} size={22} />
            {tags}
          </View>

          {!!info?.bio && <Text style={s.bio} numberOfLines={3}>{info.bio}</Text>}

          {/* Followers / Following / Likes */}
          <View style={s.stats}>
            {[["Followers", "followers"], ["Following", "following"], ["Likes", "likes"]].map(([lab, k]) => (
              <View key={k} style={s.stat}>
                <Text style={s.statN}>{num(k)}</Text>
                <Text style={s.statL}>{lab}</Text>
              </View>
            ))}
          </View>

          {/* FAMILY card (sirf jab user family me ho) */}
          {!!info?.familyId && (
            <TouchableOpacity activeOpacity={0.8} style={s.famCard} onPress={goFamily}>
              <Image source={{ uri: info.familyLogo || AVATAR }} style={s.famLogo} />
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={s.famName} numberOfLines={1}>{info.familyName}</Text>
                <View style={{ flexDirection: "row", alignItems: "center", marginTop: 2 }}>
                  <Ionicons name="people" size={12} color="#aaa" />
                  <Text style={s.famSub}> {info.familyMembers || 1}</Text>
                  <Ionicons name="flame-outline" size={12} color="#aaa" style={{ marginLeft: 8 }} />
                  <Text style={s.famSub}> {fmtPoints(info.familyPoints)}</Text>
                </View>
              </View>
            </TouchableOpacity>
          )}

          {/* Profile (grey) + Follow (yellow) */}
          <View style={s.btns}>
            <TouchableOpacity style={s.profileBtn} activeOpacity={0.85} onPress={onProfile}>
              <Text style={s.profileTxt}>Profile</Text>
            </TouchableOpacity>
            {!isMe && (
              <TouchableOpacity
                disabled={followBusy}
                style={[s.followBtn, following && s.followingBtn, followBusy && { opacity: 0.6 }]}
                activeOpacity={0.85}
                onPress={onFollow}
              >
                {!following && <Ionicons name="add" size={26} color="#111" />}
                <Text style={[s.followTxt, following && { color: "#fff" }]}>
                  {following ? "Following" : followBack ? "Follow Back" : "Follow"}
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Tiki jaisa: seat wale guest ke liye host ke 3 button - mic | camera | seat se hatao */}
          {seatControls ? (
            <View style={s.ctlRow}>
              <TouchableOpacity style={[s.ctlBtn, seatControls.micOff && s.ctlOff]} activeOpacity={0.8} onPress={seatControls.onMic}>
                <Ionicons name={seatControls.micOff ? "mic-off" : "mic"} size={20} color={seatControls.micOff ? "#ff4d6d" : "#fff"} />
              </TouchableOpacity>
              <TouchableOpacity style={[s.ctlBtn, seatControls.camOff && s.ctlOff]} activeOpacity={0.8} onPress={seatControls.onCam}>
                <Ionicons name={seatControls.camOff ? "videocam-off" : "videocam"} size={20} color={seatControls.camOff ? "#ff4d6d" : "#fff"} />
              </TouchableOpacity>
              <TouchableOpacity style={s.ctlBtn} activeOpacity={0.8} onPress={seatControls.onHangup}>
                <Ionicons name="call" size={20} color="#ff4d6d" style={{ transform: [{ rotate: "135deg" }] }} />
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Extra actions (Mute / Remove / Admin / Like / Report / Block ...) */}

        </View>
        {/* ---- Manage sheet: saare actions ek list me ---- */}
        {manageOpen && (
          <View style={s.mgOverlay}>
            <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPressIn={() => setManageOpen(false)} />
            <View style={[s.mgSheet, { paddingBottom: 6 + navPad }]}>
              {manageItems.map((c, i) => {
                const p = c.props || {};
                const label = String(p.label || '');
                const danger = /remove|block|kick|unban|ban/i.test(label);
                return (
                  <TouchableOpacity
                    key={label + i}
                    style={s.mgRow}
                    activeOpacity={0.7}
                    disabled={!!p.disabled}
                    onPress={() => { setManageOpen(false); p.onPress && p.onPress(); }}
                  >
                    {!!p.icon && <Ionicons name={p.icon} size={18} color={danger ? '#ef4444' : '#fff'} style={{ marginRight: 8 }} />}
                    <Text style={[s.mgTxt, danger && { color: '#ef4444' }, p.disabled && { opacity: 0.5 }]}>{label}</Text>
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity style={[s.mgRow, { borderBottomWidth: 0 }]} activeOpacity={0.7} onPress={() => setManageOpen(false)}>
                <Text style={[s.mgTxt, { color: '#aaa' }]}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>
    </ModalComponent>
  );
}

// chhota chip button - extra actions ke liye (Report, Mute, Remove ...)
export const SheetChip = ({ label, onPress, color = "#374151", textColor = "#fff", outline, icon, disabled }) => (
  <TouchableOpacity
    disabled={disabled}
    onPress={onPress}
    style={[s.chip, outline ? { backgroundColor: "transparent", borderWidth: 1, borderColor: color } : { backgroundColor: color }, disabled && { opacity: 0.6 }]}
  >
    {!!icon && <Ionicons name={icon} size={13} color={textColor} style={{ marginRight: 4 }} />}
    <Text numberOfLines={1} style={[s.chipTxt, { color: textColor }]}>{label}</Text>
  </TouchableOpacity>
);

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "transparent" },
  close: { position: "absolute", right: 20, zIndex: 5 },
  sheet: { backgroundColor: "#1A1A1A", borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 10, paddingTop: PC_AVA / 2 + 16 },
  avaWrap: {
    position: "absolute", top: -PC_AVA / 2, alignSelf: "center", width: PC_AVA, height: PC_AVA,
    borderRadius: 28, borderWidth: 3, borderColor: "#fff", overflow: "hidden", backgroundColor: "#333",
  },
  ava: { width: "100%", height: "100%" },
  nameRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingHorizontal: 20, flexWrap: "wrap" },
  name: { color: "#fff", fontSize: 23, fontWeight: "800", flexShrink: 1, marginRight: 6 },
  bio: { color: "#a8a8a8", fontSize: 14, lineHeight: 20, marginTop: 14, paddingHorizontal: 6 },
  stats: { flexDirection: "row", justifyContent: "space-around", marginTop: 26 },
  stat: { alignItems: "center", minWidth: 80 },
  statN: { color: "#fff", fontSize: 18, fontWeight: "700" },
  statL: { color: "#8a8a8a", fontSize: 13, marginTop: 4 },
  famCard: { flexDirection: "row", alignItems: "center", backgroundColor: "#2b2b2b", borderRadius: 12, paddingHorizontal: 10, paddingVertical: 10, minHeight: 56, marginTop: 16 },
  famLogo: { width: 40, height: 40, borderRadius: 20, backgroundColor: "#222" },
  famName: { color: "#fff", fontSize: 15, fontWeight: "800" },
  famSub: { color: "#ddd", fontSize: 12, fontWeight: "700" },
  btns: { flexDirection: "row", gap: 22, marginTop: 28 },
  ctlRow: { flexDirection: "row", gap: 14, marginTop: 14, alignSelf: "stretch", paddingHorizontal: 18 },
  ctlBtn: { flex: 1, height: 42, borderRadius: 12, backgroundColor: "#26262C", alignItems: "center", justifyContent: "center" },
  ctlOff: { backgroundColor: "#2A1A20" },
  profileBtn: { flex: 1, height: 54, borderRadius: 8, backgroundColor: "#3a3a3a", alignItems: "center", justifyContent: "center" },
  profileTxt: { color: "#fff", fontSize: 18, fontWeight: "800" },
  followBtn: { flex: 2, height: 54, borderRadius: 8, backgroundColor: "#FFE600", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 },
  followingBtn: { backgroundColor: "#3a3a3a" },
  followTxt: { color: "#111", fontSize: 18, fontWeight: "800" },
  topLinks: { position: "absolute", top: 14, left: 14, right: 14, flexDirection: "row", justifyContent: "space-between", zIndex: 2 },
  link: { color: "#bdbdbd", fontSize: 14 },
  mgOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.45)", zIndex: 10 },
  mgSheet: { backgroundColor: "#1f1f1f", borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingTop: 6 },
  mgRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#333" },
  mgTxt: { color: "#fff", fontSize: 16, fontWeight: "600" },
  chips: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", width: "100%", marginTop: 14 },
  chip: { flexDirection: "row", alignItems: "center", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7, margin: 4, maxWidth: "100%" },
  chipTxt: { fontWeight: "800", fontSize: 12 },
});
